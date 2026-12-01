import { error, fail } from '@sveltejs/kit';
import {
	buildAssignmentAudit,
	buildPriorityAuditSummary,
	buildStatusAuditSummary,
	buildTransferAuditSummary
} from '$lib/audit/format';
import type { AuditAction } from '$lib/database.types';
import {
	canHandleDepartment,
	hasPermission,
	isStaffForDepartment
} from '$lib/permissions';
import { noteSchema, replySchema } from '$lib/schemas/message';
import { ticketTransferSchema, ticketUpdateSchema } from '$lib/schemas/ticket-update';
import { ATTACHMENTS_BUCKET } from '$lib/server/attachments';
import { recordAuditLogs, type AuditEntryInput } from '$lib/server/audit';
import { requireActiveUser } from '$lib/server/auth';
import { logError } from '$lib/server/log';
import { createNotifications, notifyDepartmentMembers } from '$lib/server/notifications';
import { getSupabaseAdmin } from '$lib/server/supabase-admin';
import { canAssignTarget, resolveTicketUpdate } from '$lib/tickets/transitions';
import type { TicketPriority, TicketStatus } from '$lib/ui/status';
import type { Actions, PageServerLoad } from './$types';

const DEFAULT_RESOLUTION_NOTE =
	'This ticket has been marked as resolved. If the issue continues, you can reopen it directly in the portal.';

