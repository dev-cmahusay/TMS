import { error } from '@sveltejs/kit';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccountStatus, Database } from '$lib/database.types';
import { hasAnyPermission, hasPermission, type Permission } from '$lib/permissions';
import { sha256Hex } from '$lib/server/rate-limit';
import { getSupabaseAdmin } from '$lib/server/supabase-admin';

const CLAIM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates an 8-character human-readable one-time activation code (formatted XXXX-XXXX).
 * Ambiguous characters (0/O, 1/I/L) are excluded.
 */
export function generateClaimCode(): string {
	const bytes = new Uint8Array(8);
	crypto.getRandomValues(bytes);
	let raw = '';
	for (let i = 0; i < 8; i += 1) {
		raw += CLAIM_CODE_ALPHABET[bytes[i]! % CLAIM_CODE_ALPHABET.length];
	}
	return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/**
 * Normalizes and hashes an activation code for storage/comparison (never stored plaintext).
 */
export async function hashClaimCode(code: string): Promise<string> {
	const normalized = code.trim().toUpperCase().replace(/[\s-]+/g, '');
	return sha256Hex(`claim:${normalized}`);
}

/**
 * Synthesizes a deterministic internal email for accounts that sign in using only a Unique ID.
 */
export function synthesizeInternalEmail(externalId: string): string {
	const slug = externalId
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, '-');
	return `id.${slug}@users.tms.local`;
}

/**
 * Loads the full active profile, role permissions, and department memberships for a user.
 */
export async function loadActiveProfile(
	supabase: SupabaseClient<Database>,
	userId: string
): Promise<App.Locals['profile']> {
	const { data: profile, error: profErr } = await supabase
		.from('profiles')
		.select(
			'id, full_name, external_id, contact_number, role_id, status, must_change_password, roles(id, name, is_active)'
		)
		.eq('id', userId)
		.single();

	if (profErr || !profile || profile.status !== 'active') {
		return null;
	}

	const role = profile.roles as unknown as {
		id: string;
		name: string;
		is_active: boolean;
	} | null;

	if (!role || !role.is_active) {
		return null;
	}

	const [{ data: permRows }, { data: deptRows }] = await Promise.all([
		supabase.from('role_permissions').select('permission').eq('role_id', profile.role_id),
		supabase
			.from('user_departments')
			.select('department_id, departments(id, name, code, is_active)')
			.eq('user_id', userId)
	]);

	const permissions = (permRows ?? []).map((r) => r.permission as Permission);

	const departments: Array<{ id: string; name: string; code: string | null }> = [];
	for (const row of deptRows ?? []) {
		const dept = row.departments as unknown as {
			id: string;
			name: string;
			code: string | null;
			is_active: boolean;
		} | null;
		if (dept && dept.is_active) {
			departments.push({ id: dept.id, name: dept.name, code: dept.code });
		}
	}
	departments.sort((a, b) => a.name.localeCompare(b.name));

	return {
		id: profile.id,
		full_name: profile.full_name,
		external_id: profile.external_id,
		contact_number: profile.contact_number,
		role_id: profile.role_id,
		role_name: role.name,
		status: profile.status as AccountStatus,
		must_change_password: profile.must_change_password,
		permissions,
		departmentIds: departments.map((d) => d.id),
		departments
	};
}

export async function requireActiveUser(locals: App.Locals) {
	if (locals.profile) return locals.profile;

	const { user } = await locals.safeGetSession();
	if (!user) error(401, 'Sign in required.');

	const profile = await loadActiveProfile(locals.supabase, user.id);
	if (!profile) error(403, 'Your account is not active. Contact your administrator.');

	locals.user = user;
	locals.profile = profile;
	return profile;
}

export async function requirePermission(locals: App.Locals, permission: Permission) {
	const profile = await requireActiveUser(locals);
	if (!hasPermission(profile, permission)) {
		error(403, "You don't have permission to perform this action.");
	}
	return profile;
}

export async function requireAnyPermission(locals: App.Locals, permissions: readonly Permission[]) {
	const profile = await requireActiveUser(locals);
	if (!hasAnyPermission(profile, permissions)) {
		error(403, "You don't have permission to access this resource.");
	}
	return profile;
}

/**
 * Resolves a login identifier (either an email or a Unique ID such as School/Employee ID)
 * to the Supabase Auth email needed for `signInWithPassword`.
 */
export async function resolveAuthEmailForIdentifier(identifier: string): Promise<string | null> {
	const trimmed = identifier.trim();
	if (!trimmed) return null;

	if (trimmed.includes('@')) {
		return trimmed.toLowerCase();
	}

	const admin = getSupabaseAdmin();
	const { data: profile } = await admin
		.from('profiles')
		.select('id')
		.ilike('external_id', trimmed)
		.maybeSingle();

	if (!profile?.id) return null;

	const { data: authUser } = await admin.auth.admin.getUserById(profile.id);
	return authUser?.user?.email?.toLowerCase() ?? null;
}
