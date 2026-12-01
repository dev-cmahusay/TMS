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
	import Textarea from '$lib/components/ui/Textarea.svelte';
	import { ACCOUNT_STATUS_BADGE_MAP } from '$lib/ui/status';
	import { formatRelativeManila } from '$lib/utils/format-date';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let activeTab = $state<'accounts' | 'directory'>('accounts');
	let creatingUser = $state(false);
	let importingCsv = $state(false);
	let addingDir = $state(false);
	let busyKey = $state<string | null>(null);

	function withBusy(key: string, resetOnSuccess = false): SubmitFunction {
		return () => {
			busyKey = key;
			return async ({ update, result }) => {
				await update({ reset: resetOnSuccess && result.type === 'success' });
				busyKey = null;
			};
		};
	}

	let defaultRoleId = $derived(
		data.roles.find((r) => r.is_default && r.is_active)?.id ?? data.roles[0]?.id ?? ''
	);

	function downloadCodesCsv(
		rows: Array<{ external_id: string; full_name: string; claim_code: string }>
	) {
		const header = 'external_id,full_name,activation_code';
		const body = rows
			.map((r) => `"${r.external_id.replace(/"/g, '""')}","${r.full_name.replace(/"/g, '""')}","${r.claim_code}"`)
			.join('\n');
		const blob = new Blob([`${header}\n${body}\n`], { type: 'text/csv;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `activation-codes-${new Date().toISOString().slice(0, 10)}.csv`;
		a.click();
		URL.revokeObjectURL(url);
	}

	$effect(() => {
		if (form?.generatedCodes || form?.dirError || form?.dirRemoved) {
			activeTab = 'directory';
		}
	});
</script>

<svelte:head>
	<title>Users & Activation Directory — TMS Portal</title>
</svelte:head>

<PageHeader
	title="Users & directory"
	subtitle="Manage accounts, assign roles and departments, or issue one-time activation codes for ID-based self-onboarding."
/>

<div class="mb-6 flex gap-2 border-b border-border pb-3">
	<Button
		type="button"
		variant={activeTab === 'accounts' ? 'primary' : 'secondary'}
		size="sm"
		onclick={() => (activeTab = 'accounts')}
	>
		User accounts ({data.users.length})
	</Button>
	<Button
		type="button"
		variant={activeTab === 'directory' ? 'primary' : 'secondary'}
		size="sm"
		onclick={() => (activeTab = 'directory')}
	>
		Activation directory ({data.directory.length})
	</Button>
</div>

{#if activeTab === 'accounts'}
	<Card class="mb-6">
		<h2 class="mb-4 text-base font-semibold text-text">Create user account directly</h2>

		{#if form?.createError}
			<Alert variant="danger" class="mb-4">{form.createError}</Alert>
		{:else if form?.userCreated}
			<Alert variant="success" class="mb-4">
				Account created for <strong>{form.createdName}</strong>.
			</Alert>
		{/if}

		<form
			method="POST"
			action="?/createUser"
			class="space-y-4"
			use:enhance={() => {
				creatingUser = true;
				return async ({ update, result }) => {
					await update({ reset: result.type === 'success' });
					creatingUser = false;
				};
			}}
		>
			<div class="grid gap-4 md:grid-cols-3">
				<Field id="u-name" label="Full name" required>
					{#snippet children(describedBy)}
						<Input id="u-name" name="full_name" required aria-describedby={describedBy} />
					{/snippet}
				</Field>
				<Field id="u-email" label="Email (optional if ID set)">
					{#snippet children(describedBy)}
						<Input id="u-email" name="email" type="email" aria-describedby={describedBy} />
					{/snippet}
				</Field>
				<Field id="u-ext" label="ID number (optional if email set)">
					{#snippet children(describedBy)}
						<Input
							id="u-ext"
							name="external_id"
							placeholder="e.g. EMP-042 or 2026-0001"
							aria-describedby={describedBy}
						/>
					{/snippet}
				</Field>
			</div>

			<div class="grid gap-4 md:grid-cols-3">
				<Field id="u-pw" label="Temporary password" hint="Min. 8 characters" required>
					{#snippet children(describedBy)}
						<Input
							id="u-pw"
							name="password"
							type="text"
							minlength={8}
							required
							aria-describedby={describedBy}
						/>
					{/snippet}
				</Field>
				<Field id="u-role" label="Role" required>
					{#snippet children(describedBy)}
						<Select id="u-role" name="role_id" value={defaultRoleId} required aria-describedby={describedBy}>
							{#each data.roles.filter((r) => r.is_active) as role}
								<option value={role.id}>{role.name}</option>
							{/each}
						</Select>
					{/snippet}
				</Field>
				<Field id="u-phone" label="Contact number (optional)">
					{#snippet children(describedBy)}
						<Input id="u-phone" name="contact_number" aria-describedby={describedBy} />
					{/snippet}
				</Field>
			</div>

			{#if data.departments.length > 0}
				<fieldset class="rounded-md border border-border p-3">
					<legend class="px-1 text-xs font-medium text-muted">
						Assigned departments (for receiving/handling tickets)
					</legend>
					<div class="mt-1 flex flex-wrap gap-4">
						{#each data.departments.filter((d) => d.is_active) as dept}
							<label class="flex items-center gap-2 text-xs text-text">
								<input
									type="checkbox"
									name="department_ids"
									value={dept.id}
									class="h-4 w-4 rounded-sm border-border-strong text-primary focus:ring-ring"
								/>
								<span>{dept.name}</span>
							</label>
						{/each}
					</div>
				</fieldset>
			{/if}

			<div class="flex flex-wrap items-center justify-between gap-4">
				<label class="flex items-center gap-2 text-xs text-text">
					<input
						type="checkbox"
						name="must_change_password"
						checked
						class="h-4 w-4 rounded-sm border-border-strong text-primary focus:ring-ring"
					/>
					<span>Require user to change password on first sign-in</span>
				</label>
				<Button type="submit" variant="primary" loading={creatingUser}>
					{creatingUser ? 'Creating…' : 'Create account'}
				</Button>
			</div>
		</form>
	</Card>

	{#if form?.userError}
		<Alert variant="danger" class="mb-4">{form.userError}</Alert>
	{:else if form?.userSaved}
		<Alert variant="success" class="mb-4">User updated.</Alert>
	{:else if form?.passwordReset}
		<Alert variant="success" class="mb-4">
			Temporary password set. The user will be prompted to change it on next sign-in.
		</Alert>
	{/if}

	<div class="space-y-4">
		{#each data.users as u (u.id)}
			{@const isSelf = u.id === data.currentUserId}
			{@const statusMeta = ACCOUNT_STATUS_BADGE_MAP[u.status]}
			{@const isSavingUser = busyKey === `save:${u.id}`}
			{@const isResettingPw = busyKey === `resetpw:${u.id}`}
			<Card>
				<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
					<div class="flex flex-wrap items-center gap-2">
						<h3 class="text-sm font-semibold text-text">{u.full_name}</h3>
						{#if u.external_id}
							<span class="font-mono text-xs text-muted">{u.external_id}</span>
						{/if}
						{#if u.email}
							<span class="text-xs text-muted">{u.email}</span>
						{/if}
						<Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
						{#if isSelf}
							<Badge variant="info">You</Badge>
						{/if}
					</div>
				</div>

				<form
					method="POST"
					action="?/updateUser"
					use:enhance={withBusy(`save:${u.id}`)}
					class="space-y-3"
				>
					<input type="hidden" name="id" value={u.id} />
					<div class="grid gap-3 md:grid-cols-12">
						<div class="md:col-span-3">
							<label for="un-{u.id}" class="mb-1 block text-xs font-medium text-muted">Full name</label>
							<Input id="un-{u.id}" name="full_name" value={u.full_name} required />
						</div>
						<div class="md:col-span-2">
							<label for="uid-{u.id}" class="mb-1 block text-xs font-medium text-muted">ID number</label>
							<Input id="uid-{u.id}" name="external_id" value={u.external_id ?? ''} />
						</div>
						<div class="md:col-span-2">
							<label for="up-{u.id}" class="mb-1 block text-xs font-medium text-muted">Contact</label>
							<Input id="up-{u.id}" name="contact_number" value={u.contact_number ?? ''} />
						</div>
						<div class="md:col-span-3">
							<label for="ur-{u.id}" class="mb-1 block text-xs font-medium text-muted">Role</label>
							<Select id="ur-{u.id}" name="role_id" value={u.role_id} disabled={isSelf}>
								{#each data.roles as role}
									<option value={role.id}>
										{role.name}{role.is_active ? '' : ' (Archived)'}
									</option>
								{/each}
							</Select>
						</div>
						<div class="md:col-span-2">
							<label for="us-{u.id}" class="mb-1 block text-xs font-medium text-muted">Status</label>
							<Select id="us-{u.id}" name="status" value={u.status} disabled={isSelf}>
								<option value="active">Active</option>
								<option value="pending">Pending</option>
								<option value="disabled">Disabled</option>
							</Select>
						</div>
					</div>

					{#if data.departments.length > 0}
						<div class="flex flex-wrap items-center gap-3 rounded-md bg-surface-subtle px-3 py-2">
							<span class="text-xs font-medium text-muted">Departments:</span>
							{#each data.departments as dept}
								<label class="flex items-center gap-1.5 text-xs text-text">
									<input
										type="checkbox"
										name="department_ids"
										value={dept.id}
										checked={u.departmentIds.includes(dept.id)}
										class="h-4 w-4 rounded-sm border-border-strong text-primary focus:ring-ring"
									/>
									<span>{dept.name}</span>
								</label>
							{/each}
						</div>
					{/if}

					<div class="flex flex-wrap items-center justify-between gap-2">
						<Button type="submit" variant="secondary" size="sm" loading={isSavingUser}>
							{isSavingUser ? 'Saving…' : 'Save changes'}
						</Button>
					</div>
				</form>

				{#if !isSelf}
					<form
						method="POST"
						action="?/resetPassword"
						use:enhance={withBusy(`resetpw:${u.id}`, true)}
						class="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3"
					>
						<input type="hidden" name="id" value={u.id} />
						<Input
							name="temp_password"
							type="text"
							minlength={8}
							placeholder="New temporary password (min 8 chars)"
							aria-label="Temporary password for {u.full_name}"
							class="max-w-xs"
						/>
						<Button type="submit" variant="ghost" size="sm" loading={isResettingPw}>
							{isResettingPw ? 'Resetting…' : 'Reset password'}
						</Button>
					</form>
				{/if}
			</Card>
		{/each}
	</div>
{:else}
	<!-- Activation Directory Tab -->
	{#if form?.generatedCodes && form.generatedCodes.length > 0}
		<Alert variant="success" class="mb-6">
			<div class="space-y-3">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<p class="font-semibold">
						One-time activation codes generated ({form.generatedCodes.length})
						{#if form.skippedCount}
							— {form.skippedCount} skipped
						{/if}
					</p>
					<Button
						type="button"
						variant="secondary"
						size="sm"
						onclick={() => downloadCodesCsv(form.generatedCodes!)}
					>
						Download CSV
					</Button>
				</div>
				<p class="text-xs">
					Copy or download these codes now. Only cryptographic hashes are stored in the database, so plaintext codes cannot be viewed again later.
				</p>
				<div class="max-h-48 overflow-auto rounded-md border border-border bg-surface p-2 font-mono text-xs text-text">
					{#each form.generatedCodes as row}
						<div>{row.external_id}, {row.full_name} → <strong>{row.claim_code}</strong></div>
					{/each}
				</div>
			</div>
		</Alert>
	{/if}

	{#if form?.dirError}
		<Alert variant="danger" class="mb-4">{form.dirError}</Alert>
	{:else if form?.dirRemoved}
		<Alert variant="success" class="mb-4">Directory entry removed.</Alert>
	{/if}

	<div class="mb-6 grid gap-6 lg:grid-cols-2">
		<Card>
			<h2 class="mb-3 text-base font-semibold text-text">Add single ID to directory</h2>
			<form
				method="POST"
				action="?/addDirectoryEntry"
				class="space-y-3"
				use:enhance={() => {
					addingDir = true;
					return async ({ update, result }) => {
						await update({ reset: result.type === 'success' });
						addingDir = false;
					};
				}}
			>
				<Field id="dir-id" label="ID number" required>
					{#snippet children(describedBy)}
						<Input
							id="dir-id"
							name="external_id"
							placeholder="e.g. 2026-0001"
							required
							aria-describedby={describedBy}
						/>
					{/snippet}
				</Field>
				<Field id="dir-name" label="Full name" required>
					{#snippet children(describedBy)}
						<Input
							id="dir-name"
							name="full_name"
							placeholder="e.g. Maria Santos"
							required
							aria-describedby={describedBy}
						/>
					{/snippet}
				</Field>
				<div class="grid gap-3 sm:grid-cols-2">
					<Field id="dir-role" label="Default role (optional)">
						{#snippet children(describedBy)}
							<Select id="dir-role" name="default_role_id" aria-describedby={describedBy}>
								<option value="">System default role</option>
								{#each data.roles.filter((r) => r.is_active) as role}
									<option value={role.id}>{role.name}</option>
								{/each}
							</Select>
						{/snippet}
					</Field>
					<Field id="dir-dept" label="Default department (optional)">
						{#snippet children(describedBy)}
							<Select id="dir-dept" name="default_department_id" aria-describedby={describedBy}>
								<option value="">None (requester only)</option>
								{#each data.departments.filter((d) => d.is_active) as dept}
									<option value={dept.id}>{dept.name}</option>
								{/each}
							</Select>
						{/snippet}
					</Field>
				</div>
				<Button type="submit" variant="primary" loading={addingDir}>
					{addingDir ? 'Generating…' : 'Generate activation code'}
				</Button>
			</form>
		</Card>

		<Card>
			<h2 class="mb-3 text-base font-semibold text-text">Bulk CSV import (up to 200 rows)</h2>
			<form
				method="POST"
				action="?/importDirectoryCsv"
				class="space-y-3"
				use:enhance={() => {
					importingCsv = true;
					return async ({ update, result }) => {
						await update({ reset: result.type === 'success' });
						importingCsv = false;
					};
				}}
			>
				<Field
					id="csv-rows"
					label="ID, Full Name (one per line)"
					hint="Example: 2026-0001, Juan Dela Cruz"
					required
				>
					{#snippet children(describedBy)}
						<Textarea
							id="csv-rows"
							name="csv_rows"
							rows={5}
							placeholder="2026-0001, Juan Dela Cruz&#10;2026-0002, Maria Clara"
							required
							aria-describedby={describedBy}
						/>
					{/snippet}
				</Field>
				<div class="grid gap-3 sm:grid-cols-2">
					<Field id="csv-role" label="Role for batch">
						{#snippet children(describedBy)}
							<Select id="csv-role" name="default_role_id" aria-describedby={describedBy}>
								<option value="">System default role</option>
								{#each data.roles.filter((r) => r.is_active) as role}
									<option value={role.id}>{role.name}</option>
								{/each}
							</Select>
						{/snippet}
					</Field>
					<Field id="csv-dept" label="Department for batch">
						{#snippet children(describedBy)}
							<Select id="csv-dept" name="default_department_id" aria-describedby={describedBy}>
								<option value="">None (requester only)</option>
								{#each data.departments.filter((d) => d.is_active) as dept}
									<option value={dept.id}>{dept.name}</option>
								{/each}
							</Select>
						{/snippet}
					</Field>
				</div>
				<Button type="submit" variant="primary" loading={importingCsv}>
					{importingCsv ? 'Importing…' : 'Import & generate codes'}
				</Button>
			</form>
		</Card>
	</div>

	<Card padding="none">
		{#if data.directory.length === 0}
			<p class="p-6 text-center text-sm text-muted">
				No activation directory entries yet. Add or import IDs above so users can activate at <code>/activate</code>.
			</p>
		{:else}
			<div class="divide-y divide-border">
				{#each data.directory as entry (entry.id)}
					{@const isRegen = busyKey === `regen:${entry.id}`}
					{@const isRemovingDir = busyKey === `rmdir:${entry.id}`}
					<div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
						<div>
							<p class="font-medium text-text">
								<span class="font-mono">{entry.external_id}</span> — {entry.full_name}
							</p>
							<p class="text-xs text-muted">
								Role: {entry.default_role_name ?? 'System default'}
								{#if entry.default_department_name}
									· Dept: {entry.default_department_name}
								{/if}
								{#if entry.claimed_at}
									· Activated {formatRelativeManila(entry.claimed_at)}
								{/if}
							</p>
						</div>
						<div class="flex items-center gap-2">
							<Badge variant={entry.claimed_by ? 'success' : 'warning'}>
								{entry.claimed_by ? 'Activated' : 'Unclaimed'}
							</Badge>
							{#if !entry.claimed_by}
								<form
									method="POST"
									action="?/regenerateCode"
									use:enhance={withBusy(`regen:${entry.id}`)}
								>
									<input type="hidden" name="id" value={entry.id} />
									<Button type="submit" variant="secondary" size="sm" loading={isRegen}>
										New code
									</Button>
								</form>
							{/if}
							<form
								method="POST"
								action="?/removeDirectoryEntry"
								use:enhance={withBusy(`rmdir:${entry.id}`)}
							>
								<input type="hidden" name="id" value={entry.id} />
								<Button type="submit" variant="ghost" size="sm" loading={isRemovingDir}>
									Remove
								</Button>
							</form>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Card>
{/if}
