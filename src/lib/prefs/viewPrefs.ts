import type { Lang } from '@/config/brand';
import { AI_MODEL_CATALOG, findModelOption, type AiProviderId } from '@/lib/ai/providers';
import type {
  BacktestFilterConfig,
  ExecutionMode,
  PoiMatchMode,
  StrategyEngineMode,
} from '@/lib/backtest/smcBacktester';
import type { ChartThemeId } from '@/lib/chart/chartThemes';
import type { GoldFeedSource, SymbolId, Timeframe } from '@/lib/market/types';
import type { BrokerCostProfileId } from '@/lib/quant/statsAndCosts';

export const VIEW_PREFS_STORAGE_KEY = 'lolia:view-prefs:v1';
export const VIEW_PREFS_COOKIE_NAME = 'lolia_view_prefs';
export const CHART_LAYERS_STORAGE_KEY = 'lolia:chart-layers:v1';
export const CHART_HLINES_STORAGE_KEY = 'lolia:chart-hlines:v1';
export const BACKTEST_PREFS_STORAGE_KEY = 'lolia:backtest-studio-prefs:v1';
export const UI_TABS_STORAGE_KEY = 'lolia:ui-tabs:v1';
export const FROZEN_PROFILE_STORAGE_KEY = 'lolia:frozen-forward-profile:v1';

export type PersistedChartMode = 'lolia' | 'tv';
export type PersistedChartStyle = 'candles' | 'ha' | 'area';
export type BacktestCompareMode = 'none' | 'baseline' | 'assets' | 'timeframes' | 'strategies';

export interface FrozenForwardProfile {
  id: string;
  configHash: string;
  frozenAt: string;
  targetTrades: number;
  config: BacktestFilterConfig;
}

export interface PersistedViewPrefs {
  symbol: SymbolId;
  timeframe: Timeframe;
  lang: Lang;
  chartMode: PersistedChartMode;
  chartStyle: PersistedChartStyle;
  goldSource: GoldFeedSource;
  zenMode: boolean;
  chartTheme: ChartThemeId;
  aiProvider: AiProviderId;
  aiModel: string;
  alertsEnabled: boolean;
  sniperAlertsOnly: boolean;
}

export const DEFAULT_VIEW_PREFS: PersistedViewPrefs = {
  symbol: 'XAUUSD',
  timeframe: '5m',
  lang: 'ar',
  chartMode: 'lolia',
  chartStyle: 'candles',
  goldSource: 'comex',
  zenMode: false,
  chartTheme: 'gold',
  aiProvider: 'groq',
  aiModel: 'openai/gpt-oss-120b',
  alertsEnabled: false,
  sniperAlertsOnly: true,
};

export interface ChartLayerPrefs {
  showTrend: boolean;
  showMarkers: boolean;
  showFvg: boolean;
  showLevels: boolean;
  showEma: boolean;
  showVwap: boolean;
  showVol: boolean;
  showKeyLevels: boolean;
  showAsianBySymbol: Record<SymbolId, boolean>;
}

export const DEFAULT_CHART_LAYER_PREFS: ChartLayerPrefs = {
  showTrend: true,
  showMarkers: true,
  showFvg: true,
  showLevels: true,
  showEma: true,
  showVwap: true,
  showVol: true,
  showKeyLevels: true,
  showAsianBySymbol: { XAUUSD: true, BTCUSDT: false },
};

export type ChartCustomLines = Record<SymbolId, number[]>;

export interface PersistedBacktestPrefs {
  config: BacktestFilterConfig;
  compareMode: BacktestCompareMode;
  selectedStrategyId: string;
}

export type DecisionTabId = 'setup' | 'gate' | 'steps' | 'ai';
export type JournalTabId = 'journal' | 'backtest' | 'signals';
export type IngestModeId = 'url' | 'file';
export type ReplaySourceId = 'preset' | 'live';

export interface PersistedUiTabs {
  decisionTab: DecisionTabId;
  journalTab: JournalTabId;
  ingestMode: IngestModeId;
  replaySource: ReplaySourceId;
  replaySpeed: 1 | 2;
  killSwitchBypassed: boolean;
}

export const DEFAULT_UI_TABS: PersistedUiTabs = {
  decisionTab: 'setup',
  journalTab: 'journal',
  ingestMode: 'url',
  replaySource: 'preset',
  replaySpeed: 1,
  killSwitchBypassed: false,
};

