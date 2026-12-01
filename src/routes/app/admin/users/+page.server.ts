import { fail } from '@sveltejs/kit';
import type { AccountStatus } from '$lib/database.types';
import {
	createUserSchema,
	directoryEntrySchema,
	profileUpdateSchema
} from '$lib/schemas/profile';
import { recordAuditLogs } from '$lib/server/audit';
import {
	generateClaimCode,
	hashClaimCode,
	requirePermission,
	synthesizeInternalEmail
} from '$lib/server/auth';
import { logError } from '$lib/server/log';
import { getSupabaseAdmin } from '$lib/server/supabase-admin';
import type { Actions, PageServerLoad } from './$types';

export interface UserAdminRow {
	id: string;
	full_name: string;
	external_id: string | null;
	contact_number: string | null;
	email: string | null;
	role_id: string;
	role_name: string;
	status: AccountStatus;
	must_change_password: boolean;
	departmentIds: string[];
}

export interface DirectoryAdminRow {
	id: string;
	external_id: string;
	full_name: string;
	default_role_name: string | null;
	default_department_name: string | null;
	claimed_by: string | null;
	claimed_at: string | null;
	created_at: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const load: PageServerLoad = async ({ locals, parent }) => {
	await requirePermission(locals, 'admin.users');
	const { profile: currentUser } = await parent();

	const [
		{ data: profiles, error: profErr },
		{ data: roles },
		{ data: departments },
		{ data: memberships },
		{ data: directoryRows }
	] = await Promise.all([
		locals.supabase
			.from('profiles')
			.select('id, full_name, external_id, contact_number, role_id, status, must_change_password, roles(name)')
			.order('full_name', { ascending: true }),
		locals.supabase
			.from('roles')
			.select('id, name, is_default, is_active')
			.order('sort_order', { ascending: true })
			.order('name', { ascending: true }),
		locals.supabase
			.from('departments')
			.select('id, name, code, is_active')
			.order('sort_order', { ascending: true })
			.order('name', { ascending: true }),
		locals.supabase.from('user_departments').select('user_id, department_id'),
		locals.supabase
			.from('account_directory')
			.select(
				'id, external_id, full_name, claimed_by, claimed_at, created_at, roles(name), departments(name)'
			)
			.order('claimed_at', { ascending: true, nullsFirst: true })
			.order('created_at', { ascending: false })
			.limit(200)
	]);

	if (profErr) {
		logError('admin.users.load', profErr);
	}

	const emailMap = new Map<string, string>();
	try {
		const admin = getSupabaseAdmin();
		const { data: usersData } = await admin.auth.admin.listUsers({ perPage: 500 });
		for (const u of usersData?.users ?? []) {
			if (u.id && u.email && !u.email.endsWith('@users.tms.local')) {
				emailMap.set(u.id, u.email);
			}
		}
	} catch {
		// Degrade gracefully when service role is unavailable
	}

	const deptMap = new Map<string, string[]>();
	for (const m of memberships ?? []) {
		const list = deptMap.get(m.user_id) ?? [];
		list.push(m.department_id);
		deptMap.set(m.user_id, list);
	}

	const users: UserAdminRow[] = (profiles ?? []).map((p) => {
		const roleObj = p.roles as unknown as { name: string } | null;
		return {
			id: p.id,
			full_name: p.full_name,
			external_id: p.external_id,
			contact_number: p.contact_number,
			email: emailMap.get(p.id) ?? null,
			role_id: p.role_id,
			role_name: roleObj?.name ?? 'Unknown',
			status: p.status as AccountStatus,
			must_change_password: p.must_change_password,
			departmentIds: deptMap.get(p.id) ?? []
		};
	});

	const directory: DirectoryAdminRow[] = (directoryRows ?? []).map((d) => {
		const roleObj = d.roles as unknown as { name: string } | null;
		const deptObj = d.departments as unknown as { name: string } | null;
		return {
			id: d.id,
			external_id: d.external_id,
			full_name: d.full_name,
			default_role_name: roleObj?.name ?? null,
			default_department_name: deptObj?.name ?? null,
			claimed_by: d.claimed_by,
			claimed_at: d.claimed_at,
			created_at: d.created_at
		};
	});

	return {
		users,
		directory,
		roles: roles ?? [],
		departments: departments ?? [],
		currentUserId: currentUser.id
	};
};

export const actions: Actions = {
	createUser: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.users');
		const formData = await request.formData();

		const departmentIds = formData
			.getAll('department_ids')
			.map((v) => String(v))
			.filter((v) => UUID_RE.test(v));

		const parsed = createUserSchema.safeParse({
			full_name: String(formData.get('full_name') ?? ''),
			email: String(formData.get('email') ?? ''),
			external_id: String(formData.get('external_id') ?? ''),
			contact_number: String(formData.get('contact_number') ?? ''),
			password: String(formData.get('password') ?? ''),
			role_id: String(formData.get('role_id') ?? ''),
			must_change_password: formData.get('must_change_password') === 'on'
		});

		if (!parsed.success) {
			return fail(400, {
				createError: parsed.error.issues[0]?.message ?? 'Please check the user details.'
			});
		}

		try {
			const admin = getSupabaseAdmin();
			const authEmail =
				parsed.data.email ?? synthesizeInternalEmail(parsed.data.external_id!);

			const { data: created, error: createErr } = await admin.auth.admin.createUser({
				email: authEmail,
				password: parsed.data.password,
				email_confirm: true,
				user_metadata: {
					full_name: parsed.data.full_name,
					external_id: parsed.data.external_id,
					role_id: parsed.data.role_id
				}
			});

			if (createErr || !created.user) {
				const msg = createErr?.message?.toLowerCase() ?? '';
				if (msg.includes('already') || msg.includes('registered') || createErr?.status === 422) {
					return fail(409, { createError: 'An account with this email or ID already exists.' });
				}
				logError('admin.users.create', createErr ?? new Error('Missing user'));
				return fail(500, { createError: 'Could not create user account.' });
			}

			const { error: profErr } = await admin.from('profiles').upsert(
				{
					id: created.user.id,
					full_name: parsed.data.full_name,
					external_id: parsed.data.external_id,
					contact_number: parsed.data.contact_number,
					role_id: parsed.data.role_id,
					status: 'active',
					must_change_password: parsed.data.must_change_password
				},
				{ onConflict: 'id' }
			);

			if (profErr) {
				if (profErr.code === '23505') {
					await admin.auth.admin.deleteUser(created.user.id);
					return fail(409, { createError: 'Another account already uses this ID number.' });
				}
				logError('admin.users.create-profile', profErr);
				return fail(500, { createError: 'Account created, but saving profile failed.' });
			}

			if (departmentIds.length > 0) {
				await admin.from('user_departments').insert(
					departmentIds.map((department_id) => ({
						user_id: created.user.id,
						department_id
					}))
				);
			}

			await recordAuditLogs(locals.supabase, [
				{
					actorId: caller.id,
					actorName: caller.full_name,
					action: 'user.created',
					entityType: 'profile',
					entityId: created.user.id,
					entityLabel: parsed.data.full_name,
					summary: `${caller.full_name} created account for ${parsed.data.full_name}${parsed.data.external_id ? ` (${parsed.data.external_id})` : ''}`,
					metadata: {
						target_id: created.user.id,
						role_id: parsed.data.role_id,
						departments: departmentIds
					}
				}
			]);

			return { userCreated: true, createdName: parsed.data.full_name };
		} catch (err) {
			logError('admin.users.create', err);
			return fail(500, { createError: 'Could not create user account.' });
		}
	},

