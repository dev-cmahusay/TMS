import { env } from '$env/dynamic/private';
import { getSupabaseAdmin } from './supabase-admin';
import { logError } from './log';

export async function sha256Hex(value: string): Promise<string> {
	const encoded = new TextEncoder().encode(value);
	const digest = await crypto.subtle.digest('SHA-256', encoded);
	return Array.from(new Uint8Array(digest))
		.map((b) => b.toString(16).padStart(2, '0'))
		.join('');
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
	if (!raw) return fallback;
	const n = Number.parseInt(raw, 10);
	return Number.isFinite(n) && n > 0 ? n : fallback;
}

export async function checkActivationRateLimits(
	ip: string,
	externalId: string
): Promise<{ allowed: boolean }> {
	const ipLimit = parsePositiveInt(env.RATE_LIMIT_IP_PER_HOUR, 20);
	const idLimit = parsePositiveInt(env.RATE_LIMIT_ID_PER_HOUR, 5);

	const [ipHash, idHash] = await Promise.all([
		sha256Hex(`activate-ip:${ip}`),
		sha256Hex(`activate-id:${externalId.trim().toLowerCase()}`)
	]);

	const admin = getSupabaseAdmin();

	const ipCheck = await admin.rpc('check_rate_limit', {
		p_key: ipHash,
		p_limit: ipLimit
	});

	if (ipCheck.error) {
		logError('rate-limit.ip', ipCheck.error);
		throw ipCheck.error;
	}
	if (!ipCheck.data) {
		return { allowed: false };
	}

	const idCheck = await admin.rpc('check_rate_limit', {
		p_key: idHash,
		p_limit: idLimit
	});

	if (idCheck.error) {
		logError('rate-limit.id', idCheck.error);
		throw idCheck.error;
	}

	return { allowed: idCheck.data === true };
}