export const load: PageServerLoad = async ({ locals, params, parent }) => {
	const { profile: viewer } = await parent();
	const ref = params.ref.toUpperCase();

	const { data: ticket, error: ticketErr } = await locals.supabase
		.from('tickets')
		.select(
			'id, ref, requester_id, department_id, category_id, subject, description, status, priority, assignee_id, created_at, updated_at, resolved_at, departments!tickets_department_id_fkey(id, name, code), categories!tickets_category_id_fkey(name), requester:profiles!tickets_requester_id_fkey(id, full_name, external_id, contact_number), assignee:profiles!tickets_assignee_id_fkey(id, full_name, status)'
		)
		.eq('ref', ref)
		.single();

	if (ticketErr || !ticket) {
		if (ticketErr && ticketErr.code !== 'PGRST116') {
			logError('ticket.detail', ticketErr, { ticketRef: ref });
		}
		error(404, 'Ticket not found.');
	}

	const isDeptStaff = isStaffForDepartment(viewer, ticket.department_id);
	const isHandler = canHandleDepartment(viewer, ticket.department_id);
	const canAssign = isHandler && hasPermission(viewer, 'tickets.assign');
	const canTransfer = isHandler && hasPermission(viewer, 'tickets.transfer');
	const isRequester = ticket.requester_id === viewer.id;

	// Auto-mark unread notifications for this ticket as read for the viewer
	await locals.supabase
		.from('notifications')
		.update({ is_read: true })
		.eq('user_id', viewer.id)
		.eq('ticket_id', ticket.id)
		.eq('is_read', false);

	const [
		{ data: messages },
		{ data: attachmentRows },
		{ data: auditRows },
		deptHandlers,
		transferOptions
	] = await Promise.all([
		locals.supabase
			.from('ticket_messages')
			.select('id, author_id, body, is_internal, created_at, profiles(full_name)')
			.eq('ticket_id', ticket.id)
			.order('created_at', { ascending: true }),
		locals.supabase
			.from('ticket_attachments')
			.select('id, storage_path, mime_type, size_bytes, created_at')
			.eq('ticket_id', ticket.id)
			.order('created_at', { ascending: true }),
		isDeptStaff
			? locals.supabase
					.from('audit_logs')
					.select('id, actor_name, action, summary, created_at')
					.eq('entity_type', 'ticket')
					.eq('entity_id', ticket.id)
					.order('created_at', { ascending: true })
			: Promise.resolve({ data: [] }),
		isHandler
			? loadDepartmentHandlers(ticket.department_id, viewer.id, canAssign)
			: Promise.resolve([]),
		canTransfer
			? loadTransferDepartments(locals.supabase, ticket.department_id)
			: Promise.resolve([])
	]);

	const paths = (attachmentRows ?? []).map((a) => a.storage_path);
	const signedUrlMap = new Map<string, string>();

	if (paths.length > 0) {
		const { data: signed, error: signErr } = await locals.supabase.storage
			.from(ATTACHMENTS_BUCKET)
			.createSignedUrls(paths, 600);

		if (signErr) {
			logError('ticket.signed-urls', signErr, { ticketRef: ticket.ref });
		} else {
			for (const entry of signed ?? []) {
				if (entry.path && entry.signedUrl) {
					signedUrlMap.set(entry.path, entry.signedUrl);
				}
			}
		}
	}

	const department = ticket.departments as unknown as {
		id: string;
		name: string;
		code: string | null;
	} | null;
	const category = ticket.categories as unknown as { name: string } | null;
	const requester = ticket.requester as unknown as {
		id: string;
		full_name: string;
		external_id: string | null;
		contact_number: string | null;
	} | null;
	const assignee = ticket.assignee as unknown as {
		id: string;
		full_name: string;
		status: string;
	} | null;

	return {
		permissions: {
			isDeptStaff,
			isHandler,
			canAssign,
			canTransfer,
			isRequester
		},
		ticket: {
			id: ticket.id,
			ref: ticket.ref,
			subject: ticket.subject,
			description: ticket.description,
			department_id: ticket.department_id,
			department_name: department?.name ?? 'Unknown',
			department_code: department?.code ?? null,
			category_name: category?.name ?? 'Unknown',
			requester_id: ticket.requester_id,
			requester_name: requester?.full_name ?? 'Legacy requester',
			requester_external_id: requester?.external_id ?? null,
			requester_contact: requester?.contact_number ?? null,
			status: ticket.status as TicketStatus,
			priority: ticket.priority as TicketPriority,
			assignee_id: ticket.assignee_id,
			assignee_name: assignee?.full_name ?? null,
			assignee_inactive: assignee ? assignee.status !== 'active' : false,
			created_at: ticket.created_at,
			updated_at: ticket.updated_at,
			resolved_at: ticket.resolved_at
		},
		messages: (messages ?? []).map((m) => {
			const author = m.profiles as unknown as { full_name: string } | null;
			return {
				id: m.id,
				author_id: m.author_id,
				author_name: author?.full_name ?? null,
				is_from_requester: Boolean(m.author_id && m.author_id === ticket.requester_id),
				body: m.body,
				is_internal: m.is_internal,
				created_at: m.created_at
			};
		}),
		auditEvents: (auditRows ?? []).map((a) => ({
			id: a.id,
			actor_name: a.actor_name,
			action: a.action as AuditAction,
			summary: a.summary,
			created_at: a.created_at
		})),
		attachments: (attachmentRows ?? []).map((a) => ({
			id: a.id,
			mime_type: a.mime_type,
			size_bytes: a.size_bytes,
			url: signedUrlMap.get(a.storage_path) ?? null
		})),
		assignableStaff: deptHandlers,
		transferDepartments: transferOptions
	};
};

async function loadDepartmentHandlers(
	departmentId: string,
	viewerId: string,
	canAssign: boolean
): Promise<Array<{ id: string; full_name: string }>> {
	try {
		const admin = getSupabaseAdmin();
		const [{ data: deptMembers }, { data: handlePerms }, { data: viewAllPerms }] =
			await Promise.all([
				admin
					.from('user_departments')
					.select('user_id')
					.eq('department_id', departmentId),
				admin
					.from('role_permissions')
					.select('role_id')
					.eq('permission', 'tickets.handle'),
				admin
					.from('role_permissions')
					.select('role_id')
					.eq('permission', 'tickets.view_all')
			]);

		const memberSet = new Set((deptMembers ?? []).map((m) => m.user_id));
		const handleRoles = new Set((handlePerms ?? []).map((r) => r.role_id));
		const viewAllRoles = new Set((viewAllPerms ?? []).map((r) => r.role_id));

		const { data: profiles } = await admin
			.from('profiles')
			.select('id, full_name, role_id')
			.eq('status', 'active')
			.order('full_name', { ascending: true });

		return (profiles ?? [])
			.filter((p) => {
				const eligible =
					viewAllRoles.has(p.role_id) ||
					(handleRoles.has(p.role_id) && memberSet.has(p.id));
				if (!eligible) return false;
				return canAssign || p.id === viewerId;
			})
			.map((p) => ({ id: p.id, full_name: p.full_name }));
	} catch {
		return [];
	}
}

