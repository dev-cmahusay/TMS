import { z } from 'zod';

export const MAX_ATTACHMENTS = 3;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIMES)[number];

export const createTicketSchema = z.object({
	department_id: z.string().uuid('Choose a department.'),
	category_id: z.coerce
		.number({ invalid_type_error: 'Choose a category.' })
		.int('Choose a category.')
		.positive('Choose a category.'),
	subject: z
		.string()
		.transform((v) => v.trim())
		.refine((v) => v.length >= 3 && v.length <= 150 && /^[^\r\n]*$/.test(v), {
			message: 'Enter a subject (3–150 characters).'
		}),
	description: z
		.string()
		.transform((v) => v.trim())
		.refine((v) => v.length >= 10, {
			message: 'Describe your request (at least 10 characters).'
		})
		.refine((v) => v.length <= 5000, {
			message: 'Keep the description under 5,000 characters.'
		})
});

export type CreateTicketInput = z.infer<typeof createTicketSchema>;

export const declaredUploadSchema = z.object({
	mime_type: z.enum(ALLOWED_IMAGE_MIMES, {
		errorMap: () => ({ message: 'Only JPEG, PNG or WebP images are allowed.' })
	})
});

export const declaredUploadsSchema = z
	.array(declaredUploadSchema)
	.max(MAX_ATTACHMENTS, 'You can attach up to 3 images.');

export const finalizeAttachmentsSchema = z.object({
	ticket_id: z.string().uuid(),
	paths: z
		.array(z.string().min(1))
		.min(1)
		.max(MAX_ATTACHMENTS, 'You can attach up to 3 images.')
});
