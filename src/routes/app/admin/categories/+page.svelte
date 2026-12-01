<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import Alert from '$lib/components/ui/Alert.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Select from '$lib/components/ui/Select.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let newName = $state('');
	let newDepartmentId = $state('');
	let creating = $state(false);
	let busyKey = $state<string | null>(null);

	function withBusy(key: string): SubmitFunction {
		return () => {
			busyKey = key;
			return async ({ update }) => {
				await update({ reset: false });
				busyKey = null;
			};
		};
	}

	$effect(() => {
		if (!newDepartmentId && data.selectedDepartmentId) {
			newDepartmentId = data.selectedDepartmentId;
		} else if (!newDepartmentId && data.departments.length > 0) {
			newDepartmentId = data.departments[0]!.id;
		}
	});
</script>

<svelte:head>
	<title>Categories — TMS Portal</title>
</svelte:head>

<PageHeader
	title="Categories"
	subtitle="Configure ticket categories for each department."
/>

{#if data.departments.length === 0}
	<Alert variant="warning">
		Create at least one <a href="/app/admin/departments" class="font-medium underline">department</a> before adding categories.
	</Alert>
{:else}
	<Card class="mb-6">
		<h2 class="mb-4 text-base font-semibold text-text">Add category</h2>

		{#if form?.createError}
			<Alert variant="danger" class="mb-4">{form.createError}</Alert>
		{:else if form?.created}
			<Alert variant="success" class="mb-4">Category added.</Alert>
		{/if}

		<form
			method="POST"
			action="?/create"
			class="grid gap-4 md:grid-cols-12"
			use:enhance={() => {
				creating = true;
				return async ({ update, result }) => {
					await update({ reset: false });
					if (result.type === 'success') {
						newName = '';
					}
					creating = false;
				};
			}}
		>
			<div class="md:col-span-4">
				<Field id="cat-dept" label="Department" required>
					{#snippet children(describedBy)}
						<Select
							id="cat-dept"
							name="department_id"
							required
							bind:value={newDepartmentId}
							aria-describedby={describedBy}
						>
							{#each data.departments as dept}
								<option value={dept.id}>
									{dept.name}{dept.is_active ? '' : ' (Archived)'}
								</option>
							{/each}
						</Select>
					{/snippet}
				</Field>
			</div>
			<div class="md:col-span-6">
				<Field id="cat-name" label="Category name" required>
					{#snippet children(describedBy)}
						<Input
							id="cat-name"
							name="name"
							placeholder="e.g. Wi-Fi / Network, Electrical, ID Replacement"
							required
							bind:value={newName}
							aria-describedby={describedBy}
						/>
					{/snippet}
				</Field>
			</div>
			<div class="flex items-end md:col-span-2">
				<Button type="submit" variant="primary" fullWidth loading={creating}>
					{creating ? 'Adding…' : 'Add'}
				</Button>
			</div>
		</form>
	</Card>

	<!-- Department filter pills -->
	<div class="mb-4 flex flex-wrap gap-2">
		<a
			href="/app/admin/categories"
			class="inline-flex min-h-9 items-center rounded-md border px-3 text-xs font-medium transition-colors {!data.selectedDepartmentId
				? 'border-primary bg-primary text-primary-fg'
				: 'border-border bg-surface text-muted hover:text-text'}"
		>
			All departments
		</a>
		{#each data.departments as dept}
			<a
				href="/app/admin/categories?department={dept.id}"
				class="inline-flex min-h-9 items-center rounded-md border px-3 text-xs font-medium transition-colors {data.selectedDepartmentId === dept.id
					? 'border-primary bg-primary text-primary-fg'
					: 'border-border bg-surface text-muted hover:text-text'}"
			>
				{dept.name}
			</a>
		{/each}
	</div>

	{#if form?.actionError}
		<Alert variant="danger" class="mb-4">{form.actionError}</Alert>
	{:else if form?.renamed}
		<Alert variant="success" class="mb-4">Category renamed.</Alert>
	{:else if form?.toggled}
		<Alert variant="success" class="mb-4">Category status updated.</Alert>
	{:else if form?.removed}
		<Alert variant="success" class="mb-4">Category permanently removed.</Alert>
	{/if}

	{#if data.categories.length === 0}
		<Card>
			<p class="py-6 text-center text-sm text-muted">No categories in this view yet.</p>
		</Card>
	{:else}
		<div class="space-y-2">
			{#each data.categories as cat (cat.id)}
				{@const isRenaming = busyKey === `rename:${cat.id}`}
				{@const isMoving = busyKey === `move:${cat.id}`}
				{@const isToggling = busyKey === `toggle:${cat.id}`}
				{@const isRemoving = busyKey === `remove:${cat.id}`}
				<Card class="p-4">
					<div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
						<form
							method="POST"
							action="?/rename"
							use:enhance={withBusy(`rename:${cat.id}`)}
							class="flex flex-1 flex-wrap items-center gap-2"
						>
							<input type="hidden" name="id" value={cat.id} />
							<Badge variant="neutral">{cat.department_name}</Badge>
							<div class="min-w-48 flex-1">
								<Input
									name="name"
									value={cat.name}
									required
									aria-label="Rename {cat.name}"
								/>
							</div>
							<Button type="submit" variant="secondary" size="sm" loading={isRenaming}>
								{isRenaming ? 'Saving…' : 'Rename'}
							</Button>
						</form>

						<div class="flex flex-wrap items-center gap-2">
							<Badge variant={cat.is_active ? 'success' : 'neutral'}>
								{cat.is_active ? 'Active' : 'Archived'}
							</Badge>
							<span class="font-mono text-xs text-muted">{cat.ticketCount} tickets</span>

							<form
								method="POST"
								action="?/move"
								use:enhance={withBusy(`move:${cat.id}`)}
								class="inline-flex gap-1"
							>
								<input type="hidden" name="id" value={cat.id} />
								<Button
									type="submit"
									name="direction"
									value="up"
									variant="ghost"
									size="sm"
									disabled={isMoving}
								>
									Up
								</Button>
								<Button
									type="submit"
									name="direction"
									value="down"
									variant="ghost"
									size="sm"
									disabled={isMoving}
								>
									Down
								</Button>
							</form>

							<form method="POST" action="?/toggle" use:enhance={withBusy(`toggle:${cat.id}`)}>
								<input type="hidden" name="id" value={cat.id} />
								<input type="hidden" name="next_active" value={cat.is_active ? 'false' : 'true'} />
								<Button type="submit" variant="secondary" size="sm" loading={isToggling}>
									{cat.is_active ? 'Archive' : 'Activate'}
								</Button>
							</form>

							{#if cat.ticketCount === 0}
								<form method="POST" action="?/remove" use:enhance={withBusy(`remove:${cat.id}`)}>
									<input type="hidden" name="id" value={cat.id} />
									<Button type="submit" variant="danger" size="sm" loading={isRemoving}>
										Remove
									</Button>
								</form>
							{/if}
						</div>
					</div>
				</Card>
			{/each}
		</div>
	{/if}
{/if}
