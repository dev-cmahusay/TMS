<script lang="ts">
	import { enhance } from '$app/forms';
	import Alert from '$lib/components/ui/Alert.svelte';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let newPassword = $state('');
	let confirmPassword = $state('');
	let showPassword = $state(false);
	let saving = $state(false);
</script>

<svelte:head>
	<title>My Account — TMS Portal</title>
</svelte:head>

<PageHeader title="My Account" subtitle="Your profile, department memberships, and password." />

{#if data.forcePasswordChange && !form?.passwordSaved}
	<Alert variant="warning" class="mb-6">
		Please set a new personal password before continuing to use the system.
	</Alert>
{/if}

<div class="grid gap-6 lg:grid-cols-2">
	<Card>
		<h2 class="mb-4 text-base font-semibold text-text">Profile Details</h2>
		<dl class="space-y-3 text-sm">
			<div>
				<dt class="text-xs font-medium uppercase tracking-wide text-muted">Full Name</dt>
				<dd class="mt-0.5 font-medium text-text">{data.profile.full_name}</dd>
			</div>
			{#if data.profile.external_id}
				<div>
					<dt class="text-xs font-medium uppercase tracking-wide text-muted">ID Number</dt>
					<dd class="mt-0.5 font-mono text-text">{data.profile.external_id}</dd>
				</div>
			{/if}
			<div>
				<dt class="text-xs font-medium uppercase tracking-wide text-muted">Role</dt>
				<dd class="mt-1">
					<Badge variant="info">{data.profile.role_name}</Badge>
				</dd>
			</div>
			<div>
				<dt class="text-xs font-medium uppercase tracking-wide text-muted">Assigned Departments</dt>
				<dd class="mt-1 flex flex-wrap gap-1.5">
					{#if data.profile.departments.length === 0}
						<span class="text-muted">None (Requester access)</span>
					{:else}
						{#each data.profile.departments as dept}
							<Badge variant="neutral">{dept.name}</Badge>
						{/each}
					{/if}
				</dd>
			</div>
		</dl>
	</Card>

	<Card>
		<h2 class="mb-4 text-base font-semibold text-text">Change Password</h2>

		{#if form?.passwordSaved}
			<Alert variant="success" class="mb-4">Password updated successfully.</Alert>
		{:else if form?.passwordError}
			<Alert variant="danger" class="mb-4">{form.passwordError}</Alert>
		{/if}

		<form
			method="POST"
			action="?/changePassword"
			class="space-y-4"
			use:enhance={() => {
				saving = true;
				return async ({ update, result }) => {
					await update({ reset: false });
					if (result.type === 'success') {
						newPassword = '';
						confirmPassword = '';
					}
					saving = false;
				};
			}}
		>
			<Field id="acc-new-pw" label="New password" hint="At least 8 characters." required>
				{#snippet children(describedBy)}
					<div class="flex gap-2">
						<Input
							id="acc-new-pw"
							name="new_password"
							type={showPassword ? 'text' : 'password'}
							autocomplete="new-password"
							required
							bind:value={newPassword}
							aria-describedby={describedBy}
						/>
						<Button
							type="button"
							variant="secondary"
							aria-pressed={showPassword}
							onclick={() => (showPassword = !showPassword)}
						>
							{showPassword ? 'Hide' : 'Show'}
						</Button>
					</div>
				{/snippet}
			</Field>

			<Field id="acc-confirm-pw" label="Confirm new password" required>
				{#snippet children(describedBy)}
					<Input
						id="acc-confirm-pw"
						name="confirm_password"
						type={showPassword ? 'text' : 'password'}
						autocomplete="new-password"
						required
						bind:value={confirmPassword}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</Field>

			<Button type="submit" variant="primary" loading={saving}>
				{saving ? 'Updating…' : 'Update password'}
			</Button>
		</form>
	</Card>
</div>
