<script lang="ts">
	import PublicShell from '$lib/components/layout/PublicShell.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
</script>

<PublicShell title="Privacy notice — Ticket Management System">
	<Card>
		<PageHeader
			title="Privacy notice"
			subtitle="How your account and ticket information is handled (Data Privacy Act of 2012, RA 10173)"
			backHref="/login"
			backLabel="Back to sign in"
		/>

		<div class="space-y-5 text-sm leading-relaxed text-text">
			<section class="space-y-1.5">
				<h2 class="text-base font-semibold">Who this system is for</h2>
				<p class="text-muted">
					This ticket management portal is restricted to authorized members of the organization with
					verified accounts.
				</p>
			</section>

			<section class="space-y-1.5">
				<h2 class="text-base font-semibold">What information we collect</h2>
				<p class="text-muted">
					We store your name, optional ID number, login identifier, assigned role/departments,
					tickets you submit, in-app messages, and any images you attach. During account activation,
					we also store one-way cryptographic hashes for short-term rate limiting.
				</p>
			</section>

			<section class="space-y-1.5">
				<h2 class="text-base font-semibold">Who can see your tickets</h2>
				<p class="text-muted">
					Tickets are visible only to you, authorized staff in the receiving department, and system
					administrators with oversight permissions. Internal department notes are never shared with
					requesters. All ticket communication stays inside the portal.
				</p>
			</section>

			<section class="space-y-1.5">
				<h2 class="text-base font-semibold">Where data is stored</h2>
				<p class="text-muted">
					Records and private photo attachments are stored securely in Supabase (Singapore region)
					with database-level Row-Level Security (RLS) access controls.
				</p>
			</section>

			<section class="space-y-1.5">
				<h2 class="text-base font-semibold">Retention &amp; contact</h2>
				<p class="text-muted">
					Records are retained in accordance with organization policy. To request corrections to
					your profile or account access, contact your system administrator.
				</p>
			</section>
		</div>
	</Card>
</PublicShell>