	updateUser: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.users');
		const formData = await request.formData();

		const targetId = String(formData.get('id') ?? '');
		if (!UUID_RE.test(targetId)) {
			return fail(400, { userError: 'Invalid user.' });
		}

		const isSelf = targetId === caller.id;
		const parsed = profileUpdateSchema.safeParse({
			full_name: String(formData.get('full_name') ?? ''),
			external_id: String(formData.get('external_id') ?? ''),
			contact_number: String(formData.get('contact_number') ?? ''),
			role_id: isSelf ? caller.role_id : String(formData.get('role_id') ?? ''),
			status: isSelf ? caller.status : String(formData.get('status') ?? 'active')
		});

		if (!parsed.success) {
			return fail(400, {
				userError: parsed.error.issues[0]?.message ?? 'Please check the user fields.'
			});
		}

		const { error: updateErr } = await locals.supabase
			.from('profiles')
			.update({
				full_name: parsed.data.full_name,
				external_id: parsed.data.external_id,
				contact_number: parsed.data.contact_number,
				role_id: parsed.data.role_id,
				status: parsed.data.status
			})
			.eq('id', targetId);

		if (updateErr) {
			if (updateErr.code === '23505') {
				return fail(400, { userError: 'Another account already uses this ID number.' });
			}
			if (
				updateErr.message.includes('cannot change your own role') ||
				updateErr.message.includes('Keep at least one active user')
			) {
				return fail(400, { userError: updateErr.message });
			}
			logError('admin.users.update', updateErr);
			return fail(500, { userError: 'Could not update user.' });
		}

		// Sync department memberships
		const nextDeptIds = new Set(
			formData
				.getAll('department_ids')
				.map((v) => String(v))
				.filter((v) => UUID_RE.test(v))
		);

