<script lang="ts">
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Table from '$lib/components/ui/Table.svelte';
	import { hasPermission } from '$lib/permissions';
	import type { TicketFilterStatus } from '$lib/tickets/filters';
	import { formatAbsoluteManila, formatRelativeManila } from '$lib/utils/format-date';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const tabs: Array<{ key: TicketFilterStatus; label: string }> = [
		{ key: 'open', label: 'Open' },
		{ key: 'new', label: 'New' },
		{ key: 'in_progress', label: 'In progress' },
		{ key: 'waiting_on_requester', label: 'Waiting on me' },
		{ key: 'resolved', label: 'Resolved' },
		{ key: 'all', label: 'All' }
	];

	function buildHref(overrides: { status?: TicketFilterStatus; department?: string | null; page?: number }) {
		const params = new URLSearchParams();
		const status = overrides.status ?? data.filters.status;
		const dept = overrides.department !== undefined ? overrides.department : data.filters.department;
		const page = overrides.page ?? 1;

		if (status !== 'open') params.set('status', status);
		if (dept) params.set('department', dept);
		if (page > 1) params.set('page', String(page));

		const qs = params.toString();
		return qs ? `/app/my-tickets?${qs}` : '/app/my-tickets';
	}
</script>

<svelte:head>
	<title>My Tickets — TMS Portal</title>
</svelte:head>

<PageHeader
	title="My tickets"
	subtitle="Track requests you submitted and reply directly inside each ticket."
>
	{#snippet actions()}
		{#if hasPermission(data.profile, 'tickets.create')}
			<Button href="/app/tickets/new" variant="primary">New ticket</Button>
		{/if}
	{/snippet}
</PageHeader>

<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
	<nav aria-label="Ticket status filters" class="flex flex-wrap gap-1.5">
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

	{#if data.departments.length > 1}
		<div class="flex flex-wrap gap-1.5">
			<a
				href={buildHref({ department: null, page: 1 })}
				class="inline-flex min-h-8 items-center rounded-md border px-2.5 text-xs {!data.filters.department
					? 'border-primary bg-surface-subtle font-medium text-primary'
					: 'border-border bg-surface text-muted hover:text-text'}"
			>
				All depts
			</a>
			{#each data.departments as dept}
				<a
					href={buildHref({ department: dept.id, page: 1 })}
					class="inline-flex min-h-8 items-center rounded-md border px-2.5 text-xs {data.filters.department === dept.id
						? 'border-primary bg-surface-subtle font-medium text-primary'
						: 'border-border bg-surface text-muted hover:text-text'}"
				>
					{dept.code ?? dept.name}
				</a>
			{/each}
		</div>
	{/if}
</div>

<Card padding="none">
	{#if data.tickets.length === 0}
		<div class="p-8 text-center text-sm text-muted">
			<p>No tickets in this view yet.</p>
			{#if hasPermission(data.profile, 'tickets.create')}
				<div class="mt-3">
					<Button href="/app/tickets/new" variant="primary" size="sm">
						Submit your first ticket
					</Button>
				</div>
			{/if}
		</div>
	{:else}
		<Table caption="My submitted tickets">
			{#snippet head()}
				<tr>
					<th scope="col" class="px-4 py-3">Ref</th>
					<th scope="col" class="px-4 py-3">Subject</th>
					<th scope="col" class="px-4 py-3">Department</th>
					<th scope="col" class="px-4 py-3">Status</th>
					<th scope="col" class="px-4 py-3">Updated</th>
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
							<Badge variant="neutral">{ticket.department_name}</Badge>
						</td>
						<td class="whitespace-nowrap px-4 py-3">
							<Badge status={ticket.status} />
						</td>
						<td
							class="whitespace-nowrap px-4 py-3 text-xs text-muted"
							title={formatAbsoluteManila(ticket.updated_at)}
						>
							{formatRelativeManila(ticket.updated_at)}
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
