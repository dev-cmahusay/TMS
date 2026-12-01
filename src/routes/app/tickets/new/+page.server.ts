import { fail } from '@sveltejs/kit';
import {
	createTicketSchema,
	declaredUploadsSchema,
	finalizeAttachmentsSchema
} from '$lib/schemas/ticket';
import {
	createSignedUploadSlots,
	verifyAndRecordAttachments
} from '$lib/server/attachments';
import { recordAuditLogs } from '$lib/server/audit';
import { requirePermission } from '$lib/server/auth';
import { logError } from '$lib/server/log';
import { notifyDepartmentMembers } from '$lib/server/notifications';
import { getSupabaseAdmin } from '$lib/server/supabase-admin';
import type { Actions, PageServerLoad } from './$types';

export interface ActiveDepartmentOption {
	id: string;
	name: string;
	code: string | null;
	description: string | null;
	categories: Array<{ id: number; name: string }>;
}

export const load: PageServerLoad = async ({ locals }) => {
	await requirePermission(locals, 'tickets.create');

	const [{ data: depts, error: deptErr }, { data: cats, error: catErr }] = await Promise.all([
		locals.supabase
			.from('departments')
			.select('id, name, code, description')
			.eq('is_active', true)
			.order('sort_order', { ascending: true })
			.order('name', { ascending: true }),
		locals.supabase
			.from('categories')
			.select('id, department_id, name')
			.eq('is_active', true)
			.order('sort_order', { ascending: true })
			.order('name', { ascending: true })
	]);

	if (deptErr) logError('tickets.new.depts', deptErr);
	if (catErr) logError('tickets.new.cats', catErr);

	const catMap = new Map<string, Array<{ id: number; name: string }>>();
	for (const c of cats ?? []) {
		const list = catMap.get(c.department_id) ?? [];
		list.push({ id: c.id, name: c.name });
		catMap.set(c.department_id, list);
	}

	const departments: ActiveDepartmentOption[] = (depts ?? [])
		.map((d) => ({
			id: d.id,
			name: d.name,
			code: d.code,
			description: d.description,
			categories: catMap.get(d.id) ?? []
		}))
		.filter((d) => d.categories.length > 0);

	return { departments };
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		const profile = await requirePermission(locals, 'tickets.create');
		const formData = await request.formData();

		const values = {
			department_id: String(formData.get('department_id') ?? ''),
			category_id: String(formData.get('category_id') ?? ''),
			subject: String(formData.get('subject') ?? ''),
			description: String(formData.get('description') ?? '')
		};

		const parsed = createTicketSchema.safeParse(values);
		if (!parsed.success) {
			const fieldErrors: Record<string, string> = {};
			for (const issue of parsed.error.issues) {
				const key = String(issue.path[0] ?? 'form');
				if (!fieldErrors[key]) fieldErrors[key] = issue.message;
			}
			return fail(400, { fieldErrors, values });
		}

		let declaredMimes: Array<'image/jpeg' | 'image/png' | 'image/webp'> = [];
		const rawUploads = String(formData.get('declared_uploads') ?? '').trim();
		if (rawUploads) {
			try {
				const parsedUploads = declaredUploadsSchema.safeParse(JSON.parse(rawUploads));
				if (!parsedUploads.success) {
					return fail(400, {
						fieldErrors: {
							images:
								parsedUploads.error.issues[0]?.message ??
								'Only JPEG, PNG or WebP images are allowed.'
						},
						values
					});
				}
				declaredMimes = parsedUploads.data.map((u) => u.mime_type);
			} catch {
				return fail(400, {
					fieldErrors: { images: 'Only JPEG, PNG or WebP images are allowed.' },
					values
				});
			}
		}

		// Verify active department & active category belonging to that department
		const [{ data: dept }, { data: category }] = await Promise.all([
			locals.supabase
				.from('departments')
				.select('id, name, is_active')
				.eq('id', parsed.data.department_id)
				.single(),
			locals.supabase
				.from('categories')
				.select('id, name, department_id, is_active')
				.eq('id', parsed.data.category_id)
				.single()
		]);

		if (!dept || !dept.is_active) {
			return fail(400, {
				fieldErrors: { department_id: 'Choose an active department.' },
				values
			});
		}

		if (!category || !category.is_active || category.department_id !== dept.id) {
			return fail(400, {
				fieldErrors: { category_id: 'Choose an active category for the selected department.' },
				values
			});
		}

		// Insert ticket under the authenticated user's session (RLS enforces requester_id = auth.uid())
		const { data: ticket, error: insertErr } = await locals.supabase
			.from('tickets')
			.insert({
				requester_id: profile.id,
				department_id: dept.id,
				category_id: category.id,
				subject: parsed.data.subject,
				description: parsed.data.description,
				status: 'new',
				priority: 'normal'
			})
			.select('id, ref')
			.single();

		if (insertErr || !ticket) {
			logError('tickets.create.insert', insertErr ?? 'Empty ticket response');
			return fail(500, {
				error: 'Could not submit your ticket. Please try again.',
				values
			});
		}

		// Insert system event message via service_role (author_id = null)
		try {
			const admin = getSupabaseAdmin();
			await admin.from('ticket_messages').insert({
				ticket_id: ticket.id,
				author_id: null,
				body: `Ticket created and routed to ${dept.name}.`,
				is_internal: false
			});
		} catch (err) {
			logError('tickets.create.system-msg', err, { ticketRef: ticket.ref });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: profile.id,
				actorName: profile.full_name,
				action: 'ticket.created',
				entityType: 'ticket',
				entityId: ticket.id,
				entityLabel: ticket.ref,
				summary: `${profile.full_name} created ${ticket.ref} for ${dept.name} (${category.name})`,
				metadata: {
					ticket_ref: ticket.ref,
					department_id: dept.id,
					department_name: dept.name,
					category_id: category.id
				}
			}
		]);

		// Notify active handlers in the target department
		await notifyDepartmentMembers({
			departmentId: dept.id,
			excludeUserId: profile.id,
			ticketId: ticket.id,
			type: 'ticket.created',
			title: `New ticket ${ticket.ref} (${dept.name})`,
			body: `${profile.full_name}: ${parsed.data.subject}`
		});

		const uploads =
			declaredMimes.length > 0 ? await createSignedUploadSlots(ticket.id, declaredMimes) : [];

		return {
			created: true as const,
			ref: ticket.ref,
			ticketId: ticket.id,
			uploads
		};
	},

	finalize: async ({ request, locals }) => {
		const profile = await requirePermission(locals, 'tickets.create');
		const formData = await request.formData();
		const ticketId = String(formData.get('ticket_id') ?? '');
		const rawPaths = String(formData.get('paths') ?? '[]');

		let parsedPaths: unknown;
		try {
			parsedPaths = JSON.parse(rawPaths);
		} catch {
			return fail(400, { finalized: true as const, recorded: 0, failed: 1 });
		}

		const parsed = finalizeAttachmentsSchema.safeParse({
			ticket_id: ticketId,
			paths: parsedPaths
		});

		if (!parsed.success) {
			return fail(400, { finalized: true as const, recorded: 0, failed: 1 });
		}

		// Ensure the caller owns the ticket
		const { data: ownedTicket } = await locals.supabase
			.from('tickets')
			.select('id, requester_id')
			.eq('id', parsed.data.ticket_id)
			.single();

		if (!ownedTicket || ownedTicket.requester_id !== profile.id) {
			return fail(403, { finalized: true as const, recorded: 0, failed: parsed.data.paths.length });
		}

		const result = await verifyAndRecordAttachments(
			parsed.data.ticket_id,
			parsed.data.paths,
			profile.id
		);
		return {
			finalized: true as const,
			recorded: result.recorded,
			failed: result.failed
		};
	}
};
