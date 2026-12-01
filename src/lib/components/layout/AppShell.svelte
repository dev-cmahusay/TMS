<script lang="ts">
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Badge from '$lib/components/ui/Badge.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import ThemeToggle from '$lib/components/ui/ThemeToggle.svelte';
	import { canAccessQueue, hasPermission, type Permission } from '$lib/permissions';

	interface ShellProfile {
		id: string;
		full_name: string;
		external_id: string | null;
		role_name: string;
		permissions: Permission[];
		departments: Array<{ id: string; name: string; code: string | null }>;
	}

	let {
		profile,
		unreadCount = 0,
		children
	}: {
		profile: ShellProfile;
		unreadCount?: number;
		children: Snippet;
	} = $props();

	const pathname = $derived(page.url.pathname);
	let signingOut = $state(false);

	interface NavItem {
		href: string;
		label: string;
		exact?: boolean;
		badgeCount?: number;
	}

	const personalNav = $derived.by(() => {
		const items: NavItem[] = [];
		if (hasPermission(profile, 'tickets.create')) {
			items.push({ href: '/app/tickets/new', label: 'New ticket', exact: true });
		}
		items.push({ href: '/app/my-tickets', label: 'My tickets', exact: true });
		items.push({
			href: '/app/notifications',
			label: 'Notifications',
			exact: true,
			badgeCount: unreadCount
		});
		return items;
	});

	const departmentNav = $derived.by(() => {
		const items: NavItem[] = [];
		if (hasPermission(profile, 'dashboard.view')) {
			items.push({ href: '/app', label: 'Dashboard', exact: true });
		}
		if (canAccessQueue(profile)) {
			items.push({ href: '/app/tickets', label: 'Department queue', exact: true });
		}
		if (hasPermission(profile, 'tickets.assign')) {
			items.push({ href: '/app/workload', label: 'Workload', exact: true });
		}
		return items;
	});

	const adminNav = $derived.by(() => {
		const items: NavItem[] = [];
		if (hasPermission(profile, 'admin.departments')) {
			items.push({ href: '/app/admin/departments', label: 'Departments' });
		}
		if (hasPermission(profile, 'admin.categories')) {
			items.push({ href: '/app/admin/categories', label: 'Categories' });
		}
		if (hasPermission(profile, 'admin.roles')) {
			items.push({ href: '/app/admin/roles', label: 'Roles' });
		}
		if (hasPermission(profile, 'admin.users')) {
			items.push({ href: '/app/admin/users', label: 'Users & Directory' });
		}
		if (hasPermission(profile, 'admin.audit')) {
			items.push({ href: '/app/admin/audit', label: 'Audit log' });
		}
		return items;
	});

	const homeHref = $derived(
		hasPermission(profile, 'dashboard.view') ? '/app' : '/app/my-tickets'
	);

	function isActive(item: NavItem): boolean {
		if (item.exact) return pathname === item.href;
		return pathname === item.href || pathname.startsWith(`${item.href}/`);
	}
</script>