		const { data: currentMemberships } = await locals.supabase
			.from('user_departments')
			.select('department_id')
			.eq('user_id', targetId);

		const currentDeptIds = new Set((currentMemberships ?? []).map((m) => m.department_id));
		const toAdd = [...nextDeptIds].filter((id) => !currentDeptIds.has(id));
		const toRemove = [...currentDeptIds].filter((id) => !nextDeptIds.has(id));

		if (toAdd.length > 0) {
			await locals.supabase
				.from('user_departments')
				.insert(toAdd.map((department_id) => ({ user_id: targetId, department_id })));
		}
		if (toRemove.length > 0) {
			await locals.supabase
				.from('user_departments')
				.delete()
				.eq('user_id', targetId)
				.in('department_id', toRemove);
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'user.updated',
				entityType: 'profile',
				entityId: targetId,
				entityLabel: parsed.data.full_name,
				summary: `${caller.full_name} updated ${parsed.data.full_name} (status: ${parsed.data.status}, departments: ${nextDeptIds.size})`,
				metadata: {
					target_id: targetId,
					role_id: parsed.data.role_id,
					status: parsed.data.status,
					departments: [...nextDeptIds]
				}
			}
		]);

		return { userSaved: true };
	},

	resetPassword: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.users');
		const formData = await request.formData();
		const targetId = String(formData.get('id') ?? '');
		const tempPassword = String(formData.get('temp_password') ?? '');

		if (!UUID_RE.test(targetId) || tempPassword.length < 8 || tempPassword.length > 128) {
			return fail(400, {
				userError: 'Enter a temporary password (8–128 characters).'
			});
		}

		try {
			const admin = getSupabaseAdmin();
			const { error: resetErr } = await admin.auth.admin.updateUserById(targetId, {
				password: tempPassword
			});

			if (resetErr) {
				logError('admin.users.reset-pw', resetErr);
				return fail(500, { userError: 'Could not reset password.' });
			}

			await admin
				.from('profiles')
				.update({ must_change_password: true })
				.eq('id', targetId);

			const { data: targetProf } = await locals.supabase
				.from('profiles')
				.select('full_name')
				.eq('id', targetId)
				.single();

			await recordAuditLogs(locals.supabase, [
				{
					actorId: caller.id,
					actorName: caller.full_name,
					action: 'user.updated',
					entityType: 'profile',
					entityId: targetId,
					entityLabel: targetProf?.full_name ?? targetId,
					summary: `${caller.full_name} reset password for ${targetProf?.full_name ?? 'user'} (must change on next login)`,
					metadata: { target_id: targetId, password_reset: true }
				}
			]);

			return { passwordReset: true };
		} catch (err) {
			logError('admin.users.reset-pw', err);
			return fail(500, { userError: 'Could not reset password.' });
		}
	},

	addDirectoryEntry: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.users');
		const formData = await request.formData();

		const parsed = directoryEntrySchema.safeParse({
			external_id: String(formData.get('external_id') ?? ''),
			full_name: String(formData.get('full_name') ?? ''),
			default_role_id: String(formData.get('default_role_id') ?? ''),
			default_department_id: String(formData.get('default_department_id') ?? '')
		});

		if (!parsed.success) {
			return fail(400, {
				dirError: parsed.error.issues[0]?.message ?? 'Please check the ID and name.'
			});
		}

		const claimCode = generateClaimCode();
		const claimCodeHash = await hashClaimCode(claimCode);

		const { data: inserted, error: insertErr } = await locals.supabase
			.from('account_directory')
			.insert({
				external_id: parsed.data.external_id,
				full_name: parsed.data.full_name,
				claim_code_hash: claimCodeHash,
				default_role_id: parsed.data.default_role_id,
				default_department_id: parsed.data.default_department_id
			})
			.select('id, external_id, full_name')
			.single();

		if (insertErr || !inserted) {
			if (insertErr?.code === '23505') {
				return fail(409, { dirError: 'This ID number is already in the activation directory.' });
			}
			logError('admin.directory.add', insertErr ?? 'Missing entry');
			return fail(500, { dirError: 'Could not add directory entry.' });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'directory.imported',
				entityType: 'directory',
				entityId: inserted.id,
				entityLabel: inserted.external_id,
				summary: `${caller.full_name} added ${inserted.full_name} (${inserted.external_id}) to the activation directory`,
				metadata: { external_id: inserted.external_id }
			}
		]);

		return {
			generatedCodes: [
				{
					external_id: inserted.external_id,
					full_name: inserted.full_name,
					claim_code: claimCode
				}
			]
		};
	},

	importDirectoryCsv: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.users');
		const formData = await request.formData();

		const rawCsv = String(formData.get('csv_rows') ?? '').trim();
		const defaultRoleId = String(formData.get('default_role_id') ?? '').trim();
		const defaultDeptId = String(formData.get('default_department_id') ?? '').trim();

		if (!rawCsv) {
			return fail(400, { dirError: 'Paste at least one line in the format: ID, Full Name' });
		}

		const lines = rawCsv
			.split(/\r?\n/)
			.map((l) => l.trim())
			.filter((l) => l.length > 0 && !l.toLowerCase().startsWith('external_id,'));

		if (lines.length === 0) {
			return fail(400, { dirError: 'No valid rows found.' });
		}
		if (lines.length > 200) {
			return fail(400, { dirError: 'Import at most 200 rows at a time.' });
		}

		const generated: Array<{ external_id: string; full_name: string; claim_code: string }> = [];
		let skipped = 0;

		for (const line of lines) {
			const [rawId, ...rest] = line.split(',');
			const rawName = rest.join(',').trim();

			const parsed = directoryEntrySchema.safeParse({
				external_id: rawId ?? '',
				full_name: rawName,
				default_role_id: defaultRoleId,
				default_department_id: defaultDeptId
			});

			if (!parsed.success) {
				skipped += 1;
				continue;
			}

			const claimCode = generateClaimCode();
			const claimCodeHash = await hashClaimCode(claimCode);

			const { error: insertErr } = await locals.supabase.from('account_directory').insert({
				external_id: parsed.data.external_id,
				full_name: parsed.data.full_name,
				claim_code_hash: claimCodeHash,
				default_role_id: parsed.data.default_role_id,
				default_department_id: parsed.data.default_department_id
			});

			if (insertErr) {
				skipped += 1;
				continue;
			}

			generated.push({
				external_id: parsed.data.external_id,
				full_name: parsed.data.full_name,
				claim_code: claimCode
			});
		}

		if (generated.length === 0) {
			return fail(400, {
				dirError: 'No rows were imported. Check the format (ID, Full Name) and avoid duplicate IDs.'
			});
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'directory.imported',
				entityType: 'directory',
				entityId: 'bulk',
				entityLabel: `${generated.length} entries`,
				summary: `${caller.full_name} imported ${generated.length} activation directory entries (${skipped} skipped)`,
				metadata: { imported: generated.length, skipped }
			}
		]);

		return {
			generatedCodes: generated,
			skippedCount: skipped
		};
	},

	regenerateCode: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.users');
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');

		if (!UUID_RE.test(id)) return fail(400, { dirError: 'Invalid entry.' });

		const { data: entry } = await locals.supabase
			.from('account_directory')
			.select('id, external_id, full_name, claimed_by')
			.eq('id', id)
			.single();

		if (!entry) return fail(404, { dirError: 'Directory entry not found.' });
		if (entry.claimed_by) {
			return fail(400, { dirError: 'This account has already been activated.' });
		}

		const claimCode = generateClaimCode();
		const claimCodeHash = await hashClaimCode(claimCode);

		const { error: updateErr } = await locals.supabase
			.from('account_directory')
			.update({ claim_code_hash: claimCodeHash })
			.eq('id', id);

		if (updateErr) {
			logError('admin.directory.regen', updateErr);
			return fail(500, { dirError: 'Could not regenerate activation code.' });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'directory.imported',
				entityType: 'directory',
				entityId: entry.id,
				entityLabel: entry.external_id,
				summary: `${caller.full_name} regenerated activation code for ${entry.full_name} (${entry.external_id})`,
				metadata: { external_id: entry.external_id, regenerated: true }
			}
		]);

		return {
			generatedCodes: [
				{
					external_id: entry.external_id,
					full_name: entry.full_name,
					claim_code: claimCode
				}
			]
		};
	},

	removeDirectoryEntry: async ({ request, locals }) => {
		const caller = await requirePermission(locals, 'admin.users');
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');

		if (!UUID_RE.test(id)) return fail(400, { dirError: 'Invalid entry.' });

		const { data: entry } = await locals.supabase
			.from('account_directory')
			.select('id, external_id, full_name')
			.eq('id', id)
			.single();

		if (!entry) return fail(404, { dirError: 'Directory entry not found.' });

		const { error: deleteErr } = await locals.supabase
			.from('account_directory')
			.delete()
			.eq('id', id);

		if (deleteErr) {
			logError('admin.directory.delete', deleteErr);
			return fail(500, { dirError: 'Could not remove entry.' });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: caller.id,
				actorName: caller.full_name,
				action: 'directory.deleted',
				entityType: 'directory',
				entityId: entry.id,
				entityLabel: entry.external_id,
				summary: `${caller.full_name} removed ${entry.full_name} (${entry.external_id}) from the activation directory`,
				metadata: { external_id: entry.external_id }
			}
		]);

		return { dirRemoved: true };
	}
};
