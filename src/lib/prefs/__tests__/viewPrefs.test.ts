import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHART_LAYER_PREFS,
  DEFAULT_UI_TABS,
  DEFAULT_VIEW_PREFS,
  extractCookieValue,
  parseBacktestStudioPrefs,
  parseChartCustomLines,
  parseChartLayerPrefs,
  parseUiTabs,
  parseViewPrefs,
  serializeViewPrefs,
  type PersistedViewPrefs,
} from '../viewPrefs';

describe('viewPrefs', () => {
  it('parses valid full JSON', () => {
    const full: PersistedViewPrefs = {
      symbol: 'BTCUSDT',
      timeframe: '15m',
      lang: 'en',
      chartMode: 'tv',
      chartStyle: 'ha',
      goldSource: 'paxg',
      zenMode: true,
      chartTheme: 'ice',
      aiProvider: 'nvidia',
      aiModel: 'z-ai/glm-5.3-flash',
      alertsEnabled: true,
      sniperAlertsOnly: false,
    };
    expect(parseViewPrefs(JSON.stringify(full))).toEqual(full);
  });

  it('stays backward compatible with legacy 5-field cookies', () => {
    const legacy = JSON.stringify({
      symbol: 'BTCUSDT',
      timeframe: '1h',
      lang: 'en',
      chartMode: 'tv',
      chartStyle: 'area',
    });
    expect(parseViewPrefs(encodeURIComponent(legacy))).toEqual({
      ...DEFAULT_VIEW_PREFS,
      symbol: 'BTCUSDT',
      timeframe: '1h',
      lang: 'en',
      chartMode: 'tv',
      chartStyle: 'area',
    });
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
      goldSource: 'invalid',
      chartTheme: 'neon',
      aiProvider: 'unknown',
      aiModel: '   ',
      zenMode: 'yes',
      alertsEnabled: true,
      sniperAlertsOnly: false,
    });
    expect(parseViewPrefs(raw)).toEqual({
      ...DEFAULT_VIEW_PREFS,
      chartStyle: 'area',
      alertsEnabled: true,
      sniperAlertsOnly: false,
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
      goldSource: 'paxg',
      zenMode: true,
      chartTheme: 'pro',
      aiProvider: 'groq',
      aiModel: 'openai/gpt-oss-120b',
      alertsEnabled: true,
      sniperAlertsOnly: true,
    };
    expect(parseViewPrefs(encodeURIComponent(serializeViewPrefs(prefs)))).toEqual(prefs);
  });

  it('parses and validates chart layer prefs including per-symbol ASIA', () => {
    expect(parseChartLayerPrefs(null)).toEqual(DEFAULT_CHART_LAYER_PREFS);
    const custom = {
      showTrend: false,
      showMarkers: true,
      showFvg: false,
      showLevels: true,
      showEma: false,
      showVwap: false,
      showVol: false,
      showKeyLevels: true,
      showAsianBySymbol: { XAUUSD: false, BTCUSDT: true },
    };
    expect(parseChartLayerPrefs(JSON.stringify(custom))).toEqual(custom);
  });

  it('sanitizes and caps drawn chart H-lines per symbol', () => {
    const many = Array.from({ length: 65 }, (_, i) => 3600 + i);
    const parsed = parseChartCustomLines(
      JSON.stringify({
        XAUUSD: [3645.12349, -10, NaN, 'bad', 3650.5],
        BTCUSDT: many,
      }),
    );
    expect(parsed.XAUUSD).toEqual([3645.1235, 3650.5]);
    expect(parsed.BTCUSDT.length).toBe(50);
    expect(parseChartCustomLines('invalid')).toEqual({ XAUUSD: [], BTCUSDT: [] });
  });

  it('round-trips full Backtest Studio prefs and rejects missing config', () => {
    expect(parseBacktestStudioPrefs(null)).toBeNull();
    expect(parseBacktestStudioPrefs('{}')).toBeNull();

    const saved = {
      config: {
        symbol: 'BTCUSDT',
        timeframe: '1h',
        bars: 1000,
        requireKillzone: false,
        excludeDeadZone: false,
        requireHtfAlignment: true,
        requireDisciplineGate: true,
        minGateScore: 5,
        requireOrderBlock: true,
        requireFvg: true,
        requirePremiumDiscount: true,
        requireLiquiditySweep: true,
        requireRejectionConfirm: true,
        poiMatchMode: 'OR',
        requireActionableVerdict: true,
        executionMode: 'NEXT_BAR_OPEN',
        maxFillWaitBars: 8,
        minRiskReward: 2,
        maxRiskRewardCap: 3.5,
        breakevenAtTp1: true,
        slippageBps: 5,
        costProfile: 'RAW_ECN',
        strategyEngine: 'SMC_REVERSAL',
        maxHoldBars: 48,
        directionFilter: 'BUY_ONLY',
        strategyId: 'yt-1',
        strategyTitle: 'Gold Sweep',
      },
      compareMode: 'timeframes',
      selectedStrategyId: 'yt-1',
    };
    expect(parseBacktestStudioPrefs(JSON.stringify(saved))).toEqual(saved);
  });

  it('parses UI tabs safely with defaults for invalid values', () => {
    expect(parseUiTabs(null)).toEqual(DEFAULT_UI_TABS);
    const parsed = parseUiTabs(
      JSON.stringify({
        decisionTab: 'ai',
        journalTab: 'signals',
        ingestMode: 'file',
        replaySource: 'live',
        replaySpeed: 2,
        killSwitchBypassed: true,
      }),
    );
    expect(parsed).toEqual({
      decisionTab: 'ai',
      journalTab: 'signals',
      ingestMode: 'file',
      replaySource: 'live',
      replaySpeed: 2,
      killSwitchBypassed: true,
    });
    expect(parseUiTabs(JSON.stringify({ decisionTab: 'nope', replaySpeed: 9 }))).toEqual(
      DEFAULT_UI_TABS,
    );
  });
});
