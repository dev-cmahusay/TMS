<script lang="ts">
	import { enhance } from '$app/forms';
	import { getAuditActionMeta } from '$lib/audit/format';
	import Alert from '$lib/components/ui/Alert.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Select from '$lib/components/ui/Select.svelte';
	import Textarea from '$lib/components/ui/Textarea.svelte';
	import { allowedStatusOptions } from '$lib/tickets/transitions';
	import {
		getPriorityLabel,
		getStatusLabel,
		TICKET_PRIORITIES,
		type TicketPriority,
		type TicketStatus
	} from '$lib/ui/status';
	import { formatAbsoluteManila, formatRelativeManila } from '$lib/utils/format-date';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let selectedStatus = $state<TicketStatus>('new');
	let selectedPriority = $state<TicketPriority>('normal');
	let selectedAssignee = $state('');
	let replyForWaiting = $state('');
	let resolutionNote = $state('');
	let saving = $state(false);
	let reopening = $state(false);

	// Transfer state
	let showTransfer = $state(false);
	let transferDeptId = $state('');
	let transferCategoryId = $state('');
	let transferReason = $state('');
	let transferring = $state(false);

	// Thread composer state (handlers default to internal note; requesters only post public replies)
	let composerMode = $state<'note' | 'reply'>('note');
	let composerBody = $state('');
	let posting = $state(false);

	$effect(() => {
		selectedStatus = data.ticket.status;
		selectedPriority = data.ticket.priority;
		selectedAssignee = data.ticket.assignee_id ?? '';
		composerMode = data.permissions.isHandler ? 'note' : 'reply';
	});

	const statusChoices = $derived(
		allowedStatusOptions(data.ticket.status).filter(
			(s) => data.permissions.canAssign || data.ticket.assignee_id === null || s !== 'new'
		)
	);
	const currentAssigneeMissingFromList = $derived(
		Boolean(
			data.ticket.assignee_id &&
				data.ticket.assignee_name &&
				!data.assignableStaff.some((s) => s.id === data.ticket.assignee_id)
		)
	);
	const enteringWaiting = $derived(
		selectedStatus === 'waiting_on_requester' && data.ticket.status !== 'waiting_on_requester'
	);
	const enteringResolved = $derived(
		selectedStatus === 'resolved' && data.ticket.status !== 'resolved'
	);

	const selectedTransferDept = $derived(
		data.transferDepartments.find((d) => d.id === transferDeptId) ?? null
	);

	const backHref = $derived(data.permissions.isDeptStaff ? '/app/tickets' : '/app/my-tickets');
	const backLabel = $derived(data.permissions.isDeptStaff ? 'Back to queue' : 'Back to my tickets');
</script>

<svelte:head>
	<title>{data.ticket.ref} — {data.ticket.subject} — TMS Portal</title>
</svelte:head>

<PageHeader
	title={data.ticket.subject}
	subtitle="{data.ticket.category_name} · Submitted by {data.ticket.requester_name} · {formatAbsoluteManila(data.ticket.created_at)}"
	{backHref}
	{backLabel}
