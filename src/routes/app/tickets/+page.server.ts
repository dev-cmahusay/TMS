import { canAccessQueue, hasPermission } from '$lib/permissions';
import { requireAnyPermission } from '$lib/server/auth';
import { logError } from '$lib/server/log';
import { PAGE_SIZE, parseTicketFilters } from '$lib/tickets/filters';
import { TICKET_STATUSES, type TicketPriority, type TicketStatus } from '$lib/ui/status';
import type { PageServerLoad } from './$types';

export interface TicketListItem {
	id: string;
	ref: string;
	subject: string;
	requester_name: string;
	department_name: string;
	department_code: string | null;
	category_name: string;
	status: TicketStatus;
	priority: TicketPriority;
	assignee_name: string | null;
	created_at: string;
}

export const load: PageServerLoad = async ({ locals, url }) => {
	const profile = await requireAnyPermission(locals, [
		'tickets.view_department',
		'tickets.view_all'
	]);
	const filters = parseTicketFilters(url.searchParams);
	const canViewAll = hasPermission(profile, 'tickets.view_all');

	// Determine visible departments for filter UI and queue scoping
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

	const allowedDeptIds = visibleDepartments.map((d) => d.id);
	const from = (filters.page - 1) * PAGE_SIZE;
	const to = from + PAGE_SIZE - 1;

	// If user can only see department tickets and isn't assigned to any department yet, return empty
	if (!canViewAll && allowedDeptIds.length === 0) {
		return {
			tickets: [] as TicketListItem[],
			counts: {
				open: 0,
				all: 0,
				new: 0,
				assigned: 0,
				in_progress: 0,
				waiting_on_requester: 0,
				resolved: 0
			},
			filters,
			departments: visibleDepartments,
			assigneeFilterLabel: null,
			noDepartmentAssigned: true,
			pagination: { total: 0, page: 1, pageSize: PAGE_SIZE, totalPages: 1 }
		};
	}

	let query = locals.supabase
		.from('tickets')
		.select(
			'id, ref, subject, status, priority, created_at, departments!tickets_department_id_fkey(name, code), categories!tickets_category_id_fkey(name), requester:profiles!tickets_requester_id_fkey(full_name), assignee:profiles!tickets_assignee_id_fkey(full_name)',
			{ count: 'exact' }
		)
		.order('created_at', { ascending: false })
		.range(from, to);

	let countQuery = locals.supabase.from('tickets').select('status');

	// Scope explicitly to department queue (excludes tickets the user merely submitted to OTHER departments)
	if (filters.department) {
		query = query.eq('department_id', filters.department);
		countQuery = countQuery.eq('department_id', filters.department);
	} else if (!canViewAll) {
		query = query.in('department_id', allowedDeptIds);
		countQuery = countQuery.in('department_id', allowedDeptIds);
	}

	if (filters.status === 'open') {
		query = query.neq('status', 'resolved');
	} else if (filters.status !== 'all') {
		query = query.eq('status', filters.status);
	}

	if (filters.mine) {
		query = query.eq('assignee_id', profile.id);
		countQuery = countQuery.eq('assignee_id', profile.id);
	} else if (filters.assignee === 'unassigned') {
		query = query.is('assignee_id', null);
		countQuery = countQuery.is('assignee_id', null);
	} else if (filters.assignee) {
		query = query.eq('assignee_id', filters.assignee);
		countQuery = countQuery.eq('assignee_id', filters.assignee);
	}

	const [{ data: rows, count: totalFiltered, error: rowsErr }, { data: allStatuses }, assigneeRow] =
		await Promise.all([
			query,
			countQuery,
			filters.assignee && filters.assignee !== 'unassigned'
				? locals.supabase.from('profiles').select('full_name').eq('id', filters.assignee).single()
				: Promise.resolve({ data: null })
		]);

	if (rowsErr) {
		logError('tickets.list', rowsErr);
	}

	const assigneeFilterLabel =
		filters.assignee === 'unassigned'
			? 'Unassigned'
			: (assigneeRow.data?.full_name ?? null);

	const counts: Record<'open' | 'all' | TicketStatus, number> = {
		open: 0,
		all: 0,
		new: 0,
		assigned: 0,
		in_progress: 0,
		waiting_on_requester: 0,
		resolved: 0
	};

	for (const r of allStatuses ?? []) {
		const s = r.status as TicketStatus;
		if ((TICKET_STATUSES as readonly string[]).includes(s)) {
			counts[s] += 1;
			counts.all += 1;
			if (s !== 'resolved') counts.open += 1;
		}
	}

	const tickets: TicketListItem[] = (rows ?? []).map((row) => {
		const dept = row.departments as unknown as { name: string; code: string | null } | null;
		const cat = row.categories as unknown as { name: string } | null;
		const req = row.requester as unknown as { full_name: string } | null;
		const asgn = row.assignee as unknown as { full_name: string } | null;
		return {
			id: row.id,
			ref: row.ref,
			subject: row.subject,
			requester_name: req?.full_name ?? 'Legacy requester',
			department_name: dept?.name ?? 'Unknown',
			department_code: dept?.code ?? null,
			category_name: cat?.name ?? 'Unknown',
			status: row.status as TicketStatus,
			priority: row.priority as TicketPriority,
			assignee_name: asgn?.full_name ?? null,
			created_at: row.created_at
		};
	});

	const total = totalFiltered ?? 0;

	return {
		tickets,
		counts,
		filters,
		departments: visibleDepartments,
		assigneeFilterLabel,
		noDepartmentAssigned: false,
		canQueue: canAccessQueue(profile),
		pagination: {
			total,
			page: filters.page,
			pageSize: PAGE_SIZE,
			totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE))
		}
	};
};
