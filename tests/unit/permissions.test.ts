import { describe, expect, it } from 'vitest';
import {
	ALL_PERMISSIONS,
	canAccessAdmin,
	canAccessQueue,
	canHandleDepartment,
	hasPermission,
	isStaffForDepartment
} from '../../src/lib/permissions';

describe('configurable permission helpers', () => {
	it('evaluates requester-only profile correctly', () => {
		const requester = {
			permissions: ['tickets.create'] as const,
			departmentIds: []
		};

		expect(hasPermission(requester, 'tickets.create')).toBe(true);
		expect(canAccessQueue(requester)).toBe(false);
		expect(canAccessAdmin(requester)).toBe(false);
		expect(isStaffForDepartment(requester, 'dept-it')).toBe(false);
		expect(canHandleDepartment(requester, 'dept-it')).toBe(false);
	});

	it('scopes department staff strictly to their assigned departments', () => {
		const itStaff = {
			permissions: ['tickets.create', 'tickets.view_department', 'tickets.handle'] as const,
			departmentIds: ['dept-it']
		};

		expect(canAccessQueue(itStaff)).toBe(true);
		expect(canAccessAdmin(itStaff)).toBe(false);
		expect(isStaffForDepartment(itStaff, 'dept-it')).toBe(true);
		expect(canHandleDepartment(itStaff, 'dept-it')).toBe(true);
		// Cross-department privacy: IT staff cannot handle Facilities tickets
		expect(isStaffForDepartment(itStaff, 'dept-fac')).toBe(false);
		expect(canHandleDepartment(itStaff, 'dept-fac')).toBe(false);
	});

	it('grants cross-department access when tickets.view_all is present', () => {
		const orgAdmin = {
			permissions: ALL_PERMISSIONS,
			departmentIds: []
		};

		expect(canAccessQueue(orgAdmin)).toBe(true);
		expect(canAccessAdmin(orgAdmin)).toBe(true);
		expect(isStaffForDepartment(orgAdmin, 'dept-any')).toBe(true);
		expect(canHandleDepartment(orgAdmin, 'dept-any')).toBe(true);
	});
});
