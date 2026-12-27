import type { Lang } from '@/config/brand';
import type { SymbolId, Timeframe } from '@/lib/market/types';

export const VIEW_PREFS_STORAGE_KEY = 'lolia:view-prefs:v1';
export const VIEW_PREFS_COOKIE_NAME = 'lolia_view_prefs';

export type PersistedChartMode = 'lolia' | 'tv';
export type PersistedChartStyle = 'candles' | 'ha' | 'area';

export interface PersistedViewPrefs {
  symbol: SymbolId;
  timeframe: Timeframe;
  lang: Lang;
  chartMode: PersistedChartMode;
  chartStyle: PersistedChartStyle;
}

export const DEFAULT_VIEW_PREFS: PersistedViewPrefs = {
  symbol: 'XAUUSD',
  timeframe: '5m',
  lang: 'ar',
  chartMode: 'lolia',
  chartStyle: 'candles',
};

const VALID_SYMBOLS = new Set<SymbolId>(['XAUUSD', 'BTCUSDT']);
const VALID_TIMEFRAMES = new Set<Timeframe>(['1m', '5m', '15m', '1h', '4h']);
const VALID_LANGS = new Set<Lang>(['ar', 'en']);
const VALID_CHART_MODES = new Set<PersistedChartMode>(['lolia', 'tv']);
const VALID_CHART_STYLES = new Set<PersistedChartStyle>(['candles', 'ha', 'area']);

export function parseViewPrefs(raw: string | null | undefined): PersistedViewPrefs {
  if (!raw || typeof raw !== 'string') {
    return { ...DEFAULT_VIEW_PREFS };
  }

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    try {
      parsed = JSON.parse(decodeURIComponent(raw));
    } catch {
      return { ...DEFAULT_VIEW_PREFS };
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ...DEFAULT_VIEW_PREFS };
  }

  const obj = parsed as Record<string, unknown>;
  const symbol =
    typeof obj.symbol === 'string' && VALID_SYMBOLS.has(obj.symbol as SymbolId)
      ? (obj.symbol as SymbolId)
      : DEFAULT_VIEW_PREFS.symbol;
  const timeframe =
    typeof obj.timeframe === 'string' && VALID_TIMEFRAMES.has(obj.timeframe as Timeframe)
      ? (obj.timeframe as Timeframe)
      : DEFAULT_VIEW_PREFS.timeframe;
  const lang =
    typeof obj.lang === 'string' && VALID_LANGS.has(obj.lang as Lang)
      ? (obj.lang as Lang)
      : DEFAULT_VIEW_PREFS.lang;
  const chartMode =
    typeof obj.chartMode === 'string' &&
    VALID_CHART_MODES.has(obj.chartMode as PersistedChartMode)
      ? (obj.chartMode as PersistedChartMode)
      : DEFAULT_VIEW_PREFS.chartMode;
  const chartStyle =
    typeof obj.chartStyle === 'string' &&
    VALID_CHART_STYLES.has(obj.chartStyle as PersistedChartStyle)
      ? (obj.chartStyle as PersistedChartStyle)
      : DEFAULT_VIEW_PREFS.chartStyle;

  return { symbol, timeframe, lang, chartMode, chartStyle };
}

export function serializeViewPrefs(prefs: PersistedViewPrefs): string {
  return JSON.stringify(prefs);
}

export function extractCookieValue(cookieHeader: string, name: string): string | null {
  if (!cookieHeader || !name) return null;
  const prefix = `${name}=`;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return trimmed.slice(prefix.length);
    }
  }
  return null;
}

export function loadViewPrefsClient(): PersistedViewPrefs | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(VIEW_PREFS_STORAGE_KEY);
    if (stored) {
      return parseViewPrefs(stored);
    }
  } catch {
    // Ignore storage access errors and fall back to cookie
  }
  try {
    const fromCookie = extractCookieValue(document.cookie, VIEW_PREFS_COOKIE_NAME);
    if (fromCookie) {
      return parseViewPrefs(fromCookie);
    }
  } catch {
    // Ignore cookie errors
  }
  return null;
}

export function saveViewPrefsClient(prefs: PersistedViewPrefs): void {
  if (typeof window === 'undefined') return;
  const json = serializeViewPrefs(prefs);
  try {
    window.localStorage.setItem(VIEW_PREFS_STORAGE_KEY, json);
  } catch {
    // Ignore quota/privacy mode errors
  }
  try {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${VIEW_PREFS_COOKIE_NAME}=${encodeURIComponent(json)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  } catch {
    // Ignore cookie errors
  }
}
