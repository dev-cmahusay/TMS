import { redirect } from '@sveltejs/kit';
import { loadActiveProfile } from '$lib/server/auth';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, url }) => {
	const { user } = await locals.safeGetSession();
	if (!user) {
		const next = encodeURIComponent(url.pathname + url.search);
		redirect(303, `/login?next=${next}`);
	}

	const profile = await loadActiveProfile(locals.supabase, user.id);

	if (!profile) {
		await locals.supabase.auth.signOut();
		redirect(303, '/login?reason=disabled');
	}

	locals.user = user;
	locals.profile = profile;

	if (profile.must_change_password && !url.pathname.startsWith('/app/account')) {
		redirect(303, '/app/account?force_password=1');
	}

	const { count: unreadCount } = await locals.supabase
		.from('notifications')
		.select('id', { count: 'exact', head: true })
		.eq('user_id', profile.id)
		.eq('is_read', false);

	return {
		profile,
		unreadCount: unreadCount ?? 0
	};
};
