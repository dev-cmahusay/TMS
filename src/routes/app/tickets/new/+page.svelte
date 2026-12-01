<script lang="ts">
	import { goto } from '$app/navigation';
	import { prepareImageForUpload } from '$lib/client/resize-image';
	import Alert from '$lib/components/ui/Alert.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Card from '$lib/components/ui/Card.svelte';
	import Field from '$lib/components/ui/Field.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import Select from '$lib/components/ui/Select.svelte';
	import Textarea from '$lib/components/ui/Textarea.svelte';
	import {
		ALLOWED_IMAGE_MIMES,
		createTicketSchema,
		MAX_ATTACHMENTS,
		MAX_IMAGE_BYTES,
		type AllowedImageMime
	} from '$lib/schemas/ticket';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let departmentId = $state('');
	let categoryId = $state('');
	let subject = $state('');
	let description = $state('');

	interface PendingImage {
		id: string;
		blob: Blob;
		mimeType: AllowedImageMime;
		name: string;
		previewUrl: string;
	}

	let images = $state<PendingImage[]>([]);
	let imageError = $state('');
	let fieldErrors = $state<Record<string, string>>({});
	let formError = $state('');
	let submitting = $state(false);

	const selectedDepartment = $derived(
		data.departments.find((d) => d.id === departmentId) ?? null
	);

	const availableCategories = $derived(selectedDepartment?.categories ?? []);

	function handleDepartmentChange(nextId: string) {
		departmentId = nextId;
		categoryId = '';
	}

	async function handleFileSelect(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = Array.from(input.files ?? []);
		input.value = '';
		imageError = '';

		for (const file of files) {
			if (images.length >= MAX_ATTACHMENTS) {
				imageError = 'You can attach up to 3 images.';
				break;
			}
			if (!(ALLOWED_IMAGE_MIMES as readonly string[]).includes(file.type)) {
				imageError = 'Only JPEG, PNG or WebP images are allowed.';
				continue;
			}
			if (file.size > 25 * 1024 * 1024) {
				imageError = 'This image is too large. Please choose a smaller photo.';
				continue;
			}
			try {
				const prepared = await prepareImageForUpload(file);
				images = [
					...images,
					{
						id: crypto.randomUUID(),
						blob: prepared.blob,
						mimeType: prepared.mimeType,
						name: file.name,
						previewUrl: prepared.previewUrl
					}
				];
			} catch (err) {
				imageError =
					err instanceof Error
						? err.message
						: 'This image could not be prepared. Try another photo or submit without it.';
			}
		}
	}

	function removeImage(id: string) {
		const found = images.find((img) => img.id === id);
		if (found) URL.revokeObjectURL(found.previewUrl);
		images = images.filter((img) => img.id !== id);
	}

	async function handleSubmit(event: SubmitEvent) {
		event.preventDefault();
		fieldErrors = {};
		formError = '';

		const parsed = createTicketSchema.safeParse({
			department_id: departmentId,
			category_id: categoryId,
			subject,
			description
		});

		if (!parsed.success) {
			const errs: Record<string, string> = {};
			for (const issue of parsed.error.issues) {
				const key = String(issue.path[0] ?? 'form');
				if (!errs[key]) errs[key] = issue.message;
			}
			fieldErrors = errs;
			return;
		}

		submitting = true;
		try {
			const fd = new FormData();
			fd.set('department_id', parsed.data.department_id);
			fd.set('category_id', String(parsed.data.category_id));
			fd.set('subject', parsed.data.subject);
			fd.set('description', parsed.data.description);
			if (images.length > 0) {
				fd.set(
					'declared_uploads',
					JSON.stringify(images.map((img) => ({ mime_type: img.mimeType })))
				);
			}

			const res = await fetch('?/create', {
				method: 'POST',
				body: fd,
				headers: { accept: 'application/json' }
			});

			const payload = (await res.json()) as {
				type?: string;
				data?: string;
			};

			// SvelteKit deserialize helper via applyAction isn't needed if we parse standard action response
			const { deserialize } = await import('$app/forms');
			const result = deserialize(JSON.stringify(payload));

			if (result.type === 'failure') {
				const d = (result.data ?? {}) as {
					error?: string;
					fieldErrors?: Record<string, string>;
				};
				if (d.fieldErrors) fieldErrors = d.fieldErrors;
				if (d.error) formError = d.error;
				submitting = false;
				return;
			}

			if (result.type !== 'success' || !result.data) {
				formError = 'Could not submit your ticket. Please try again.';
				submitting = false;
				return;
			}

			const created = result.data as {
				ref: string;
				ticketId: string;
				uploads: Array<{ path: string; signedUrl: string; token: string }>;
			};

			// Upload prepared images directly to signed URLs, then finalize
			const uploadedPaths: string[] = [];
			for (let i = 0; i < created.uploads.length; i += 1) {
				const slot = created.uploads[i];
				const img = images[i];
				if (!slot || !img) continue;
				try {
					const putRes = await fetch(slot.signedUrl, {
						method: 'PUT',
						headers: { 'content-type': img.mimeType },
						body: img.blob
					});
					if (putRes.ok) {
						uploadedPaths.push(slot.path);
					}
				} catch {
					// Partial upload continues cleanly
				}
			}

			if (uploadedPaths.length > 0) {
				const finFd = new FormData();
				finFd.set('ticket_id', created.ticketId);
				finFd.set('paths', JSON.stringify(uploadedPaths));
				await fetch('?/finalize', {
					method: 'POST',
					body: finFd,
					headers: { accept: 'application/json' }
				});
			}

			for (const img of images) URL.revokeObjectURL(img.previewUrl);
			await goto(`/app/tickets/${created.ref}`);
		} catch {
			formError = 'Something went wrong while submitting your ticket. Please try again.';
			submitting = false;
		}
	}
