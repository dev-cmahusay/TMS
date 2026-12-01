<script lang="ts">
	import PublicShell from '$lib/components/layout/PublicShell.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
</script>

<PublicShell title="Ticket Management System" narrow>
	<Card>
		<PageHeader
			title="Ticket Management System"
			subtitle="Sign in or activate your account to submit and track requests."
		/>
		<div class="flex flex-col gap-3">
			<a
				href="/login"
				class="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-fg hover:bg-primary-hover"
			>
				Sign in
			</a>
			<a
				href="/activate"
				class="inline-flex min-h-11 items-center justify-center rounded-md border border-border-strong bg-surface px-4 text-sm font-medium text-text hover:bg-surface-subtle"
			>
				Activate account with ID
			</a>
		</div>
	</Card>
</PublicShell>
