import { describe, expect, it } from 'vitest';
import { isAllowedEmail } from '../allowlist';

describe('Single-account login allowlist', () => {
  it('allows cupsdeeps@gmail.com case-insensitively with whitespace trimmed', () => {
    expect(isAllowedEmail('cupsdeeps@gmail.com')).toBe(true);
    expect(isAllowedEmail('  CupsDeeps@Gmail.com  ')).toBe(true);
  });

  it('rejects any other email, empty string, or nullish value', () => {
    expect(isAllowedEmail('other@gmail.com')).toBe(false);
    expect(isAllowedEmail('cupsdeeps@other.com')).toBe(false);
    expect(isAllowedEmail('')).toBe(false);
    expect(isAllowedEmail(null)).toBe(false);
    expect(isAllowedEmail(undefined)).toBe(false);
  });
});