</script>

<svelte:head>
	<title>New Ticket — TMS Portal</title>
</svelte:head>

<PageHeader
	title="Submit a ticket"
	subtitle="Choose a department and describe your request. All replies will stay inside this portal."
/>

{#if data.departments.length === 0}
	<Alert variant="warning">
		No departments with active categories are available yet. Please ask an administrator to configure departments and categories.
	</Alert>
{:else}
	<Card class="max-w-2xl">
		{#if formError}
			<Alert variant="danger" class="mb-4">{formError}</Alert>
		{/if}

		<form onsubmit={handleSubmit} class="space-y-5">
			<div class="grid gap-4 sm:grid-cols-2">
				<Field
					id="new-dept"
					label="Department"
					error={fieldErrors.department_id}
					required
				>
					{#snippet children(describedBy)}
						<Select
							id="new-dept"
							name="department_id"
							required
							value={departmentId}
							onchange={(e) => handleDepartmentChange(e.currentTarget.value)}
							invalid={Boolean(fieldErrors.department_id)}
							aria-describedby={describedBy}
						>
							<option value="">Choose a department…</option>
							{#each data.departments as dept}
								<option value={dept.id}>
									{dept.name}{dept.code ? ` (${dept.code})` : ''}
								</option>
							{/each}
						</Select>
					{/snippet}
				</Field>

				<Field
					id="new-cat"
					label="Category"
					error={fieldErrors.category_id}
					required
				>
					{#snippet children(describedBy)}
						<Select
							id="new-cat"
							name="category_id"
							required
							disabled={!selectedDepartment}
							bind:value={categoryId}
							invalid={Boolean(fieldErrors.category_id)}
							aria-describedby={describedBy}
						>
							<option value="">
								{selectedDepartment ? 'Choose a category…' : 'Select a department first'}
							</option>
							{#each availableCategories as cat}
								<option value={String(cat.id)}>{cat.name}</option>
							{/each}
						</Select>
					{/snippet}
				</Field>
			</div>

			{#if selectedDepartment?.description}
				<p class="rounded-md bg-surface-subtle px-3 py-2 text-xs text-muted">
					<strong>{selectedDepartment.name}:</strong> {selectedDepartment.description}
				</p>
			{/if}

			<Field
				id="new-subject"
				label="Subject"
				hint="Short summary of your request (3–150 characters)."
				error={fieldErrors.subject}
				required
			>
				{#snippet children(describedBy)}
					<Input
						id="new-subject"
						name="subject"
						placeholder="e.g. Broken ceiling fan in Room 204"
						maxlength={150}
						required
						bind:value={subject}
						invalid={Boolean(fieldErrors.subject)}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</Field>

			<Field
				id="new-desc"
				label="Description"
				hint="Include relevant details such as room/location, dates, or reference numbers."
				error={fieldErrors.description}
				required
			>
				{#snippet children(describedBy)}
					<Textarea
						id="new-desc"
						name="description"
						rows={5}
						maxlength={5000}
						required
						bind:value={description}
						invalid={Boolean(fieldErrors.description)}
						aria-describedby={describedBy}
					/>
				{/snippet}
			</Field>

			<div>
				<label for="new-images" class="mb-1 block text-sm font-medium text-text">
					Attachments (optional, up to {MAX_ATTACHMENTS} images)
				</label>
				<p class="mb-2 text-xs text-muted">
					JPEG, PNG, or WebP. Automatically resized before upload (max 5 MB each).
				</p>
				<input
					id="new-images"
					type="file"
					accept="image/jpeg,image/png,image/webp"
					multiple
					disabled={images.length >= MAX_ATTACHMENTS || submitting}
					onchange={handleFileSelect}
					class="block w-full text-sm text-muted file:mr-3 file:rounded-md file:border file:border-border-strong file:bg-surface file:px-3 file:py-2 file:text-xs file:font-medium file:text-text hover:file:bg-surface-subtle"
				/>
				{#if imageError || fieldErrors.images}
					<p class="mt-1 text-xs text-danger">{imageError || fieldErrors.images}</p>
				{/if}
				{#if images.length > 0}
					<div class="mt-3 flex flex-wrap gap-3">
						{#each images as img (img.id)}
							<div class="relative overflow-hidden rounded-md border border-border bg-surface-subtle p-1.5">
								<img
									src={img.previewUrl}
									alt={img.name}
									class="h-20 w-20 rounded-sm object-cover"
								/>
								<button
									type="button"
									onclick={() => removeImage(img.id)}
									class="mt-1 block w-full text-center text-xs font-medium text-danger hover:underline"
								>
									Remove
								</button>
							</div>
						{/each}
					</div>
				{/if}
			</div>

			<div class="flex items-center justify-end gap-3 pt-2">
				<a
					href="/app/my-tickets"
					class="inline-flex min-h-11 items-center rounded-md border border-border-strong bg-surface px-4 text-sm font-medium text-text hover:bg-surface-subtle"
				>
					Cancel
				</a>
				<Button type="submit" variant="primary" loading={submitting}>
					{submitting ? 'Submitting…' : 'Submit ticket'}
				</Button>
			</div>
		</form>
	</Card>
{/if}
