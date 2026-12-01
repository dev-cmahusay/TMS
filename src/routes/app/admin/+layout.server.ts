import { error } from '@sveltejs/kit';
import { canAccessAdmin } from '$lib/permissions';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ parent }) => {
	const { profile } = await parent();
	if (!canAccessAdmin(profile)) {
		error(403, "You don't have access to administration pages.");
	}
	return {};
};
