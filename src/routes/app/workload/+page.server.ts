import { fail } from '@sveltejs/kit';
import { buildAssignmentAudit, buildStatusAuditSummary } from '$lib/audit/format';
import { hasPermission } from '$lib/permissions';
import { recordAuditLogs, type AuditEntryInput } from '$lib/server/audit';
import { requirePermission } from '$lib/server/auth';
import { logError } from '$lib/server/log';
import { createNotifications } from '$lib/server/notifications';
import { getSupabaseAdmin } from '$lib/server/supabase-admin';
import type { TicketPriority, TicketStatus } from '$lib/ui/status';
import type { Actions, PageServerLoad } from './$types';

export interface WorkloadTicket {
	id: string;
	ref: string;
	subject: string;
	department_id: string;
	department_name: string;
	requester_name: string;
	category_name: string;
	status: TicketStatus;
	priority: TicketPriority;
	updated_at: string;
	created_at: string;
}

export interface StaffWorkload {
	id: string;
	full_name: string;
	role_name: string;
	departmentIds: string[];
	canViewAll: boolean;
	openCount: number;
	resolved30dCount: number;
	assignedCount: number;
	inProgressCount: number;
	waitingCount: number;
	tickets: WorkloadTicket[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const load: PageServerLoad = async ({ locals, url }) => {
	const profile = await requirePermission(locals, 'tickets.assign');
	const canViewAll = hasPermission(profile, 'tickets.view_all');
	const rawDept = (url.searchParams.get('department') ?? '').trim();
	const selectedDepartmentId = UUID_RE.test(rawDept) ? rawDept : null;

	const visibleDepartments = canViewAll
		? ((
				await locals.supabase
					.from('departments')
					.select('id, name, code')
					.eq('is_active', true)
					.order('sort_order', { ascending: true })
					.order('name', { ascending: true })
			).data ?? [])
		: profile.departments;

	const scopeDeptIds = selectedDepartmentId
		? [selectedDepartmentId]
		: visibleDepartments.map((d) => d.id);

	const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

	let openQuery = locals.supabase
		.from('tickets')
		.select(
			'id, ref, subject, department_id, status, priority, assignee_id, created_at, updated_at, departments!tickets_department_id_fkey(name), categories!tickets_category_id_fkey(name), requester:profiles!tickets_requester_id_fkey(full_name)'
		)
		.neq('status', 'resolved')
		.order('created_at', { ascending: true });

	let resolvedQuery = locals.supabase
		.from('tickets')
		.select('assignee_id')
		.eq('status', 'resolved')
		.gte('resolved_at', thirtyDaysAgo);

	if (selectedDepartmentId) {
		openQuery = openQuery.eq('department_id', selectedDepartmentId);
		resolvedQuery = resolvedQuery.eq('department_id', selectedDepartmentId);
	} else if (!canViewAll && scopeDeptIds.length > 0) {
		openQuery = openQuery.in('department_id', scopeDeptIds);
		resolvedQuery = resolvedQuery.in('department_id', scopeDeptIds);
	}

	const admin = getSupabaseAdmin();
	const [
		{ data: openRows, error: openErr },
		{ data: resolvedRows },
		{ data: allProfiles },
		{ data: memberships },
		{ data: handlePerms },
		{ data: viewAllPerms }
	] = await Promise.all([
		openQuery,
		resolvedQuery,
		admin
			.from('profiles')
			.select('id, full_name, role_id, roles(name)')
			.eq('status', 'active')
			.order('full_name', { ascending: true }),
		admin.from('user_departments').select('user_id, department_id'),
		admin.from('role_permissions').select('role_id').eq('permission', 'tickets.handle'),
		admin.from('role_permissions').select('role_id').eq('permission', 'tickets.view_all')
	]);

	if (openErr) logError('workload.tickets', openErr);

	const handleRoles = new Set((handlePerms ?? []).map((r) => r.role_id));
	const viewAllRoles = new Set((viewAllPerms ?? []).map((r) => r.role_id));
	const userDeptsMap = new Map<string, string[]>();
	for (const m of memberships ?? []) {
		const list = userDeptsMap.get(m.user_id) ?? [];
		list.push(m.department_id);
		userDeptsMap.set(m.user_id, list);
	}

	const resolvedCounts = new Map<string, number>();
	for (const r of resolvedRows ?? []) {
		if (r.assignee_id) {
			resolvedCounts.set(r.assignee_id, (resolvedCounts.get(r.assignee_id) ?? 0) + 1);
		}
	}

	const workloadMap = new Map<string, StaffWorkload>();
	for (const p of allProfiles ?? []) {
		const pDepts = userDeptsMap.get(p.id) ?? [];
		const pViewAll = viewAllRoles.has(p.role_id);
		const pHandle = handleRoles.has(p.role_id);
		if (!pHandle && !pViewAll) continue;

		const matchesScope =
			pViewAll ||
			(scopeDeptIds.length === 0 && canViewAll) ||
			pDepts.some((dId) => scopeDeptIds.includes(dId));

		if (!matchesScope) continue;

		const roleObj = p.roles as unknown as { name: string } | null;
		workloadMap.set(p.id, {
			id: p.id,
			full_name: p.full_name,
			role_name: roleObj?.name ?? 'Handler',
			departmentIds: pDepts,
			canViewAll: pViewAll,
			openCount: 0,
			resolved30dCount: resolvedCounts.get(p.id) ?? 0,
			assignedCount: 0,
			inProgressCount: 0,
			waitingCount: 0,
			tickets: []
		});
	}

	const unassigned: WorkloadTicket[] = [];
	const inactiveAssigned: WorkloadTicket[] = [];

	for (const row of openRows ?? []) {
		const dept = row.departments as unknown as { name: string } | null;
		const cat = row.categories as unknown as { name: string } | null;
		const req = row.requester as unknown as { full_name: string } | null;
		const item: WorkloadTicket = {
			id: row.id,
			ref: row.ref,
			subject: row.subject,
			department_id: row.department_id,
			department_name: dept?.name ?? 'Unknown',
			requester_name: req?.full_name ?? 'Legacy requester',
			category_name: cat?.name ?? 'Unknown',
			status: row.status as TicketStatus,
			priority: row.priority as TicketPriority,
			created_at: row.created_at,
			updated_at: row.updated_at
		};

		if (!row.assignee_id) {
			unassigned.push(item);
			continue;
		}

		const bucket = workloadMap.get(row.assignee_id);
		if (!bucket) {
			inactiveAssigned.push(item);
			continue;
		}

		bucket.openCount += 1;
		if (item.status === 'assigned') bucket.assignedCount += 1;
		else if (item.status === 'in_progress') bucket.inProgressCount += 1;
		else if (item.status === 'waiting_on_requester') bucket.waitingCount += 1;
		bucket.tickets.push(item);
	}

	const staffWorkloads = Array.from(workloadMap.values()).sort(
		(a, b) => a.openCount - b.openCount || a.full_name.localeCompare(b.full_name)
	);

	return {
		departments: visibleDepartments,
		selectedDepartmentId,
		unassigned,
		inactiveAssigned,
		staffWorkloads
	};
};

export const actions: Actions = {
	assign: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'tickets.assign');
		const formData = await request.formData();

		const ticketId = String(formData.get('ticket_id') ?? '').trim();
		const targetAssigneeId = String(formData.get('assignee_id') ?? '').trim();
		const expectedUpdatedAt = String(formData.get('expected_updated_at') ?? '').trim();

		if (!UUID_RE.test(ticketId) || !UUID_RE.test(targetAssigneeId)) {
			return fail(400, { workloadError: 'Choose a valid handler to assign.' });
		}

		const [{ data: current }, { data: target }] = await Promise.all([
			locals.supabase
				.from('tickets')
				.select(
					'id, ref, subject, status, assignee_id, updated_at, assignee:profiles!tickets_assignee_id_fkey(full_name)'
				)
				.eq('id', ticketId)
				.single(),
			locals.supabase
				.from('profiles')
				.select('id, full_name, status')
				.eq('id', targetAssigneeId)
				.single()
		]);

		if (!current) return fail(404, { workloadError: 'Ticket not found.' });
		if (current.status === 'resolved') {
			return fail(400, { workloadError: 'Reopen the ticket to change its assignee.' });
		}
		if (!target || target.status !== 'active') {
			return fail(400, { workloadError: 'Selected handler is not active.' });
		}
		if (current.assignee_id === target.id) {
			return { assigned: true, assignedRef: current.ref, assignedTo: target.full_name };
		}

		const nextStatus: TicketStatus =
			current.status === 'new' ? 'assigned' : (current.status as TicketStatus);

		const { data: updated, error: updateErr } = await locals.supabase
			.from('tickets')
			.update({
				assignee_id: target.id,
				status: nextStatus
			})
			.eq('id', current.id)
			.eq('updated_at', expectedUpdatedAt)
			.select('id')
			.maybeSingle();

		if (updateErr) {
			logError('workload.assign', updateErr, { ticketRef: current.ref });
			return fail(400, { workloadError: updateErr.message });
		}
		if (!updated) {
			return fail(409, {
				workloadError: `${current.ref} was updated by someone else. Refresh and try again.`
			});
		}

		const prevAssignee = current.assignee as unknown as { full_name: string } | null;
		const auditEntries: AuditEntryInput[] = [];

		const assignmentAudit = buildAssignmentAudit({
			actorName: caller.full_name,
			ticketRef: current.ref,
			fromName: prevAssignee?.full_name ?? null,
			toName: target.full_name
		});
		if (assignmentAudit) {
			auditEntries.push({
				actorId: caller.id,
				actorName: caller.full_name,
				action: assignmentAudit.action,
				entityType: 'ticket',
				entityId: current.id,
				entityLabel: current.ref,
				summary: assignmentAudit.summary,
				metadata: {
					ticket_ref: current.ref,
					from_assignee_id: current.assignee_id,
					from_assignee_name: prevAssignee?.full_name ?? null,
					to_assignee_id: target.id,
					to_assignee_name: target.full_name
				}
			});
		}

		if (nextStatus !== current.status) {
			auditEntries.push({
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'ticket.status_changed',
				entityType: 'ticket',
				entityId: current.id,
				entityLabel: current.ref,
				summary: buildStatusAuditSummary({
					actorName: caller.full_name,
					ticketRef: current.ref,
					fromStatus: current.status as TicketStatus,
					toStatus: nextStatus
				}),
				metadata: {
					ticket_ref: current.ref,
					from_status: current.status,
					to_status: nextStatus
				}
			});
		}

		await recordAuditLogs(locals.supabase, auditEntries);

		if (target.id !== caller.id) {
			await createNotifications([
				{
					userId: target.id,
					ticketId: current.id,
					type: 'ticket.assigned',
					title: `Assigned to ${current.ref}`,
					body: `${caller.full_name} assigned "${current.subject}" to you.`
				}
			]);
		}

		return { assigned: true, assignedRef: current.ref, assignedTo: target.full_name };
	}
};
