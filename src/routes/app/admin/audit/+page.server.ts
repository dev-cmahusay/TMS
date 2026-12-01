import type { AuditAction, AuditEntityType } from '$lib/database.types';
import { requirePermission } from '$lib/server/auth';
import { logError } from '$lib/server/log';
import type { PageServerLoad } from './$types';

export type AuditFilter =
	| 'all'
	| 'tickets'
	| 'assignments'
	| 'departments'
	| 'categories'
	| 'roles'
	| 'users';

const FILTER_ACTIONS: Record<Exclude<AuditFilter, 'all'>, AuditAction[]> = {
	assignments: ['ticket.assigned', 'ticket.reassigned', 'ticket.unassigned'],
	tickets: [
		'ticket.created',
		'ticket.assigned',
		'ticket.reassigned',
		'ticket.unassigned',
		'ticket.status_changed',
		'ticket.priority_changed',
		'ticket.transferred',
		'ticket.reopened'
	],
	departments: ['department.created', 'department.updated', 'department.deleted'],
	categories: ['category.created', 'category.updated', 'category.deleted'],
	roles: ['role.created', 'role.updated', 'role.deleted'],
	users: [
		'staff.created',
		'staff.updated',
		'user.created',
		'user.updated',
		'user.activated',
		'directory.imported',
		'directory.deleted'
	]
};

export interface AuditLogRow {
	id: string;
	actor_name: string;
	action: AuditAction;
	entity_type: AuditEntityType;
	entity_id: string;
	entity_label: string;
	summary: string;
	created_at: string;
}

const VALID_FILTERS = new Set<AuditFilter>([
	'all',
	'tickets',
	'assignments',
	'departments',
	'categories',
	'roles',
	'users'
]);

export const load: PageServerLoad = async ({ locals, url }) => {
	await requirePermission(locals, 'admin.audit');

	const rawFilter = (url.searchParams.get('filter') ?? 'all') as AuditFilter;
	const filter: AuditFilter = VALID_FILTERS.has(rawFilter) ? rawFilter : 'all';

	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);

	let query = locals.supabase
		.from('audit_logs')
		.select('id, actor_name, action, entity_type, entity_id, entity_label, summary, created_at')
		.order('created_at', { ascending: false })
		.limit(200);

	if (filter !== 'all') {
		query = query.in('action', FILTER_ACTIONS[filter]);
	}

	if (q) {
		const escaped = q.replace(/[%_,()]/g, ' ').trim();
		if (escaped) {
			query = query.or(
				`summary.ilike.%${escaped}%,actor_name.ilike.%${escaped}%,entity_label.ilike.%${escaped}%`
			);
		}
	}

	const { data, error: loadErr } = await query;

	if (loadErr) {
		logError('admin.audit.load', loadErr);
		return { logs: [] as AuditLogRow[], filter, q };
	}

	const logs: AuditLogRow[] = (data ?? []).map((row) => ({
		id: row.id,
		actor_name: row.actor_name,
		action: row.action as AuditAction,
		entity_type: row.entity_type as AuditEntityType,
		entity_id: row.entity_id,
		entity_label: row.entity_label,
		summary: row.summary,
		created_at: row.created_at
	}));

	return { logs, filter, q };
};
