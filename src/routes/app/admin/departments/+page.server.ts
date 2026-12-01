import { fail } from '@sveltejs/kit';
import { departmentSchema } from '$lib/schemas/department';
import { recordAuditLogs } from '$lib/server/audit';
import { requirePermission } from '$lib/server/auth';
import { logError } from '$lib/server/log';
import type { Actions, PageServerLoad } from './$types';

export interface DepartmentAdminRow {
	id: string;
	name: string;
	code: string | null;
	description: string | null;
	is_active: boolean;
	sort_order: number;
	categoryCount: number;
	memberCount: number;
	ticketCount: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const load: PageServerLoad = async ({ locals }) => {
	await requirePermission(locals, 'admin.departments');

	const [{ data: depts, error: deptErr }, { data: cats }, { data: members }, { data: tickets }] =
		await Promise.all([
			locals.supabase
				.from('departments')
				.select('id, name, code, description, is_active, sort_order')
				.order('sort_order', { ascending: true })
				.order('name', { ascending: true }),
			locals.supabase.from('categories').select('department_id'),
			locals.supabase.from('user_departments').select('department_id'),
			locals.supabase.from('tickets').select('department_id')
		]);

	if (deptErr) {
		logError('admin.departments.load', deptErr);
		return { departments: [] as DepartmentAdminRow[] };
	}

	const catCounts = new Map<string, number>();
	for (const c of cats ?? []) {
		catCounts.set(c.department_id, (catCounts.get(c.department_id) ?? 0) + 1);
	}

	const memberCounts = new Map<string, number>();
	for (const m of members ?? []) {
		memberCounts.set(m.department_id, (memberCounts.get(m.department_id) ?? 0) + 1);
	}

	const ticketCounts = new Map<string, number>();
	for (const t of tickets ?? []) {
		ticketCounts.set(t.department_id, (ticketCounts.get(t.department_id) ?? 0) + 1);
	}

	const departments: DepartmentAdminRow[] = (depts ?? []).map((d) => ({
		id: d.id,
		name: d.name,
		code: d.code,
		description: d.description,
		is_active: d.is_active,
		sort_order: d.sort_order,
		categoryCount: catCounts.get(d.id) ?? 0,
		memberCount: memberCounts.get(d.id) ?? 0,
		ticketCount: ticketCounts.get(d.id) ?? 0
	}));

	return { departments };
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.departments');
		const formData = await request.formData();

		const parsed = departmentSchema.safeParse({
			name: String(formData.get('name') ?? ''),
			code: String(formData.get('code') ?? ''),
			description: String(formData.get('description') ?? '')
		});

		if (!parsed.success) {
			return fail(400, {
				createError: parsed.error.issues[0]?.message ?? 'Check department details.'
			});
		}

		const { data: existing } = await locals.supabase
			.from('departments')
			.select('sort_order')
			.order('sort_order', { ascending: false })
			.limit(1);

		const nextOrder = (existing?.[0]?.sort_order ?? 0) + 10;

		const { data: inserted, error: insertErr } = await locals.supabase
			.from('departments')
			.insert({
				name: parsed.data.name,
				code: parsed.data.code,
				description: parsed.data.description,
				sort_order: nextOrder,
				is_active: true
			})
			.select('id, name, code')
			.single();

		if (insertErr) {
			if (insertErr.code === '23505') {
				return fail(400, { createError: 'A department with this name or code already exists.' });
			}
			logError('admin.departments.create', insertErr);
			return fail(500, { createError: 'Could not add department. Please try again.' });
		}

		if (inserted) {
			await recordAuditLogs(locals.supabase, [
				{
					actorId: caller.id,
					actorName: caller.full_name,
					action: 'department.created',
					entityType: 'department',
					entityId: inserted.id,
					entityLabel: inserted.name,
					summary: `${caller.full_name} created department "${inserted.name}"${inserted.code ? ` (${inserted.code})` : ''}`,
					metadata: { department_id: inserted.id, name: inserted.name, code: inserted.code }
				}
			]);
		}

		return { created: true };
	},

	update: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.departments');
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');

		if (!UUID_RE.test(id)) {
			return fail(400, { actionError: 'Invalid department.' });
		}

		const parsed = departmentSchema.safeParse({
			name: String(formData.get('name') ?? ''),
			code: String(formData.get('code') ?? ''),
			description: String(formData.get('description') ?? '')
		});