const VALID_SYMBOLS = new Set<SymbolId>(['XAUUSD', 'BTCUSDT']);
const VALID_TIMEFRAMES = new Set<Timeframe>(['1m', '5m', '15m', '1h', '4h']);
const VALID_LANGS = new Set<Lang>(['ar', 'en']);
const VALID_CHART_MODES = new Set<PersistedChartMode>(['lolia', 'tv']);
const VALID_CHART_STYLES = new Set<PersistedChartStyle>(['candles', 'ha', 'area']);
const VALID_GOLD_SOURCES = new Set<GoldFeedSource>(['comex', 'paxg']);
const VALID_CHART_THEMES = new Set<ChartThemeId>(['gold', 'pro', 'ice']);
const VALID_AI_PROVIDERS = new Set<AiProviderId>([
  'groq',
  'nvidia',
  'opencode',
  'gemini',
  'custom',
  'deterministic',
]);
const VALID_COMPARE_MODES = new Set<BacktestCompareMode>([
  'none',
  'baseline',
  'assets',
  'timeframes',
  'strategies',
]);
const VALID_COST_PROFILES = new Set<BrokerCostProfileId>([
  'RAW_ECN',
  'FIXED_SPREAD',
  'CFD_SWAP',
  'ZERO',
]);
const VALID_STRATEGY_ENGINES = new Set<StrategyEngineMode>([
  'SMC_REVERSAL',
  'SWEEP_CONTINUATION',
  'TSMOM_TREND',
]);
const VALID_BARS = new Set<number>([300, 500, 750, 1000]);
const VALID_EXEC_MODES = new Set<ExecutionMode>(['REALISTIC_LIMIT', 'NEXT_BAR_OPEN']);
const VALID_POI_MODES = new Set<PoiMatchMode>(['AND', 'OR']);
const VALID_DIR_FILTERS = new Set<BacktestFilterConfig['directionFilter']>([
  'BOTH',
  'BUY_ONLY',
  'SELL_ONLY',
]);
const VALID_DECISION_TABS = new Set<DecisionTabId>(['setup', 'gate', 'steps', 'ai']);
const VALID_JOURNAL_TABS = new Set<JournalTabId>(['journal', 'backtest', 'signals']);
const VALID_INGEST_MODES = new Set<IngestModeId>(['url', 'file']);
const VALID_REPLAY_SOURCES = new Set<ReplaySourceId>(['preset', 'live']);

function safeJsonParse(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'string') return null;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    try {
      parsed = JSON.parse(decodeURIComponent(raw));
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  return parsed as Record<string, unknown>;
}

