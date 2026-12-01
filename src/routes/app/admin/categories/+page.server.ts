import { fail } from '@sveltejs/kit';
import { categoryNameSchema, createCategorySchema } from '$lib/schemas/category';
import { recordAuditLogs } from '$lib/server/audit';
import { requirePermission } from '$lib/server/auth';
import { logError } from '$lib/server/log';
import type { Actions, PageServerLoad } from './$types';

export interface CategoryAdminRow {
	id: number;
	department_id: string;
	department_name: string;
	name: string;
	is_active: boolean;
	sort_order: number;
	ticketCount: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const load: PageServerLoad = async ({ locals, url }) => {
	await requirePermission(locals, 'admin.categories');

	const rawDept = (url.searchParams.get('department') ?? '').trim();
	const selectedDepartmentId = UUID_RE.test(rawDept) ? rawDept : null;

	const [{ data: depts }, { data: cats, error: loadErr }, { data: tickets }] = await Promise.all([
		locals.supabase
			.from('departments')
			.select('id, name, code, is_active')
			.order('sort_order', { ascending: true })
			.order('name', { ascending: true }),
		locals.supabase
			.from('categories')
			.select('id, department_id, name, is_active, sort_order, departments(name)')
			.order('sort_order', { ascending: true })
			.order('name', { ascending: true }),
		locals.supabase.from('tickets').select('category_id')
	]);

	if (loadErr) {
		logError('admin.categories.load', loadErr);
		return {
			departments: depts ?? [],
			categories: [] as CategoryAdminRow[],
			selectedDepartmentId
		};
	}

	const ticketCounts = new Map<number, number>();
	for (const t of tickets ?? []) {
		ticketCounts.set(t.category_id, (ticketCounts.get(t.category_id) ?? 0) + 1);
	}

	const allCategories: CategoryAdminRow[] = (cats ?? []).map((c) => {
		const dept = c.departments as unknown as { name: string } | null;
		return {
			id: c.id,
			department_id: c.department_id,
			department_name: dept?.name ?? 'Unknown',
			name: c.name,
			is_active: c.is_active,
			sort_order: c.sort_order,
			ticketCount: ticketCounts.get(c.id) ?? 0
		};
	});

	const categories = selectedDepartmentId
		? allCategories.filter((c) => c.department_id === selectedDepartmentId)
		: allCategories;

	return {
		departments: depts ?? [],
		categories,
		selectedDepartmentId
	};
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.categories');
		const formData = await request.formData();

		const parsed = createCategorySchema.safeParse({
			department_id: String(formData.get('department_id') ?? ''),
			name: String(formData.get('name') ?? '')
		});

		if (!parsed.success) {
			return fail(400, {
				createError: parsed.error.issues[0]?.message ?? 'Check the department and category name.'
			});
		}

		const { data: existing } = await locals.supabase
			.from('categories')
			.select('sort_order')
			.eq('department_id', parsed.data.department_id)
			.order('sort_order', { ascending: false })
			.limit(1);

		const nextOrder = (existing?.[0]?.sort_order ?? 0) + 10;

		const { data: inserted, error: insertErr } = await locals.supabase
			.from('categories')
			.insert({
				department_id: parsed.data.department_id,
				name: parsed.data.name,
				sort_order: nextOrder,
				is_active: true
			})
			.select('id, name, department_id')
			.single();

		if (insertErr) {
			if (insertErr.code === '23505') {
				return fail(400, {
					createError: 'A category with this name already exists in that department.'
				});
			}
			logError('admin.categories.create', insertErr);
			return fail(500, { createError: 'Could not add category. Please try again.' });
		}

		if (inserted) {
			await recordAuditLogs(locals.supabase, [
				{
					actorId: caller.id,
					actorName: caller.full_name,
					action: 'category.created',
					entityType: 'category',
					entityId: String(inserted.id),
					entityLabel: inserted.name,
					summary: `${caller.full_name} created category "${inserted.name}"`,
					metadata: {
						category_id: inserted.id,
						department_id: inserted.department_id,
						name: inserted.name
					}
				}
			]);
		}

		return { created: true };
	},

	rename: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.categories');
		const formData = await request.formData();
		const id = Number.parseInt(String(formData.get('id') ?? ''), 10);
		const parsed = categoryNameSchema.safeParse({ name: String(formData.get('name') ?? '') });

