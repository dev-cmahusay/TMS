<script lang="ts">
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Table from '$lib/components/ui/Table.svelte';
	import { formatDuration } from '$lib/utils/format-duration';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const avgResolution = $derived(
		data.stats.avg_resolution_seconds != null
			? formatDuration(data.stats.avg_resolution_seconds)
			: '—'
	);

	function queueHref(params: Record<string, string | null | undefined>) {
		const sp = new URLSearchParams();
		if (data.selectedDepartmentId) sp.set('department', data.selectedDepartmentId);
		for (const [k, v] of Object.entries(params)) {
			if (v) sp.set(k, v);
		}
		const qs = sp.toString();
		return qs ? `/app/tickets?${qs}` : '/app/tickets';
	}
</script>

<svelte:head>
	<title>Dashboard — TMS Portal</title>
</svelte:head>

<PageHeader
	title="Dashboard"
	subtitle="Live ticket counts and 30-day resolution metrics for your visible department(s)."
>
	{#snippet actions()}
		{#if data.canAssign}
			<Button href="/app/workload" variant="secondary" size="sm">Manage workload</Button>
		{/if}
	{/snippet}
</PageHeader>

{#if data.departments.length > 1}
	<div class="mb-6 flex flex-wrap items-center gap-1.5">
		<span class="mr-1 text-xs font-medium text-muted">Scope:</span>
		<a
			href="/app"
			class="inline-flex min-h-8 items-center rounded-md border px-2.5 text-xs {!data.selectedDepartmentId
				? 'border-primary bg-primary font-medium text-primary-fg'
				: 'border-border bg-surface text-muted hover:text-text'}"
		>
			All visible departments
		</a>
		{#each data.departments as dept}
			<a
				href="/app?department={dept.id}"
				class="inline-flex min-h-8 items-center rounded-md border px-2.5 text-xs {data.selectedDepartmentId === dept.id
					? 'border-primary bg-primary font-medium text-primary-fg'
					: 'border-border bg-surface text-muted hover:text-text'}"
			>
				{dept.name}
			</a>
		{/each}
	</div>
{/if}

<div class="mb-6 grid gap-4 md:grid-cols-3">
	<Card>
		<p class="text-xs font-medium uppercase tracking-wide text-muted">Open tickets</p>
		<p class="mt-2 font-mono text-3xl font-bold text-text">{data.stats.open_total}</p>
		<div class="mt-3 flex flex-wrap gap-2 text-xs text-muted">
			<a href={queueHref({ status: 'new' })} class="hover:text-primary">
				New: <strong class="font-mono text-text">{data.stats.by_status.new}</strong>
			</a>
			<span>·</span>
			<a href={queueHref({ status: 'assigned' })} class="hover:text-primary">
				Assigned: <strong class="font-mono text-text">{data.stats.by_status.assigned}</strong>
			</a>
			<span>·</span>
			<a href={queueHref({ status: 'in_progress' })} class="hover:text-primary">
				In progress: <strong class="font-mono text-text">{data.stats.by_status.in_progress}</strong>
			</a>
			<span>·</span>
			<a href={queueHref({ status: 'waiting_on_requester' })} class="hover:text-primary">
				Waiting: <strong class="font-mono text-text">{data.stats.by_status.waiting_on_requester}</strong>
			</a>
		</div>
	</Card>

	<Card>
		<p class="text-xs font-medium uppercase tracking-wide text-muted">Avg. resolution (30 days)</p>
		<p class="mt-2 font-mono text-3xl font-bold text-text">{avgResolution}</p>
		<p class="mt-3 text-xs text-muted">
			Based on <strong class="font-mono text-text">{data.stats.resolved_30d}</strong> resolved tickets in the last 30 days.
		</p>
	</Card>

	<Card>
		<p class="text-xs font-medium uppercase tracking-wide text-muted">Resolved (30 days)</p>
		<p class="mt-2 font-mono text-3xl font-bold text-text">{data.stats.resolved_30d}</p>
		<a
			href={queueHref({ status: 'resolved' })}
			class="mt-3 inline-block text-xs font-medium text-primary hover:underline"
		>
			View resolved tickets →
		</a>
	</Card>
</div>

{#if data.stats.per_department.length > 1 && !data.selectedDepartmentId}
	<Card padding="none" class="mb-6">
		<div class="border-b border-border px-4 py-3">
			<h2 class="text-sm font-semibold text-text">Tickets per department</h2>
		</div>
		<Table caption="Tickets per department">
			{#snippet head()}
				<tr>
					<th scope="col" class="px-4 py-2.5">Department</th>
					<th scope="col" class="px-4 py-2.5 text-right">New</th>
					<th scope="col" class="px-4 py-2.5 text-right">Open total</th>
					<th scope="col" class="px-4 py-2.5 text-right">Resolved (30d)</th>
				</tr>
			{/snippet}
			{#snippet body()}
				{#each data.stats.per_department as dept (dept.department_id)}
					<tr class="hover:bg-surface-subtle/50">
						<td class="px-4 py-2.5">
							<a
								href="/app/tickets?department={dept.department_id}"
								class="font-medium text-primary hover:underline"
							>
								{dept.department_name}
							</a>
							{#if dept.department_code}
								<Badge variant="neutral" class="ml-2">{dept.department_code}</Badge>
							{/if}
						</td>
						<td class="px-4 py-2.5 text-right font-mono text-text">{dept.new_count}</td>
						<td class="px-4 py-2.5 text-right font-mono font-semibold text-text">{dept.open_count}</td>
						<td class="px-4 py-2.5 text-right font-mono text-muted">{dept.resolved_30d_count}</td>
					</tr>
				{/each}
			{/snippet}
		</Table>
	</Card>
{/if}

<Card padding="none">
	<div class="border-b border-border px-4 py-3">
		<h2 class="text-sm font-semibold text-text">Tickets per handler</h2>
	</div>
	{#if data.stats.per_agent.length === 0}
		<p class="p-6 text-center text-sm text-muted">No active handlers in this scope yet.</p>
	{:else}
		<Table caption="Tickets per handler">
			{#snippet head()}
				<tr>
					<th scope="col" class="px-4 py-2.5">Handler</th>
					<th scope="col" class="px-4 py-2.5 text-right">Open</th>
					<th scope="col" class="px-4 py-2.5 text-right">Resolved (30d)</th>
				</tr>
			{/snippet}
			{#snippet body()}
				{#each data.stats.per_agent as row (row.agent_id ?? 'unassigned')}
					<tr class="hover:bg-surface-subtle/50">
						<td class="px-4 py-2.5">
							<a
								href={queueHref({ assignee: row.agent_id ?? 'unassigned' })}
								class="font-medium text-primary hover:underline"
							>
								{row.agent_name}
							</a>
						</td>
						<td class="px-4 py-2.5 text-right font-mono font-semibold text-text">{row.open_count}</td>
						<td class="px-4 py-2.5 text-right font-mono text-muted">{row.resolved_30d_count}</td>
					</tr>
				{/each}
			{/snippet}
		</Table>
	{/if}
</Card>
