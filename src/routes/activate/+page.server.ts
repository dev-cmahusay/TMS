import { env as publicEnv } from '$env/dynamic/public';
import { fail, redirect } from '@sveltejs/kit';
import { activateAccountSchema } from '$lib/schemas/profile';
import { hashClaimCode, loadActiveProfile, synthesizeInternalEmail } from '$lib/server/auth';
import { logError } from '$lib/server/log';
import { checkActivationRateLimits } from '$lib/server/rate-limit';
import { getSupabaseAdmin } from '$lib/server/supabase-admin';
import { verifyTurnstile } from '$lib/server/turnstile';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const { user } = await locals.safeGetSession();
	if (user) {
		const profile = await loadActiveProfile(locals.supabase, user.id);
		if (profile) {
			redirect(303, '/app');
		}
	}

	return {
		turnstileSiteKey: publicEnv.PUBLIC_TURNSTILE_SITE_KEY ?? ''
	};
};

export const actions: Actions = {
	default: async ({ request, locals, getClientAddress }) => {
		const formData = await request.formData();
		const values = {
			external_id: String(formData.get('external_id') ?? ''),
			claim_code: String(formData.get('claim_code') ?? ''),
			email: String(formData.get('email') ?? ''),
			password: String(formData.get('password') ?? ''),
			confirm_password: String(formData.get('confirm_password') ?? ''),
			privacy_consent:
				formData.get('privacy_consent') === 'on' || formData.get('privacy_consent') === 'true'
		};

		const safeValues = {
			external_id: values.external_id,
			email: values.email
		};

		const clientIp = request.headers.get('cf-connecting-ip') ?? getClientAddress() ?? 'unknown';

		// Optional Turnstile check when configured
		if (publicEnv.PUBLIC_TURNSTILE_SITE_KEY) {
			const token = String(formData.get('cf-turnstile-response') ?? '');
			const turnstile = await verifyTurnstile(token, clientIp);
			if (!turnstile.success) {
				return fail(400, {
					error: "We couldn't verify you're human. Please try again.",
					values: safeValues
				});
			}
		}

		// Rate limit activation attempts by IP and by ID
		try {
			const rateCheck = await checkActivationRateLimits(clientIp, values.external_id || 'empty');
			if (!rateCheck.allowed) {
				return fail(429, {
					error: 'Too many activation attempts. Please wait an hour or contact your administrator.',
					values: safeValues
				});
			}
		} catch (err) {
			logError('activate.rate-limit', err);
			return fail(500, {
				error: 'Something went wrong on our side. Please try again shortly.',
				values: safeValues
			});
		}

		const parsed = activateAccountSchema.safeParse(values);
		if (!parsed.success) {
			const fieldErrors: Record<string, string> = {};
			for (const issue of parsed.error.issues) {
				const key = String(issue.path[0] ?? 'form');
				if (!fieldErrors[key]) fieldErrors[key] = issue.message;
			}
			return fail(400, { fieldErrors, values: safeValues });
		}

		try {
			const admin = getSupabaseAdmin();
			const codeHash = await hashClaimCode(parsed.data.claim_code);

			const { data: entry, error: lookupErr } = await admin
				.from('account_directory')
				.select('id, external_id, full_name, claim_code_hash, default_role_id, default_department_id, claimed_by')
				.ilike('external_id', parsed.data.external_id)
				.maybeSingle();

			if (lookupErr) {
				logError('activate.lookup', lookupErr);
				return fail(500, {
					error: 'Could not verify your activation details. Please try again.',
					values: safeValues
				});
			}

			// Constant-style generic error to avoid leaking whether an ID exists or is already claimed
			if (!entry || entry.claimed_by !== null || entry.claim_code_hash !== codeHash) {
				return fail(400, {
					error: 'Invalid ID number or activation code, or this account has already been activated.',
					values: safeValues
				});
			}

			// Resolve target role (directory default -> system default -> first active role)
			let roleId = entry.default_role_id;
			if (!roleId) {
				const { data: defaultRole } = await admin
					.from('roles')
					.select('id')
					.eq('is_default', true)
					.eq('is_active', true)
					.maybeSingle();
				roleId = defaultRole?.id ?? null;
			}
			if (!roleId) {
				const { data: anyRole } = await admin
					.from('roles')
					.select('id')
					.eq('is_active', true)
					.order('sort_order', { ascending: true })
					.limit(1)
					.maybeSingle();
				roleId = anyRole?.id ?? null;
			}
			if (!roleId) {
				return fail(500, {
					error: 'Account activation is temporarily unavailable (no default role configured). Contact your administrator.',
					values: safeValues
				});
			}

			const authEmail = parsed.data.email ?? synthesizeInternalEmail(entry.external_id);

			const { data: created, error: createErr } = await admin.auth.admin.createUser({
				email: authEmail,
				password: parsed.data.password,
				email_confirm: true,
				user_metadata: {
					full_name: entry.full_name,
					external_id: entry.external_id,
					role_id: roleId
				}
			});

			if (createErr || !created.user) {
				const msg = createErr?.message?.toLowerCase() ?? '';
				if (msg.includes('already') || msg.includes('registered') || createErr?.status === 422) {
					return fail(409, {
						error: 'An account with this email or ID already exists. Try signing in instead.',
						values: safeValues
					});
				}
				logError('activate.create-user', createErr ?? new Error('Missing user'));
				return fail(500, {
					error: 'Could not activate your account. Please try again.',
					values: safeValues
				});
			}

			// Ensure profile has exact directory info + role
			const { error: profErr } = await admin.from('profiles').upsert(
				{
					id: created.user.id,
					full_name: entry.full_name,
					external_id: entry.external_id,
					role_id: roleId,
					status: 'active',
					must_change_password: false
				},
				{ onConflict: 'id' }
			);

			if (profErr) {
				logError('activate.upsert-profile', profErr);
			}

			if (entry.default_department_id) {
				await admin
					.from('user_departments')
					.upsert(
						{ user_id: created.user.id, department_id: entry.default_department_id },
						{ onConflict: 'user_id,department_id' }
					);
			}

			// Mark directory row as claimed
			await admin
				.from('account_directory')
				.update({
					claimed_by: created.user.id,
					claimed_at: new Date().toISOString()
				})
				.eq('id', entry.id);

			// Record immutable audit entry
			await admin.from('audit_logs').insert({
				actor_id: created.user.id,
				actor_name: entry.full_name,
				action: 'user.activated',
				entity_type: 'profile',
				entity_id: created.user.id,
				entity_label: entry.full_name,
				summary: `${entry.full_name} (${entry.external_id}) activated their account`,
				metadata: { external_id: entry.external_id }
			});

			// Sign the newly activated user in immediately
			const { error: signInErr } = await locals.supabase.auth.signInWithPassword({
				email: authEmail,
				password: parsed.data.password
			});

			if (signInErr) {
				redirect(303, '/login?activated=1');
			}

			redirect(303, '/app');
		} catch (err) {
			// Re-throw SvelteKit redirects
			if (err && typeof err === 'object' && 'status' in err && 'location' in err) {
				throw err;
			}
			logError('activate.unexpected', err);
			return fail(500, {
				error: 'Something went wrong on our side. Please try again.',
				values: safeValues
			});
		}
	}
};