function asBool(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

function asNumInRange(
  val: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

export function parseViewPrefs(raw: string | null | undefined): PersistedViewPrefs {
  const obj = safeJsonParse(raw);
  if (!obj) {
    return { ...DEFAULT_VIEW_PREFS };
  }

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
  const goldSource =
    typeof obj.goldSource === 'string' &&
    VALID_GOLD_SOURCES.has(obj.goldSource as GoldFeedSource)
      ? (obj.goldSource as GoldFeedSource)
      : DEFAULT_VIEW_PREFS.goldSource;
  const zenMode = asBool(obj.zenMode, DEFAULT_VIEW_PREFS.zenMode);
  const chartTheme =
    typeof obj.chartTheme === 'string' &&
    VALID_CHART_THEMES.has(obj.chartTheme as ChartThemeId)
      ? (obj.chartTheme as ChartThemeId)
      : DEFAULT_VIEW_PREFS.chartTheme;
  const providerValid =
    typeof obj.aiProvider === 'string' &&
    VALID_AI_PROVIDERS.has(obj.aiProvider as AiProviderId);
  const aiProvider: AiProviderId = providerValid
    ? (obj.aiProvider as AiProviderId)
    : DEFAULT_VIEW_PREFS.aiProvider;
  const aiModelRaw = typeof obj.aiModel === 'string' ? obj.aiModel.trim() : '';
  let aiModel =
    providerValid && aiModelRaw.length > 0 && aiModelRaw.length <= 120
      ? aiModelRaw
      : aiProvider === 'deterministic'
        ? 'smc-v2'
        : AI_MODEL_CATALOG.find((m) => m.provider === aiProvider)?.model ??
          DEFAULT_VIEW_PREFS.aiModel;
  // Ensure non-custom provider pairs always match a real catalog option
  if (
    aiProvider !== 'custom' &&
    !findModelOption(aiProvider, aiModel)
  ) {
    aiModel =
      aiProvider === 'deterministic'
        ? 'smc-v2'
        : AI_MODEL_CATALOG.find((m) => m.provider === aiProvider)?.model ??
          DEFAULT_VIEW_PREFS.aiModel;
  }
  const alertsEnabled = asBool(obj.alertsEnabled, DEFAULT_VIEW_PREFS.alertsEnabled);
  const sniperAlertsOnly = asBool(
    obj.sniperAlertsOnly,
    DEFAULT_VIEW_PREFS.sniperAlertsOnly,
  );

  return {
    symbol,
    timeframe,
    lang,
    chartMode,
    chartStyle,
    goldSource,
    zenMode,
    chartTheme,
    aiProvider,
    aiModel,
    alertsEnabled,
    sniperAlertsOnly,
  };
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

export function readRawViewPrefsClient(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(VIEW_PREFS_STORAGE_KEY);
    if (stored) return stored;
  } catch {
    // Ignore storage access errors
  }
  try {
    return extractCookieValue(document.cookie, VIEW_PREFS_COOKIE_NAME);
  } catch {
    return null;
  }
}

export function loadViewPrefsClient(): PersistedViewPrefs | null {
  const raw = readRawViewPrefsClient();
  return raw ? parseViewPrefs(raw) : null;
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

export function parseChartLayerPrefs(raw: string | null | undefined): ChartLayerPrefs {
  const obj = safeJsonParse(raw);
  if (!obj) {
    return {
      ...DEFAULT_CHART_LAYER_PREFS,
      showAsianBySymbol: { ...DEFAULT_CHART_LAYER_PREFS.showAsianBySymbol },
    };
  }
  const asianRaw =
    obj.showAsianBySymbol &&
    typeof obj.showAsianBySymbol === 'object' &&
    !Array.isArray(obj.showAsianBySymbol)
      ? (obj.showAsianBySymbol as Record<string, unknown>)
      : {};
  return {
    showTrend: asBool(obj.showTrend, DEFAULT_CHART_LAYER_PREFS.showTrend),
    showMarkers: asBool(obj.showMarkers, DEFAULT_CHART_LAYER_PREFS.showMarkers),
    showFvg: asBool(obj.showFvg, DEFAULT_CHART_LAYER_PREFS.showFvg),
    showLevels: asBool(obj.showLevels, DEFAULT_CHART_LAYER_PREFS.showLevels),
    showEma: asBool(obj.showEma, DEFAULT_CHART_LAYER_PREFS.showEma),
    showVwap: asBool(obj.showVwap, DEFAULT_CHART_LAYER_PREFS.showVwap),
    showVol: asBool(obj.showVol, DEFAULT_CHART_LAYER_PREFS.showVol),
    showKeyLevels: asBool(obj.showKeyLevels, DEFAULT_CHART_LAYER_PREFS.showKeyLevels),
    showAsianBySymbol: {
      XAUUSD: asBool(
        asianRaw.XAUUSD,
        DEFAULT_CHART_LAYER_PREFS.showAsianBySymbol.XAUUSD,
      ),
      BTCUSDT: asBool(
        asianRaw.BTCUSDT,
        DEFAULT_CHART_LAYER_PREFS.showAsianBySymbol.BTCUSDT,
      ),
    },
  };
}

export function loadChartLayerPrefs(): ChartLayerPrefs {
  if (typeof window === 'undefined') {
    return {
      ...DEFAULT_CHART_LAYER_PREFS,
      showAsianBySymbol: { ...DEFAULT_CHART_LAYER_PREFS.showAsianBySymbol },
    };
  }
  try {
    return parseChartLayerPrefs(window.localStorage.getItem(CHART_LAYERS_STORAGE_KEY));
  } catch {
    return {
      ...DEFAULT_CHART_LAYER_PREFS,
      showAsianBySymbol: { ...DEFAULT_CHART_LAYER_PREFS.showAsianBySymbol },
    };
  }
}

export function saveChartLayerPrefs(prefs: ChartLayerPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CHART_LAYERS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore quota/privacy mode errors
  }
}

function sanitizeLineArray(input: unknown): number[] {
  if (!Array.isArray(input)) return [];
  const out: number[] = [];
  for (const item of input) {
    if (typeof item === 'number' && Number.isFinite(item) && item > 0) {
      out.push(Number(item.toFixed(4)));
      if (out.length >= 50) break;
    }
  }
  return out;
}

export function parseChartCustomLines(
  raw: string | null | undefined,
): ChartCustomLines {
  const obj = safeJsonParse(raw);
  if (!obj) return { XAUUSD: [], BTCUSDT: [] };
  return {
    XAUUSD: sanitizeLineArray(obj.XAUUSD),
    BTCUSDT: sanitizeLineArray(obj.BTCUSDT),
  };
}

export function loadChartCustomLines(): ChartCustomLines {
  if (typeof window === 'undefined') return { XAUUSD: [], BTCUSDT: [] };
  try {
    return parseChartCustomLines(window.localStorage.getItem(CHART_HLINES_STORAGE_KEY));
  } catch {
    return { XAUUSD: [], BTCUSDT: [] };
  }
}

export function saveChartCustomLines(lines: ChartCustomLines): void {
  if (typeof window === 'undefined') return;
  try {
    const clean: ChartCustomLines = {
      XAUUSD: sanitizeLineArray(lines.XAUUSD),
      BTCUSDT: sanitizeLineArray(lines.BTCUSDT),
    };
    window.localStorage.setItem(CHART_HLINES_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore quota/privacy mode errors
  }
}

export function parseBacktestStudioPrefs(
  raw: string | null | undefined,
): PersistedBacktestPrefs | null {
  const obj = safeJsonParse(raw);
  if (!obj) return null;
  const cfgRaw =
    obj.config && typeof obj.config === 'object' && !Array.isArray(obj.config)
      ? (obj.config as Record<string, unknown>)
      : null;
  if (!cfgRaw) return null;

  const symbol =
    typeof cfgRaw.symbol === 'string' && VALID_SYMBOLS.has(cfgRaw.symbol as SymbolId)
      ? (cfgRaw.symbol as SymbolId)
      : 'XAUUSD';
  const timeframe =
    typeof cfgRaw.timeframe === 'string' &&
    VALID_TIMEFRAMES.has(cfgRaw.timeframe as Timeframe)
      ? (cfgRaw.timeframe as Timeframe)
      : '15m';
  const bars =
    typeof cfgRaw.bars === 'number' && VALID_BARS.has(cfgRaw.bars)
      ? (cfgRaw.bars as BacktestFilterConfig['bars'])
      : 500;
  const executionMode =
    typeof cfgRaw.executionMode === 'string' &&
    VALID_EXEC_MODES.has(cfgRaw.executionMode as ExecutionMode)
      ? (cfgRaw.executionMode as ExecutionMode)
      : 'REALISTIC_LIMIT';
  const poiMatchMode =
    typeof cfgRaw.poiMatchMode === 'string' &&
    VALID_POI_MODES.has(cfgRaw.poiMatchMode as PoiMatchMode)
      ? (cfgRaw.poiMatchMode as PoiMatchMode)
      : 'AND';
  const directionFilter =
    typeof cfgRaw.directionFilter === 'string' &&
    VALID_DIR_FILTERS.has(cfgRaw.directionFilter as BacktestFilterConfig['directionFilter'])
      ? (cfgRaw.directionFilter as BacktestFilterConfig['directionFilter'])
      : 'BOTH';

  const config: BacktestFilterConfig = {
    symbol,
    timeframe: timeframe === '1m' ? '5m' : timeframe,
    bars,
    requireKillzone: asBool(cfgRaw.requireKillzone, true),
    excludeDeadZone: asBool(cfgRaw.excludeDeadZone, true),
    requireHtfAlignment: asBool(cfgRaw.requireHtfAlignment, true),
    requireDisciplineGate: asBool(cfgRaw.requireDisciplineGate, true),
    minGateScore: Math.round(asNumInRange(cfgRaw.minGateScore, 3, 6, 4)),
    requireOrderBlock: asBool(cfgRaw.requireOrderBlock, false),
    requireFvg: asBool(cfgRaw.requireFvg, true),
    requirePremiumDiscount: asBool(cfgRaw.requirePremiumDiscount, false),
    requireLiquiditySweep: asBool(cfgRaw.requireLiquiditySweep, false),
    requireRejectionConfirm: asBool(cfgRaw.requireRejectionConfirm, false),
    poiMatchMode,
    requireActionableVerdict: asBool(cfgRaw.requireActionableVerdict, false),
    executionMode,
    maxFillWaitBars: Math.round(asNumInRange(cfgRaw.maxFillWaitBars, 1, 24, 6)),
    minRiskReward: asNumInRange(cfgRaw.minRiskReward, 1, 4, 1.5),
    maxRiskRewardCap: asNumInRange(cfgRaw.maxRiskRewardCap, 1.5, 6, 3.5),
    breakevenAtTp1: asBool(cfgRaw.breakevenAtTp1, true),
    slippageBps: asNumInRange(cfgRaw.slippageBps, 0, 25, 2),
    maxHoldBars: Math.round(asNumInRange(cfgRaw.maxHoldBars, 4, 200, 36)),
    directionFilter,
    costProfile:
      typeof cfgRaw.costProfile === 'string' &&
      VALID_COST_PROFILES.has(cfgRaw.costProfile as BrokerCostProfileId)
        ? (cfgRaw.costProfile as BrokerCostProfileId)
        : 'RAW_ECN',
    strategyEngine:
      typeof cfgRaw.strategyEngine === 'string' &&
      VALID_STRATEGY_ENGINES.has(cfgRaw.strategyEngine as StrategyEngineMode)
        ? (cfgRaw.strategyEngine as StrategyEngineMode)
        : 'SMC_REVERSAL',
    ...(typeof cfgRaw.strategyId === 'string' && cfgRaw.strategyId.length <= 120
      ? { strategyId: cfgRaw.strategyId }
      : {}),
    ...(typeof cfgRaw.strategyTitle === 'string' && cfgRaw.strategyTitle.length <= 200
      ? { strategyTitle: cfgRaw.strategyTitle }
      : {}),
  };

  const compareMode =
    typeof obj.compareMode === 'string' &&
    VALID_COMPARE_MODES.has(obj.compareMode as BacktestCompareMode)
      ? (obj.compareMode as BacktestCompareMode)
      : 'baseline';

  const selectedStrategyId =
    typeof obj.selectedStrategyId === 'string' && obj.selectedStrategyId.length <= 120
      ? obj.selectedStrategyId
      : '';

  return { config, compareMode, selectedStrategyId };
}

export function loadBacktestStudioPrefs(): PersistedBacktestPrefs | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseBacktestStudioPrefs(
      window.localStorage.getItem(BACKTEST_PREFS_STORAGE_KEY),
    );
  } catch {
    return null;
  }
}

export function saveBacktestStudioPrefs(prefs: PersistedBacktestPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BACKTEST_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore quota/privacy mode errors
  }
}

