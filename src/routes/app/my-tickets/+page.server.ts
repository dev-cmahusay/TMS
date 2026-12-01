import { logError } from '$lib/server/log';
import { PAGE_SIZE, parseTicketFilters } from '$lib/tickets/filters';
import { TICKET_STATUSES, type TicketPriority, type TicketStatus } from '$lib/ui/status';
import type { PageServerLoad } from './$types';

export interface MyTicketItem {
	id: string;
	ref: string;
	subject: string;
	department_name: string;
	department_code: string | null;
	category_name: string;
	status: TicketStatus;
	priority: TicketPriority;
	assignee_name: string | null;
	created_at: string;
	updated_at: string;
}

export const load: PageServerLoad = async ({ locals, url, parent }) => {
	const { profile } = await parent();
	const filters = parseTicketFilters(url.searchParams);

	const from = (filters.page - 1) * PAGE_SIZE;
	const to = from + PAGE_SIZE - 1;

	let query = locals.supabase
		.from('tickets')
		.select(
			'id, ref, subject, status, priority, created_at, updated_at, departments!tickets_department_id_fkey(name, code), categories!tickets_category_id_fkey(name), profiles!tickets_assignee_id_fkey(full_name)',
			{ count: 'exact' }
		)
		.eq('requester_id', profile.id)
		.order('updated_at', { ascending: false })
		.range(from, to);

	if (filters.status === 'open') {
		query = query.neq('status', 'resolved');
	} else if (filters.status !== 'all') {
		query = query.eq('status', filters.status);
	}

	if (filters.department) {
		query = query.eq('department_id', filters.department);
	}

	let countQuery = locals.supabase
		.from('tickets')
		.select('status')
		.eq('requester_id', profile.id);

	if (filters.department) {
		countQuery = countQuery.eq('department_id', filters.department);
	}

	const [{ data: rows, count: totalFiltered, error: rowsErr }, { data: allStatuses }, { data: depts }] =
		await Promise.all([
			query,
			countQuery,
			locals.supabase
				.from('departments')
				.select('id, name, code')
				.eq('is_active', true)
				.order('sort_order', { ascending: true })
				.order('name', { ascending: true })
		]);

	if (rowsErr) {
		logError('my-tickets.list', rowsErr);
	}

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

	const tickets: MyTicketItem[] = (rows ?? []).map((row) => {
		const dept = row.departments as unknown as { name: string; code: string | null } | null;
		const cat = row.categories as unknown as { name: string } | null;
		const assignee = row.profiles as unknown as { full_name: string } | null;
		return {
			id: row.id,
			ref: row.ref,
			subject: row.subject,
			department_name: dept?.name ?? 'Unknown',
			department_code: dept?.code ?? null,
			category_name: cat?.name ?? 'Unknown',
			status: row.status as TicketStatus,
			priority: row.priority as TicketPriority,
			assignee_name: assignee?.full_name ?? null,
			created_at: row.created_at,
			updated_at: row.updated_at
		};
	});

	const total = totalFiltered ?? 0;

	return {
		tickets,
		counts,
		filters,
		departments: depts ?? [],
		pagination: {
			total,
			page: filters.page,
			pageSize: PAGE_SIZE,
			totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE))
		}
	};
};
