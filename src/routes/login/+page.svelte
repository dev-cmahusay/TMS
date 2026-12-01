<script lang="ts">
	import { enhance } from '$app/forms';
	import PublicShell from '$lib/components/layout/PublicShell.svelte';
	import Alert from '$lib/components/ui/Alert.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let identifier = $state('');
	let password = $state('');
	let showPassword = $state(false);
	let submitting = $state(false);

	$effect(() => {
		if (form?.identifier) {
			identifier = form.identifier;
		}
	});
</script>

<PublicShell title="Sign in — Ticket Management System" showStaffLink={false} narrow>
	<Card>
		<PageHeader
			title="Sign in"
			subtitle="Use your email address or ID number to access the ticket portal."
		/>

		{#if form?.error}
			<Alert variant="danger" class="mb-4">{form.error}</Alert>
		{:else if data.disabledNotice}
			<Alert variant="danger" class="mb-4">
				Your account is disabled or inactive. Contact your administrator.
			</Alert>
		{:else if data.activatedNotice}
			<Alert variant="success" class="mb-4">
				Your account has been activated. Sign in with your new password.
			</Alert>
		{/if}

		<form
			method="POST"
			class="space-y-4"
			use:enhance={() => {
				submitting = true;
				return async ({ update }) => {
					await update({ reset: false });
					submitting = false;
				};
			}}
		>
			<input type="hidden" name="next" value={data.next} />

			<Field id="login-identifier" label="Email or ID number" required>
				{#snippet children(describedBy)}
					<Input
						id="login-identifier"
						name="identifier"
						type="text"
						autocomplete="username"
						placeholder="e.g. name@org.edu or 2026-0001"
						required
						bind:value={identifier}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</Field>

			<Field id="login-password" label="Password" required>
				{#snippet children(describedBy)}
					<div class="flex gap-2">
						<Input
							id="login-password"
							name="password"
							type={showPassword ? 'text' : 'password'}
							autocomplete="current-password"
							required
							bind:value={password}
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

			<Button type="submit" variant="primary" fullWidth loading={submitting}>
				{submitting ? 'Signing in…' : 'Sign in'}
			</Button>
		</form>

		<div class="mt-5 space-y-2 border-t border-border pt-4 text-center text-xs text-muted">
			<p>
				First time here with an ID &amp; activation code?
				<a
					href="/activate"
					class="font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring rounded-sm"
				>
					Activate your account
				</a>
			</p>
			<p>Forgot your password? Ask your administrator to reset it.</p>
		</div>
	</Card>
</PublicShell>