export function parseUiTabs(raw: string | null | undefined): PersistedUiTabs {
  const obj = safeJsonParse(raw);
  if (!obj) return { ...DEFAULT_UI_TABS };
  return {
    decisionTab:
      typeof obj.decisionTab === 'string' &&
      VALID_DECISION_TABS.has(obj.decisionTab as DecisionTabId)
        ? (obj.decisionTab as DecisionTabId)
        : DEFAULT_UI_TABS.decisionTab,
    journalTab:
      typeof obj.journalTab === 'string' &&
      VALID_JOURNAL_TABS.has(obj.journalTab as JournalTabId)
        ? (obj.journalTab as JournalTabId)
        : DEFAULT_UI_TABS.journalTab,
    ingestMode:
      typeof obj.ingestMode === 'string' &&
      VALID_INGEST_MODES.has(obj.ingestMode as IngestModeId)
        ? (obj.ingestMode as IngestModeId)
        : DEFAULT_UI_TABS.ingestMode,
    replaySource:
      typeof obj.replaySource === 'string' &&
      VALID_REPLAY_SOURCES.has(obj.replaySource as ReplaySourceId)
        ? (obj.replaySource as ReplaySourceId)
        : DEFAULT_UI_TABS.replaySource,
    replaySpeed: obj.replaySpeed === 2 ? 2 : 1,
    killSwitchBypassed: asBool(
      obj.killSwitchBypassed,
      DEFAULT_UI_TABS.killSwitchBypassed,
    ),
  };
}

