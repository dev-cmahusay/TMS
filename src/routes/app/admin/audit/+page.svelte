<script lang="ts">
	import { getAuditActionMeta } from '$lib/audit/format';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Table from '$lib/components/ui/Table.svelte';
	import { formatAbsoluteManila, formatRelativeManila } from '$lib/utils/format-date';
	import type { AuditFilter } from './+page.server';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const tabs: Array<{ key: AuditFilter; label: string }> = [
		{ key: 'all', label: 'All' },
		{ key: 'tickets', label: 'Tickets' },
		{ key: 'assignments', label: 'Assignments' },
		{ key: 'departments', label: 'Departments' },
		{ key: 'categories', label: 'Categories' },
		{ key: 'roles', label: 'Roles' },
		{ key: 'users', label: 'Users & Directory' }
	];

	function filterHref(key: AuditFilter): string {
		const params = new URLSearchParams();
		if (key !== 'all') params.set('filter', key);
		if (data.q) params.set('q', data.q);
		const qs = params.toString();
		return qs ? `/app/admin/audit?${qs}` : '/app/admin/audit';
	}
</script>

<svelte:head>
	<title>Audit Log — TMS Portal</title>
</svelte:head>

<PageHeader
	title="Audit log"
	subtitle="Immutable record of ticket routing, assignments, roles, departments, and account actions."
/>

<div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
	<nav aria-label="Audit filters" class="flex flex-wrap gap-1.5">
		{#each tabs as tab}
			<a
				href={filterHref(tab.key)}
				aria-current={data.filter === tab.key ? 'page' : undefined}
				class="inline-flex min-h-9 items-center rounded-md border px-3 text-xs font-medium transition-colors {data.filter === tab.key
					? 'border-primary bg-primary text-primary-fg'
					: 'border-border bg-surface text-muted hover:text-text'}"
			>
				{tab.label}
			</a>
		{/each}
	</nav>

	<form method="GET" action="/app/admin/audit" class="flex gap-2">
		{#if data.filter !== 'all'}
			<input type="hidden" name="filter" value={data.filter} />
		{/if}
		<Input
			name="q"
			value={data.q}
			placeholder="Search ref, user, or summary…"
			aria-label="Search audit log"
		/>
		<Button type="submit" variant="secondary" size="sm">Search</Button>
	</form>
</div>

<Card padding="none">
	{#if data.logs.length === 0}
		<p class="p-6 text-center text-sm text-muted">No matching audit entries found.</p>
	{:else}
		<Table caption="Audit log entries">
			{#snippet head()}
				<tr>
					<th scope="col" class="px-4 py-3">Time</th>
					<th scope="col" class="px-4 py-3">Action</th>
					<th scope="col" class="px-4 py-3">Actor</th>
					<th scope="col" class="px-4 py-3">Target</th>
					<th scope="col" class="px-4 py-3">Summary</th>
				</tr>
			{/snippet}
			{#snippet body()}
				{#each data.logs as log (log.id)}
					{@const meta = getAuditActionMeta(log.action)}
					<tr class="hover:bg-surface-subtle/50">
						<td class="whitespace-nowrap px-4 py-3 text-xs text-muted" title={formatAbsoluteManila(log.created_at)}>
							{formatRelativeManila(log.created_at)}
						</td>
						<td class="whitespace-nowrap px-4 py-3">
							<Badge variant={meta.variant}>{meta.label}</Badge>
						</td>
						<td class="whitespace-nowrap px-4 py-3 font-medium text-text">{log.actor_name}</td>
						<td class="whitespace-nowrap px-4 py-3 font-mono text-xs text-text">
							{#if log.entity_type === 'ticket'}
								<a href="/app/tickets/{log.entity_label}" class="text-primary hover:underline">
									{log.entity_label}
								</a>
							{:else}
								{log.entity_label}
							{/if}
						</td>
						<td class="px-4 py-3 text-text">{log.summary}</td>
					</tr>
				{/each}
			{/snippet}
		</Table>
	{/if}
</Card>
