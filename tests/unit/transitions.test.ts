import { describe, expect, it } from 'vitest';
import {
	canAssignTarget,
	isTransitionAllowed,
	resolveTicketUpdate
} from '../../src/lib/tickets/transitions';
import { TICKET_STATUSES, type TicketStatus } from '../../src/lib/ui/status';

describe('ticket status transition matrix', () => {
	const expected: Record<TicketStatus, TicketStatus[]> = {
		new: ['new', 'assigned', 'in_progress', 'waiting_on_requester', 'resolved'],
		assigned: ['new', 'assigned', 'in_progress', 'waiting_on_requester', 'resolved'],
		in_progress: ['new', 'assigned', 'in_progress', 'waiting_on_requester', 'resolved'],
		waiting_on_requester: ['new', 'in_progress', 'waiting_on_requester', 'resolved'],
		resolved: ['in_progress', 'resolved']
	};

	it('matches every cell of the transition table', () => {
		for (const from of TICKET_STATUSES) {
			for (const to of TICKET_STATUSES) {
				expect(isTransitionAllowed(from, to), `${from} -> ${to}`).toBe(expected[from].includes(to));
			}
		}
	});

	it('auto-moves new -> assigned when an assignee is chosen', () => {
		const res = resolveTicketUpdate({
			currentStatus: 'new',
			currentAssigneeId: null,
			requestedStatus: 'new',
			requestedAssigneeId: 'staff-1',
			actorId: 'staff-2',
			replyBody: ''
		});
		expect(res).toEqual({ ok: true, status: 'assigned', assigneeId: 'staff-1' });
	});

	it('auto-assigns actor when moving new -> in_progress without assignee', () => {
		const res = resolveTicketUpdate({
			currentStatus: 'new',
			currentAssigneeId: null,
			requestedStatus: 'in_progress',
			requestedAssigneeId: null,
			actorId: 'staff-2',
			replyBody: ''
		});
		expect(res).toEqual({ ok: true, status: 'in_progress', assigneeId: 'staff-2' });
	});

	it('moves ticket to new when unassigned', () => {
		const res = resolveTicketUpdate({
			currentStatus: 'in_progress',
			currentAssigneeId: 'staff-1',
			requestedStatus: 'in_progress',
			requestedAssigneeId: null,
			actorId: 'staff-1',
			replyBody: ''
		});
		expect(res).toEqual({ ok: true, status: 'new', assigneeId: null });
	});

	it('requires a reply when entering waiting_on_requester', () => {
		const res = resolveTicketUpdate({
			currentStatus: 'in_progress',
			currentAssigneeId: 'staff-1',
			requestedStatus: 'waiting_on_requester',
			requestedAssigneeId: 'staff-1',
			actorId: 'staff-1',
			replyBody: '   '
		});
		expect(res).toEqual({
			ok: false,
			error: 'Add a reply telling the requester what you need.'
		});
	});

	it('rejects changing assignee while resolved', () => {
		const res = resolveTicketUpdate({
			currentStatus: 'resolved',
			currentAssigneeId: 'staff-1',
			requestedStatus: 'resolved',
			requestedAssigneeId: 'staff-2',
			actorId: 'staff-2',
			replyBody: ''
		});
		expect(res).toEqual({
			ok: false,
			error: 'Reopen the ticket to change the assignee.'
		});
	});

	it('rejects resolved -> waiting_on_requester with friendly message', () => {
		const res = resolveTicketUpdate({
			currentStatus: 'resolved',
			currentAssigneeId: 'staff-1',
			requestedStatus: 'waiting_on_requester',
			requestedAssigneeId: 'staff-1',
			actorId: 'staff-1',
			replyBody: 'Need info'
		});
		expect(res).toEqual({
			ok: false,
			error: "You can't move a ticket from Resolved to Waiting on requester."
		});
	});
});

describe('canAssignTarget permission guard', () => {
	it('blocks a handler without tickets.assign from assigning an unassigned ticket to someone else', () => {
		expect(
			canAssignTarget({
				actorId: 'staff-1',
				canAssign: false,
				currentAssigneeId: null,
				targetAssigneeId: 'staff-2'
			})
		).toEqual({
			ok: false,
			error: 'You can only claim unassigned tickets for yourself.'
		});
	});

	it('blocks a handler without tickets.assign from reassigning or unassigning', () => {
		expect(
			canAssignTarget({
				actorId: 'staff-1',
				canAssign: false,
				currentAssigneeId: 'staff-1',
				targetAssigneeId: null
			})
		).toEqual({
			ok: false,
			error: 'You do not have permission to reassign or unassign a ticket.'
		});

		expect(
			canAssignTarget({
				actorId: 'staff-1',
				canAssign: false,
				currentAssigneeId: 'staff-2',
				targetAssigneeId: 'staff-1'
			})
		).toEqual({
			ok: false,
			error: 'You do not have permission to reassign or unassign a ticket.'
		});
	});

	it('allows a handler without tickets.assign to self-claim an unassigned ticket', () => {
		expect(
			canAssignTarget({
				actorId: 'staff-1',
				canAssign: false,
				currentAssigneeId: null,
				targetAssigneeId: 'staff-1'
			})
		).toEqual({ ok: true });
	});

	it('allows a handler without tickets.assign to keep the current assignee untouched', () => {
		expect(
			canAssignTarget({
				actorId: 'staff-1',
				canAssign: false,
				currentAssigneeId: 'staff-2',
				targetAssigneeId: 'staff-2'
			})
		).toEqual({ ok: true });
	});

	it('allows a user with tickets.assign to assign, reassign, or unassign any ticket', () => {
		expect(
			canAssignTarget({
				actorId: 'lead-1',
				canAssign: true,
				currentAssigneeId: null,
				targetAssigneeId: 'staff-2'
			})
		).toEqual({ ok: true });

		expect(
			canAssignTarget({
				actorId: 'lead-1',
				canAssign: true,
				currentAssigneeId: 'staff-1',
				targetAssigneeId: 'staff-2'
			})
		).toEqual({ ok: true });

		expect(
			canAssignTarget({
				actorId: 'lead-1',
				canAssign: true,
				currentAssigneeId: 'staff-1',
				targetAssigneeId: null
			})
		).toEqual({ ok: true });
	});
});
