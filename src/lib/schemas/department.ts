import { z } from 'zod';

export const departmentSchema = z.object({
	name: z
		.string()
		.transform((v) => v.trim())
		.refine((v) => v.length >= 2 && v.length <= 80 && /^[^\r\n]*$/.test(v), {
			message: 'Enter a department name (2–80 characters).'
		}),
	code: z
		.string()
		.optional()
		.default('')
		.transform((v) => v.trim().toUpperCase())
		.refine((v) => v === '' || (v.length >= 2 && v.length <= 16 && /^[A-Z0-9_-]+$/.test(v)), {
			message: 'Code must be 2–16 letters, numbers, hyphens, or underscores.'
		})
		.transform((v) => (v === '' ? null : v)),
	description: z
		.string()
		.optional()
		.default('')
		.transform((v) => v.trim())
		.refine((v) => v.length <= 300, {
			message: 'Keep the description under 300 characters.'
		})
		.transform((v) => (v === '' ? null : v))
});

export type DepartmentInput = z.infer<typeof departmentSchema>;
