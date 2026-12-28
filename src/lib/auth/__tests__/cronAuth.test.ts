import { describe, expect, it } from 'vitest';
import { verifyCronAuthorization } from '../cronAuth';

describe('verifyCronAuthorization', () => {
  it('fails closed with 503 when CRON_SECRET is missing or empty', () => {
    expect(verifyCronAuthorization('Bearer abc', undefined)).toEqual({
      ok: false,
      status: 503,
      error: 'CRON_SECRET is not configured',
    });
    expect(verifyCronAuthorization('Bearer abc', '')).toEqual({
      ok: false,
      status: 503,
      error: 'CRON_SECRET is not configured',
    });
    expect(verifyCronAuthorization('Bearer abc', '   ')).toEqual({
      ok: false,
      status: 503,
      error: 'CRON_SECRET is not configured',
    });
  });

  it('rejects missing header, wrong scheme, wrong token, and prefix tokens with 401', () => {
    const secret = 'super-secret-cron-token-12345';
    expect(verifyCronAuthorization(null, secret)).toEqual({
      ok: false,
      status: 401,
      error: 'Unauthorized',
    });
    expect(verifyCronAuthorization(`Basic ${secret}`, secret)).toEqual({
      ok: false,
      status: 401,
      error: 'Unauthorized',
    });
    expect(verifyCronAuthorization('Bearer wrong-token', secret)).toEqual({
      ok: false,
      status: 401,
      error: 'Unauthorized',
    });
    expect(verifyCronAuthorization(`Bearer ${secret.slice(0, 10)}`, secret)).toEqual({
      ok: false,
      status: 401,
      error: 'Unauthorized',
    });
    expect(verifyCronAuthorization(`Bearer ${secret} extra`, secret)).toEqual({
      ok: false,
      status: 401,
      error: 'Unauthorized',
    });
  });

  it('accepts exact Bearer token', () => {
    const secret = 'super-secret-cron-token-12345';
    expect(verifyCronAuthorization(`Bearer ${secret}`, secret)).toEqual({ ok: true });
    expect(verifyCronAuthorization(`bearer ${secret}`, secret)).toEqual({ ok: true });
  });
});
