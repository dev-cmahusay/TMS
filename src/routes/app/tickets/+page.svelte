<script lang="ts">
	import Alert from '$lib/components/ui/Alert.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Table from '$lib/components/ui/Table.svelte';
	import type { TicketFilterStatus } from '$lib/tickets/filters';
	import { formatAbsoluteManila, formatRelativeManila } from '$lib/utils/format-date';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const tabs: Array<{ key: TicketFilterStatus; label: string }> = [
		{ key: 'open', label: 'Open' },
		{ key: 'new', label: 'New' },
		{ key: 'assigned', label: 'Assigned' },
		{ key: 'in_progress', label: 'In progress' },
		{ key: 'waiting_on_requester', label: 'Waiting on requester' },
		{ key: 'resolved', label: 'Resolved' },
		{ key: 'all', label: 'All' }
	];

	function buildHref(overrides: {
		status?: TicketFilterStatus;
		mine?: boolean;
		assignee?: string | null;
		department?: string | null;
		page?: number;
	}) {
		const params = new URLSearchParams();
		const status = overrides.status ?? data.filters.status;
		const mine = overrides.mine !== undefined ? overrides.mine : data.filters.mine;
		const assignee =
			overrides.assignee !== undefined ? overrides.assignee : mine ? null : data.filters.assignee;
		const department =
			overrides.department !== undefined ? overrides.department : data.filters.department;
		const page = overrides.page ?? 1;

		if (status !== 'open') params.set('status', status);
		if (mine) params.set('mine', '1');
		if (assignee) params.set('assignee', assignee);
		if (department) params.set('department', department);
		if (page > 1) params.set('page', String(page));

		const qs = params.toString();
		return qs ? `/app/tickets?${qs}` : '/app/tickets';
	}
</script>

<svelte:head>
	<title>Department Queue — TMS Portal</title>
</svelte:head>

<PageHeader
	title="Department queue"
	subtitle="Tickets routed to your department(s). Filter by department, status, or assignee."
/>

{#if data.noDepartmentAssigned}
	<Alert variant="warning">
		You are not assigned to any department yet. Ask an administrator to assign you to a department in Users &amp; Directory.
	</Alert>
{:else}
	{#if data.departments.length > 1}
		<div class="mb-3 flex flex-wrap items-center gap-1.5">
			<span class="mr-1 text-xs font-medium text-muted">Department:</span>
			<a
				href={buildHref({ department: null, page: 1 })}
				class="inline-flex min-h-8 items-center rounded-md border px-2.5 text-xs {!data.filters.department
					? 'border-primary bg-surface-subtle font-medium text-primary'
					: 'border-border bg-surface text-muted hover:text-text'}"
			>
				All visible
			</a>
			{#each data.departments as dept}
				<a
					href={buildHref({ department: dept.id, page: 1 })}
					class="inline-flex min-h-8 items-center rounded-md border px-2.5 text-xs {data.filters.department === dept.id
						? 'border-primary bg-surface-subtle font-medium text-primary'
						: 'border-border bg-surface text-muted hover:text-text'}"
				>
					{dept.name}
				</a>
			{/each}
		</div>
	{/if}

	<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
		<nav aria-label="Status filter" class="flex flex-wrap gap-1.5">
			{#each tabs as tab}
				<a
					href={buildHref({ status: tab.key, page: 1 })}
					aria-current={data.filters.status === tab.key ? 'page' : undefined}
					class="inline-flex min-h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors {data.filters.status === tab.key
						? 'border-primary bg-primary text-primary-fg'
						: 'border-border bg-surface text-muted hover:text-text'}"
				>
					<span>{tab.label}</span>
					<span class="font-mono opacity-80">{data.counts[tab.key]}</span>
				</a>
			{/each}
		</nav>

		<div class="flex items-center gap-2">
			<a
				href={buildHref({ mine: !data.filters.mine, assignee: null, page: 1 })}
				class="inline-flex min-h-9 items-center rounded-md border px-3 text-xs font-medium {data.filters.mine
					? 'border-primary bg-surface-subtle text-primary'
					: 'border-border bg-surface text-muted hover:text-text'}"
			>
				Assigned to me
			</a>
			{#if data.assigneeFilterLabel}
				<a
					href={buildHref({ assignee: null, page: 1 })}
					class="inline-flex min-h-9 items-center gap-1 rounded-md border border-primary bg-surface-subtle px-3 text-xs font-medium text-primary"
				>
					<span>Assignee: {data.assigneeFilterLabel}</span>
					<span aria-hidden="true">×</span>
				</a>
			{/if}
		</div>
	</div>

	<Card padding="none">
		{#if data.tickets.length === 0}
			<p class="p-8 text-center text-sm text-muted">No tickets match the current filters.</p>
		{:else}
			<Table caption="Department ticket queue">
				{#snippet head()}
					<tr>
						<th scope="col" class="px-4 py-3">Ref</th>
						<th scope="col" class="px-4 py-3">Subject</th>
						<th scope="col" class="px-4 py-3">Department</th>
						<th scope="col" class="px-4 py-3">Requester</th>
						<th scope="col" class="px-4 py-3">Status</th>
						<th scope="col" class="px-4 py-3">Priority</th>
						<th scope="col" class="px-4 py-3">Assignee</th>
						<th scope="col" class="px-4 py-3">Created</th>
					</tr>
				{/snippet}
				{#snippet body()}
					{#each data.tickets as ticket (ticket.id)}
						<tr class="hover:bg-surface-subtle/50">
							<td class="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold">
								<a href="/app/tickets/{ticket.ref}" class="text-primary hover:underline">
									{ticket.ref}
								</a>
							</td>
							<td class="px-4 py-3">
								<a href="/app/tickets/{ticket.ref}" class="font-medium text-text hover:text-primary">
									{ticket.subject}
								</a>
								<p class="text-xs text-muted">{ticket.category_name}</p>
							</td>
							<td class="whitespace-nowrap px-4 py-3">
								<Badge variant="neutral">{ticket.department_code ?? ticket.department_name}</Badge>
							</td>
							<td class="whitespace-nowrap px-4 py-3 text-text">{ticket.requester_name}</td>
							<td class="whitespace-nowrap px-4 py-3">
								<Badge status={ticket.status} />
							</td>
							<td class="whitespace-nowrap px-4 py-3">
								<Badge priority={ticket.priority} />
							</td>
							<td class="whitespace-nowrap px-4 py-3 text-xs text-muted">
								{ticket.assignee_name ?? 'Unassigned'}
							</td>
							<td
								class="whitespace-nowrap px-4 py-3 text-xs text-muted"
								title={formatAbsoluteManila(ticket.created_at)}
							>
								{formatRelativeManila(ticket.created_at)}
							</td>
						</tr>
					{/each}
				{/snippet}
			</Table>
		{/if}
	</Card>

	{#if data.pagination.totalPages > 1}
		<div class="mt-4 flex items-center justify-between text-xs text-muted">
			<span>Page {data.pagination.page} of {data.pagination.totalPages} ({data.pagination.total} tickets)</span>
			<div class="flex gap-2">
				{#if data.pagination.page > 1}
					<Button href={buildHref({ page: data.pagination.page - 1 })} variant="secondary" size="sm">
						Previous
					</Button>
				{/if}
				{#if data.pagination.page < data.pagination.totalPages}
					<Button href={buildHref({ page: data.pagination.page + 1 })} variant="secondary" size="sm">
						Next
					</Button>
				{/if}
			</div>
		</div>
	{/if}
{/if}