>
	{#snippet meta()}
		<span class="font-mono text-sm font-bold text-primary">{data.ticket.ref}</span>
		<Badge variant="neutral">{data.ticket.department_name}</Badge>
		<Badge status={data.ticket.status} />
		{#if data.permissions.isDeptStaff}
			<Badge priority={data.ticket.priority} />
		{/if}
	{/snippet}
	{#snippet actions()}
		{#if data.ticket.status === 'resolved' && (data.permissions.isHandler || data.permissions.isRequester)}
			<form
				method="POST"
				action="?/reopen"
				use:enhance={() => {
					reopening = true;
					return async ({ update }) => {
						await update({ reset: false });
						reopening = false;
					};
				}}
			>
				<input type="hidden" name="expected_updated_at" value={data.ticket.updated_at} />
				<Button type="submit" variant="secondary" loading={reopening}>
					{reopening ? 'Reopening…' : 'Reopen ticket'}
				</Button>
			</form>
		{/if}
	{/snippet}
</PageHeader>

<div class="grid gap-6 lg:grid-cols-12">
	<!-- Main column: Description, Attachments, Conversation Thread -->
	<div class="space-y-6 lg:col-span-8">
		<Card>
			<h2 class="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Description</h2>
			<p class="whitespace-pre-wrap text-sm leading-relaxed text-text">{data.ticket.description}</p>

			{#if data.attachments.length > 0}
				<div class="mt-5 border-t border-border pt-4">
					<h3 class="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
						Attachments ({data.attachments.length})
					</h3>
					<div class="flex flex-wrap gap-3">
						{#each data.attachments as att (att.id)}
							{#if att.url}
								<a
									href={att.url}
									target="_blank"
									rel="noopener noreferrer"
									class="block overflow-hidden rounded-md border border-border bg-surface-subtle hover:border-primary"
								>
									<img
										src={att.url}
										alt="Ticket attachment"
										class="h-24 w-24 object-cover"
									/>
								</a>
							{:else}
								<div class="flex h-24 w-24 items-center justify-center rounded-md border border-border bg-surface-subtle p-2 text-center text-xs text-muted">
									Image unavailable
								</div>
							{/if}
						{/each}
					</div>
				</div>
			{/if}
		</Card>

		<!-- Conversation thread -->
		<Card>
			<h2 class="mb-4 text-base font-semibold text-text">Conversation</h2>

			{#if data.messages.length === 0}
				<p class="py-4 text-sm text-muted">No messages yet.</p>
			{:else}
				<div class="space-y-3">
					{#each data.messages as msg (msg.id)}
						<div
							class="rounded-md border p-3.5 text-sm {msg.is_internal
								? 'border-warning/40 bg-note-bg'
								: msg.author_id === null
									? 'border-border bg-surface-subtle'
									: 'border-border bg-surface'}"
						>
							<div class="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
								<div class="flex flex-wrap items-center gap-2">
									<span class="font-semibold text-text">
										{msg.author_name ?? 'System'}
									</span>
									{#if msg.is_internal}
										<Badge variant="warning">Internal note — hidden from requester</Badge>
									{:else if msg.author_id === null}
										<Badge variant="neutral">System</Badge>
									{:else if msg.is_from_requester}
										<Badge variant="neutral">Requester</Badge>
									{:else}
										<Badge variant="info">{data.ticket.department_name}</Badge>
									{/if}
								</div>
								<span class="text-muted" title={formatAbsoluteManila(msg.created_at)}>
									{formatRelativeManila(msg.created_at)}
								</span>
							</div>
							<p class="whitespace-pre-wrap text-text">{msg.body}</p>
						</div>
					{/each}
				</div>
			{/if}

			<!-- In-app message composer -->
			{#if data.permissions.isHandler || data.permissions.isRequester}
				<div class="mt-6 border-t border-border pt-5">
					{#if form?.composerError}
						<Alert variant="danger" class="mb-3">{form.composerError}</Alert>
					{:else if form?.noteAdded}
						<Alert variant="success" class="mb-3">Internal note added.</Alert>
					{:else if form?.replySent}
						<Alert variant="success" class="mb-3">Reply posted in the ticket thread.</Alert>
					{/if}

					{#if data.permissions.isHandler}
						<div class="mb-3 flex gap-2">
							<Button
								type="button"
								size="sm"
								variant={composerMode === 'note' ? 'primary' : 'secondary'}
								onclick={() => (composerMode = 'note')}
							>
								Internal note
							</Button>
							<Button
								type="button"
								size="sm"
								variant={composerMode === 'reply' ? 'primary' : 'secondary'}
								onclick={() => (composerMode = 'reply')}
							>
								Reply to requester
							</Button>
						</div>
					{/if}

					<form
						method="POST"
						action={composerMode === 'note' ? '?/note' : '?/reply'}
						class="space-y-3"
						use:enhance={() => {
							posting = true;
							return async ({ update, result }) => {
								await update({ reset: false });
								if (result.type === 'success') {
									composerBody = '';
								}
								posting = false;
							};
						}}
					>
						<Field
							id="composer-body"
							label={composerMode === 'note'
								? 'Internal note (visible only to department staff)'
								: data.permissions.isHandler
									? 'Reply to requester (visible in-app)'
									: 'Add a reply'}
							required
						>
							{#snippet children(describedBy)}
								<Textarea
									id="composer-body"
									name="body"
									rows={4}
									maxlength={5000}
									required
									placeholder={composerMode === 'note'
										? 'Write an internal note for your department…'
										: 'Write your message here…'}
									bind:value={composerBody}
									aria-describedby={describedBy}
								/>
							{/snippet}
						</Field>

						<Button
							type="submit"
							variant={composerMode === 'note' ? 'secondary' : 'primary'}
							loading={posting}
						>
							{composerMode === 'note' ? 'Add internal note' : 'Post reply'}
						</Button>
					</form>
				</div>
			{/if}
		</Card>
	</div>

	<!-- Right sidebar: Details, Handler Controls, Transfer, Audit -->
	<div class="space-y-6 lg:col-span-4">
		<Card>
			<h2 class="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">Ticket Info</h2>
			<dl class="space-y-2.5 text-sm">
				<div class="flex justify-between gap-2">
					<dt class="text-muted">Department</dt>
					<dd class="font-medium text-text">{data.ticket.department_name}</dd>
				</div>
				<div class="flex justify-between gap-2">
					<dt class="text-muted">Category</dt>
					<dd class="text-text">{data.ticket.category_name}</dd>
				</div>
				<div class="flex justify-between gap-2">
					<dt class="text-muted">Requester</dt>
					<dd class="text-right text-text">
						<div>{data.ticket.requester_name}</div>
						{#if data.ticket.requester_external_id}
							<div class="font-mono text-xs text-muted">{data.ticket.requester_external_id}</div>
						{/if}
						{#if data.permissions.isDeptStaff && data.ticket.requester_contact}
							<div class="text-xs text-muted">{data.ticket.requester_contact}</div>
						{/if}
					</dd>
				</div>
				<div class="flex justify-between gap-2">
					<dt class="text-muted">Assignee</dt>
					<dd class="text-text">
						{data.ticket.assignee_name ?? 'Unassigned'}
						{#if data.ticket.assignee_inactive}
							<Badge variant="danger" class="ml-1">Inactive</Badge>
						{/if}
					</dd>
				</div>
				<div class="flex justify-between gap-2">
					<dt class="text-muted">Updated</dt>
					<dd class="text-xs text-muted" title={formatAbsoluteManila(data.ticket.updated_at)}>
						{formatRelativeManila(data.ticket.updated_at)}
					</dd>
				</div>
				{#if data.ticket.resolved_at}
					<div class="flex justify-between gap-2">
						<dt class="text-muted">Resolved</dt>
						<dd class="text-xs text-muted">{formatAbsoluteManila(data.ticket.resolved_at)}</dd>
					</div>
				{/if}
			</dl>
		</Card>

		{#if data.permissions.isHandler}
			<Card>
				<h2 class="mb-3 text-base font-semibold text-text">Manage ticket</h2>

				{#if form?.updateError}
					<Alert variant="danger" class="mb-3">{form.updateError}</Alert>
				{:else if form?.updated}
					<Alert variant="success" class="mb-3">Ticket updated.</Alert>
				{:else if form?.reopened}
					<Alert variant="success" class="mb-3">Ticket reopened.</Alert>
				{/if}

				<form
					method="POST"
					action="?/update"
					class="space-y-4"
					use:enhance={() => {
						saving = true;
						return async ({ update, result }) => {
							await update({ reset: false });
							if (result.type === 'success') {
								replyForWaiting = '';
								resolutionNote = '';
							}
							saving = false;
						};
					}}
				>
					<input type="hidden" name="expected_updated_at" value={data.ticket.updated_at} />

					<Field id="t-status" label="Status">
						{#snippet children(describedBy)}
							<Select
								id="t-status"
								name="status"
								bind:value={selectedStatus}
								aria-describedby={describedBy}
							>
								{#each statusChoices as st}
									<option value={st}>{getStatusLabel(st)}</option>
								{/each}
							</Select>
						{/snippet}
					</Field>

					<Field id="t-priority" label="Priority">
						{#snippet children(describedBy)}
							<Select
								id="t-priority"
								name="priority"
								bind:value={selectedPriority}
								aria-describedby={describedBy}
							>
								{#each TICKET_PRIORITIES as pr}
									<option value={pr}>{getPriorityLabel(pr)}</option>
								{/each}
							</Select>
						{/snippet}
					</Field>

					<Field
						id="t-assignee"
						label="Assignee"
						hint={data.ticket.status === 'resolved'
							? 'Reopen the ticket to change the assignee.'
							: !data.permissions.canAssign && data.ticket.assignee_id
								? 'Reassignment requires the Assign permission.'
								: undefined}
					>
						{#snippet children(describedBy)}
							{#if data.permissions.canAssign || data.ticket.assignee_id === null}
								<Select
									id="t-assignee"
									name="assignee_id"
									disabled={data.ticket.status === 'resolved'}
									bind:value={selectedAssignee}
									aria-describedby={describedBy}
								>
									<option value="">Unassigned</option>
									{#if currentAssigneeMissingFromList && data.ticket.assignee_id && data.ticket.assignee_name}
										<option value={data.ticket.assignee_id}>
											{data.ticket.assignee_name} (current)
										</option>
									{/if}
									{#each data.assignableStaff as staff}
										<option value={staff.id}>{staff.full_name}</option>
									{/each}
								</Select>
							{:else}
								<input type="hidden" name="assignee_id" value={data.ticket.assignee_id ?? ''} />
								<p class="rounded-md border border-border bg-surface-subtle px-3 py-2 text-sm text-text">
									{data.ticket.assignee_name ?? 'Unassigned'}
								</p>
							{/if}
						{/snippet}
					</Field>

					{#if enteringWaiting}
						<Field
							id="t-waiting-reply"
							label="Message to requester (required)"
							hint="Tell the requester what information you need."
							required
						>
							{#snippet children(describedBy)}
								<Textarea
									id="t-waiting-reply"
									name="reply_body"
									rows={3}
									required
									bind:value={replyForWaiting}
									aria-describedby={describedBy}
								/>
							{/snippet}
						</Field>
					{/if}

					{#if enteringResolved}
						<Field
							id="t-resolve-note"
							label="Resolution note (optional)"
							hint="Posted in the conversation thread for the requester."
						>
							{#snippet children(describedBy)}
								<Textarea
									id="t-resolve-note"
									name="resolution_note"
									rows={3}
									bind:value={resolutionNote}
									aria-describedby={describedBy}
								/>
							{/snippet}
						</Field>
					{/if}

					<Button type="submit" variant="primary" fullWidth loading={saving}>
						{saving ? 'Saving…' : 'Save changes'}
					</Button>
				</form>
			</Card>
		{/if}

		{#if data.permissions.canTransfer && data.ticket.status !== 'resolved' && data.transferDepartments.length > 0}
			<Card>
				<div class="flex items-center justify-between">
					<h2 class="text-sm font-semibold text-text">Transfer department</h2>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						onclick={() => (showTransfer = !showTransfer)}
					>
						{showTransfer ? 'Cancel' : 'Transfer'}
					</Button>
				</div>

				{#if form?.transferError}
					<Alert variant="danger" class="mt-3">{form.transferError}</Alert>
				{:else if form?.transferred}
					<Alert variant="success" class="mt-3">Ticket transferred.</Alert>
				{/if}

				{#if showTransfer}
					<form
						method="POST"
						action="?/transfer"
						class="mt-3 space-y-3"
						use:enhance={() => {
							transferring = true;
							return async ({ update, result }) => {
								await update({ reset: false });
								if (result.type === 'success') {
									showTransfer = false;
									transferDeptId = '';
									transferCategoryId = '';
									transferReason = '';
								}
								transferring = false;
							};
						}}
					>
						<input type="hidden" name="expected_updated_at" value={data.ticket.updated_at} />

						<Field id="tr-dept" label="Target department" required>
							{#snippet children(describedBy)}
								<Select
									id="tr-dept"
									name="department_id"
									required
									value={transferDeptId}
									onchange={(e) => {
										transferDeptId = e.currentTarget.value;
										transferCategoryId = '';
									}}
									aria-describedby={describedBy}
								>
									<option value="">Choose department…</option>
									{#each data.transferDepartments as d}
										<option value={d.id}>{d.name}</option>
									{/each}
								</Select>
							{/snippet}
						</Field>

						<Field id="tr-cat" label="Category in target department" required>
							{#snippet children(describedBy)}
								<Select
									id="tr-cat"
									name="category_id"
									required
									disabled={!selectedTransferDept}
									bind:value={transferCategoryId}
									aria-describedby={describedBy}
								>
									<option value="">Choose category…</option>
									{#each selectedTransferDept?.categories ?? [] as c}
										<option value={String(c.id)}>{c.name}</option>
									{/each}
								</Select>
							{/snippet}
						</Field>

						<Field id="tr-reason" label="Reason (optional)">
							{#snippet children(describedBy)}
								<Textarea
									id="tr-reason"
									name="reason"
									rows={2}
									maxlength={500}
									bind:value={transferReason}
									aria-describedby={describedBy}
								/>
							{/snippet}
						</Field>

						<p class="text-xs text-muted">
							Transferring resets status to New and clears the current assignee.
						</p>

						<Button type="submit" variant="secondary" fullWidth loading={transferring}>
							Confirm transfer
						</Button>
					</form>
				{/if}
			</Card>
		{/if}

		{#if data.permissions.isDeptStaff && data.auditEvents.length > 0}
			<Card>
				<h2 class="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">
					Activity history
				</h2>
				<ol class="space-y-2.5 text-xs">
					{#each data.auditEvents as ev (ev.id)}
						{@const meta = getAuditActionMeta(ev.action)}
						<li class="border-l-2 border-border pl-3">
							<div class="flex items-center gap-1.5">
								<Badge variant={meta.variant}>{meta.label}</Badge>
								<span class="text-muted" title={formatAbsoluteManila(ev.created_at)}>
									{formatRelativeManila(ev.created_at)}
								</span>
							</div>
							<p class="mt-1 text-text">{ev.summary}</p>
						</li>
					{/each}
				</ol>
			</Card>
		{/if}
	</div>
</div>
