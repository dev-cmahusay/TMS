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

	let externalId = $state('');
	let claimCode = $state('');
	let email = $state('');
	let password = $state('');
	let confirmPassword = $state('');
	let showPassword = $state(false);
	let submitting = $state(false);

	$effect(() => {
		if (form?.values?.external_id) externalId = form.values.external_id;
		if (form?.values?.email) email = form.values.email;
	});
</script>

<svelte:head>
	{#if data.turnstileSiteKey}
		<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
	{/if}
</svelte:head>

<PublicShell title="Activate account — Ticket Management System" showStaffLink={false} narrow>
	<Card>
		<PageHeader
			title="Activate your account"
			subtitle="Verify your ID number and one-time activation code to choose your password."
		/>

		{#if form?.error}
			<Alert variant="danger" class="mb-4">{form.error}</Alert>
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
			<Field
				id="act-id"
				label="ID number"
				hint="Your School ID, Employee ID, or organization ID."
				error={form?.fieldErrors?.external_id}
				required
			>
				{#snippet children(describedBy)}
					<Input
						id="act-id"
						name="external_id"
						type="text"
						placeholder="e.g. 2026-0001"
						required
						bind:value={externalId}
						invalid={Boolean(form?.fieldErrors?.external_id)}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</Field>

			<Field
				id="act-code"
				label="Activation code"
				hint="8-character one-time code issued by your administrator."
				error={form?.fieldErrors?.claim_code}
				required
			>
				{#snippet children(describedBy)}
					<Input
						id="act-code"
						name="claim_code"
						type="text"
						placeholder="XXXX-XXXX"
						autocomplete="one-time-code"
						required
						bind:value={claimCode}
						invalid={Boolean(form?.fieldErrors?.claim_code)}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</Field>

			<Field
				id="act-email"
				label="Email address (optional)"
				hint="Optional. Leave blank if you prefer signing in with your ID number only."
				error={form?.fieldErrors?.email}
			>
				{#snippet children(describedBy)}
					<Input
						id="act-email"
						name="email"
						type="email"
						autocomplete="email"
						placeholder="name@organization.org"
						bind:value={email}
						invalid={Boolean(form?.fieldErrors?.email)}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</Field>

			<Field
				id="act-password"
				label="Choose a password"
				hint="At least 8 characters. Do not reuse your ID number."
				error={form?.fieldErrors?.password}
				required
			>
				{#snippet children(describedBy)}
					<div class="flex gap-2">
						<Input
							id="act-password"
							name="password"
							type={showPassword ? 'text' : 'password'}
							autocomplete="new-password"
							required
							bind:value={password}
							invalid={Boolean(form?.fieldErrors?.password)}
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

			<Field
				id="act-confirm"
				label="Confirm password"
				error={form?.fieldErrors?.confirm_password}
				required
			>
				{#snippet children(describedBy)}
					<Input
						id="act-confirm"
						name="confirm_password"
						type={showPassword ? 'text' : 'password'}
						autocomplete="new-password"
						required
						bind:value={confirmPassword}
						invalid={Boolean(form?.fieldErrors?.confirm_password)}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</Field>

			<div>
				<label class="flex items-start gap-2 text-sm text-text">
					<input
						type="checkbox"
						name="privacy_consent"
						required
						class="mt-1 h-4 w-4 rounded-sm border-border-strong text-primary focus:ring-ring"
					/>
					<span>
						I agree to the
						<a href="/privacy" class="font-medium text-primary hover:underline">privacy notice</a>.
					</span>
				</label>
				{#if form?.fieldErrors?.privacy_consent}
					<p class="mt-1 text-xs text-danger">{form.fieldErrors.privacy_consent}</p>
				{/if}
			</div>

			{#if data.turnstileSiteKey}
				<div class="cf-turnstile" data-sitekey={data.turnstileSiteKey}></div>
			{/if}

			<Button type="submit" variant="primary" fullWidth loading={submitting}>
				{submitting ? 'Activating…' : 'Activate account'}
			</Button>
		</form>

		<p class="mt-5 border-t border-border pt-4 text-center text-xs text-muted">
			Already have an active account?
			<a
				href="/login"
				class="font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring rounded-sm"
			>
				Sign in
			</a>
		</p>
	</Card>
</PublicShell>
