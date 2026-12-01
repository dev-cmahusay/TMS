import { z } from 'zod';
import { ALL_PERMISSIONS } from '$lib/permissions';

export const roleSchema = z.object({
	name: z
		.string()
		.transform((v) => v.trim())
		.refine((v) => v.length >= 2 && v.length <= 60 && /^[^\r\n]*$/.test(v), {
			message: 'Enter a role name (2–60 characters).'
		}),
	description: z
		.string()
		.optional()
		.default('')
		.transform((v) => v.trim())
		.refine((v) => v.length <= 300, {
			message: 'Keep the description under 300 characters.'
		})
		.transform((v) => (v === '' ? null : v)),
	permissions: z
		.array(z.enum(ALL_PERMISSIONS))
		.transform((arr) => [...new Set(arr)])
});

export type RoleInput = z.infer<typeof roleSchema>;
