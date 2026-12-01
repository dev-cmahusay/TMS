import { fail } from '@sveltejs/kit';
import { changePasswordSchema } from '$lib/schemas/profile';
import { requireActiveUser } from '$lib/server/auth';
import { logError } from '$lib/server/log';
import { getSupabaseAdmin } from '$lib/server/supabase-admin';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, url }) => {
	const { profile } = await parent();
	return {
		profile,
		forcePasswordChange: profile.must_change_password || url.searchParams.get('force_password') === '1'
	};
};

export const actions: Actions = {
	changePassword: async ({ request, locals }) => {
		const profile = await requireActiveUser(locals);
		const formData = await request.formData();

		const parsed = changePasswordSchema.safeParse({
			new_password: String(formData.get('new_password') ?? ''),
			confirm_password: String(formData.get('confirm_password') ?? '')
		});

		if (!parsed.success) {
			return fail(400, {
				passwordError: parsed.error.issues[0]?.message ?? 'Please check your new password.'
			});
		}

		const { error: authErr } = await locals.supabase.auth.updateUser({
			password: parsed.data.new_password
		});

		if (authErr) {
			logError('account.change-password', authErr, { userId: profile.id });
			return fail(400, {
				passwordError: authErr.message || 'Could not update your password. Please try again.'
			});
		}

		if (profile.must_change_password) {
			try {
				const admin = getSupabaseAdmin();
				await admin
					.from('profiles')
					.update({ must_change_password: false })
					.eq('id', profile.id);
			} catch (err) {
				logError('account.clear-force-pw', err, { userId: profile.id });
			}
		}

		return { passwordSaved: true };
	}
};
