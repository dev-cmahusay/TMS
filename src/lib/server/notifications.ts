import type { NotificationType } from '$lib/database.types';
import { logError } from '$lib/server/log';
import { getSupabaseAdmin } from '$lib/server/supabase-admin';

export interface NotificationInput {
	userId: string;
	ticketId?: string | null;
	type: NotificationType;
	title: string;
	body: string;
}

/**
 * Inserts one or more in-app notifications via service_role.
 * Never throws so ticket actions succeed even if notification delivery fails.
 */
export async function createNotifications(items: NotificationInput[]): Promise<void> {
	if (items.length === 0) return;

	// Deduplicate by (userId, ticketId, type) to avoid double-notifying the same person
	const seen = new Set<string>();
	const rows = [];
	for (const item of items) {
		const key = `${item.userId}:${item.ticketId ?? ''}:${item.type}`;
		if (seen.has(key)) continue;
		seen.add(key);
		rows.push({
			user_id: item.userId,
			ticket_id: item.ticketId ?? null,
			type: item.type,
			title: item.title.slice(0, 150),
			body: item.body.slice(0, 500),
			is_read: false
		});
	}

	if (rows.length === 0) return;

	try {
		const admin = getSupabaseAdmin();
		const { error } = await admin.from('notifications').insert(rows);
		if (error) {
			logError('notifications.insert', error, { count: rows.length });
		}
	} catch (err) {
		logError('notifications.insert', err, { count: rows.length });
	}
}

/**
 * Notifies active members assigned to a department (excluding the actor who triggered the event).
 */
export async function notifyDepartmentMembers(input: {
	departmentId: string;
	excludeUserId?: string | null;
	ticketId: string;
	type: NotificationType;
	title: string;
	body: string;
}): Promise<void> {
	try {
		const admin = getSupabaseAdmin();
		const { data: rows, error } = await admin
			.from('user_departments')
			.select('user_id, profiles!inner(status)')
			.eq('department_id', input.departmentId)
			.eq('profiles.status', 'active');

		if (error || !rows) {
			if (error) logError('notifications.dept-lookup', error, { departmentId: input.departmentId });
			return;
		}

		const recipients = rows
			.map((r) => r.user_id)
			.filter((uid) => uid && uid !== input.excludeUserId);

		await createNotifications(
			recipients.map((userId) => ({
				userId,
				ticketId: input.ticketId,
				type: input.type,
				title: input.title,
				body: input.body
			}))
		);
	} catch (err) {
		logError('notifications.dept-notify', err, { departmentId: input.departmentId });
	}
}
