<script lang="ts">
	import { enhance } from '$app/forms';
	import Alert from '$lib/components/ui/Alert.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Select from '$lib/components/ui/Select.svelte';
	import { formatRelativeManila } from '$lib/utils/format-date';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let busyTicketId = $state<string | null>(null);

	function eligibleHandlers(departmentId: string) {
		return data.staffWorkloads.filter(
			(s) => s.canViewAll || s.departmentIds.includes(departmentId)
		);
	}
</script>

<svelte:head>
	<title>Workload — TMS Portal</title>
</svelte:head>

<PageHeader
	title="Department workload"
	subtitle="Balance unassigned tickets across active department handlers."
/>

{#if data.departments.length > 1}
	<div class="mb-6 flex flex-wrap items-center gap-1.5">
		<span class="mr-1 text-xs font-medium text-muted">Department:</span>
		<a
			href="/app/workload"
			class="inline-flex min-h-8 items-center rounded-md border px-2.5 text-xs {!data.selectedDepartmentId
				? 'border-primary bg-primary font-medium text-primary-fg'
				: 'border-border bg-surface text-muted hover:text-text'}"
		>
			All visible
		</a>
		{#each data.departments as dept}
			<a
				href="/app/workload?department={dept.id}"
				class="inline-flex min-h-8 items-center rounded-md border px-2.5 text-xs {data.selectedDepartmentId === dept.id
					? 'border-primary bg-primary font-medium text-primary-fg'
					: 'border-border bg-surface text-muted hover:text-text'}"
			>
				{dept.name}
			</a>
		{/each}
	</div>
{/if}

{#if form?.workloadError}
	<Alert variant="danger" class="mb-4">{form.workloadError}</Alert>
{:else if form?.assigned}
	<Alert variant="success" class="mb-4">
		Assigned <strong>{form.assignedRef}</strong> to <strong>{form.assignedTo}</strong>.
	</Alert>
{/if}

<div class="mb-6">
	<Card>
		<h2 class="mb-3 text-base font-semibold text-text">
			Unassigned queue ({data.unassigned.length})
		</h2>
		{#if data.unassigned.length === 0}
			<p class="text-sm text-muted">All open tickets in this view are assigned.</p>
		{:else}
			<div class="divide-y divide-border">
				{#each data.unassigned as t (t.id)}
					{@const options = eligibleHandlers(t.department_id)}
					{@const isAssigning = busyTicketId === t.id}
					<div class="flex flex-col gap-3 py-3 md:flex-row md:items-center md:justify-between">
						<div class="min-w-0 flex-1">
							<div class="flex flex-wrap items-center gap-2">
								<a
									href="/app/tickets/{t.ref}"
									class="font-mono text-xs font-semibold text-primary hover:underline"
								>
									{t.ref}
								</a>
								<Badge variant="neutral">{t.department_name}</Badge>
								<Badge priority={t.priority} />
							</div>
							<p class="mt-0.5 truncate text-sm font-medium text-text">{t.subject}</p>
							<p class="text-xs text-muted">
								{t.category_name} · {t.requester_name} · {formatRelativeManila(t.created_at)}
							</p>
						</div>

						<form
							method="POST"
							action="?/assign"
							use:enhance={() => {
								busyTicketId = t.id;
								return async ({ update }) => {
									await update({ reset: false });
									busyTicketId = null;
								};
							}}
							class="flex items-center gap-2"
						>
							<input type="hidden" name="ticket_id" value={t.id} />
							<input type="hidden" name="expected_updated_at" value={t.updated_at} />
							<Select name="assignee_id" required aria-label="Assign {t.ref}">
								<option value="">Assign to…</option>
								{#each options as h}
									<option value={h.id}>{h.full_name} ({h.openCount} open)</option>
								{/each}
							</Select>
							<Button type="submit" variant="primary" size="sm" loading={isAssigning}>
								{isAssigning ? 'Assigning…' : 'Assign'}
							</Button>
						</form>
					</div>
				{/each}
			</div>
		{/if}
	</Card>
</div>

<div class="grid gap-4 md:grid-cols-2">
	{#each data.staffWorkloads as staff (staff.id)}
		<Card>
			<div class="mb-3 flex items-center justify-between gap-2">
				<div>
					<h3 class="text-sm font-semibold text-text">{staff.full_name}</h3>
					<p class="text-xs text-muted">{staff.role_name}</p>
				</div>
				<div class="text-right font-mono text-xs">
					<span class="font-bold text-text">{staff.openCount}</span>
					<span class="text-muted"> open · </span>
					<span class="text-muted">{staff.resolved30dCount} resolved (30d)</span>
				</div>
			</div>

			{#if staff.tickets.length === 0}
				<p class="text-xs text-muted">No open tickets assigned.</p>
			{:else}
				<ul class="divide-y divide-border text-xs">
					{#each staff.tickets as t (t.id)}
						<li class="flex items-center justify-between gap-2 py-2">
							<div class="min-w-0 flex-1">
								<a href="/app/tickets/{t.ref}" class="font-mono font-semibold text-primary hover:underline">
									{t.ref}
								</a>
								<span class="ml-1.5 text-text">{t.subject}</span>
							</div>
							<Badge status={t.status} />
						</li>
					{/each}
				</ul>
			{/if}
		</Card>
	{/each}
</div>
