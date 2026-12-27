import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VIEW_PREFS,
  extractCookieValue,
  parseViewPrefs,
  serializeViewPrefs,
  type PersistedViewPrefs,
} from '../viewPrefs';

describe('viewPrefs', () => {
  it('parses valid plain JSON', () => {
    const raw = JSON.stringify({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      lang: 'en',
      chartMode: 'tv',
      chartStyle: 'ha',
    });
    expect(parseViewPrefs(raw)).toEqual({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      lang: 'en',
      chartMode: 'tv',
      chartStyle: 'ha',
    });
  });

  it('parses URI-encoded JSON from cookies', () => {
    const prefs: PersistedViewPrefs = {
      symbol: 'BTCUSDT',
      timeframe: '1h',
      lang: 'ar',
      chartMode: 'lolia',
      chartStyle: 'area',
    };
    const encoded = encodeURIComponent(serializeViewPrefs(prefs));
    expect(parseViewPrefs(encoded)).toEqual(prefs);
  });

  it('falls back to defaults on invalid JSON or missing input', () => {
    expect(parseViewPrefs(undefined)).toEqual(DEFAULT_VIEW_PREFS);
    expect(parseViewPrefs(null)).toEqual(DEFAULT_VIEW_PREFS);
    expect(parseViewPrefs('')).toEqual(DEFAULT_VIEW_PREFS);
    expect(parseViewPrefs('{bad json')).toEqual(DEFAULT_VIEW_PREFS);
  });

  it('validates partial fields, unknown values, and blocks replay mode', () => {
    const raw = JSON.stringify({
      symbol: 'ETHUSDT',
      timeframe: '3m',
      lang: 'fr',
      chartMode: 'replay',
      chartStyle: 'area',
    });
    expect(parseViewPrefs(raw)).toEqual({
      symbol: 'XAUUSD',
      timeframe: '5m',
      lang: 'ar',
      chartMode: 'lolia',
      chartStyle: 'area',
    });
  });

  it('extracts cookie values across multiple cookies and spaces', () => {
    const header = 'foo=bar;  lolia_view_prefs=%7B%22symbol%22%3A%22BTCUSDT%22%7D ; other=1';
    expect(extractCookieValue(header, 'lolia_view_prefs')).toBe(
      '%7B%22symbol%22%3A%22BTCUSDT%22%7D',
    );
    expect(extractCookieValue(header, 'missing')).toBeNull();
    expect(extractCookieValue('', 'lolia_view_prefs')).toBeNull();
  });

  it('round-trips serializeViewPrefs through encodeURIComponent and parseViewPrefs', () => {
    const prefs: PersistedViewPrefs = {
      symbol: 'BTCUSDT',
      timeframe: '4h',
      lang: 'en',
      chartMode: 'tv',
      chartStyle: 'candles',
    };
    expect(parseViewPrefs(encodeURIComponent(serializeViewPrefs(prefs)))).toEqual(prefs);
  });
});