		if (!parsed.success) {
			return fail(400, {
				actionError: parsed.error.issues[0]?.message ?? 'Check department details.'
			});
		}

		const { error: updateErr } = await locals.supabase
			.from('departments')
			.update({
				name: parsed.data.name,
				code: parsed.data.code,
				description: parsed.data.description
			})
			.eq('id', id);

		if (updateErr) {
			if (updateErr.code === '23505') {
				return fail(400, { actionError: 'A department with this name or code already exists.' });
			}
			logError('admin.departments.update', updateErr);
			return fail(500, { actionError: 'Could not update department. Please try again.' });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'department.updated',
				entityType: 'department',
				entityId: id,
				entityLabel: parsed.data.name,
				summary: `${caller.full_name} updated department "${parsed.data.name}"`,
				metadata: { department_id: id, name: parsed.data.name, code: parsed.data.code }
			}
		]);

		return { saved: true };
	},

	move: async ({ request, locals }) => {
		await requirePermission(locals, 'admin.departments');
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');
		const direction = String(formData.get('direction') ?? '');

		if (!UUID_RE.test(id) || (direction !== 'up' && direction !== 'down')) {
			return fail(400, { actionError: 'Invalid move request.' });
		}

		const { data: list } = await locals.supabase
			.from('departments')
			.select('id, sort_order')
			.order('sort_order', { ascending: true })
			.order('name', { ascending: true });

		if (!list || list.length < 2) return { moved: false };

		const idx = list.findIndex((d) => d.id === id);
		const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
		if (idx < 0 || swapIdx < 0 || swapIdx >= list.length) {
			return { moved: false };
		}

		const current = list[idx]!;
		const neighbor = list[swapIdx]!;

		let currentOrder = neighbor.sort_order;
		let neighborOrder = current.sort_order;
		if (currentOrder === neighborOrder) {
			currentOrder = direction === 'up' ? neighbor.sort_order - 1 : neighbor.sort_order + 1;
		}

		await Promise.all([
			locals.supabase.from('departments').update({ sort_order: currentOrder }).eq('id', current.id),
			locals.supabase.from('departments').update({ sort_order: neighborOrder }).eq('id', neighbor.id)
		]);

		return { moved: true };
	},

	toggle: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.departments');
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');
		const nextActive = String(formData.get('next_active') ?? '') === 'true';

		if (!UUID_RE.test(id)) {
			return fail(400, { actionError: 'Invalid department.' });
		}

		const { data: toggled, error: updateErr } = await locals.supabase
			.from('departments')
			.update({ is_active: nextActive })
			.eq('id', id)
			.select('id, name')
			.single();

		if (updateErr || !toggled) {
			logError('admin.departments.toggle', updateErr ?? 'Missing department');
			return fail(500, { actionError: 'Could not update department status.' });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'department.updated',
				entityType: 'department',
				entityId: toggled.id,
				entityLabel: toggled.name,
				summary: `${caller.full_name} ${nextActive ? 'activated' : 'archived'} department "${toggled.name}"`,
				metadata: { department_id: toggled.id, is_active: nextActive }
			}
		]);

		return { toggled: true };
	},

	remove: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.departments');
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');

		if (!UUID_RE.test(id)) {
			return fail(400, { actionError: 'Invalid department.' });
		}

		const { data: dept } = await locals.supabase
			.from('departments')
			.select('id, name')
			.eq('id', id)
			.single();

		if (!dept) {
			return fail(404, { actionError: 'Department not found.' });
		}

		const { error: deleteErr } = await locals.supabase.from('departments').delete().eq('id', id);

		if (deleteErr) {
			if (deleteErr.code === '23503') {
				return fail(400, {
					actionError: `"${dept.name}" still has linked categories, members, or tickets. Remove those first, or archive the department instead.`
				});
			}
			logError('admin.departments.delete', deleteErr);
			return fail(500, { actionError: 'Could not remove department.' });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'department.deleted',
				entityType: 'department',
				entityId: dept.id,
				entityLabel: dept.name,
				summary: `${caller.full_name} permanently removed department "${dept.name}"`,
				metadata: { department_id: dept.id, name: dept.name }
			}
		]);

		return { removed: true };
	}
};
