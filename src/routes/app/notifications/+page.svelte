<script lang="ts">
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '@sveltejs/kit';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import { formatAbsoluteManila, formatRelativeManila } from '$lib/utils/format-date';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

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

	const hasUnread = $derived(data.notifications.some((n) => !n.is_read));
</script>

<svelte:head>
	<title>Notifications — TMS Portal</title>
</svelte:head>

<PageHeader
	title="Notifications"
	subtitle="In-system updates for ticket replies, assignments, transfers, and resolutions."
>
	{#snippet actions()}
		{#if hasUnread}
			<form method="POST" action="?/markAllRead" use:enhance={withBusy('all')}>
				<Button type="submit" variant="secondary" size="sm" loading={busyKey === 'all'}>
					{busyKey === 'all' ? 'Marking…' : 'Mark all as read'}
				</Button>
			</form>
		{/if}
	{/snippet}
</PageHeader>

<Card padding="none">
	{#if data.notifications.length === 0}
		<p class="p-8 text-center text-sm text-muted">You have no notifications yet.</p>
	{:else}
		<div class="divide-y divide-border">
			{#each data.notifications as n (n.id)}
				{@const isMarking = busyKey === `read:${n.id}`}
				<div
					class="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5 {n.is_read
						? ''
						: 'bg-surface-subtle/60'}"
				>
					<div class="min-w-0 flex-1 space-y-1">
						<div class="flex flex-wrap items-center gap-2">
							{#if !n.is_read}
								<Badge variant="info">Unread</Badge>
							{/if}
							{#if n.ticket_ref}
								<a
									href="/app/tickets/{n.ticket_ref}"
									class="text-sm font-semibold text-primary hover:underline"
								>
									{n.title}
								</a>
							{:else}
								<p class="text-sm font-semibold text-text">{n.title}</p>
							{/if}
						</div>
						<p class="text-sm text-text">{n.body}</p>
						<p class="text-xs text-muted" title={formatAbsoluteManila(n.created_at)}>
							{formatRelativeManila(n.created_at)}
						</p>
					</div>

					<div class="flex items-center gap-2">
						{#if n.ticket_ref}
							<Button href="/app/tickets/{n.ticket_ref}" variant="secondary" size="sm">
								Open ticket
							</Button>
						{/if}
						{#if !n.is_read}
							<form method="POST" action="?/markRead" use:enhance={withBusy(`read:${n.id}`)}>
								<input type="hidden" name="id" value={n.id} />
								<Button type="submit" variant="ghost" size="sm" loading={isMarking}>
									Mark read
								</Button>
							</form>
						{/if}
					</div>
				</div>
			{/each}
		</div>
	{/if}
</Card>
