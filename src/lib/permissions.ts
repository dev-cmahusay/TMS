export const ALL_PERMISSIONS = [
	'tickets.create',
	'tickets.view_department',
	'tickets.view_all',
	'tickets.handle',
	'tickets.assign',
	'tickets.transfer',
	'dashboard.view',
	'admin.departments',
	'admin.categories',
	'admin.roles',
	'admin.users',
	'admin.audit'
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

export interface PermissionMeta {
	key: Permission;
	label: string;
	description: string;
	group: 'Requester' | 'Department Queue' | 'Administration';
}

export const PERMISSION_CATALOG: readonly PermissionMeta[] = [
	{
		key: 'tickets.create',
		label: 'Create tickets',
		description: 'Submit new tickets to any active department and reply on own tickets.',
		group: 'Requester'
	},
	{
		key: 'tickets.view_department',
		label: 'View department tickets',
		description: 'View tickets and internal notes routed to assigned department(s).',
		group: 'Department Queue'
	},
	{
		key: 'tickets.view_all',
		label: 'View all departments',
		description: 'View tickets and metrics across every department in the organization.',
		group: 'Department Queue'
	},
	{
		key: 'tickets.handle',
		label: 'Handle tickets',
		description: 'Claim unassigned tickets, update status/priority, post replies, and add internal notes.',
		group: 'Department Queue'
	},
	{
		key: 'tickets.assign',
		label: 'Assign & reassign tickets',
		description: 'Assign, reassign, or unassign tickets to active handlers in the department.',
		group: 'Department Queue'
	},
	{
		key: 'tickets.transfer',
		label: 'Transfer departments',
		description: 'Re-route misrouted tickets to another active department.',
		group: 'Department Queue'
	},
	{
		key: 'dashboard.view',
		label: 'View dashboard',
		description: 'Access department (or org-wide) ticket metrics and resolution stats.',
		group: 'Department Queue'
	},
	{
		key: 'admin.departments',
		label: 'Manage departments',
		description: 'Add, edit, reorder, archive, or remove departments.',
		group: 'Administration'
	},
	{
		key: 'admin.categories',
		label: 'Manage categories',
		description: 'Add, rename, reorder, archive, or remove categories per department.',
		group: 'Administration'
	},
	{
		key: 'admin.roles',
		label: 'Manage roles & permissions',
		description: 'Create, edit, archive, or remove custom roles and assign capability sets.',
		group: 'Administration'
	},
	{
		key: 'admin.users',
		label: 'Manage users & directory',
		description: 'Create accounts, import activation rosters, assign roles/departments, and disable users.',
		group: 'Administration'
	},
	{
		key: 'admin.audit',
		label: 'View audit log',
		description: 'Inspect the organization-wide immutable activity audit trail.',
		group: 'Administration'
	}
] as const;

export const PERMISSION_GROUPS: readonly PermissionMeta['group'][] = [
	'Requester',
	'Department Queue',
	'Administration'
] as const;

export interface PermissionSubject {
	permissions: readonly Permission[];
	departmentIds?: readonly string[];
}

export function hasPermission(
	subject: PermissionSubject | null | undefined,
	permission: Permission
): boolean {
	if (!subject) return false;
	return subject.permissions.includes(permission);
}

export function hasAnyPermission(
	subject: PermissionSubject | null | undefined,
	permissions: readonly Permission[]
): boolean {
	if (!subject) return false;
	return permissions.some((p) => subject.permissions.includes(p));
}

export function canAccessQueue(subject: PermissionSubject | null | undefined): boolean {
	return hasAnyPermission(subject, ['tickets.view_department', 'tickets.view_all']);
}

export function canAccessAdmin(subject: PermissionSubject | null | undefined): boolean {
	return hasAnyPermission(subject, [
		'admin.departments',
		'admin.categories',
		'admin.roles',
		'admin.users',
		'admin.audit'
	]);
}

export function isStaffForDepartment(
	subject: PermissionSubject | null | undefined,
	departmentId: string
): boolean {
	if (!subject) return false;
	if (hasPermission(subject, 'tickets.view_all')) return true;
	if (!hasPermission(subject, 'tickets.view_department')) return false;
	return (subject.departmentIds ?? []).includes(departmentId);
}

export function canHandleDepartment(
	subject: PermissionSubject | null | undefined,
	departmentId: string
): boolean {
	if (!subject) return false;
	return hasPermission(subject, 'tickets.handle') && isStaffForDepartment(subject, departmentId);
}
