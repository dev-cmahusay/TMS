import { fail } from '@sveltejs/kit';
import type { Permission } from '$lib/permissions';
import { roleSchema } from '$lib/schemas/role';
import { recordAuditLogs } from '$lib/server/audit';
import { requirePermission } from '$lib/server/auth';
import { logError } from '$lib/server/log';
import type { Actions, PageServerLoad } from './$types';

export interface RoleAdminRow {
	id: string;
	name: string;
	description: string | null;
	is_default: boolean;
	is_active: boolean;
	sort_order: number;
	permissions: Permission[];
	userCount: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const load: PageServerLoad = async ({ locals }) => {
	await requirePermission(locals, 'admin.roles');

	const [{ data: roles, error: roleErr }, { data: perms }, { data: profiles }] = await Promise.all([
		locals.supabase
			.from('roles')
			.select('id, name, description, is_default, is_active, sort_order')
			.order('sort_order', { ascending: true })
			.order('name', { ascending: true }),
		locals.supabase.from('role_permissions').select('role_id, permission'),
		locals.supabase.from('profiles').select('role_id')
	]);

	if (roleErr) {
		logError('admin.roles.load', roleErr);
		return { roles: [] as RoleAdminRow[] };
	}

	const permMap = new Map<string, Permission[]>();
	for (const p of perms ?? []) {
		const list = permMap.get(p.role_id) ?? [];
		list.push(p.permission as Permission);
		permMap.set(p.role_id, list);
	}

	const userCounts = new Map<string, number>();
	for (const prof of profiles ?? []) {
		userCounts.set(prof.role_id, (userCounts.get(prof.role_id) ?? 0) + 1);
	}

	const list: RoleAdminRow[] = (roles ?? []).map((r) => ({
		id: r.id,
		name: r.name,
		description: r.description,
		is_default: r.is_default,
		is_active: r.is_active,
		sort_order: r.sort_order,
		permissions: permMap.get(r.id) ?? [],
		userCount: userCounts.get(r.id) ?? 0
	}));

	return { roles: list };
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.roles');
		const formData = await request.formData();

		const parsed = roleSchema.safeParse({
			name: String(formData.get('name') ?? ''),
			description: String(formData.get('description') ?? ''),
			permissions: formData.getAll('permissions').map((v) => String(v))
		});

		if (!parsed.success) {
			return fail(400, {
				createError: parsed.error.issues[0]?.message ?? 'Please check the role details.'
			});
		}

		const { data: existing } = await locals.supabase
			.from('roles')
			.select('sort_order')
			.order('sort_order', { ascending: false })
			.limit(1);

		const nextOrder = (existing?.[0]?.sort_order ?? 0) + 10;

		const { data: inserted, error: insertErr } = await locals.supabase
			.from('roles')
			.insert({
				name: parsed.data.name,
				description: parsed.data.description,
				sort_order: nextOrder,
				is_default: false,
				is_active: true
			})
			.select('id, name')
			.single();

		if (insertErr || !inserted) {
			if (insertErr?.code === '23505') {
				return fail(400, { createError: 'A role with this name already exists.' });
			}
			logError('admin.roles.create', insertErr ?? 'Missing inserted role');
			return fail(500, { createError: 'Could not create role. Please try again.' });
		}

		if (parsed.data.permissions.length > 0) {
			const { error: permErr } = await locals.supabase.from('role_permissions').insert(
				parsed.data.permissions.map((permission) => ({
					role_id: inserted.id,
					permission
				}))
			);
			if (permErr) {
				logError('admin.roles.create-perms', permErr);
			}
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'role.created',
				entityType: 'role',
				entityId: inserted.id,
				entityLabel: inserted.name,
				summary: `${caller.full_name} created role "${inserted.name}" (${parsed.data.permissions.length} permissions)`,
				metadata: { role_id: inserted.id, permissions: parsed.data.permissions }
			}
		]);

		return { created: true };
	},

	update: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.roles');
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');

		if (!UUID_RE.test(id)) {
			return fail(400, { actionError: 'Invalid role.' });
		}

		const parsed = roleSchema.safeParse({
			name: String(formData.get('name') ?? ''),
			description: String(formData.get('description') ?? ''),
			permissions: formData.getAll('permissions').map((v) => String(v))
		});

		if (!parsed.success) {
			return fail(400, {
				actionError: parsed.error.issues[0]?.message ?? 'Please check the role details.'
			});
		}

		// Prevent removing admin.roles from the caller's own active role
		if (id === caller.role_id && !parsed.data.permissions.includes('admin.roles')) {
			return fail(400, {
				actionError: 'You cannot remove "Manage roles & permissions" from your own role.'
			});
		}

		const { error: updateErr } = await locals.supabase
			.from('roles')
			.update({
				name: parsed.data.name,
				description: parsed.data.description
			})
			.eq('id', id);

		if (updateErr) {
			if (updateErr.code === '23505') {
				return fail(400, { actionError: 'A role with this name already exists.' });
			}
			logError('admin.roles.update', updateErr);
			return fail(500, { actionError: 'Could not update role.' });
		}

		// Diff permissions so we only add/remove what actually changed
		const { data: currentPermRows } = await locals.supabase
			.from('role_permissions')
			.select('permission')
			.eq('role_id', id);

		const currentPerms = new Set((currentPermRows ?? []).map((r) => r.permission as Permission));
		const nextPerms = new Set(parsed.data.permissions);

		const toAdd = [...nextPerms].filter((p) => !currentPerms.has(p));
		const toRemove = [...currentPerms].filter((p) => !nextPerms.has(p));

		if (toAdd.length > 0) {
			const { error: addErr } = await locals.supabase.from('role_permissions').insert(
				toAdd.map((permission) => ({ role_id: id, permission }))
			);
			if (addErr) {
				logError('admin.roles.add-perms', addErr);
				return fail(500, { actionError: 'Could not add permissions to role.' });
			}
		}

		if (toRemove.length > 0) {
			const { error: removeErr } = await locals.supabase
				.from('role_permissions')
				.delete()
				.eq('role_id', id)
				.in('permission', toRemove);

			if (removeErr) {
				if (removeErr.message.includes('At least one active user')) {
					return fail(400, { actionError: removeErr.message });
				}
				logError('admin.roles.remove-perms', removeErr);
				return fail(500, { actionError: 'Could not remove permissions from role.' });
			}
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'role.updated',
				entityType: 'role',
				entityId: id,
				entityLabel: parsed.data.name,
				summary: `${caller.full_name} updated role "${parsed.data.name}" (${parsed.data.permissions.length} permissions)`,
				metadata: { role_id: id, permissions: parsed.data.permissions }
			}
		]);

		return { saved: true };
	},

	setDefault: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.roles');
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');

		if (!UUID_RE.test(id)) {
			return fail(400, { actionError: 'Invalid role.' });
		}

		const { data: target } = await locals.supabase
			.from('roles')
			.select('id, name, is_active')
			.eq('id', id)
			.single();

		if (!target || !target.is_active) {
			return fail(400, { actionError: 'Only an active role can be the default role.' });
		}

		// Clear previous default, then set new default
		await locals.supabase.from('roles').update({ is_default: false }).eq('is_default', true);
		const { error: setErr } = await locals.supabase
			.from('roles')
			.update({ is_default: true })
			.eq('id', id);

		if (setErr) {
			logError('admin.roles.set-default', setErr);
			return fail(500, { actionError: 'Could not update default role.' });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'role.updated',
				entityType: 'role',
				entityId: target.id,
				entityLabel: target.name,
				summary: `${caller.full_name} set "${target.name}" as the default role for new accounts`,
				metadata: { role_id: target.id, is_default: true }
			}
		]);

		return { saved: true };
	},

	toggle: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.roles');
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');
		const nextActive = String(formData.get('next_active') ?? '') === 'true';

		if (!UUID_RE.test(id)) return fail(400, { actionError: 'Invalid role.' });
		if (id === caller.role_id && !nextActive) {
			return fail(400, { actionError: 'You cannot archive your own active role.' });
		}

		const { data: target } = await locals.supabase
			.from('roles')
			.select('id, name, is_default')
			.eq('id', id)
			.single();

		if (!target) return fail(404, { actionError: 'Role not found.' });
		if (target.is_default && !nextActive) {
			return fail(400, {
				actionError: 'Choose another default role before archiving this one.'
			});
		}

		const { error: updateErr } = await locals.supabase
			.from('roles')
			.update({ is_active: nextActive })
			.eq('id', id);

		if (updateErr) {
			logError('admin.roles.toggle', updateErr);
			return fail(500, { actionError: 'Could not update role status.' });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'role.updated',
				entityType: 'role',
				entityId: target.id,
				entityLabel: target.name,
				summary: `${caller.full_name} ${nextActive ? 'activated' : 'archived'} role "${target.name}"`,
				metadata: { role_id: target.id, is_active: nextActive }
			}
		]);

		return { toggled: true };
	},

	remove: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.roles');
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');

		if (!UUID_RE.test(id)) return fail(400, { actionError: 'Invalid role.' });
		if (id === caller.role_id) {
			return fail(400, { actionError: 'You cannot remove your own role.' });
		}

		const { data: target } = await locals.supabase
			.from('roles')
			.select('id, name, is_default')
			.eq('id', id)
			.single();

		if (!target) return fail(404, { actionError: 'Role not found.' });
		if (target.is_default) {
			return fail(400, { actionError: 'Choose another default role before removing this one.' });
		}

		const { error: deleteErr } = await locals.supabase.from('roles').delete().eq('id', id);

		if (deleteErr) {
			if (deleteErr.code === '23503') {
				return fail(400, {
					actionError: `"${target.name}" is still assigned to users. Reassign those users first, or archive the role.`
				});
			}
			logError('admin.roles.delete', deleteErr);
			return fail(500, { actionError: 'Could not remove role.' });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'role.deleted',
				entityType: 'role',
				entityId: target.id,
				entityLabel: target.name,
				summary: `${caller.full_name} permanently removed role "${target.name}"`,
				metadata: { role_id: target.id, name: target.name }
			}
		]);

		return { removed: true };
	}
};
