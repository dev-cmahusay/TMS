import { describe, expect, it } from 'vitest';
import { categoryNameSchema, createCategorySchema } from '../../src/lib/schemas/category';
import { departmentSchema } from '../../src/lib/schemas/department';
import { noteSchema, replySchema } from '../../src/lib/schemas/message';
import {
	activateAccountSchema,
	changePasswordSchema,
	createUserSchema,
	directoryEntrySchema,
	profileUpdateSchema
} from '../../src/lib/schemas/profile';
import { roleSchema } from '../../src/lib/schemas/role';
import { createTicketSchema } from '../../src/lib/schemas/ticket';
import { ticketTransferSchema } from '../../src/lib/schemas/ticket-update';

const SAMPLE_UUID = '11111111-1111-4111-8111-111111111111';

describe('createTicketSchema', () => {
	const valid = {
		department_id: SAMPLE_UUID,
		category_id: '2',
		subject: 'Broken ceiling fan in Room 204',
		description: 'The ceiling fan above row 3 is making a grinding noise and stopped spinning.'
	};

	it('accepts valid multi-department ticket input', () => {
		const res = createTicketSchema.safeParse(valid);
		expect(res.success).toBe(true);
		if (res.success) {
			expect(res.data.department_id).toBe(SAMPLE_UUID);
			expect(res.data.category_id).toBe(2);
			expect(res.data.subject).toBe('Broken ceiling fan in Room 204');
		}
	});

	it('rejects missing department, short subject, CR/LF injection, and short description', () => {
		expect(createTicketSchema.safeParse({ ...valid, department_id: 'not-a-uuid' }).success).toBe(false);
		expect(createTicketSchema.safeParse({ ...valid, subject: 'Hi' }).success).toBe(false);
		expect(createTicketSchema.safeParse({ ...valid, subject: 'Line1\nLine2' }).success).toBe(false);
		expect(createTicketSchema.safeParse({ ...valid, description: 'Too short' }).success).toBe(false);
		expect(createTicketSchema.safeParse({ ...valid, category_id: '' }).success).toBe(false);
	});
});

describe('department, category, role, and transfer schemas', () => {
	it('validates departmentSchema and normalizes code to uppercase', () => {
		const ok = departmentSchema.safeParse({
			name: ' Facilities & Maintenance ',
			code: 'fac',
			description: 'Repairs and rooms'
		});
		expect(ok.success).toBe(true);
		if (ok.success) {
			expect(ok.data.name).toBe('Facilities & Maintenance');
			expect(ok.data.code).toBe('FAC');
		}

		expect(departmentSchema.safeParse({ name: 'A', code: '' }).success).toBe(false);
		expect(departmentSchema.safeParse({ name: 'Finance', code: 'bad code!' }).success).toBe(false);
	});

	it('validates createCategorySchema and categoryNameSchema', () => {
		expect(categoryNameSchema.safeParse({ name: 'A' }).success).toBe(false);
		expect(categoryNameSchema.safeParse({ name: 'Plumbing' }).success).toBe(true);
		expect(
			createCategorySchema.safeParse({ department_id: SAMPLE_UUID, name: 'Plumbing' }).success
		).toBe(true);
		expect(
			createCategorySchema.safeParse({ department_id: 'bad', name: 'Plumbing' }).success
		).toBe(false);
	});

	it('validates roleSchema and deduplicates permissions', () => {
		const ok = roleSchema.safeParse({
			name: 'Department Lead',
			description: 'Manages queue',
			permissions: ['tickets.create', 'tickets.view_department', 'tickets.create']
		});
		expect(ok.success).toBe(true);
		if (ok.success) {
			expect(ok.data.permissions).toEqual(['tickets.create', 'tickets.view_department']);
		}

		expect(
			roleSchema.safeParse({
				name: 'Bad Role',
				permissions: ['not.a.real.permission']
			}).success
		).toBe(false);
	});

	it('validates ticketTransferSchema', () => {
		expect(
			ticketTransferSchema.safeParse({
				department_id: SAMPLE_UUID,
				category_id: '3',
				reason: 'Belongs to Facilities',
				expected_updated_at: '2026-12-01T00:00:00Z'
			}).success
		).toBe(true);
	});
});

describe('user, directory, activation, and message schemas', () => {
	it('validates notes and replies', () => {
		expect(noteSchema.safeParse({ body: '  ' }).success).toBe(false);
		expect(replySchema.safeParse({ body: 'Replaced fan capacitor.' }).success).toBe(true);
	});

	it('requires either email or external_id in createUserSchema', () => {
		const byIdOnly = createUserSchema.safeParse({
			full_name: 'Juan Dela Cruz',
			email: '',
			external_id: '2026-0001',
			password: 'StrongPassword123',
			role_id: SAMPLE_UUID,
			must_change_password: true
		});
		expect(byIdOnly.success).toBe(true);

		const neither = createUserSchema.safeParse({
			full_name: 'Juan Dela Cruz',
			email: '',
			external_id: '',
			password: 'StrongPassword123',
			role_id: SAMPLE_UUID
		});
		expect(neither.success).toBe(false);
	});

	it('validates profileUpdateSchema and directoryEntrySchema', () => {
		expect(
			profileUpdateSchema.safeParse({
				full_name: 'Ana Cruz',
				external_id: 'EMP-01',
				contact_number: '0917-123-4567',
				role_id: SAMPLE_UUID,
				status: 'active'
			}).success
		).toBe(true);

		expect(
			directoryEntrySchema.safeParse({
				external_id: '2026-0009',
				full_name: 'Maria Clara',
				default_role_id: '',
				default_department_id: ''
			}).success
		).toBe(true);
	});

	it('validates activateAccountSchema and changePasswordSchema', () => {
		const ok = activateAccountSchema.safeParse({
			external_id: '2026-0001',
			claim_code: 'abcd-2345',
			email: '',
			password: 'MyOwnPassword123',
			confirm_password: 'MyOwnPassword123',
			privacy_consent: true
		});
		expect(ok.success).toBe(true);
		if (ok.success) {
			expect(ok.data.claim_code).toBe('ABCD2345');
			expect(ok.data.email).toBeNull();
		}

		expect(
			changePasswordSchema.safeParse({
				new_password: 'Password123',
				confirm_password: 'DifferentPassword'
			}).success
		).toBe(false);
	});
});
