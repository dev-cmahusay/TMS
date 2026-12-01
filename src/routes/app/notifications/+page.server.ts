import { fail } from '@sveltejs/kit';
import type { NotificationType } from '$lib/database.types';
import { requireActiveUser } from '$lib/server/auth';
import { logError } from '$lib/server/log';
import type { Actions, PageServerLoad } from './$types';

export interface NotificationItem {
	id: string;
	ticket_id: string | null;
	ticket_ref: string | null;
	type: NotificationType;
	title: string;
	body: string;
	is_read: boolean;
	created_at: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const load: PageServerLoad = async ({ locals, parent }) => {
	const { profile } = await parent();

	const { data: rows, error: loadErr } = await locals.supabase
		.from('notifications')
		.select('id, ticket_id, type, title, body, is_read, created_at, tickets(ref)')
		.eq('user_id', profile.id)
		.order('created_at', { ascending: false })
		.limit(100);

	if (loadErr) {
		logError('notifications.load', loadErr);
		return { notifications: [] as NotificationItem[] };
	}

	const notifications: NotificationItem[] = (rows ?? []).map((r) => {
		const t = r.tickets as unknown as { ref: string } | null;
		return {
			id: r.id,
			ticket_id: r.ticket_id,
			ticket_ref: t?.ref ?? null,
			type: r.type as NotificationType,
			title: r.title,
			body: r.body,
			is_read: r.is_read,
			created_at: r.created_at
		};
	});

	return { notifications };
};

export const actions: Actions = {
	markRead: async ({ request, locals }) => {
		const profile = await requireActiveUser(locals);
		const formData = await request.formData();
		const id = String(formData.get('id') ?? '');

		if (!UUID_RE.test(id)) return fail(400, { error: 'Invalid notification.' });

		await locals.supabase
			.from('notifications')
			.update({ is_read: true })
			.eq('id', id)
			.eq('user_id', profile.id);

		return { marked: true };
	},

	markAllRead: async ({ locals }) => {
		const profile = await requireActiveUser(locals);

		await locals.supabase
			.from('notifications')
			.update({ is_read: true })
			.eq('user_id', profile.id)
			.eq('is_read', false);

		return { markedAll: true };
	}
};