<div class="min-h-screen bg-bg text-text lg:flex">
	<a
		href="#main-content"
		class="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-fg"
	>
		Skip to content
	</a>

	<!-- Mobile top header + single-row nav strip (< lg) -->
	<div class="border-b border-border bg-surface lg:hidden">
		<div class="flex h-14 items-center justify-between px-4">
			<a
				href={homeHref}
				class="inline-flex min-h-11 items-center text-base font-semibold text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring rounded-sm"
			>
				TMS Portal
			</a>
			<div class="flex items-center gap-2">
				<ThemeToggle />
				<a
					href="/app/account"
					class="inline-flex min-h-11 items-center rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-text hover:bg-surface-subtle"
				>
					Account
				</a>
				<form
					method="POST"
					action="/logout"
					use:enhance={() => {
						signingOut = true;
						return async ({ update }) => {
							await update();
							signingOut = false;
						};
					}}
				>
					<Button
						type="submit"
						variant="secondary"
						aria-label="Sign out"
						title="Sign out"
						loading={signingOut}
						class="min-w-11 px-0"
					>
						{#if !signingOut}
							<Icon name="logout" size="sm" />
						{/if}
					</Button>
				</form>
			</div>
		</div>
		<nav aria-label="Main navigation" class="subtle-scroll flex gap-1 overflow-x-auto border-t border-border px-2">
			{#each [...departmentNav, ...personalNav, ...adminNav] as item}
				<a
					href={item.href}
					aria-current={isActive(item) ? 'page' : undefined}
					class="inline-flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring {isActive(item)
						? 'border-primary text-primary'
						: 'border-transparent text-muted hover:text-text'}"
				>
					<span>{item.label}</span>
					{#if item.badgeCount && item.badgeCount > 0}
						<span class="rounded-full bg-primary px-1.5 py-0.5 font-mono text-xs font-semibold text-primary-fg">
							{item.badgeCount}
						</span>
					{/if}
				</a>
			{/each}
		</nav>
	</div>

	<!-- Desktop left sidebar (>= lg) -->
	<aside
		class="subtle-scroll hidden w-60 shrink-0 border-r border-border bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:self-start lg:flex-col lg:justify-between lg:overflow-y-auto lg:p-4"
	>
		<div class="space-y-6">
			<a
				href={homeHref}
				class="block rounded-sm px-2 py-1 text-base font-bold text-text hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
			>
				TMS Portal
			</a>

			<nav aria-label="Main navigation" class="space-y-4">
				{#if departmentNav.length > 0}
					<div class="space-y-1">
						<p class="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted">
							Department
						</p>
						{#each departmentNav as item}
							<a
								href={item.href}
								aria-current={isActive(item) ? 'page' : undefined}
								class="flex min-h-11 items-center justify-between rounded-md px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring {isActive(item)
									? 'bg-surface-subtle text-primary'
									: 'text-muted hover:bg-surface-subtle hover:text-text'}"
							>
								<span>{item.label}</span>
							</a>
						{/each}
					</div>
				{/if}

				<div class="space-y-1">
					<p class="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted">
						My Requests
					</p>
					{#each personalNav as item}
						<a
							href={item.href}
							aria-current={isActive(item) ? 'page' : undefined}
							class="flex min-h-11 items-center justify-between rounded-md px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring {isActive(item)
								? 'bg-surface-subtle text-primary'
								: 'text-muted hover:bg-surface-subtle hover:text-text'}"
						>
							<span>{item.label}</span>
							{#if item.badgeCount && item.badgeCount > 0}
								<span class="rounded-full bg-primary px-2 py-0.5 font-mono text-xs font-semibold text-primary-fg">
									{item.badgeCount}
								</span>
							{/if}
						</a>
					{/each}
				</div>

				{#if adminNav.length > 0}
					<div class="space-y-1">
						<p class="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted">
							Administration
						</p>
						{#each adminNav as item}
							<a
								href={item.href}
								aria-current={isActive(item) ? 'page' : undefined}
								class="flex min-h-11 items-center rounded-md px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring {isActive(item)
									? 'bg-surface-subtle text-primary'
									: 'text-muted hover:bg-surface-subtle hover:text-text'}"
							>
								{item.label}
							</a>
						{/each}
					</div>
				{/if}
			</nav>
		</div>

		<div class="space-y-3 border-t border-border pt-4">
			<div class="flex items-start justify-between gap-2">
				<a href="/app/account" class="min-w-0 flex-1 rounded-sm hover:opacity-80">
					<p class="truncate text-sm font-medium text-text">{profile.full_name}</p>
					<div class="mt-1 flex flex-wrap gap-1">
						<Badge variant="info">{profile.role_name}</Badge>
					</div>
					{#if profile.departments.length > 0}
						<p class="mt-1 truncate text-xs text-muted">
							{profile.departments.map((d) => d.code ?? d.name).join(', ')}
						</p>
					{/if}
				</a>
				<ThemeToggle />
			</div>
			<form
				method="POST"
				action="/logout"
				use:enhance={() => {
					signingOut = true;
					return async ({ update }) => {
						await update();
						signingOut = false;
					};
				}}
			>
				<Button type="submit" variant="secondary" fullWidth loading={signingOut}>
					{#if !signingOut}
						<Icon name="logout" size="sm" />
					{/if}
					{signingOut ? 'Signing out…' : 'Sign out'}
				</Button>
			</form>
		</div>
	</aside>

	<main id="main-content" class="min-w-0 flex-1 px-4 py-6 lg:px-8">
		<div class="mx-auto max-w-5xl">
			{@render children()}
		</div>
	</main>
</div>