		if (!Number.isFinite(id)) {
			return fail(400, { actionError: 'Invalid category.' });
		}
		if (!parsed.success) {
			return fail(400, {
				actionError: parsed.error.issues[0]?.message ?? 'Enter a category name (2–50 characters).'
			});
		}

		const { error: updateErr } = await locals.supabase
			.from('categories')
			.update({ name: parsed.data.name })
			.eq('id', id);

		if (updateErr) {
			if (updateErr.code === '23505') {
				return fail(400, {
					actionError: 'A category with this name already exists in that department.'
				});
			}
			logError('admin.categories.rename', updateErr);
			return fail(500, { actionError: 'Could not rename category. Please try again.' });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'category.updated',
				entityType: 'category',
				entityId: String(id),
				entityLabel: parsed.data.name,
				summary: `${caller.full_name} renamed category to "${parsed.data.name}"`,
				metadata: { category_id: id, name: parsed.data.name }
			}
		]);

		return { renamed: true };
	},

	move: async ({ request, locals }) => {
		await requirePermission(locals, 'admin.categories');
		const formData = await request.formData();
		const id = Number.parseInt(String(formData.get('id') ?? ''), 10);
		const direction = String(formData.get('direction') ?? '');

		if (!Number.isFinite(id) || (direction !== 'up' && direction !== 'down')) {
			return fail(400, { actionError: 'Invalid move request.' });
		}

		const { data: target } = await locals.supabase
			.from('categories')
			.select('id, department_id')
			.eq('id', id)
			.single();

		if (!target) return fail(404, { actionError: 'Category not found.' });

		const { data: list } = await locals.supabase
			.from('categories')
			.select('id, sort_order')
			.eq('department_id', target.department_id)
			.order('sort_order', { ascending: true })
			.order('name', { ascending: true });

		if (!list || list.length < 2) return { moved: false };

		const idx = list.findIndex((c) => c.id === id);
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
			locals.supabase.from('categories').update({ sort_order: currentOrder }).eq('id', current.id),
			locals.supabase.from('categories').update({ sort_order: neighborOrder }).eq('id', neighbor.id)
		]);

		return { moved: true };
	},

	toggle: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.categories');
		const formData = await request.formData();
		const id = Number.parseInt(String(formData.get('id') ?? ''), 10);
		const nextActive = String(formData.get('next_active') ?? '') === 'true';

		if (!Number.isFinite(id)) {
			return fail(400, { actionError: 'Invalid category.' });
		}

		const { data: toggled, error: updateErr } = await locals.supabase
			.from('categories')
			.update({ is_active: nextActive })
			.eq('id', id)
			.select('id, name')
			.single();

		if (updateErr || !toggled) {
			logError('admin.categories.toggle', updateErr ?? 'Missing category');
			return fail(500, { actionError: 'Could not update category. Please try again.' });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'category.updated',
				entityType: 'category',
				entityId: String(toggled.id),
				entityLabel: toggled.name,
				summary: `${caller.full_name} ${nextActive ? 'activated' : 'archived'} category "${toggled.name}"`,
				metadata: { category_id: toggled.id, is_active: nextActive }
			}
		]);

		return { toggled: true };
	},

	remove: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.categories');
		const formData = await request.formData();
		const id = Number.parseInt(String(formData.get('id') ?? ''), 10);

		if (!Number.isFinite(id)) {
			return fail(400, { actionError: 'Invalid category.' });
		}

		const { data: cat } = await locals.supabase
			.from('categories')
			.select('id, name')
			.eq('id', id)
			.single();

		if (!cat) return fail(404, { actionError: 'Category not found.' });

		const { error: deleteErr } = await locals.supabase.from('categories').delete().eq('id', id);

		if (deleteErr) {
			if (deleteErr.code === '23503') {
				return fail(400, {
					actionError: `"${cat.name}" is used by existing tickets. Archive it instead to hide it from new tickets.`
				});
			}
			logError('admin.categories.delete', deleteErr);
			return fail(500, { actionError: 'Could not remove category.' });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'category.deleted',
				entityType: 'category',
				entityId: String(cat.id),
				entityLabel: cat.name,
				summary: `${caller.full_name} permanently removed category "${cat.name}"`,
				metadata: { category_id: cat.id, name: cat.name }
			}
		]);

		return { removed: true };
	}
};
