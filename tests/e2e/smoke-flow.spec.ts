import { expect, test } from '@playwright/test';

/**
 * Definition-of-Done E2E smoke test:
 * Requester signs in & submits ticket to a chosen department
 * -> Department handler sees ticket, adds internal note (hidden from requester), and posts reply
 * -> Requester sees reply (and NOT the internal note) and replies in-app.
 *
 * Requires a running Supabase instance with E2E_SUPABASE_READY=1 and
 * E2E_REQUESTER_ID / E2E_REQUESTER_PASSWORD + E2E_HANDLER_ID / E2E_HANDLER_PASSWORD set.
 */
const ready = process.env.E2E_SUPABASE_READY === '1';

test.describe('multi-department in-app ticket lifecycle', () => {
	test.skip(
		!ready,
		'Set E2E_SUPABASE_READY=1 with Supabase credentials to run full multi-department E2E flow.'
	);

	test('requester submits to department -> handler replies -> requester replies in-app', async ({
		browser
	}) => {
		const requesterId = process.env.E2E_REQUESTER_ID ?? '';
		const requesterPassword = process.env.E2E_REQUESTER_PASSWORD ?? '';
		const handlerId = process.env.E2E_HANDLER_ID ?? '';
		const handlerPassword = process.env.E2E_HANDLER_PASSWORD ?? '';
		const subject = `Room 204 fan issue (${Date.now()})`;
		const internalSecret = `INTERNAL-ONLY-NOTE-${Date.now()}`;

		// 1. Requester signs in and submits a ticket to a chosen department
		const reqCtx = await browser.newContext();
		const reqPage = await reqCtx.newPage();
		await reqPage.goto('/login');
		await reqPage.getByLabel(/Email or ID number/i).fill(requesterId);
		await reqPage.getByLabel(/^Password/i).fill(requesterPassword);
		await reqPage.getByRole('button', { name: 'Sign in' }).click();
		await expect(reqPage).toHaveURL(/\/app/);

		await reqPage.goto('/app/tickets/new');
		await reqPage.getByLabel(/^Department/i).selectOption({ index: 1 });
		await reqPage.getByLabel(/^Category/i).selectOption({ index: 1 });
		await reqPage.getByLabel(/^Subject/i).fill(subject);
		await reqPage
			.getByLabel(/^Description/i)
			.fill('Ceiling fan in Room 204 stopped working during morning class.');
		await reqPage.getByRole('button', { name: 'Submit ticket' }).click();

		await expect(reqPage).toHaveURL(/\/app\/tickets\/TK-\d{6}/);
		const ticketUrl = reqPage.url();

		// 2. Department handler signs in, adds internal note, and posts in-app reply
		const staffCtx = await browser.newContext();
		const staffPage = await staffCtx.newPage();
		await staffPage.goto('/login');
		await staffPage.getByLabel(/Email or ID number/i).fill(handlerId);
		await staffPage.getByLabel(/^Password/i).fill(handlerPassword);
		await staffPage.getByRole('button', { name: 'Sign in' }).click();
		await expect(staffPage).toHaveURL(/\/app/);

		await staffPage.goto(ticketUrl);
		await expect(staffPage.getByText(subject)).toBeVisible();

		await staffPage.getByLabel(/Internal note/i).fill(internalSecret);
		await staffPage.getByRole('button', { name: 'Add internal note' }).click();
		await expect(staffPage.getByText(internalSecret)).toBeVisible();

		await staffPage.getByRole('button', { name: 'Reply to requester' }).click();
		await staffPage.getByLabel(/Reply to requester/i).fill('Technician scheduled at 2 PM today.');
		await staffPage.getByRole('button', { name: 'Post reply' }).click();
		await expect(staffPage.getByText('Technician scheduled at 2 PM today.')).toBeVisible();

		// 3. Requester reloads: sees reply, never sees internal note, and replies back in-app
		await reqPage.reload();
		await expect(reqPage.getByText('Technician scheduled at 2 PM today.')).toBeVisible();
		await expect(reqPage.getByText(internalSecret)).toHaveCount(0);

		await reqPage.getByLabel(/Add a reply/i).fill('Thank you, Room 204 will be open at 2 PM.');
		await reqPage.getByRole('button', { name: 'Post reply' }).click();
		await expect(reqPage.getByText('Thank you, Room 204 will be open at 2 PM.')).toBeVisible();

		await reqCtx.close();
		await staffCtx.close();
	});
});
