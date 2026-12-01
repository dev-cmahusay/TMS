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
	import { PERMISSION_CATALOG, PERMISSION_GROUPS } from '$lib/permissions';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let newName = $state('');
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
	<title>Roles & Permissions — TMS Portal</title>
</svelte:head>

<PageHeader
	title="Roles & permissions"
	subtitle="Create custom roles and control exactly which actions each role can perform."
/>

<Card class="mb-6">
	<h2 class="mb-4 text-base font-semibold text-text">Create role</h2>

	{#if form?.createError}
		<Alert variant="danger" class="mb-4">{form.createError}</Alert>
	{:else if form?.created}
		<Alert variant="success" class="mb-4">Role created.</Alert>
	{/if}

	<form
		method="POST"
		action="?/create"
		class="space-y-4"
		use:enhance={() => {
			creating = true;
			return async ({ update, result }) => {
				await update({ reset: result.type === 'success' });
				if (result.type === 'success') {
					newName = '';
					newDescription = '';
				}
				creating = false;
			};
		}}
	>
		<div class="grid gap-4 md:grid-cols-2">
			<Field id="role-name" label="Role name" required>
				{#snippet children(describedBy)}
					<Input
						id="role-name"
						name="name"
						placeholder="e.g. Student, Department Lead, Auditor"
						required
						bind:value={newName}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</Field>
			<Field id="role-desc" label="Description (optional)">
				{#snippet children(describedBy)}
					<Input
						id="role-desc"
						name="description"
						placeholder="Short summary of who gets this role"
						maxlength={300}
						bind:value={newDescription}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</Field>
		</div>

		<fieldset class="space-y-4 rounded-md border border-border p-4">
			<legend class="px-1 text-xs font-semibold uppercase tracking-wide text-muted">
				Capabilities
			</legend>
			<div class="grid gap-4 md:grid-cols-3">
				{#each PERMISSION_GROUPS as group}
					<div class="space-y-2">
						<p class="text-xs font-semibold text-text">{group}</p>
						{#each PERMISSION_CATALOG.filter((p) => p.group === group) as perm}
							<label class="flex items-start gap-2 text-xs text-text">
								<input
									type="checkbox"
									name="permissions"
									value={perm.key}
									checked={perm.key === 'tickets.create'}
									class="mt-0.5 h-4 w-4 rounded-sm border-border-strong text-primary focus:ring-ring"
								/>
								<span>
									<span class="font-medium">{perm.label}</span>
									<span class="block text-muted">{perm.description}</span>
								</span>
							</label>
						{/each}
					</div>
				{/each}
			</div>
		</fieldset>

		<Button type="submit" variant="primary" loading={creating}>
			{creating ? 'Creating…' : 'Create role'}
		</Button>
	</form>
</Card>

{#if form?.actionError}
	<Alert variant="danger" class="mb-4">{form.actionError}</Alert>
{:else if form?.saved}
	<Alert variant="success" class="mb-4">Role updated.</Alert>
{:else if form?.toggled}
	<Alert variant="success" class="mb-4">Role status updated.</Alert>
{:else if form?.removed}
	<Alert variant="success" class="mb-4">Role permanently removed.</Alert>
{/if}

<div class="space-y-4">
	{#each data.roles as role (role.id)}
		{@const isSaving = busyKey === `save:${role.id}`}
		{@const isSettingDefault = busyKey === `default:${role.id}`}
		{@const isToggling = busyKey === `toggle:${role.id}`}
		{@const isRemoving = busyKey === `remove:${role.id}`}
		<Card>
			<div class="mb-4 flex flex-wrap items-center justify-between gap-2">
				<div class="flex flex-wrap items-center gap-2">
					<h3 class="text-base font-semibold text-text">{role.name}</h3>
					<Badge variant={role.is_active ? 'success' : 'neutral'}>
						{role.is_active ? 'Active' : 'Archived'}
					</Badge>
					{#if role.is_default}
						<Badge variant="info">Default for new accounts</Badge>
					{/if}
					<span class="font-mono text-xs text-muted">{role.userCount} users</span>
				</div>

				<div class="flex flex-wrap items-center gap-2">
					{#if !role.is_default && role.is_active}
						<form
							method="POST"
							action="?/setDefault"
							use:enhance={withBusy(`default:${role.id}`)}
						>
							<input type="hidden" name="id" value={role.id} />
							<Button type="submit" variant="secondary" size="sm" loading={isSettingDefault}>
								Set as default
							</Button>
						</form>
					{/if}
					{#if !role.is_default}
						<form method="POST" action="?/toggle" use:enhance={withBusy(`toggle:${role.id}`)}>
							<input type="hidden" name="id" value={role.id} />
							<input type="hidden" name="next_active" value={role.is_active ? 'false' : 'true'} />
							<Button type="submit" variant="secondary" size="sm" loading={isToggling}>
								{role.is_active ? 'Archive' : 'Activate'}
							</Button>
						</form>
					{/if}
					{#if role.userCount === 0 && !role.is_default}
						<form method="POST" action="?/remove" use:enhance={withBusy(`remove:${role.id}`)}>
							<input type="hidden" name="id" value={role.id} />
							<Button type="submit" variant="danger" size="sm" loading={isRemoving}>
								Remove
							</Button>
						</form>
					{/if}
				</div>
			</div>

			<form
				method="POST"
				action="?/update"
				use:enhance={withBusy(`save:${role.id}`)}
				class="space-y-4"
			>
				<input type="hidden" name="id" value={role.id} />
				<div class="grid gap-3 md:grid-cols-2">
					<div>
						<label for="r-name-{role.id}" class="mb-1 block text-xs font-medium text-muted">
							Role name
						</label>
						<Input id="r-name-{role.id}" name="name" value={role.name} required />
					</div>
					<div>
						<label for="r-desc-{role.id}" class="mb-1 block text-xs font-medium text-muted">
							Description
						</label>
						<Input
							id="r-desc-{role.id}"
							name="description"
							value={role.description ?? ''}
							maxlength={300}
						/>
					</div>
				</div>

				<div class="grid gap-4 rounded-md border border-border bg-surface-subtle p-3 md:grid-cols-3">
					{#each PERMISSION_GROUPS as group}
						<div class="space-y-1.5">
							<p class="text-xs font-semibold text-text">{group}</p>
							{#each PERMISSION_CATALOG.filter((p) => p.group === group) as perm}
								<label class="flex items-center gap-2 text-xs text-text">
									<input
										type="checkbox"
										name="permissions"
										value={perm.key}
										checked={role.permissions.includes(perm.key)}
										class="h-4 w-4 rounded-sm border-border-strong text-primary focus:ring-ring"
									/>
									<span>{perm.label}</span>
								</label>
							{/each}
						</div>
					{/each}
				</div>

				<Button type="submit" variant="secondary" size="sm" loading={isSaving}>
					{isSaving ? 'Saving…' : 'Save role changes'}
				</Button>
			</form>
		</Card>
	{/each}
</div>