async function loadTransferDepartments(
	supabase: App.Locals['supabase'],
	currentDepartmentId: string
): Promise<Array<{ id: string; name: string; categories: Array<{ id: number; name: string }> }>> {
	const [{ data: depts }, { data: cats }] = await Promise.all([
		supabase
			.from('departments')
			.select('id, name')
			.eq('is_active', true)
			.neq('id', currentDepartmentId)
			.order('sort_order', { ascending: true })
			.order('name', { ascending: true }),
		supabase
			.from('categories')
			.select('id, department_id, name')
			.eq('is_active', true)
			.order('sort_order', { ascending: true })
			.order('name', { ascending: true })
	]);

	const catMap = new Map<string, Array<{ id: number; name: string }>>();
	for (const c of cats ?? []) {
		const list = catMap.get(c.department_id) ?? [];
		list.push({ id: c.id, name: c.name });
		catMap.set(c.department_id, list);
	}

	return (depts ?? [])
		.map((d) => ({
			id: d.id,
			name: d.name,
			categories: catMap.get(d.id) ?? []
		}))
		.filter((d) => d.categories.length > 0);
}

export const actions: Actions = {
	update: async ({ request, locals, params }) => {
		const profile = await requireActiveUser(locals);
		const ref = params.ref.toUpperCase();
		const formData = await request.formData();

		const parsed = ticketUpdateSchema.safeParse({
			status: String(formData.get('status') ?? ''),
			priority: String(formData.get('priority') ?? ''),
			assignee_id: String(formData.get('assignee_id') ?? ''),
			expected_updated_at: String(formData.get('expected_updated_at') ?? ''),
			reply_body: String(formData.get('reply_body') ?? ''),
			resolution_note: String(formData.get('resolution_note') ?? '')
		});

		if (!parsed.success) {
			return fail(400, {
				updateError: parsed.error.issues[0]?.message ?? 'Invalid update.'
			});
		}

		const { data: current, error: fetchErr } = await locals.supabase
			.from('tickets')
			.select(
				'id, ref, requester_id, department_id, subject, status, priority, assignee_id, updated_at, assignee:profiles!tickets_assignee_id_fkey(id, full_name)'
			)
			.eq('ref', ref)
			.single();

		if (fetchErr || !current) {
			error(404, 'Ticket not found.');
		}

		if (!canHandleDepartment(profile, current.department_id)) {
			error(403, 'You do not have permission to manage tickets in this department.');
		}

		const resolution = resolveTicketUpdate({
			currentStatus: current.status as TicketStatus,
			currentAssigneeId: current.assignee_id,
			requestedStatus: parsed.data.status,
			requestedAssigneeId: parsed.data.assignee_id,
			actorId: profile.id,
			replyBody: parsed.data.reply_body
		});

		if (!resolution.ok) {
			return fail(400, { updateError: resolution.error });
		}

		const prevAssignee = current.assignee as unknown as {
			id: string;
			full_name: string;
		} | null;

		let nextAssigneeName: string | null = prevAssignee?.full_name ?? null;

		if (resolution.assigneeId !== current.assignee_id) {
			const assignGuard = canAssignTarget({
				actorId: profile.id,
				canAssign: hasPermission(profile, 'tickets.assign'),
				currentAssigneeId: current.assignee_id,
				targetAssigneeId: resolution.assigneeId
			});

			if (!assignGuard.ok) {
				return fail(403, { updateError: assignGuard.error });
			}

			if (resolution.assigneeId === null) {
				nextAssigneeName = null;
			} else {
				const { data: targetProfile } = await locals.supabase
					.from('profiles')
					.select('id, full_name, status')
					.eq('id', resolution.assigneeId)
					.single();

				if (!targetProfile || targetProfile.status !== 'active') {
					return fail(400, { updateError: 'Selected assignee is not an active user.' });
				}

				nextAssigneeName = targetProfile.full_name;
			}
		}

		const { data: updated, error: updateErr } = await locals.supabase
			.from('tickets')
			.update({
				status: resolution.status,
				priority: parsed.data.priority,
				assignee_id: resolution.assigneeId
			})
			.eq('id', current.id)
			.eq('updated_at', parsed.data.expected_updated_at)
			.select('id, status, updated_at')
			.maybeSingle();

		if (updateErr) {
			logError('ticket.update', updateErr, { ticketRef: current.ref });
			return fail(400, { updateError: updateErr.message });
		}

		if (!updated) {
			return fail(409, {
				conflict: true,
				updateError: 'This ticket was changed by someone else. Reload to see the latest version.'
			});
		}

		// Record immutable audit trail
		const auditEntries: AuditEntryInput[] = [];

		if (resolution.assigneeId !== current.assignee_id) {
			const assignmentAudit = buildAssignmentAudit({
				actorName: profile.full_name,
				ticketRef: current.ref,
				fromName: prevAssignee?.full_name ?? null,
				toName: nextAssigneeName
			});
			if (assignmentAudit) {
				auditEntries.push({
					actorId: profile.id,
					actorName: profile.full_name,
					action: assignmentAudit.action,
					entityType: 'ticket',
					entityId: current.id,
					entityLabel: current.ref,
					summary: assignmentAudit.summary,
					metadata: {
						ticket_ref: current.ref,
						from_assignee_id: current.assignee_id,
						from_assignee_name: prevAssignee?.full_name ?? null,
						to_assignee_id: resolution.assigneeId,
						to_assignee_name: nextAssigneeName
					}
				});
			}
		}

		if (resolution.status !== current.status) {
			auditEntries.push({
				actorId: profile.id,
				actorName: profile.full_name,
				action: 'ticket.status_changed',
				entityType: 'ticket',
				entityId: current.id,
				entityLabel: current.ref,
				summary: buildStatusAuditSummary({
					actorName: profile.full_name,
					ticketRef: current.ref,
					fromStatus: current.status as TicketStatus,
					toStatus: resolution.status
				}),
				metadata: {
					ticket_ref: current.ref,
					from_status: current.status,
					to_status: resolution.status
				}
			});
		}

		if (parsed.data.priority !== current.priority) {
			auditEntries.push({
				actorId: profile.id,
				actorName: profile.full_name,
				action: 'ticket.priority_changed',
				entityType: 'ticket',
				entityId: current.id,
				entityLabel: current.ref,
				summary: buildPriorityAuditSummary({
					actorName: profile.full_name,
					ticketRef: current.ref,
					fromPriority: current.priority as TicketPriority,
					toPriority: parsed.data.priority
				}),
				metadata: {
					ticket_ref: current.ref,
					from_priority: current.priority,
					to_priority: parsed.data.priority
				}
			});
		}

		await recordAuditLogs(locals.supabase, auditEntries);

		// Post public message if entering waiting_on_requester or resolved
		const enteringWaiting =
			resolution.status === 'waiting_on_requester' && current.status !== 'waiting_on_requester';
		const enteringResolved = resolution.status === 'resolved' && current.status !== 'resolved';

		const notificationsToSend = [];

		if (
			resolution.assigneeId &&
			resolution.assigneeId !== current.assignee_id &&
			resolution.assigneeId !== profile.id
		) {
			notificationsToSend.push({
				userId: resolution.assigneeId,
				ticketId: current.id,
				type: 'ticket.assigned' as const,
				title: `Assigned to ${current.ref}`,
				body: `${profile.full_name} assigned "${current.subject}" to you.`
			});
		}

		if (enteringWaiting || enteringResolved) {
			const messageBody = enteringWaiting
				? parsed.data.reply_body
				: parsed.data.resolution_note || DEFAULT_RESOLUTION_NOTE;

			const { error: msgErr } = await locals.supabase.from('ticket_messages').insert({
				ticket_id: current.id,
				author_id: profile.id,
				body: messageBody,
				is_internal: false
			});

			if (msgErr) {
				logError('ticket.update-message', msgErr, { ticketRef: current.ref });
				return fail(500, {
					updateError: 'Status saved, but the message was not saved. Please post your reply below.'
				});
			}

			if (current.requester_id && current.requester_id !== profile.id) {
				notificationsToSend.push({
					userId: current.requester_id,
					ticketId: current.id,
					type: enteringResolved ? ('ticket.resolved' as const) : ('ticket.replied' as const),
					title: enteringResolved
						? `${current.ref} marked as resolved`
						: `Action needed on ${current.ref}`,
					body: `${profile.full_name}: ${messageBody.slice(0, 200)}`
				});
			}
		} else if (
			resolution.status !== current.status &&
			current.requester_id &&
			current.requester_id !== profile.id
		) {
			notificationsToSend.push({
				userId: current.requester_id,
				ticketId: current.id,
				type: 'ticket.status_changed' as const,
				title: `${current.ref} status updated`,
				body: `${profile.full_name} updated your ticket "${current.subject}" to ${resolution.status.replace(/_/g, ' ')}.`
			});
		}

		await createNotifications(notificationsToSend);

		return { updated: true };
	},

	transfer: async ({ request, locals, params }) => {
		const profile = await requireActiveUser(locals);
		const ref = params.ref.toUpperCase();
		const formData = await request.formData();

		const parsed = ticketTransferSchema.safeParse({
			department_id: String(formData.get('department_id') ?? ''),
			category_id: String(formData.get('category_id') ?? ''),
			reason: String(formData.get('reason') ?? ''),
			expected_updated_at: String(formData.get('expected_updated_at') ?? '')
		});

		if (!parsed.success) {
			return fail(400, {
				transferError: parsed.error.issues[0]?.message ?? 'Choose a target department and category.'
			});
		}

		const { data: current } = await locals.supabase
			.from('tickets')
			.select('id, ref, requester_id, department_id, subject, status, updated_at, departments(name)')
			.eq('ref', ref)
			.single();

		if (!current) error(404, 'Ticket not found.');

		if (
			!canHandleDepartment(profile, current.department_id) ||
			!hasPermission(profile, 'tickets.transfer')
		) {
			error(403, 'You do not have permission to transfer this ticket.');
		}

		if (current.status === 'resolved') {
			return fail(400, { transferError: 'Reopen the ticket before transferring it.' });
		}

		if (parsed.data.department_id === current.department_id) {
			return fail(400, { transferError: 'Ticket is already in that department.' });
		}

		const [{ data: targetDept }, { data: targetCat }] = await Promise.all([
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

		if (!targetDept || !targetDept.is_active) {
			return fail(400, { transferError: 'Choose an active target department.' });
		}
		if (!targetCat || !targetCat.is_active || targetCat.department_id !== targetDept.id) {
			return fail(400, { transferError: 'Choose an active category in the target department.' });
		}

		const { data: updated, error: updateErr } = await locals.supabase
			.from('tickets')
			.update({
				department_id: targetDept.id,
				category_id: targetCat.id,
				assignee_id: null,
				status: 'new'
			})
			.eq('id', current.id)
			.eq('updated_at', parsed.data.expected_updated_at)
			.select('id')
			.maybeSingle();

		if (updateErr) {
			logError('ticket.transfer', updateErr, { ticketRef: current.ref });
			return fail(400, { transferError: updateErr.message });
		}
		if (!updated) {
			return fail(409, {
				transferError: 'This ticket was changed by someone else. Reload and try again.'
			});
		}

		const fromDept = (current.departments as unknown as { name: string } | null)?.name ?? 'Previous department';
		const reasonSuffix = parsed.data.reason ? ` Reason: ${parsed.data.reason}` : '';

		try {
			const admin = getSupabaseAdmin();
			await admin.from('ticket_messages').insert({
				ticket_id: current.id,
				author_id: null,
				body: `Ticket transferred from ${fromDept} to ${targetDept.name} (${targetCat.name}) by ${profile.full_name}.${reasonSuffix}`,
				is_internal: false
			});
		} catch (err) {
			logError('ticket.transfer-msg', err, { ticketRef: current.ref });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: profile.id,
				actorName: profile.full_name,
				action: 'ticket.transferred',
				entityType: 'ticket',
				entityId: current.id,
				entityLabel: current.ref,
				summary: buildTransferAuditSummary({
					actorName: profile.full_name,
					ticketRef: current.ref,
					fromDepartment: fromDept,
					toDepartment: targetDept.name
				}),
				metadata: {
					ticket_ref: current.ref,
					from_department_id: current.department_id,
					from_department_name: fromDept,
					to_department_id: targetDept.id,
					to_department_name: targetDept.name,
					reason: parsed.data.reason || null
				}
			}
		]);

		await notifyDepartmentMembers({
			departmentId: targetDept.id,
			excludeUserId: profile.id,
			ticketId: current.id,
			type: 'ticket.transferred',
			title: `${current.ref} transferred to ${targetDept.name}`,
			body: `${current.subject}${reasonSuffix}`
		});

		if (current.requester_id && current.requester_id !== profile.id) {
			await createNotifications([
				{
					userId: current.requester_id,
					ticketId: current.id,
					type: 'ticket.transferred',
					title: `${current.ref} routed to ${targetDept.name}`,
					body: `Your ticket was transferred from ${fromDept} to ${targetDept.name}.`
				}
			]);
		}

		return { transferred: true };
	},

	reopen: async ({ request, locals, params }) => {
		const profile = await requireActiveUser(locals);
		const ref = params.ref.toUpperCase();
		const formData = await request.formData();
		const expectedUpdatedAt = String(formData.get('expected_updated_at') ?? '');

		const { data: current } = await locals.supabase
			.from('tickets')
			.select('id, ref, requester_id, department_id, subject, status, assignee_id')
			.eq('ref', ref)
			.single();

		if (!current) error(404, 'Ticket not found.');

		const isHandler = canHandleDepartment(profile, current.department_id);
		const isRequester = current.requester_id === profile.id;
		if (!isHandler && !isRequester) {
			error(403, 'You do not have permission to reopen this ticket.');
		}
		if (current.status !== 'resolved') {
			return fail(400, { updateError: 'Only resolved tickets can be reopened.' });
		}

		const updatePayload: { status: TicketStatus; assignee_id?: string | null } = {
			status: 'in_progress'
		};
		if (isHandler && current.assignee_id === null) {
			updatePayload.assignee_id = profile.id;
		}

		const { data: updated, error: updateErr } = await locals.supabase
			.from('tickets')
			.update(updatePayload)
			.eq('id', current.id)
			.eq('updated_at', expectedUpdatedAt)
			.select('id')
			.maybeSingle();

		if (updateErr) {
			logError('ticket.reopen', updateErr, { ticketRef: current.ref });
			return fail(400, { updateError: updateErr.message });
		}
		if (!updated) {
			return fail(409, {
				conflict: true,
				updateError: 'This ticket was changed by someone else. Reload to see the latest version.'
			});
		}

		try {
			const admin = getSupabaseAdmin();
			await admin.from('ticket_messages').insert({
				ticket_id: current.id,
				author_id: null,
				body: `Ticket reopened by ${profile.full_name}.`,
				is_internal: false
			});
		} catch (err) {
			logError('ticket.reopen-msg', err, { ticketRef: current.ref });
		}

		await recordAuditLogs(locals.supabase, [
			{
				actorId: profile.id,
				actorName: profile.full_name,
				action: 'ticket.reopened',
				entityType: 'ticket',
				entityId: current.id,
				entityLabel: current.ref,
				summary: `${profile.full_name} reopened ${current.ref}`,
				metadata: { ticket_ref: current.ref }
			}
		]);

		// Notify the other party
		if (isRequester) {
			if (current.assignee_id && current.assignee_id !== profile.id) {
				await createNotifications([
					{
						userId: current.assignee_id,
						ticketId: current.id,
						type: 'ticket.reopened',
						title: `${current.ref} reopened by requester`,
						body: `${profile.full_name} reopened "${current.subject}".`
					}
				]);
			} else {
				await notifyDepartmentMembers({
					departmentId: current.department_id,
					excludeUserId: profile.id,
					ticketId: current.id,
					type: 'ticket.reopened',
					title: `${current.ref} reopened`,
					body: `${profile.full_name} reopened "${current.subject}".`
				});
			}
		} else if (current.requester_id && current.requester_id !== profile.id) {
			await createNotifications([
				{
					userId: current.requester_id,
					ticketId: current.id,
					type: 'ticket.reopened',
					title: `${current.ref} reopened`,
					body: `${profile.full_name} reopened your ticket "${current.subject}".`
				}
			]);
		}

		return { reopened: true };
	},

	note: async ({ request, locals, params }) => {
		const profile = await requireActiveUser(locals);
		const ref = params.ref.toUpperCase();
		const formData = await request.formData();

		const parsed = noteSchema.safeParse({ body: String(formData.get('body') ?? '') });
		if (!parsed.success) {
			return fail(400, {
				composerError: parsed.error.issues[0]?.message ?? 'Write a note (1–5,000 characters).',
				composerMode: 'note' as const
			});
		}

		const { data: ticket } = await locals.supabase
			.from('tickets')
			.select('id, department_id')
			.eq('ref', ref)
			.single();
		if (!ticket) error(404, 'Ticket not found.');

		if (!canHandleDepartment(profile, ticket.department_id)) {
			error(403, 'Only department handlers can add internal notes.');
		}

		const { error: insertErr } = await locals.supabase.from('ticket_messages').insert({
			ticket_id: ticket.id,
			author_id: profile.id,
			body: parsed.data.body,
			is_internal: true
		});

		if (insertErr) {
			logError('ticket.add-note', insertErr, { ticketRef: ref });
			return fail(500, {
				composerError: 'Could not save note. Please try again.',
				composerMode: 'note' as const
			});
		}

		return { noteAdded: true };
	},

	reply: async ({ request, locals, params }) => {
		const profile = await requireActiveUser(locals);
		const ref = params.ref.toUpperCase();
		const formData = await request.formData();

		const parsed = replySchema.safeParse({ body: String(formData.get('body') ?? '') });
		if (!parsed.success) {
			return fail(400, {
				composerError: parsed.error.issues[0]?.message ?? 'Write a reply (1–5,000 characters).',
				composerMode: 'reply' as const
			});
		}

		const { data: ticket } = await locals.supabase
			.from('tickets')
			.select('id, ref, requester_id, department_id, subject, status, assignee_id')
			.eq('ref', ref)
			.single();
		if (!ticket) error(404, 'Ticket not found.');

		const isHandler = canHandleDepartment(profile, ticket.department_id);
		const isRequester = ticket.requester_id === profile.id;

		if (!isHandler && !isRequester) {
			error(403, 'You do not have permission to reply to this ticket.');
		}

		const { error: insertErr } = await locals.supabase.from('ticket_messages').insert({
			ticket_id: ticket.id,
			author_id: profile.id,
			body: parsed.data.body,
			is_internal: false
		});

		if (insertErr) {
			logError('ticket.reply', insertErr, { ticketRef: ref });
			return fail(500, {
				composerError: 'Could not save reply. Please try again.',
				composerMode: 'reply' as const
			});
		}

		// If the requester replies while waiting_on_requester, auto-move ticket back to in_progress
		if (isRequester && !isHandler && ticket.status === 'waiting_on_requester') {
			await locals.supabase
				.from('tickets')
				.update({ status: 'in_progress' })
				.eq('id', ticket.id);
		}

		// Send in-app notification to the other side
		if (isHandler && ticket.requester_id && ticket.requester_id !== profile.id) {
			await createNotifications([
				{
					userId: ticket.requester_id,
					ticketId: ticket.id,
					type: 'ticket.replied',
					title: `New reply on ${ticket.ref}`,
					body: `${profile.full_name}: ${parsed.data.body.slice(0, 200)}`
				}
			]);
		} else if (isRequester) {
			if (ticket.assignee_id && ticket.assignee_id !== profile.id) {
				await createNotifications([
					{
						userId: ticket.assignee_id,
						ticketId: ticket.id,
						type: 'ticket.replied',
						title: `Requester replied on ${ticket.ref}`,
						body: `${profile.full_name}: ${parsed.data.body.slice(0, 200)}`
					}
				]);
			} else {
				await notifyDepartmentMembers({
					departmentId: ticket.department_id,
					excludeUserId: profile.id,
					ticketId: ticket.id,
					type: 'ticket.replied',
					title: `Requester replied on ${ticket.ref}`,
					body: `${profile.full_name}: ${parsed.data.body.slice(0, 200)}`
				});
			}
		}

		return { replySent: true };
	}
};
