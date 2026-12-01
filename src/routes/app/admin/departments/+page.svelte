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
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let newName = $state('');
	let newCode = $state('');
	let newDescription = $state('');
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
</script>

<svelte:head>
	<title>Departments — TMS Portal</title>
</svelte:head>

<PageHeader
	title="Departments"
	subtitle="Add, edit, reorder, archive, or remove departments that receive tickets."
/>

<Card class="mb-6">
	<h2 class="mb-4 text-base font-semibold text-text">Add department</h2>

	{#if form?.createError}
		<Alert variant="danger" class="mb-4">{form.createError}</Alert>
	{:else if form?.created}
		<Alert variant="success" class="mb-4">Department added.</Alert>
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
					newCode = '';
					newDescription = '';
				}
				creating = false;
			};
		}}
	>
		<div class="md:col-span-4">
			<Field id="dept-name" label="Department name" required>
				{#snippet children(describedBy)}
					<Input
						id="dept-name"
						name="name"
						placeholder="e.g. Facilities, Registrar, HR"
						required
						bind:value={newName}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</Field>
		</div>
		<div class="md:col-span-2">
			<Field id="dept-code" label="Short code">
				{#snippet children(describedBy)}
					<Input
						id="dept-code"
						name="code"
						placeholder="e.g. FAC"
						maxlength={16}
						bind:value={newCode}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</Field>
		</div>
		<div class="md:col-span-4">
			<Field id="dept-desc" label="Description (optional)">
				{#snippet children(describedBy)}
					<Input
						id="dept-desc"
						name="description"
						placeholder="What kinds of tickets go here?"
						maxlength={300}
						bind:value={newDescription}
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

{#if form?.actionError}
	<Alert variant="danger" class="mb-4">{form.actionError}</Alert>
{:else if form?.saved}
	<Alert variant="success" class="mb-4">Department updated.</Alert>
{:else if form?.toggled}
	<Alert variant="success" class="mb-4">Department status updated.</Alert>
{:else if form?.removed}
	<Alert variant="success" class="mb-4">Department permanently removed.</Alert>
{/if}

<div class="space-y-3">
	{#if data.departments.length === 0}
		<Card>
			<p class="py-6 text-center text-sm text-muted">
				No departments configured yet. Add your first department above.
			</p>
		</Card>
	{:else}
		{#each data.departments as dept, idx (dept.id)}
			{@const canDelete = dept.ticketCount === 0 && dept.categoryCount === 0 && dept.memberCount === 0}
			{@const isSaving = busyKey === `save:${dept.id}`}
			{@const isMoving = busyKey === `move:${dept.id}`}
			{@const isToggling = busyKey === `toggle:${dept.id}`}
			{@const isRemoving = busyKey === `remove:${dept.id}`}
			<Card>
				<div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
					<form
						method="POST"
						action="?/update"
						use:enhance={withBusy(`save:${dept.id}`)}
						class="grid flex-1 gap-3 sm:grid-cols-12"
					>
						<input type="hidden" name="id" value={dept.id} />
						<div class="sm:col-span-4">
							<label for="d-name-{dept.id}" class="mb-1 block text-xs font-medium text-muted">
								Name
							</label>
							<Input id="d-name-{dept.id}" name="name" value={dept.name} required />
						</div>
						<div class="sm:col-span-2">
							<label for="d-code-{dept.id}" class="mb-1 block text-xs font-medium text-muted">
								Code
							</label>
							<Input id="d-code-{dept.id}" name="code" value={dept.code ?? ''} maxlength={16} />
						</div>
						<div class="sm:col-span-4">
							<label for="d-desc-{dept.id}" class="mb-1 block text-xs font-medium text-muted">
								Description
							</label>
							<Input
								id="d-desc-{dept.id}"
								name="description"
								value={dept.description ?? ''}
								maxlength={300}
							/>
						</div>
						<div class="flex items-end sm:col-span-2">
							<Button type="submit" variant="secondary" fullWidth loading={isSaving}>
								{isSaving ? 'Saving…' : 'Save'}
							</Button>
						</div>
					</form>

					<div class="flex flex-wrap items-center gap-2 lg:pt-5">
						<Badge variant={dept.is_active ? 'success' : 'neutral'}>
							{dept.is_active ? 'Active' : 'Archived'}
						</Badge>

						<form
							method="POST"
							action="?/move"
							use:enhance={withBusy(`move:${dept.id}`)}
							class="inline-flex gap-1"
						>
							<input type="hidden" name="id" value={dept.id} />
							<Button
								type="submit"
								name="direction"
								value="up"
								variant="ghost"
								size="sm"
								disabled={idx === 0 || isMoving}
								aria-label="Move {dept.name} up"
							>
								Up
							</Button>
							<Button
								type="submit"
								name="direction"
								value="down"
								variant="ghost"
								size="sm"
								disabled={idx === data.departments.length - 1 || isMoving}
								aria-label="Move {dept.name} down"
							>
								Down
							</Button>
						</form>

						<form method="POST" action="?/toggle" use:enhance={withBusy(`toggle:${dept.id}`)}>
							<input type="hidden" name="id" value={dept.id} />
							<input type="hidden" name="next_active" value={dept.is_active ? 'false' : 'true'} />
							<Button type="submit" variant="secondary" size="sm" loading={isToggling}>
								{dept.is_active ? 'Archive' : 'Activate'}
							</Button>
						</form>

						{#if canDelete}
							<form method="POST" action="?/remove" use:enhance={withBusy(`remove:${dept.id}`)}>
								<input type="hidden" name="id" value={dept.id} />
								<Button type="submit" variant="danger" size="sm" loading={isRemoving}>
									Remove
								</Button>
							</form>
						{/if}
					</div>
				</div>

				<div class="mt-3 flex flex-wrap gap-4 border-t border-border pt-2 text-xs text-muted">
					<span>Categories: <strong class="font-mono text-text">{dept.categoryCount}</strong></span>
					<span>Members: <strong class="font-mono text-text">{dept.memberCount}</strong></span>
					<span>Tickets: <strong class="font-mono text-text">{dept.ticketCount}</strong></span>
					{#if !canDelete}
						<span>Archive to hide from new tickets while preserving history.</span>
					{/if}
				</div>
			</Card>
		{/each}
	{/if}
</div>
