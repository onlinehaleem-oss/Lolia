import { createHash, timingSafeEqual } from 'node:crypto';

export type CronAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; error: string };

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Verifies `Authorization: Bearer <CRON_SECRET>` using constant-time SHA-256 comparison.
 * Fails closed with 503 when CRON_SECRET is missing or empty.
 */
export function verifyCronAuthorization(
  authHeader: string | null,
  expectedSecret: string | undefined,
): CronAuthResult {
  const secret = expectedSecret?.trim();
  if (!secret) {
    return {
      ok: false,
      status: 503,
      error: 'CRON_SECRET is not configured',
    };
  }

  if (!authHeader) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }

  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  if (!match) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }

  const provided = match[1];
  const expectedHash = sha256Digest(secret);
  const providedHash = sha256Digest(provided);

  if (!timingSafeEqual(expectedHash, providedHash)) {
    return { ok: false, status: 401, error: 'Unauthorized' };
  }

  return { ok: true };
}
