import { redirect } from '@sveltejs/kit';
import type { DashboardStats } from '$lib/database.types';
import { hasPermission } from '$lib/permissions';
import { logError } from '$lib/server/log';
import type { PageServerLoad } from './$types';

const EMPTY_STATS: DashboardStats = {
	open_total: 0,
	by_status: {
		new: 0,
		assigned: 0,
		in_progress: 0,
		waiting_on_requester: 0
	},
	resolved_30d: 0,
	avg_resolution_seconds: null,
	per_agent: [],
	per_department: []
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const load: PageServerLoad = async ({ locals, parent, url }) => {
	const { profile } = await parent();

	if (!hasPermission(profile, 'dashboard.view')) {
		redirect(303, '/app/my-tickets');
	}

	const canViewAll = hasPermission(profile, 'tickets.view_all');
	const rawDept = (url.searchParams.get('department') ?? '').trim();
	const selectedDepartmentId = UUID_RE.test(rawDept) ? rawDept : null;

	let visibleDepartments: Array<{ id: string; name: string; code: string | null }> = [];
	if (canViewAll) {
		const { data: allDepts } = await locals.supabase
			.from('departments')
			.select('id, name, code')
			.eq('is_active', true)
			.order('sort_order', { ascending: true })
			.order('name', { ascending: true });
		visibleDepartments = allDepts ?? [];
	} else {
		visibleDepartments = profile.departments;
	}

	const { data, error } = await locals.supabase.rpc('dashboard_stats', {
		p_department_id: selectedDepartmentId
	});

	if (error || !data) {
		if (error) logError('dashboard.stats', error);
		return {
			stats: EMPTY_STATS,
			departments: visibleDepartments,
			selectedDepartmentId,
			canAssign: hasPermission(profile, 'tickets.assign')
		};
	}

	return {
		stats: data as unknown as DashboardStats,
		departments: visibleDepartments,
		selectedDepartmentId,
		canAssign: hasPermission(profile, 'tickets.assign')
	};
};
