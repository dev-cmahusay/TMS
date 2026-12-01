import { redirect } from '@sveltejs/kit';
import { loadActiveProfile } from '$lib/server/auth';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const { user } = await locals.safeGetSession();
	if (user) {
		const profile = await loadActiveProfile(locals.supabase, user.id);
		if (profile) {
			redirect(303, '/app');
		}
	}

	redirect(303, '/login');
};
