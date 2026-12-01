import { z } from 'zod';

const externalIdField = z
	.string()
	.optional()
	.default('')
	.transform((v) => v.trim())
	.refine((v) => v === '' || (v.length >= 2 && v.length <= 64 && /^[A-Za-z0-9._-]+$/.test(v)), {
		message: 'ID must be 2–64 characters (letters, numbers, dots, hyphens, or underscores).'
	})
	.transform((v) => (v === '' ? null : v));

const contactField = z
	.string()
	.optional()
	.default('')
	.transform((v) => v.trim())
	.refine((v) => v === '' || /^[0-9+()\-\s]{7,20}$/.test(v), {
		message: 'Enter a valid contact number or leave it blank.'
	})
	.transform((v) => (v === '' ? null : v));

export const profileUpdateSchema = z.object({
	full_name: z
		.string()
		.transform((v) => v.trim())
		.refine((v) => v.length >= 2 && v.length <= 100 && /^[^\r\n]*$/.test(v), {
			message: 'Enter a name (2–100 characters).'
		}),
	external_id: externalIdField,
	contact_number: contactField,
	role_id: z.string().uuid('Choose a valid role.'),
	status: z.enum(['pending', 'active', 'disabled'])
});

export const createUserSchema = z
	.object({
		full_name: z
			.string()
			.transform((v) => v.trim())
			.refine((v) => v.length >= 2 && v.length <= 100 && /^[^\r\n]*$/.test(v), {
				message: 'Enter a name (2–100 characters).'
			}),
		email: z
			.string()
			.optional()
			.default('')
			.transform((v) => v.trim().toLowerCase())
			.refine((v) => v === '' || (v.length <= 254 && z.string().email().safeParse(v).success), {
				message: 'Enter a valid email address or leave blank if providing an ID number.'
			})
			.transform((v) => (v === '' ? null : v)),
		external_id: externalIdField,
		contact_number: contactField,
		password: z
			.string()
			.min(8, 'Password must be at least 8 characters.')
			.max(128, 'Password must be 128 characters or fewer.'),
		role_id: z.string().uuid('Choose a valid role.'),
		must_change_password: z.boolean().default(true)
	})
	.refine((v) => Boolean(v.email || v.external_id), {
		path: ['email'],
		message: 'Provide at least an email address or a unique ID number.'
	});

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const directoryEntrySchema = z.object({
	external_id: z
		.string()
		.transform((v) => v.trim())
		.refine((v) => v.length >= 2 && v.length <= 64 && /^[A-Za-z0-9._-]+$/.test(v), {
			message: 'ID must be 2–64 characters (letters, numbers, dots, hyphens, or underscores).'
		}),
	full_name: z
		.string()
		.transform((v) => v.trim())
		.refine((v) => v.length >= 2 && v.length <= 100 && /^[^\r\n]*$/.test(v), {
			message: 'Enter a name (2–100 characters).'
		}),
	default_role_id: z
		.string()
		.optional()
		.default('')
		.transform((v) => v.trim())
		.refine((v) => v === '' || z.string().uuid().safeParse(v).success, {
			message: 'Choose a valid role.'
		})
		.transform((v) => (v === '' ? null : v)),
	default_department_id: z
		.string()
		.optional()
		.default('')
		.transform((v) => v.trim())
		.refine((v) => v === '' || z.string().uuid().safeParse(v).success, {
			message: 'Choose a valid department.'
		})
		.transform((v) => (v === '' ? null : v))
});

export const activateAccountSchema = z
	.object({
		external_id: z
			.string()
			.transform((v) => v.trim())
			.refine((v) => v.length >= 2 && v.length <= 64 && /^[A-Za-z0-9._-]+$/.test(v), {
				message: 'Enter your ID number.'
			}),
		claim_code: z
			.string()
			.transform((v) => v.trim().toUpperCase().replace(/[\s-]+/g, ''))
			.refine((v) => v.length >= 6 && v.length <= 16 && /^[A-Z0-9]+$/.test(v), {
				message: 'Enter the activation code given by your administrator.'
			}),
		email: z
			.string()
			.optional()
			.default('')
			.transform((v) => v.trim().toLowerCase())
			.refine((v) => v === '' || (v.length <= 254 && z.string().email().safeParse(v).success), {
				message: 'Enter a valid email address or leave blank.'
			})
			.transform((v) => (v === '' ? null : v)),
		password: z
			.string()
			.min(8, 'Password must be at least 8 characters.')
			.max(128, 'Password must be 128 characters or fewer.'),
		confirm_password: z.string(),
		privacy_consent: z.literal(true, {
			errorMap: () => ({ message: 'Please agree to the privacy notice to continue.' })
		})
	})
	.refine((v) => v.password === v.confirm_password, {
		path: ['confirm_password'],
		message: 'Passwords do not match.'
	});

export const changePasswordSchema = z
	.object({
		new_password: z
			.string()
			.min(8, 'Password must be at least 8 characters.')
			.max(128, 'Password must be 128 characters or fewer.'),
		confirm_password: z.string()
	})
	.refine((v) => v.new_password === v.confirm_password, {
		path: ['confirm_password'],
		message: 'Passwords do not match.'
	});