export function loadUiTabs(): PersistedUiTabs {
  if (typeof window === 'undefined') return { ...DEFAULT_UI_TABS };
  try {
    return parseUiTabs(window.localStorage.getItem(UI_TABS_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_UI_TABS };
  }
}

export function saveUiTabs(tabs: PersistedUiTabs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(UI_TABS_STORAGE_KEY, JSON.stringify(tabs));
  } catch {
    // Ignore quota/privacy mode errors
  }
}

export function updateUiTabsClient(patch: Partial<PersistedUiTabs>): PersistedUiTabs {
  const merged: PersistedUiTabs = {
    ...loadUiTabs(),
    ...patch,
  };
  saveUiTabs(merged);
  return merged;
}

export function loadFrozenForwardProfile(): FrozenForwardProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(FROZEN_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FrozenForwardProfile>;
    if (
      typeof parsed?.id === 'string' &&
      typeof parsed?.configHash === 'string' &&
      typeof parsed?.frozenAt === 'string' &&
      parsed?.config
    ) {
      return {
        id: parsed.id,
        configHash: parsed.configHash,
        frozenAt: parsed.frozenAt,
        targetTrades:
          typeof parsed.targetTrades === 'number' && parsed.targetTrades > 0
            ? parsed.targetTrades
            : 200,
        config: parsed.config,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveFrozenForwardProfile(profile: FrozenForwardProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FROZEN_PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore quota/privacy mode errors
  }
}

export function clearFrozenForwardProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(FROZEN_PROFILE_STORAGE_KEY);
  } catch {
    // Ignore quota/privacy mode errors
  }
}
