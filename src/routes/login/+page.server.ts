import { fail, redirect } from '@sveltejs/kit';
import { loadActiveProfile, resolveAuthEmailForIdentifier } from '$lib/server/auth';
import { logError } from '$lib/server/log';
import { getSafeNextUrl } from '$lib/server/safe-redirect';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const { user } = await locals.safeGetSession();
	if (user) {
		const profile = await loadActiveProfile(locals.supabase, user.id);
		if (profile) {
			redirect(303, getSafeNextUrl(url.searchParams.get('next')));
		}
	}

	return {
		next: getSafeNextUrl(url.searchParams.get('next')),
		disabledNotice: url.searchParams.get('reason') === 'disabled',
		activatedNotice: url.searchParams.get('activated') === '1'
	};
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const formData = await request.formData();
		const identifier = String(formData.get('identifier') ?? '').trim();
		const password = String(formData.get('password') ?? '');
		const next = getSafeNextUrl(String(formData.get('next') ?? '/app'));

		if (!identifier || !password) {
			return fail(400, {
				identifier,
				error: 'Incorrect email/ID or password.'
			});
		}

		let authEmail: string | null = null;
		try {
			authEmail = await resolveAuthEmailForIdentifier(identifier);
		} catch (err) {
			logError('login.resolve-identifier', err);
			return fail(500, {
				identifier,
				error: 'Something went wrong while signing in. Please try again.'
			});
		}

		if (!authEmail) {
			return fail(400, {
				identifier,
				error: 'Incorrect email/ID or password.'
			});
		}

		const { data, error } = await locals.supabase.auth.signInWithPassword({
			email: authEmail,
			password
		});

		if (error || !data.user) {
			if (error?.status === 429) {
				return fail(429, {
					identifier,
					error: 'Too many sign-in attempts. Please wait a few minutes and try again.'
				});
			}
			return fail(400, {
				identifier,
				error: 'Incorrect email/ID or password.'
			});
		}

		const profile = await loadActiveProfile(locals.supabase, data.user.id);

		if (!profile) {
			await locals.supabase.auth.signOut();
			return fail(403, {
				identifier,
				error: 'Your account is disabled or pending approval. Contact your administrator.'
			});
		}

		if (profile.must_change_password) {
			redirect(303, '/app/account?force_password=1');
		}

		redirect(303, next);
	}
};
