'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Brain,
  CandlestickChart,
  Compass,
  FlaskConical,
  MessageSquareText,
} from 'lucide-react';
import { BRAND, type Lang } from '@/config/brand';
import type { AiProviderId } from '@/lib/ai/providers';
import {
  computeCandleChangePercent,
  detectCrossedLevels,
  sanitizeCandles,
} from '@/lib/chart/chartState';
import {
  installAudioUnlockListener,
  playAlertTone,
  requestNotificationPermission,
  sendBrowserNotification,
} from '@/lib/alerts/alertEngine';
import {
  computeJournalStats,
  computeTradeRMultiple,
  type ClosedTradeRecord,
} from '@/lib/journal/analytics';
import { BUILTIN_STRATEGIES } from '@/lib/knowledge/builtinStrategies';
import type { StrategyModule } from '@/lib/knowledge/types';
import type { MacroIntelResponse } from '@/lib/market/macroIntel';
import type { RadarScanResponse } from '@/lib/market/radarScanner';
import { REPLAY_PRESET_CANDLES, REPLAY_STEP_REVEAL } from '@/lib/market/replayPreset';
import {
  DEFAULT_VIEW_PREFS,
  loadChartCustomLines,
  loadFrozenForwardProfile,
  loadUiTabs,
  loadViewPrefsClient,
  readRawViewPrefsClient,
  saveViewPrefsClient,
  updateUiTabsClient,
  type PersistedViewPrefs,
} from '@/lib/prefs/viewPrefs';
import {
  CHART_THEME_STORAGE_KEY,
  type ChartThemeId,
} from '@/lib/chart/chartThemes';
import type {
  Candle,
  GoldFeedSource,
  MarketFeedResponse,
  SymbolId,
  Timeframe,
} from '@/lib/market/types';
import {
  stabilizeTradePlan,
  type LockedPlanState,
} from '@/lib/smc/planStabilizer';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';
import type { ActivePosition, SmcAnalysisResult } from '@/lib/smc/types';
import type { HtfBiasSnapshot } from '@/lib/strategy/types';
import { AiCopilotDrawer } from './AiCopilotDrawer';
import { BacktestStudioDrawer } from './BacktestStudioDrawer';
import { DecisionRail } from './DecisionRail';
import { HeaderBar, type AssetTicker } from './HeaderBar';
import {
  InteractiveChart,
  type ChartMode,
  type ChartStyle,
  type InteractiveChartHandle,
} from './InteractiveChart';
import { JournalBacktestDrawer } from './JournalBacktestDrawer';
import { MarketIntelStrip } from './MarketIntelStrip';
import { OnlineStatusDrawer } from './OnlineStatusDrawer';
import { OpportunityRadarBar } from './OpportunityRadarBar';
import { StrategyBrainDrawer } from './StrategyBrainDrawer';
import { TradingViewEmbed } from './TradingViewEmbed';

const STORAGE_POS_KEY = 'trading-os:active-positions:v1';
const STORAGE_CLOSED_KEY = 'lolia:closed-trades:v1';
const STORAGE_ALERTS_KEY = 'lolia:alerts-enabled:v1';
const STORAGE_SNIPER_ALERTS_KEY = 'lolia:sniper-alerts:v1';
const STORAGE_CUSTOM_STRAT_KEY = 'lolia:custom-strategies:v1';
const STORAGE_DISABLED_BUILTIN_KEY = 'lolia:disabled-builtins:v1';
const STORAGE_AI_SELECTION_KEY = 'lolia:ai-selection:v1';
const STORAGE_GOLD_SOURCE_KEY = 'lolia:gold-source:v1';
const STORAGE_ZEN_MODE_KEY = 'lolia:zen-mode:v1';
const STORAGE_FIRED_ALERTS_KEY = 'lolia:fired-alerts:v1';

function loadSavedPositions(): Partial<Record<SymbolId, ActivePosition>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_POS_KEY);
    return raw ? (JSON.parse(raw) as Partial<Record<SymbolId, ActivePosition>>) : {};
  } catch {
    return {};
  }
}

interface AtomicMarketState {
  symbol: SymbolId;
  timeframe: Timeframe;
  datasetId: number;
  candles: Candle[];
  htfBias: HtfBiasSnapshot | null;
  feedLabel: string;
  wsUrl: string | null;
  loading: boolean;
  marketClosed?: boolean;
  provider?: MarketFeedResponse['provider'];
}

const MARKET_CACHE_TTL_MS = 20_000;

export interface PortalAppProps {
  initialPrefs?: PersistedViewPrefs;
  hasInitialCookie?: boolean;
}

export function PortalApp({
  initialPrefs = DEFAULT_VIEW_PREFS,
  hasInitialCookie = false,
}: PortalAppProps) {
  const [lang, setLang] = useState<Lang>(initialPrefs.lang);
  const [symbol, setSymbol] = useState<SymbolId>(initialPrefs.symbol);
  const [timeframe, setTimeframe] = useState<Timeframe>(initialPrefs.timeframe);
  const [chartMode, setChartMode] = useState<ChartMode>(initialPrefs.chartMode);
  const [chartStyle, setChartStyle] = useState<ChartStyle>(initialPrefs.chartStyle);
  const [goldSource, setGoldSource] = useState<GoldFeedSource>(initialPrefs.goldSource);
  const [zenMode, setZenMode] = useState<boolean>(initialPrefs.zenMode);
  const [chartTheme, setChartTheme] = useState<ChartThemeId>(initialPrefs.chartTheme);
  const [prefsReady, setPrefsReady] = useState<boolean>(false);
  const [activeStep, setActiveStep] = useState<number>(6);
  const [planResetTick, setPlanResetTick] = useState(0);
  const [lockedPlan, setLockedPlan] = useState<LockedPlanState | null>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  const [brainOpen, setBrainOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [backtestOpen, setBacktestOpen] = useState(false);
  const [backtestStrategyId, setBacktestStrategyId] = useState<string | null>(null);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [macroIntel, setMacroIntel] = useState<MacroIntelResponse | null>(null);
  const [radarData, setRadarData] = useState<RadarScanResponse | null>(null);
  const [radarLoading, setRadarLoading] = useState(false);
  const [levelToast, setLevelToast] = useState<string | null>(null);
  const [closedTrades, setClosedTrades] = useState<ClosedTradeRecord[]>([]);
  const [killSwitchBypassed, setKillSwitchBypassed] = useState(false);
  const [alertsEnabled, setAlertsEnabled] = useState<boolean>(initialPrefs.alertsEnabled);
  const [sniperAlertsOnly, setSniperAlertsOnly] = useState<boolean>(
    initialPrefs.sniperAlertsOnly,
  );
  const lastAlertKeyRef = useRef<string>('');
  const firedAlertKeysRef = useRef<Set<string>>(new Set());
  const alertsEnabledRef = useRef(false);
  alertsEnabledRef.current = alertsEnabled;
  const langRef = useRef<Lang>(lang);
  langRef.current = lang;
  const levelToastTimerRef = useRef<number | null>(null);
  const goldMarketClosedRef = useRef<boolean>(false);
  const customLinesBySymbolRef = useRef<Record<SymbolId, number[]>>({
    XAUUSD: [],
    BTCUSDT: [],
  });
  const prevTickPriceRef = useRef<Record<SymbolId, number | null>>({
    XAUUSD: null,
    BTCUSDT: null,
  });
  const lastLevelAlertAtRef = useRef<Map<string, number>>(new Map());

  // Atomic Market data state prevents cross-symbol bleed & WS races
  const [marketData, setMarketData] = useState<AtomicMarketState>({
    symbol: initialPrefs.symbol,
    timeframe: initialPrefs.timeframe,
    datasetId: 0,
    candles: [],
    htfBias: null,
    feedLabel:
      initialPrefs.symbol === 'XAUUSD' ? 'XAUUSD · SYNCING...' : 'BTC/USDT · SYNCING...',
    wsUrl: null,
    loading: true,
  });
  const [wsConnected, setWsConnected] = useState(false);
  const [tickers, setTickers] = useState<Record<SymbolId, AssetTicker | null>>({
    XAUUSD: null,
    BTCUSDT: null,
  });
  const tickersRef = useRef(tickers);
  tickersRef.current = tickers;

  // High-frequency 60 FPS live chart pipeline & warm cache refs
  const chartHandleRef = useRef<InteractiveChartHandle>(null);
  const liveCandleRef = useRef<Candle | null>(null);
  const candlesRef = useRef<Candle[]>([]);
  const lastReactSyncRef = useRef<number>(0);
  const lastTickerSyncRef = useRef<number>(0);
  const datasetSeqRef = useRef<number>(0);
  const marketCacheRef = useRef<
    Map<string, { data: MarketFeedResponse; cachedAt: number }>
  >(new Map());

  // Replay state
  const [replaySource, setReplaySource] = useState<'preset' | 'live'>('preset');
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2>(1);

  // Strategy Knowledge Brain state
  const [dbKnowledgeReady, setDbKnowledgeReady] = useState(false);
  const [customStrategies, setCustomStrategies] = useState<StrategyModule[]>([]);
  const [disabledBuiltins, setDisabledBuiltins] = useState<string[]>([]);

  // Active tracked positions per symbol
  const [positions, setPositions] = useState<Partial<Record<SymbolId, ActivePosition>>>({});
  const activePosition = positions[symbol] ?? null;

  // AI enrichment state
  const [aiSelection, setAiSelection] = useState<{
    provider: AiProviderId;
    model: string;
  }>({ provider: initialPrefs.aiProvider, model: initialPrefs.aiModel });
  const [aiOverride, setAiOverride] = useState<SmcAnalysisResult | null>(null);
  const [aiSource, setAiSource] = useState<string>('deterministic-smc');
  const [aiProvider, setAiProvider] = useState<AiProviderId>('deterministic');
  const [aiLatencyMs, setAiLatencyMs] = useState<number>(0);
  const [aiModelNote, setAiModelNote] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const lastAnalyzedKeyRef = useRef<string>('');
  const inFlightKeyRef = useRef<string>('');
  const aiAbortRef = useRef<AbortController | null>(null);
  const aiReqSeqRef = useRef<number>(0);

  const showLevelToast = useCallback((message: string) => {
    if (levelToastTimerRef.current !== null) {
      window.clearTimeout(levelToastTimerRef.current);
    }
    setLevelToast(message);
    levelToastTimerRef.current = window.setTimeout(() => {
      setLevelToast(null);
      levelToastTimerRef.current = null;
    }, 6000);
  }, []);

  const checkHLineCrosses = useCallback(
    (sym: SymbolId, price: number) => {
      if (!Number.isFinite(price) || price <= 0) return;
      const prevP = prevTickPriceRef.current[sym];
      prevTickPriceRef.current[sym] = price;
      const lines = customLinesBySymbolRef.current[sym] ?? [];
      if (lines.length === 0 || prevP === null) return;
      const crossed = detectCrossedLevels({
        prevPrice: prevP,
        nextPrice: price,
        levels: lines,
      });
      const isArNow = langRef.current === 'ar';
      for (const hit of crossed) {
        const key = `${sym}:${hit.price.toFixed(2)}`;
        const lastAt = lastLevelAlertAtRef.current.get(key) ?? 0;
        if (Date.now() - lastAt < 60_000) continue;
        lastLevelAlertAtRef.current.set(key, Date.now());
        const msg = isArNow
          ? `${sym === 'XAUUSD' ? 'الذهب' : 'بيتكوين'} اخترق خط ${hit.price.toFixed(2)} ${hit.direction === 'ABOVE' ? 'للأعلى' : 'للأسفل'}`
          : `${sym === 'XAUUSD' ? 'GOLD' : 'BTC'} crossed ${hit.price.toFixed(2)} ${hit.direction === 'ABOVE' ? 'upward' : 'downward'}`;
        showLevelToast(msg);
        if (alertsEnabledRef.current) {
          playAlertTone('level');
          sendBrowserNotification(
            isArNow ? 'LOLIA · تنبيه خط السعر' : 'LOLIA · H-Line Alert',
            msg,
            `hline:${key}`,
          );
        }
      }
    },
    [showLevelToast],
  );

  useEffect(() => {
    return () => {
      if (levelToastTimerRef.current !== null) {
        window.clearTimeout(levelToastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!alertsEnabled) return;
    installAudioUnlockListener();
  }, [alertsEnabled]);

  // Reset tick cross anchor whenever user switches symbol or gold source
  useEffect(() => {
    prevTickPriceRef.current[symbol] = null;
  }, [symbol, goldSource]);

  // Load bounded fired signal alert keys from sessionStorage (avoids duplicate alerts on reload)
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_FIRED_ALERTS_KEY);
      if (raw) {
        const arr = JSON.parse(raw) as unknown;
        if (Array.isArray(arr)) {
          firedAlertKeysRef.current = new Set(
            arr.filter((x): x is string => typeof x === 'string').slice(-50),
          );
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // One-time client hydration + legacy key migration + uiTabs / custom H-lines restore
  useEffect(() => {
    try {
      customLinesBySymbolRef.current = loadChartCustomLines();
      const uiTabs = loadUiTabs();
      setReplaySource(uiTabs.replaySource);
      setSpeed(uiTabs.replaySpeed);
      setKillSwitchBypassed(uiTabs.killSwitchBypassed);

      const rawViewPrefs = readRawViewPrefsClient();
      let rawObj: Record<string, unknown> = {};
      if (rawViewPrefs) {
        try {
          rawObj = JSON.parse(rawViewPrefs) as Record<string, unknown>;
        } catch {
          try {
            rawObj = JSON.parse(decodeURIComponent(rawViewPrefs)) as Record<string, unknown>;
          } catch {
            rawObj = {};
          }
        }
      }

      if (!hasInitialCookie) {
        const saved = loadViewPrefsClient();
        if (saved) {
          setSymbol(saved.symbol);
          setTimeframe(saved.timeframe);
          setLang(saved.lang);
          setChartMode(saved.chartMode);
          setChartStyle(saved.chartStyle);
          setGoldSource(saved.goldSource);
          setZenMode(saved.zenMode);
          setChartTheme(saved.chartTheme);
          setAiSelection({ provider: saved.aiProvider, model: saved.aiModel });
          setAlertsEnabled(saved.alertsEnabled);
          setSniperAlertsOnly(saved.sniperAlertsOnly);
        }
      }

      // Migrate legacy standalone localStorage keys once when upgrading an old 5-field cookie
      if (typeof rawObj.aiProvider !== 'string') {
        const savedAi = window.localStorage.getItem(STORAGE_AI_SELECTION_KEY);
        if (savedAi) {
          const parsed = JSON.parse(savedAi) as {
            provider?: AiProviderId;
            model?: string;
          };
          if (parsed.provider && parsed.model) {
            setAiSelection({ provider: parsed.provider, model: parsed.model });
          }
        }
      }
      if (typeof rawObj.goldSource !== 'string') {
        const savedGold = window.localStorage.getItem(STORAGE_GOLD_SOURCE_KEY);
        if (savedGold === 'paxg' || savedGold === 'comex') {
          setGoldSource(savedGold);
        }
      }
      if (typeof rawObj.zenMode !== 'boolean') {
        const savedZen = window.localStorage.getItem(STORAGE_ZEN_MODE_KEY);
        if (savedZen === '1' || savedZen === '0') {
          setZenMode(savedZen === '1');
        }
      }
      if (typeof rawObj.chartTheme !== 'string') {
        const savedTheme = window.localStorage.getItem(CHART_THEME_STORAGE_KEY);
        if (savedTheme === 'gold' || savedTheme === 'pro' || savedTheme === 'ice') {
          setChartTheme(savedTheme);
        }
      }
      if (typeof rawObj.alertsEnabled !== 'boolean') {
        const savedAlerts = window.localStorage.getItem(STORAGE_ALERTS_KEY);
        if (savedAlerts === '1' || savedAlerts === '0') {
          setAlertsEnabled(savedAlerts === '1');
        }
      }
      if (typeof rawObj.sniperAlertsOnly !== 'boolean') {
        const savedSniper = window.localStorage.getItem(STORAGE_SNIPER_ALERTS_KEY);
        if (savedSniper === '1' || savedSniper === '0') {
          setSniperAlertsOnly(savedSniper === '1');
        }
      }
    } catch {
      // Ignore storage errors
    } finally {
      setPrefsReady(true);
    }
  }, [hasInitialCookie]);

  const handleToggleZenMode = () => {
    setZenMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_ZEN_MODE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleChangeChartTheme = (next: ChartThemeId) => {
    setChartTheme(next);
    try {
      window.localStorage.setItem(CHART_THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  };

  const handleChangeGoldSource = (next: GoldFeedSource) => {
    setGoldSource(next);
    setLockedPlan(null);
    prevTickPriceRef.current.XAUUSD = null;
    try {
      window.localStorage.setItem(STORAGE_GOLD_SOURCE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  };

  const handleChangeAiSelection = (next: {
    provider: AiProviderId;
    model: string;
  }) => {
    setAiSelection(next);
    setAiOverride(null);
    setAiModelNote(null);
    lastAnalyzedKeyRef.current = '';
    inFlightKeyRef.current = '';
    try {
      window.localStorage.setItem(STORAGE_AI_SELECTION_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  };

  // Persist all view preferences across refresh, tab close, and browser restart
  useEffect(() => {
    if (!prefsReady) return;
    saveViewPrefsClient({
      symbol,
      timeframe,
      lang,
      chartMode: chartMode === 'replay' ? 'lolia' : chartMode,
      chartStyle,
      goldSource,
      zenMode,
      chartTheme,
      aiProvider: aiSelection.provider,
      aiModel: aiSelection.model,
      alertsEnabled,
      sniperAlertsOnly,
    });
  }, [
    prefsReady,
    symbol,
    timeframe,
    lang,
    chartMode,
    chartStyle,
    goldSource,
    zenMode,
    chartTheme,
    aiSelection,
    alertsEnabled,
    sniperAlertsOnly,
  ]);

  // Sync <html lang dir> and document title
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title =
      lang === 'ar'
        ? 'LOLIA — رادار الذهب والبيتكوين بالذكاء الاصطناعي'
        : 'LOLIA — Live AI Gold & Bitcoin SMC Radar';
  }, [lang]);

  // Persist positions locally
  const persistPositions = useCallback(
    (next: Partial<Record<SymbolId, ActivePosition>>) => {
      setPositions(next);
      try {
        window.localStorage.setItem(STORAGE_POS_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
    },
    [],
  );

  // Load saved positions + closed trade journal + alert pref
  useEffect(() => {
    const controller = new AbortController();
    const local = loadSavedPositions();
    setPositions(local);
    try {
      const rawClosed = window.localStorage.getItem(STORAGE_CLOSED_KEY);
      if (rawClosed) setClosedTrades(JSON.parse(rawClosed) as ClosedTradeRecord[]);
    } catch {
      // Ignore storage errors
    }

    void fetch('/api/positions?includeClosed=1', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          body: {
            persisted?: boolean;
            positions?: Array<{
              id: number | string;
              symbol: SymbolId;
              timeframe: Timeframe;
              side: 'BUY' | 'SELL';
              entry_price: number | string;
              stop_loss: number | string;
              initial_stop_loss?: number | string | null;
              tp1: number | string;
              tp2: number | string;
              opened_at: string;
            }>;
            closedPositions?: Array<{
              id: number | string;
              symbol: SymbolId;
              timeframe: Timeframe;
              side: 'BUY' | 'SELL';
              entry_price: number | string;
              stop_loss: number | string;
              initial_stop_loss?: number | string | null;
              tp1: number | string;
              tp2: number | string;
              exit_price: number | string | null;
              status: 'CLOSED_TP' | 'CLOSED_SL' | 'CLOSED_MANUAL';
              opened_at: string;
              closed_at: string | null;
            }>;
          } | null,
        ) => {
          if (!body?.persisted || controller.signal.aborted) return;
          if (body.positions?.length) {
            setPositions((prev) => {
              const merged: Partial<Record<SymbolId, ActivePosition>> = { ...prev };
              for (const row of body.positions!) {
                if (!merged[row.symbol]) {
                  const sl = Number(row.stop_loss);
                  const initSl =
                    row.initial_stop_loss !== null && row.initial_stop_loss !== undefined
                      ? Number(row.initial_stop_loss)
                      : sl;
                  merged[row.symbol] = {
                    id: String(row.id),
                    symbol: row.symbol,
                    timeframe: row.timeframe,
                    side: row.side,
                    entryPrice: Number(row.entry_price),
                    stopLoss: sl,
                    initialStopLoss: initSl,
                    tp1: Number(row.tp1),
                    tp2: Number(row.tp2),
                    openedAt: new Date(row.opened_at).getTime(),
                  };
                }
              }
              try {
                window.localStorage.setItem(STORAGE_POS_KEY, JSON.stringify(merged));
              } catch {
                // Ignore quota errors
              }
              return merged;
            });
          }
          if (body.closedPositions?.length) {
            const mapped: ClosedTradeRecord[] = body.closedPositions.map((row) => {
              const entryPrice = Number(row.entry_price);
              const stopLoss = Number(row.stop_loss);
              const initialStopLoss =
                row.initial_stop_loss !== null && row.initial_stop_loss !== undefined
                  ? Number(row.initial_stop_loss)
                  : stopLoss;
              const exitPrice = Number(row.exit_price ?? entryPrice);
              const calc = computeTradeRMultiple({
                side: row.side,
                entryPrice,
                stopLoss: initialStopLoss,
                exitPrice,
              });
              return {
                id: String(row.id),
                symbol: row.symbol,
                timeframe: row.timeframe,
                side: row.side,
                entryPrice,
                stopLoss,
                tp1: Number(row.tp1),
                tp2: Number(row.tp2),
                exitPrice,
                status: row.status,
                openedAt: new Date(row.opened_at).getTime(),
                closedAt: row.closed_at ? new Date(row.closed_at).getTime() : Date.now(),
                ...calc,
              };
            });
            setClosedTrades(mapped);
            try {
              window.localStorage.setItem(STORAGE_CLOSED_KEY, JSON.stringify(mapped));
            } catch {
              // Ignore
            }
          }
        },
      )
      .catch(() => {});
    return () => {
      controller.abort();
    };
  }, []);

  // Fetch institutional macro intel (USD News Shield, DXY/COMEX, BTC Funding/OI/Flow, MTF Matrix)
  useEffect(() => {
    if (!prefsReady) return;
    const controller = new AbortController();
    const loadIntel = () => {
      const paxg =
        symbol === 'XAUUSD' && goldSource === 'paxg'
          ? tickersRef.current.XAUUSD?.price
          : undefined;
      const qs = paxg
        ? `/api/market/intel?symbol=${symbol}&paxgPrice=${encodeURIComponent(String(paxg))}`
        : `/api/market/intel?symbol=${symbol}`;
      void fetch(qs, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: MacroIntelResponse | null) => {
          if (d && !controller.signal.aborted) {
            setMacroIntel(d);
          }
        })
        .catch(() => {});
    };

    loadIntel();
    const id = window.setInterval(loadIntel, 60_000);
    return () => {
      controller.abort();
      window.clearInterval(id);
    };
  }, [prefsReady, symbol, goldSource]);

  const loadRadar = useCallback(async () => {
    setRadarLoading(true);
    try {
      const res = await fetch('/api/market/radar');
      if (res.ok) {
        const d = (await res.json()) as RadarScanResponse;
        setRadarData(d);
      }
    } catch {
      // Silent retry next interval
    } finally {
      setRadarLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRadar();
    const id = window.setInterval(() => {
      void loadRadar();
    }, 60_000);
    return () => window.clearInterval(id);
  }, [loadRadar]);

  const journalStats = useMemo(
    () => computeJournalStats(closedTrades, { dailyLossLimitR: -2 }),
    [closedTrades],
  );
  const dailyLossLocked = journalStats.dailyLossLocked && !killSwitchBypassed;

  const handleToggleAlerts = () => {
    const next = !alertsEnabled;
    setAlertsEnabled(next);
    try {
      window.localStorage.setItem(STORAGE_ALERTS_KEY, next ? '1' : '0');
    } catch {
      // Ignore
    }
    if (next) {
      playAlertTone('level');
      void requestNotificationPermission();
    }
  };

  // Load Strategy Knowledge Brain from API + localStorage fallback
  useEffect(() => {
    try {
      const savedCustom = window.localStorage.getItem(STORAGE_CUSTOM_STRAT_KEY);
      if (savedCustom) {
        setCustomStrategies(JSON.parse(savedCustom) as StrategyModule[]);
      }
      const savedDis = window.localStorage.getItem(STORAGE_DISABLED_BUILTIN_KEY);
      if (savedDis) {
        setDisabledBuiltins(JSON.parse(savedDis) as string[]);
      }
    } catch {
      // Ignore storage errors
    }

    void fetch('/api/knowledge')
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          body: {
            dbReady?: boolean;
            custom?: StrategyModule[];
          } | null,
        ) => {
          if (!body) return;
          setDbKnowledgeReady(Boolean(body.dbReady));
          if (body.dbReady && body.custom) {
            setCustomStrategies(body.custom);
          }
        },
      )
      .catch(() => {});
  }, []);

  const allStrategies = useMemo<StrategyModule[]>(() => {
    const builtins = BUILTIN_STRATEGIES.map((b) => ({
      ...b,
      enabled: !disabledBuiltins.includes(b.id),
    }));
    return [...customStrategies, ...builtins];
  }, [customStrategies, disabledBuiltins]);

  const persistCustomStrategies = (next: StrategyModule[]) => {
    setCustomStrategies(next);
    try {
      window.localStorage.setItem(STORAGE_CUSTOM_STRAT_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  };

  const handleToggleStrategy = (id: string, enabled: boolean) => {
    const isBuiltin = BUILTIN_STRATEGIES.some((b) => b.id === id);
    if (isBuiltin) {
      const next = enabled
        ? disabledBuiltins.filter((x) => x !== id)
        : [...disabledBuiltins, id];
      setDisabledBuiltins(next);
      try {
        window.localStorage.setItem(STORAGE_DISABLED_BUILTIN_KEY, JSON.stringify(next));
      } catch {
        // Ignore
      }
      setAiOverride(null);
      lastAnalyzedKeyRef.current = '';
      return;
    }

    const next = customStrategies.map((c) => (c.id === id ? { ...c, enabled } : c));
    persistCustomStrategies(next);
    setAiOverride(null);
    lastAnalyzedKeyRef.current = '';
    inFlightKeyRef.current = '';
    if (/^\d+$/.test(id)) {
      void fetch('/api/knowledge', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, enabled }),
      }).catch(() => {});
    }
  };

  const handleAddStrategy = (
    item: Omit<StrategyModule, 'id' | 'enabled' | 'builtin'>,
  ) => {
    const localItem: StrategyModule = {
      ...item,
      id: `custom-${Date.now()}`,
      enabled: true,
      builtin: false,
      createdAt: new Date().toISOString(),
    };
    setCustomStrategies((prev) => {
      const next = [localItem, ...prev];
      try {
        window.localStorage.setItem(STORAGE_CUSTOM_STRAT_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
      return next;
    });
    setAiOverride(null);
    lastAnalyzedKeyRef.current = '';
    inFlightKeyRef.current = '';

    void fetch('/api/knowledge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    })
      .then(async (r) => {
        if (!r.ok) {
          showLevelToast(
            langRef.current === 'ar'
              ? 'تم حفظ الاستراتيجية محلياً فقط — تعذرت المزامنة السحابية'
              : 'Strategy saved locally only — cloud sync failed',
          );
          return null;
        }
        return (await r.json()) as { dbReady?: boolean; item?: StrategyModule };
      })
      .then((body) => {
        if (body?.dbReady && body.item) {
          setDbKnowledgeReady(true);
          setCustomStrategies((prev) => {
            const next = [
              body.item as StrategyModule,
              ...prev.filter((c) => c.id !== localItem.id),
            ];
            try {
              window.localStorage.setItem(
                STORAGE_CUSTOM_STRAT_KEY,
                JSON.stringify(next),
              );
            } catch {
              // Ignore quota errors
            }
            return next;
          });
        }
      })
      .catch(() => {
        showLevelToast(
          langRef.current === 'ar'
            ? 'تم حفظ الاستراتيجية محلياً فقط — خطأ اتصال بالخادم'
            : 'Strategy saved locally only — network error',
        );
      });
  };

  const handleDeleteStrategy = (id: string) => {
    persistCustomStrategies(customStrategies.filter((c) => c.id !== id));
    setAiOverride(null);
    lastAnalyzedKeyRef.current = '';
    inFlightKeyRef.current = '';
    if (/^\d+$/.test(id)) {
      void fetch(`/api/knowledge?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }).catch(() => {});
    }
  };

  // Atomic fetch with AbortController, warm cache hydration & secondary pre-fetch
  useEffect(() => {
    if (!prefsReady) return;
    const controller = new AbortController();
    const goldKey = symbol === 'XAUUSD' ? goldSource : 'bin';
    const otherSymbol: SymbolId = symbol === 'XAUUSD' ? 'BTCUSDT' : 'XAUUSD';
    const otherGoldKey = otherSymbol === 'XAUUSD' ? goldSource : 'bin';
    const cacheKey = `${symbol}:${timeframe}:${goldKey}`;
    const otherCacheKey = `${otherSymbol}:${timeframe}:${otherGoldKey}`;
    const cached = marketCacheRef.current.get(cacheKey);
    const hasWarmCache = Boolean(cached && cached.data.candles.length > 0);
    const isFreshCache = Boolean(
      cached && Date.now() - cached.cachedAt < MARKET_CACHE_TTL_MS,
    );

    setAiOverride(null);
    lastAnalyzedKeyRef.current = '';
    inFlightKeyRef.current = '';
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
      aiAbortRef.current = null;
    }

    if (cached && hasWarmCache) {
      const clean = sanitizeCandles(cached.data.candles);
      const nextId = ++datasetSeqRef.current;
      liveCandleRef.current = clean[clean.length - 1] ?? null;
      setMarketData({
        symbol,
        timeframe,
        datasetId: nextId,
        candles: clean,
        htfBias: cached.data.htfBias ?? null,
        feedLabel: cached.data.feedLabel,
        wsUrl: cached.data.wsUrl,
        loading: false,
        marketClosed: Boolean(cached.data.marketClosed),
        provider: cached.data.provider,
      });
      setTickers((prev) => ({
        ...prev,
        [symbol]: {
          price: cached.data.lastPrice,
          changePercent: cached.data.changePercent,
          feedLabel: cached.data.feedLabel,
        },
      }));
    } else {
      const nextId = ++datasetSeqRef.current;
      liveCandleRef.current = null;
      setMarketData({
        symbol,
        timeframe,
        datasetId: nextId,
        candles: [],
        htfBias: null,
        feedLabel:
          symbol === 'XAUUSD'
            ? goldSource === 'paxg'
              ? 'XAUUSD · PAXG SYNC...'
              : 'GOLD · COMEX SYNC...'
            : 'BTC/USDT · SYNCING...',
        wsUrl: null,
        loading: true,
        marketClosed: false,
      });
    }

    const load = async () => {
      try {
        const shouldRefreshActive = !isFreshCache;
        const otherCached = marketCacheRef.current.get(otherCacheKey);
        const shouldRefreshOther = !(
          otherCached && Date.now() - otherCached.cachedAt < MARKET_CACHE_TTL_MS
        );
        const activeQs =
          symbol === 'XAUUSD' ? `&goldSource=${goldSource}` : '';
        const otherQs =
          otherSymbol === 'XAUUSD' ? `&goldSource=${goldSource}` : '';

        const [activeRes, otherRes] = await Promise.all([
          shouldRefreshActive
            ? fetch(
                `/api/market/candles?symbol=${symbol}&timeframe=${timeframe}&limit=180&includeHtf=1${activeQs}`,
                { signal: controller.signal },
              )
            : Promise.resolve(null),
          shouldRefreshOther
            ? fetch(
                `/api/market/candles?symbol=${otherSymbol}&timeframe=${timeframe}&limit=180&includeHtf=1${otherQs}`,
                { signal: controller.signal },
              )
            : Promise.resolve(null),
        ]);

        if (activeRes && activeRes.ok && !controller.signal.aborted) {
          const data = (await activeRes.json()) as MarketFeedResponse;
          const clean = sanitizeCandles(data.candles);
          if (clean.length > 0) {
            const normalized: MarketFeedResponse = { ...data, candles: clean };
            marketCacheRef.current.set(cacheKey, {
              data: normalized,
              cachedAt: Date.now(),
            });
            liveCandleRef.current = clean[clean.length - 1] ?? null;
            // Preserve datasetId when refreshing warm cache for same (symbol, timeframe)
            // so WebSocket stays connected and user zoom/pan never snaps back!
            const marketClosed = Boolean(data.marketClosed);
            if (symbol === 'XAUUSD') goldMarketClosedRef.current = marketClosed;
            setMarketData((prev) => {
              const sameActive =
                prev.symbol === symbol &&
                prev.timeframe === timeframe &&
                prev.candles.length > 0;
              return {
                symbol,
                timeframe,
                datasetId: sameActive ? prev.datasetId : ++datasetSeqRef.current,
                candles: clean,
                htfBias: data.htfBias ?? null,
                feedLabel: data.feedLabel,
                wsUrl: data.wsUrl,
                loading: false,
                marketClosed,
                provider: data.provider,
              };
            });
            setTickers((prev) => ({
              ...prev,
              [symbol]: {
                price: data.lastPrice,
                changePercent: computeCandleChangePercent(clean, data.lastPrice),
                feedLabel: data.feedLabel,
              },
            }));
          }
        } else if (activeRes && !activeRes.ok && !controller.signal.aborted) {
          setMarketData((prev) =>
            prev.symbol === symbol && prev.timeframe === timeframe
              ? {
                  ...prev,
                  loading: false,
                  feedLabel:
                    prev.candles.length > 0
                      ? prev.feedLabel
                      : `${symbol} · FEED ERROR`,
                }
              : prev,
          );
        }

        if (otherRes && otherRes.ok && !controller.signal.aborted) {
          const other = (await otherRes.json()) as MarketFeedResponse;
          const cleanOther = sanitizeCandles(other.candles);
          if (cleanOther.length > 0) {
            if (other.symbol === 'XAUUSD') {
              goldMarketClosedRef.current = Boolean(other.marketClosed);
            }
            marketCacheRef.current.set(otherCacheKey, {
              data: { ...other, candles: cleanOther },
              cachedAt: Date.now(),
            });
            setTickers((prev) => ({
              ...prev,
              [other.symbol]: {
                price: other.lastPrice,
                changePercent: computeCandleChangePercent(
                  cleanOther,
                  other.lastPrice,
                ),
                feedLabel: other.feedLabel,
              },
            }));
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setMarketData((prev) =>
            prev.symbol === symbol && prev.timeframe === timeframe
              ? {
                  ...prev,
                  loading: false,
                  feedLabel:
                    prev.candles.length > 0
                      ? prev.feedLabel
                      : `${symbol} · RETRYING...`,
                }
              : prev,
          );
        }
      }
    };

    void load();
    return () => {
      controller.abort();
    };
  }, [prefsReady, symbol, timeframe, goldSource]);

  // Smart REST polling: 30s for credit-metered Twelve Data Spot (60s server cache -> <=1 credit/min), 5s for COMEX
  useEffect(() => {
    if (
      chartMode === 'replay' ||
      marketData.wsUrl !== null ||
      marketData.loading ||
      marketData.marketClosed ||
      marketData.symbol !== symbol ||
      marketData.timeframe !== timeframe ||
      marketData.candles.length === 0
    ) {
      return;
    }

    const controller = new AbortController();
    const qsGold = symbol === 'XAUUSD' ? `&goldSource=${goldSource}` : '';
    const pollMs = marketData.provider === 'twelve-data' ? 30_000 : 5_000;
    const poll = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch(
          `/api/market/candles?symbol=${symbol}&timeframe=${timeframe}&limit=180&includeHtf=1${qsGold}`,
          { signal: controller.signal },
        );
        if (!res.ok || controller.signal.aborted) return;
        const data = (await res.json()) as MarketFeedResponse;
        const clean = sanitizeCandles(data.candles);
        if (clean.length === 0) return;
        const latest = clean[clean.length - 1];
        liveCandleRef.current = latest;
        chartHandleRef.current?.pushLiveTick(symbol, latest);
        checkHLineCrosses(symbol, data.lastPrice);
        const pollGoldKey = symbol === 'XAUUSD' ? goldSource : 'bin';
        marketCacheRef.current.set(`${symbol}:${timeframe}:${pollGoldKey}`, {
          data: { ...data, candles: clean },
          cachedAt: Date.now(),
        });
        if (symbol === 'XAUUSD') {
          goldMarketClosedRef.current = Boolean(data.marketClosed);
        }
        setMarketData((prev) => {
          if (prev.symbol !== symbol || prev.timeframe !== timeframe) return prev;
          return {
            ...prev,
            candles: clean,
            htfBias: data.htfBias ?? prev.htfBias,
            feedLabel: data.feedLabel,
            marketClosed: Boolean(data.marketClosed),
            provider: data.provider,
          };
        });
        setTickers((prev) => ({
          ...prev,
          [symbol]: {
            price: data.lastPrice,
            changePercent: computeCandleChangePercent(clean, data.lastPrice),
            feedLabel: data.feedLabel,
          },
        }));
      } catch {
        // Silent retry next interval
      }
    };

    const id = window.setInterval(() => {
      void poll();
    }, pollMs);
    return () => {
      controller.abort();
      window.clearInterval(id);
    };
  }, [
    chartMode,
    symbol,
    timeframe,
    goldSource,
    checkHLineCrosses,
    marketData.wsUrl,
    marketData.provider,
    marketData.loading,
    marketData.marketClosed,
    marketData.symbol,
    marketData.timeframe,
    marketData.candles.length,
  ]);

  // Strict symbol-bound @aggTrade + @kline WebSocket stream (never leaks across symbols)
  useEffect(() => {
    const boundSymbol = marketData.symbol;
    const boundTimeframe = marketData.timeframe;
    const boundDatasetId = marketData.datasetId;
    const boundWsUrl = marketData.wsUrl;
    const boundGoldKey = boundSymbol === 'XAUUSD' ? goldSource : 'bin';

    if (
      !boundWsUrl ||
      chartMode === 'replay' ||
      boundSymbol !== symbol ||
      boundTimeframe !== timeframe
    ) {
      setWsConnected(false);
      return;
    }

    let closedByEffect = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;

    const commitCandleToReact = (incoming: Candle) => {
      if (closedByEffect) return;
      let nextChangePct: number | null = null;

      setMarketData((prev) => {
        if (
          prev.symbol !== boundSymbol ||
          prev.timeframe !== boundTimeframe ||
          prev.datasetId !== boundDatasetId
        ) {
          return prev;
        }
        let nextCandles: Candle[];
        if (prev.candles.length === 0) {
          nextCandles = [incoming];
        } else {
          const last = prev.candles[prev.candles.length - 1];
          if (incoming.time === last.time) {
            nextCandles = [...prev.candles];
            nextCandles[nextCandles.length - 1] = incoming;
          } else if (incoming.time > last.time) {
            nextCandles = [...prev.candles.slice(-219), incoming];
          } else {
            return prev;
          }
        }
        nextChangePct = computeCandleChangePercent(nextCandles, incoming.close);
        const cacheKey = `${boundSymbol}:${boundTimeframe}:${boundGoldKey}`;
        const existingCache = marketCacheRef.current.get(cacheKey);
        if (existingCache) {
          marketCacheRef.current.set(cacheKey, {
            data: {
              ...existingCache.data,
              candles: nextCandles,
              lastPrice: incoming.close,
              changePercent: nextChangePct,
              updatedAt: Date.now(),
            },
            cachedAt: Date.now(),
          });
        }
        return { ...prev, candles: nextCandles };
      });

      setTickers((prev) => {
        const existing = prev[boundSymbol];
        return {
          ...prev,
          [boundSymbol]: {
            price: incoming.close,
            changePercent: nextChangePct ?? existing?.changePercent ?? 0,
            feedLabel: existing?.feedLabel ?? marketData.feedLabel,
          },
        };
      });
    };

    const connect = () => {
      if (closedByEffect) return;
      try {
        ws = new WebSocket(boundWsUrl);
        ws.onopen = () => {
          if (!closedByEffect) {
            prevTickPriceRef.current[boundSymbol] = null;
            setWsConnected(true);
          }
        };
        ws.onerror = () => {
          if (!closedByEffect) setWsConnected(false);
        };
        ws.onclose = () => {
          if (!closedByEffect) {
            setWsConnected(false);
            retryTimer = window.setTimeout(connect, 3000);
          }
        };
        ws.onmessage = (evt) => {
          if (closedByEffect) return;
          try {
            type WsPayload = {
              p?: string;
              q?: string;
              k?: {
                t: number;
                o: string;
                h: string;
                l: string;
                c: string;
                v: string;
                x?: boolean;
              };
            };
            const raw = JSON.parse(evt.data as string) as {
              stream?: string;
              data?: WsPayload;
            } & WsPayload;

            const payload: WsPayload = raw.data ?? raw;
            const now = performance.now();

            // 1. High-frequency @aggTrade -> direct 60 FPS push to chart
            if (payload.p && !payload.k) {
              const price = Number(payload.p);
              const qty = Number(payload.q ?? 0);
              const cur = liveCandleRef.current;
              if (
                cur &&
                Number.isFinite(price) &&
                price > 0 &&
                cur.close > 0 &&
                Math.abs(price - cur.close) / cur.close <= 0.3
              ) {
                const updated: Candle = {
                  time: cur.time,
                  open: cur.open,
                  high: Math.max(cur.high, price),
                  low: Math.min(cur.low, price),
                  close: price,
                  volume: cur.volume + (Number.isFinite(qty) && qty >= 0 ? qty : 0),
                };
                liveCandleRef.current = updated;
                chartHandleRef.current?.pushLiveTick(boundSymbol, updated);
                checkHLineCrosses(boundSymbol, price);

                // Fast lightweight header ticker update (400ms) without cloning candles
                if (now - lastTickerSyncRef.current >= 400) {
                  lastTickerSyncRef.current = now;
                  setTickers((prev) => {
                    const existing = prev[boundSymbol];
                    if (existing && existing.price === updated.close) return prev;
                    return {
                      ...prev,
                      [boundSymbol]: {
                        price: updated.close,
                        changePercent: existing?.changePercent ?? 0,
                        feedLabel: existing?.feedLabel ?? marketData.feedLabel,
                      },
                    };
                  });
                }

                // Heavy SMC/React candle sync throttled to 2500ms (0ms on bar close/open below)
                if (now - lastReactSyncRef.current >= 2500) {
                  lastReactSyncRef.current = now;
                  commitCandleToReact(updated);
                }
              }
              return;
            }

            // 2. Authoritative @kline update
            if (payload.k) {
              const k = payload.k;
              const incoming: Candle = {
                time: Math.floor(k.t / 1000),
                open: Number(k.o),
                high: Number(k.h),
                low: Number(k.l),
                close: Number(k.c),
                volume: Number(k.v),
              };
              const cur = liveCandleRef.current;
              if (
                !Number.isFinite(incoming.close) ||
                incoming.close <= 0 ||
                (cur && incoming.time < cur.time)
              ) {
                return;
              }
              const prevTime = cur?.time ?? 0;
              liveCandleRef.current = incoming;
              chartHandleRef.current?.pushLiveTick(boundSymbol, incoming);
              checkHLineCrosses(boundSymbol, incoming.close);

              const isNewBar = incoming.time > prevTime;
              if (k.x || isNewBar || now - lastReactSyncRef.current >= 2500) {
                lastReactSyncRef.current = now;
                commitCandleToReact(incoming);
              }
            }
          } catch {
            // Ignore malformed frame
          }
        };
      } catch {
        setWsConnected(false);
      }
    };

    connect();

    return () => {
      closedByEffect = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (ws) ws.close();
      setWsConnected(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marketData.wsUrl, marketData.symbol, marketData.timeframe, marketData.datasetId, chartMode, symbol, timeframe]);

  // Replay playback timer
  useEffect(() => {
    if (chartMode !== 'replay' || !isPlaying) return;
    const ms = speed === 2 ? 1700 : 3200;
    const id = window.setInterval(() => {
      setActiveStep((prev) => {
        if (prev >= 7) {
          setIsPlaying(false);
          return 7;
        }
        return prev + 1;
      });
    }, ms);
    return () => window.clearInterval(id);
  }, [chartMode, isPlaying, speed]);

  const isReplay = chartMode === 'replay';
  const isMarketSynced =
    marketData.symbol === symbol &&
    marketData.timeframe === timeframe &&
    marketData.candles.length > 0;
  const displaySymbol: SymbolId =
    isReplay && replaySource === 'preset' ? 'XAUUSD' : symbol;

  const displayCandles = useMemo(() => {
    if (isReplay) {
      const base =
        replaySource === 'preset'
          ? REPLAY_PRESET_CANDLES
          : isMarketSynced
            ? marketData.candles
            : [];
      if (base.length === 0) return [];
      if (replaySource === 'preset') {
        const reveal = REPLAY_STEP_REVEAL[activeStep] ?? base.length;
        return base.slice(0, Math.min(reveal, base.length));
      }
      const ratio = Math.max(0.28, (activeStep + 1) / 8);
      return base.slice(0, Math.max(12, Math.floor(base.length * ratio)));
    }
    return isMarketSynced ? marketData.candles : [];
  }, [isReplay, replaySource, isMarketSynced, marketData.candles, activeStep]);

  const activeNewsBlackout =
    !isReplay &&
    macroIntel &&
    macroIntel.symbol === displaySymbol &&
    macroIntel.news.blackoutActive
      ? {
          active: true,
          title: macroIntel.news.activeEvent?.title,
          minutesUntil: macroIntel.news.activeEvent?.minutesUntil,
        }
      : null;

  const activeMacroIntel =
    !isReplay && macroIntel && macroIntel.symbol === displaySymbol
      ? macroIntel
      : null;

  const deterministicAnalysis = useMemo(
    () =>
      analyzeMarketSmc(
        displayCandles,
        !isReplay && isMarketSynced ? activePosition : null,
        {
          symbol: displaySymbol,
          htfBias: !isReplay && isMarketSynced ? marketData.htfBias : null,
          newsBlackout: activeNewsBlackout,
          dailyLossLocked: !isReplay && dailyLossLocked,
          macroIntel: activeMacroIntel,
          customStrategies: customStrategies.filter((s) => s.enabled),
        },
      ),
    [
      displayCandles,
      activePosition,
      isReplay,
      isMarketSynced,
      displaySymbol,
      marketData.htfBias,
      activeNewsBlackout,
      dailyLossLocked,
      activeMacroIntel,
      customStrategies,
    ],
  );

  // Keep candlesRef in sync for decoupled AI refresh calls
  candlesRef.current = marketData.candles;

  // Clear locked trade plan whenever user switches symbol, timeframe, or gold source
  useEffect(() => {
    setLockedPlan(null);
  }, [symbol, timeframe, goldSource]);

  const stabilizedState = useMemo(() => {
    if (isReplay || !isMarketSynced || activePosition) {
      return {
        analysis: deterministicAnalysis,
        isLocked: false,
        nextLock: null as LockedPlanState | null,
      };
    }
    const latestClosedBarTime =
      displayCandles.length >= 2
        ? displayCandles[displayCandles.length - 2].time
        : displayCandles[displayCandles.length - 1]?.time ?? 0;
    const out = stabilizeTradePlan({
      prev: lockedPlan,
      symbol: displaySymbol,
      timeframe,
      analysis: deterministicAnalysis,
      latestClosedBarTime,
      forceReset: planResetTick > 0 && lockedPlan === null,
    });
    return {
      analysis: out.stabilizedAnalysis,
      isLocked: out.isLocked,
      nextLock: out.nextLock,
    };
  }, [
    isReplay,
    isMarketSynced,
    activePosition,
    displayCandles,
    displaySymbol,
    timeframe,
    deterministicAnalysis,
    lockedPlan,
    planResetTick,
  ]);

  useEffect(() => {
    if (isReplay || !isMarketSynced || activePosition) return;
    const next = stabilizedState.nextLock;
    if (next === lockedPlan) return;
    if (
      next &&
      lockedPlan &&
      next.symbol === lockedPlan.symbol &&
      next.timeframe === lockedPlan.timeframe &&
      next.lockedAtBarTime === lockedPlan.lockedAtBarTime &&
      next.setup.side === lockedPlan.setup.side &&
      next.setup.entry === lockedPlan.setup.entry &&
      next.setup.stopLoss === lockedPlan.setup.stopLoss &&
      next.setup.tp1 === lockedPlan.setup.tp1 &&
      next.setup.tp2 === lockedPlan.setup.tp2 &&
      next.setup.status === lockedPlan.setup.status &&
      next.latestBreakKey === lockedPlan.latestBreakKey &&
      next.lastSeenClosedBarTime === lockedPlan.lastSeenClosedBarTime &&
      next.barsElapsed === lockedPlan.barsElapsed
    ) {
      return;
    }
    setLockedPlan(next);
  }, [isReplay, isMarketSynced, activePosition, stabilizedState.nextLock, lockedPlan]);

  const stableAnalysis = stabilizedState.analysis;
  const isPlanLocked = stabilizedState.isLocked;

  const aiMatchesVerdict = Boolean(
    aiOverride &&
      (aiOverride.verdict === stableAnalysis.verdict ||
        ((stableAnalysis.verdict === 'ENTER_BUY' ||
          stableAnalysis.verdict === 'ENTER_SELL') &&
          aiOverride.verdict === 'WAIT')),
  );

  const effectiveAnalysis =
    !isReplay && isMarketSynced && aiOverride && aiMatchesVerdict
      ? {
          ...stableAnalysis,
          verdict: aiOverride.verdict,
          headlineAr: aiOverride.headlineAr,
          headlineHighlightAr: aiOverride.headlineHighlightAr,
          headlineEn: aiOverride.headlineEn,
          headlineHighlightEn: aiOverride.headlineHighlightEn,
          actionTitleAr: aiOverride.actionTitleAr,
          actionTitleEn: aiOverride.actionTitleEn,
          instructionAr: aiOverride.instructionAr,
          instructionEn: aiOverride.instructionEn,
          invalidationAr: aiOverride.invalidationAr,
          invalidationEn: aiOverride.invalidationEn,
          confidence: aiOverride.confidence,
          citedStrategies: aiOverride.citedStrategies,
          steps: aiOverride.steps,
          recap: aiOverride.recap,
          aiThesis: aiOverride.aiThesis ?? null,
          signalQuality:
            stableAnalysis.signalQuality &&
            aiOverride.verdict === 'WAIT' &&
            (stableAnalysis.verdict === 'ENTER_BUY' ||
              stableAnalysis.verdict === 'ENTER_SELL')
              ? { ...stableAnalysis.signalQuality, grade: 'WAIT' as const }
              : stableAnalysis.signalQuality,
        }
      : stableAnalysis;

  const runAiRefresh = useCallback(
    async (forceRefresh = false) => {
      const candlesNow = candlesRef.current;
      if (!isMarketSynced || candlesNow.length < 10) return;

      // Short-circuit deterministic engine locally — zero API call
      if (aiSelection.provider === 'deterministic') {
        if (aiAbortRef.current) {
          aiAbortRef.current.abort();
          aiAbortRef.current = null;
        }
        inFlightKeyRef.current = '';
        setAiOverride(null);
        setAiSource('deterministic-smc');
        setAiProvider('deterministic');
        setAiLatencyMs(0);
        setAiModelNote(null);
        setAiLoading(false);
        return;
      }

      const reqSymbol = marketData.symbol;
      const reqTf = marketData.timeframe;
      const latestCandleTime = candlesNow[candlesNow.length - 1]?.time ?? 0;
      const reqKey = `${reqSymbol}:${reqTf}:${latestCandleTime}:${aiSelection.provider}:${aiSelection.model}`;

      if (!forceRefresh && (reqKey === inFlightKeyRef.current || reqKey === lastAnalyzedKeyRef.current)) {
        return;
      }

      if (aiAbortRef.current) {
        aiAbortRef.current.abort();
      }
      const controller = new AbortController();
      aiAbortRef.current = controller;
      inFlightKeyRef.current = reqKey;
      const reqSeq = ++aiReqSeqRef.current;

      setAiLoading(true);
      try {
        const frozenProfile = loadFrozenForwardProfile();
      const res = await fetch('/api/ai/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            symbol: reqSymbol,
            timeframe: reqTf,
            candles: candlesNow.slice(-120),
            activePosition,
            htfBias: marketData.htfBias,
            macroIntel:
              macroIntel && macroIntel.symbol === reqSymbol ? macroIntel : null,
            customStrategies: customStrategies.filter((s) => s.enabled).slice(0, 40),
            disabledBuiltinIds: disabledBuiltins,
            ...(frozenProfile
              ? {
                  frozenConfigId: frozenProfile.id,
                  configHash: frozenProfile.configHash,
                }
              : {}),
            provider: aiSelection.provider,
            model: aiSelection.model,
            forceRefresh,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          source: string;
          provider: AiProviderId;
          latencyMs: number;
          modelNote?: string;
          analysis: SmcAnalysisResult;
        };
        if (
          controller.signal.aborted ||
          reqSeq !== aiReqSeqRef.current ||
          reqSymbol !== symbol ||
          reqTf !== timeframe
        ) {
          return;
        }
        setAiSource(data.source);
        setAiProvider(data.provider ?? 'deterministic');
        setAiLatencyMs(data.latencyMs ?? 0);
        setAiModelNote(data.modelNote ?? null);
        setAiOverride(data.analysis);
        lastAnalyzedKeyRef.current = reqKey;
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }
        // Stay gracefully on deterministic analysis
      } finally {
        if (inFlightKeyRef.current === reqKey) {
          inFlightKeyRef.current = '';
        }
        if (reqSeq === aiReqSeqRef.current) {
          setAiLoading(false);
        }
      }
    },
    [
      isMarketSynced,
      marketData.symbol,
      marketData.timeframe,
      marketData.htfBias,
      symbol,
      timeframe,
      activePosition,
      customStrategies,
      disabledBuiltins,
      aiSelection,
      macroIntel,
    ],
  );

  const latestBarTime =
    marketData.candles.length > 0
      ? marketData.candles[marketData.candles.length - 1].time
      : 0;

  useEffect(() => {
    if (isReplay || !isMarketSynced || !latestBarTime) return;
    const key = `${symbol}:${timeframe}:${latestBarTime}:${aiSelection.provider}:${aiSelection.model}`;
    if (key !== lastAnalyzedKeyRef.current && key !== inFlightKeyRef.current) {
      void runAiRefresh(false);
    }
  }, [
    isReplay,
    isMarketSynced,
    latestBarTime,
    symbol,
    timeframe,
    aiSelection.provider,
    aiSelection.model,
    runAiRefresh,
  ]);

  // Signal Transition Alerts (Web Audio + Browser Notification + Optional Telegram)
  useEffect(() => {
    if (!alertsEnabled || isReplay || !isMarketSynced) return;
    const v = effectiveAnalysis.verdict;
    if (
      v !== 'ENTER_BUY' &&
      v !== 'ENTER_SELL' &&
      v !== 'EXIT_PROFIT' &&
      v !== 'EXIT_INVALIDATED'
    ) {
      return;
    }
    const isExit = v === 'EXIT_PROFIT' || v === 'EXIT_INVALIDATED';
    // Gate entry alerts while AI is still evaluating so we don't fire stale flips
    if (!isExit && aiLoading) return;
    const grade = effectiveAnalysis.signalQuality?.grade ?? 'WAIT';
    if (!isExit && sniperAlertsOnly && grade !== 'A+' && grade !== 'A') {
      return;
    }
    const alertKey = `${symbol}:${timeframe}:${effectiveAnalysis.lastCandleTime}:${v}`;
    if (alertKey === lastAlertKeyRef.current || firedAlertKeysRef.current.has(alertKey)) {
      return;
    }
    lastAlertKeyRef.current = alertKey;
    firedAlertKeysRef.current.add(alertKey);
    if (firedAlertKeysRef.current.size > 50) {
      const trimmed = Array.from(firedAlertKeysRef.current).slice(-50);
      firedAlertKeysRef.current = new Set(trimmed);
    }
    try {
      window.sessionStorage.setItem(
        STORAGE_FIRED_ALERTS_KEY,
        JSON.stringify(Array.from(firedAlertKeysRef.current)),
      );
    } catch {
      // Ignore storage errors
    }

    playAlertTone(isExit ? 'exit' : 'entry');
    const gradeTag = !isExit ? ` [${grade}]` : '';
    const title = `LOLIA${gradeTag} · ${symbol === 'XAUUSD' ? 'GOLD' : 'BTC'} · ${v}`;
    const body = lang === 'ar' ? effectiveAnalysis.instructionAr : effectiveAnalysis.instructionEn;
    sendBrowserNotification(title, body, alertKey);

    void fetch('/api/alerts/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `${title}\n${body}` }),
    }).catch(() => {});
  }, [
    alertsEnabled,
    sniperAlertsOnly,
    aiLoading,
    isReplay,
    isMarketSynced,
    symbol,
    timeframe,
    effectiveAnalysis.verdict,
    effectiveAnalysis.signalQuality?.grade,
    effectiveAnalysis.lastCandleTime,
    effectiveAnalysis.instructionAr,
    effectiveAnalysis.instructionEn,
    lang,
  ]);

  // Global Keyboard Shortcuts (e.code so shortcuts work on Arabic keyboard layout too)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (statusOpen || brainOpen || journalOpen || backtestOpen || copilotOpen) return;

      const code = e.code;
      if (code === 'KeyG') {
        setSymbol('XAUUSD');
        if (chartMode === 'replay') setChartMode('lolia');
      } else if (code === 'KeyB') {
        setSymbol('BTCUSDT');
        if (chartMode === 'replay') setChartMode('lolia');
      } else if (code === 'Digit1') setTimeframe('1m');
      else if (code === 'Digit2') setTimeframe('5m');
      else if (code === 'Digit3') setTimeframe('15m');
      else if (code === 'Digit4') setTimeframe('1h');
      else if (code === 'Digit5') setTimeframe('4h');
      else if (code === 'KeyR') void runAiRefresh(true);
      else if (code === 'KeyJ') setJournalOpen(true);
      else if (code === 'KeyT') {
        setBacktestStrategyId(null);
        setBacktestOpen(true);
      } else if (code === 'KeyK') setBrainOpen(true);
      else if (code === 'KeyC') setCopilotOpen(true);
      else if (code === 'KeyZ') handleToggleZenMode();
      else if (code === 'KeyM') handleToggleAlerts();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusOpen, brainOpen, journalOpen, backtestOpen, copilotOpen, chartMode, runAiRefresh, alertsEnabled]);

  const handleTrackTrade = (custom?: {
    side: 'BUY' | 'SELL';
    entryPrice: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
  }) => {
    if (isReplay) return;
    const reqSymbol = symbol;
    const src = custom
      ? custom
      : effectiveAnalysis.setup
        ? {
            side: effectiveAnalysis.setup.side,
            entryPrice: effectiveAnalysis.setup.entry,
            stopLoss: effectiveAnalysis.setup.stopLoss,
            tp1: effectiveAnalysis.setup.tp1,
            tp2: effectiveAnalysis.setup.tp2,
          }
        : null;
    if (!src) return;

    const pos: ActivePosition = {
      id: `${reqSymbol}-${Date.now()}`,
      symbol: reqSymbol,
      timeframe,
      side: src.side,
      entryPrice: src.entryPrice,
      stopLoss: src.stopLoss,
      initialStopLoss: src.stopLoss,
      tp1: src.tp1,
      tp2: src.tp2,
      openedAt: Date.now(),
    };

    setPositions((prev) => {
      const next = { ...prev, [reqSymbol]: pos };
      try {
        window.localStorage.setItem(STORAGE_POS_KEY, JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
      return next;
    });
    setAiOverride(null);
    lastAnalyzedKeyRef.current = '';
    inFlightKeyRef.current = '';

    void fetch('/api/positions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: reqSymbol,
        timeframe,
        side: src.side,
        entryPrice: src.entryPrice,
        stopLoss: src.stopLoss,
        initialStopLoss: src.stopLoss,
        tp1: src.tp1,
        tp2: src.tp2,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { persisted?: boolean; position?: { id: number | string } } | null) => {
        if (body?.persisted && body.position?.id !== undefined) {
          setPositions((prev) => {
            if (prev[reqSymbol]?.id !== pos.id) return prev;
            const updated = {
              ...prev,
              [reqSymbol]: { ...prev[reqSymbol]!, id: String(body.position!.id) },
            };
            try {
              window.localStorage.setItem(STORAGE_POS_KEY, JSON.stringify(updated));
            } catch {
              // Ignore quota errors
            }
            return updated;
          });
        }
      })
      .catch(() => {});
  };

  const handleMoveSlToBreakeven = () => {
    if (isReplay) return;
    const existing = positions[symbol];
    if (!existing || existing.stopLoss === existing.entryPrice) return;
    const updated: ActivePosition = {
      ...existing,
      initialStopLoss: existing.initialStopLoss ?? existing.stopLoss,
      stopLoss: existing.entryPrice,
    };
    persistPositions({ ...positions, [symbol]: updated });
    setAiOverride(null);
    lastAnalyzedKeyRef.current = '';
    inFlightKeyRef.current = '';

    if (/^\d+$/.test(existing.id)) {
      void fetch('/api/positions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: Number(existing.id),
          status: 'OPEN',
          stopLoss: existing.entryPrice,
        }),
      }).catch(() => {});
    }
  };

  const handleCloseTrade = () => {
    if (isReplay) return;
    const existing = positions[symbol];
    const next = { ...positions };
    delete next[symbol];
    persistPositions(next);
    setAiOverride(null);
    lastAnalyzedKeyRef.current = '';
    inFlightKeyRef.current = '';

    if (existing) {
      const currentPrice = tickers[symbol]?.price ?? existing.entryPrice;
      const isBuy = existing.side === 'BUY';
      const status: ClosedTradeRecord['status'] =
        (isBuy ? currentPrice >= existing.tp1 : currentPrice <= existing.tp1)
          ? 'CLOSED_TP'
          : (isBuy ? currentPrice <= existing.stopLoss : currentPrice >= existing.stopLoss)
            ? 'CLOSED_SL'
            : 'CLOSED_MANUAL';

      const calc = computeTradeRMultiple({
        side: existing.side,
        entryPrice: existing.entryPrice,
        stopLoss: existing.initialStopLoss ?? existing.stopLoss,
        exitPrice: currentPrice,
      });

      const closedRecord: ClosedTradeRecord = {
        id: existing.id,
        symbol: existing.symbol,
        timeframe: existing.timeframe,
        side: existing.side,
        entryPrice: existing.entryPrice,
        stopLoss: existing.stopLoss,
        tp1: existing.tp1,
        tp2: existing.tp2,
        exitPrice: currentPrice,
        status,
        openedAt: existing.openedAt,
        closedAt: Date.now(),
        ...calc,
      };
      setClosedTrades((prev) => {
        const updated = [closedRecord, ...prev].slice(0, 100);
        try {
          window.localStorage.setItem(STORAGE_CLOSED_KEY, JSON.stringify(updated));
        } catch {
          // Ignore
        }
        return updated;
      });

      if (/^\d+$/.test(existing.id)) {
        void fetch('/api/positions', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: Number(existing.id),
            status,
            exitPrice: currentPrice > 0 ? currentPrice : undefined,
          }),
        }).catch(() => {});
      }
    }
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.assign('/login');
  };

  const handleSelectChartMode = (m: ChartMode) => {
    setChartMode(m);
    if (m === 'replay') {
      setActiveStep(0);
      setIsPlaying(true);
    } else {
      setIsPlaying(false);
    }
  };

  const ambientClass =
    effectiveAnalysis.verdict === 'ENTER_BUY' || effectiveAnalysis.verdict === 'EXIT_PROFIT'
      ? 'ambient-buy'
      : effectiveAnalysis.verdict === 'ENTER_SELL' || effectiveAnalysis.verdict === 'EXIT_INVALIDATED'
        ? 'ambient-sell'
        : 'ambient-wait';

  return (
    <div className={`min-h-screen ambient-shell ${ambientClass} flex flex-col`}>
      <HeaderBar
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
        symbol={symbol}
        onSelectSymbol={(s) => {
          setSymbol(s);
          if (chartMode === 'replay') setChartMode('lolia');
        }}
        tickers={tickers}
        goldSource={goldSource}
        goldMarketClosed={
          goldSource === 'comex' &&
          (marketData.symbol === 'XAUUSD'
            ? Boolean(marketData.marketClosed)
            : goldMarketClosedRef.current)
        }
        session={effectiveAnalysis.session}
        wsConnected={wsConnected}
        activeStrategyCount={allStrategies.filter((s) => s.enabled).length}
        alertsEnabled={alertsEnabled}
        onToggleAlerts={handleToggleAlerts}
        sniperAlertsOnly={sniperAlertsOnly}
        onToggleSniperAlerts={() => {
          setSniperAlertsOnly((prev) => {
            const next = !prev;
            try {
              window.localStorage.setItem(STORAGE_SNIPER_ALERTS_KEY, next ? '1' : '0');
            } catch {
              // Ignore
            }
            return next;
          });
        }}
        dailyLossLocked={dailyLossLocked}
        zenMode={zenMode}
        onToggleZenMode={handleToggleZenMode}
        onOpenBacktest={() => {
          setBacktestStrategyId(null);
          setBacktestOpen(true);
        }}
        onOpenJournal={() => setJournalOpen(true)}
        onOpenCopilot={() => setCopilotOpen(true)}
        onOpenBrain={() => setBrainOpen(true)}
        onOpenStatus={() => setStatusOpen(true)}
        onLogout={() => void handleLogout()}
      />

      {levelToast && (
        <div className="fixed inset-x-0 top-16 z-50 flex justify-center px-4">
          <div className="flex items-center gap-2.5 rounded-full border border-[#F5B82E] bg-[#0b0b0e]/95 px-4 py-2 text-xs font-bold text-[#F5B82E] shadow-[0_0_24px_rgba(245,184,46,0.3)]">
            <BellRing className="h-3.5 w-3.5 shrink-0" />
            <span>{levelToast}</span>
            <button
              type="button"
              onClick={() => setLevelToast(null)}
              className="text-white/70 hover:text-white cursor-pointer"
            >
              ×
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-3.5 sm:px-5">
        {!isReplay && !zenMode && (
          <OpportunityRadarBar
            lang={lang}
            data={radarData}
            loading={radarLoading}
            activeSymbol={symbol}
            activeTimeframe={timeframe}
            onSelect={(sym, tf) => {
              setSymbol(sym);
              setTimeframe(tf);
            }}
            onRefresh={() => void loadRadar()}
          />
        )}
        {isReplay ? (
          <div className="mx-auto max-w-[580px] space-y-3.5">
            <div id="section-chart">
            <InteractiveChart
              key={`replay:${replaySource}:${displaySymbol}`}
              ref={chartHandleRef}
              lang={lang}
              symbol={displaySymbol}
              timeframe={timeframe}
              datasetId={
                replaySource === 'preset' ? -1 : marketData.datasetId
              }
              loading={replaySource === 'live' && marketData.loading}
              feedLabel={
                replaySource === 'preset'
                  ? 'DB × FVG · PLAYBOOK PRESET'
                  : marketData.feedLabel
              }
              candles={displayCandles}
              analysis={effectiveAnalysis}
              activePosition={null}
              chartMode="replay"
              chartStyle={chartStyle}
              onSelectChartStyle={setChartStyle}
              chartTheme={chartTheme}
              onChangeChartTheme={handleChangeChartTheme}
              wsConnected={false}
              onSelectTimeframe={setTimeframe}
              onSelectChartMode={handleSelectChartMode}
              isPlaying={isPlaying}
              onTogglePlay={() => setIsPlaying((v) => !v)}
              onStepPrev={() => setActiveStep((s) => Math.max(0, s - 1))}
              onStepNext={() => setActiveStep((s) => Math.min(7, s + 1))}
              onResetReplay={() => {
                setIsPlaying(false);
                setActiveStep(0);
              }}
              replaySource={replaySource}
              onSwitchReplaySource={(src) => {
                setReplaySource(src);
                updateUiTabsClient({ replaySource: src });
                setActiveStep(0);
                setIsPlaying(true);
              }}
              speed={speed}
              onToggleSpeed={() =>
                setSpeed((s) => {
                  const next = s === 1 ? 2 : 1;
                  updateUiTabsClient({ replaySpeed: next });
                  return next;
                })
              }
            />
            </div>
            <div id="section-decision">
            <DecisionRail
              lang={lang}
              symbol={displaySymbol}
              analysis={effectiveAnalysis}
              aiSource={aiSource}
              aiProvider={aiProvider}
              aiLatencyMs={aiLatencyMs}
              aiModelNote={aiModelNote}
              aiSelection={aiSelection}
              onChangeAiSelection={handleChangeAiSelection}
              aiLoading={aiLoading}
              onRefreshAi={() => void runAiRefresh(true)}
              activeStep={activeStep}
              onSelectStep={(s) => {
                setActiveStep(s);
                setIsPlaying(false);
              }}
              activePosition={null}
              onTrackTrade={handleTrackTrade}
              onCloseTrade={handleCloseTrade}
              strategies={allStrategies}
              onOpenBrain={() => setBrainOpen(true)}
            />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
            <div id="section-chart" className="min-w-0 space-y-3 lg:col-span-8">
              {chartMode === 'tv' ? (
                <TradingViewEmbed
                  key={displaySymbol}
                  lang={lang}
                  symbol={displaySymbol}
                  timeframe={timeframe}
                  onSelectTimeframe={setTimeframe}
                  onSelectChartMode={handleSelectChartMode}
                />
              ) : (
                <InteractiveChart
                  key={`lolia:${displaySymbol}`}
                  ref={chartHandleRef}
                  lang={lang}
                  symbol={displaySymbol}
                  timeframe={timeframe}
                  datasetId={marketData.datasetId}
                  loading={marketData.loading}
                  feedLabel={marketData.feedLabel}
                  candles={displayCandles}
                  analysis={effectiveAnalysis}
                  activePosition={isMarketSynced ? activePosition : null}
                  chartMode="lolia"
                  chartStyle={chartStyle}
                  onSelectChartStyle={setChartStyle}
                  chartTheme={chartTheme}
                  onChangeChartTheme={handleChangeChartTheme}
                  wsConnected={wsConnected}
                  marketClosed={displaySymbol === 'XAUUSD' ? Boolean(marketData.marketClosed) : false}
                  goldSource={goldSource}
                  onChangeGoldSource={handleChangeGoldSource}
                  zenMode={zenMode}
                  onSelectTimeframe={setTimeframe}
                  onSelectChartMode={handleSelectChartMode}
                  onCustomLinesChange={(sym, prices) => {
                    customLinesBySymbolRef.current[sym] = prices;
                  }}
                />
              )}
              {!zenMode && (
                <MarketIntelStrip
                  lang={lang}
                  analysis={effectiveAnalysis}
                  macroIntel={
                    macroIntel && macroIntel.symbol === displaySymbol
                      ? macroIntel
                      : null
                  }
                />
              )}
            </div>

            <div id="section-decision" className="min-w-0 lg:col-span-4">
              <DecisionRail
                lang={lang}
                symbol={displaySymbol}
                timeframe={timeframe}
                macroIntel={activeMacroIntel}
                customStrategies={customStrategies.filter((s) => s.enabled)}
                analysis={effectiveAnalysis}
                aiSource={aiSource}
                aiProvider={aiProvider}
                aiLatencyMs={aiLatencyMs}
                aiModelNote={aiModelNote}
                aiSelection={aiSelection}
                onChangeAiSelection={handleChangeAiSelection}
                aiLoading={aiLoading}
                onRefreshAi={() => void runAiRefresh(true)}
                activeStep={activeStep}
                onSelectStep={setActiveStep}
                activePosition={activePosition}
                onTrackTrade={handleTrackTrade}
                onCloseTrade={handleCloseTrade}
                onMoveSlToBreakeven={handleMoveSlToBreakeven}
                strategies={allStrategies}
                onOpenBrain={() => setBrainOpen(true)}
                onOpenCopilot={() => setCopilotOpen(true)}
                isPlanLocked={isPlanLocked}
                onResetPlan={() => {
                  setLockedPlan(null);
                  setPlanResetTick((n) => n + 1);
                }}
              />
            </div>
          </div>
        )}
      </main>

      <footer className="mx-auto w-full max-w-[1440px] border-t border-[#16161a] px-4 pb-20 pt-3.5 sm:px-5 lg:pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono font-semibold tracking-wider text-[#71717a]">
              {BRAND.name} · WIN WIN SITUATION
            </span>
            <span className="hidden md:inline font-mono text-[10px] text-[#71717a]">
              {lang === 'ar'
                ? 'G ذهب · B بيتكوين · 1-5 فريم · Z تركيز · T المختبر · C اسأل AI · J السجل · K عقل الذكاء · M تنبيهات · R تحديث AI'
                : 'G Gold · B BTC · 1-5 TF · Z Zen · T Studio · C Ask AI · J Journal · K Brain · M Alerts · R AI'}
            </span>
          </div>
          <span className="text-[#a1a1aa]">
            {lang === 'ar' ? BRAND.disclaimerAr : BRAND.disclaimerEn}
          </span>
        </div>
      </footer>

      {/* Mobile & Tablet Sticky Bottom Navigation Bar (5 Equal Touch Targets) */}
      <nav
        aria-label={lang === 'ar' ? 'التنقل السريع' : 'Quick Navigation'}
        className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[#08090c]/95 backdrop-blur-xl lg:hidden"
      >
        <div className="grid grid-cols-5 gap-1 px-1.5 pt-1.5">
          <button
            type="button"
            onClick={() => {
              document.getElementById('section-chart')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-semibold text-zinc-300 transition hover:text-white cursor-pointer"
          >
            <CandlestickChart className="h-4 w-4 text-zinc-300" />
            <span>{lang === 'ar' ? 'الشارت' : 'Chart'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              document.getElementById('section-decision')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-semibold text-zinc-300 transition hover:text-white cursor-pointer"
          >
            <Compass className="h-4 w-4 text-zinc-300" />
            <span>{lang === 'ar' ? 'القرار' : 'Decision'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setBacktestStrategyId(null);
              setBacktestOpen(true);
            }}
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-semibold text-zinc-300 transition hover:text-white cursor-pointer"
          >
            <FlaskConical className="h-4 w-4 text-zinc-300" />
            <span>{lang === 'ar' ? 'المختبر' : 'Studio'}</span>
          </button>
          <button
            type="button"
            onClick={() => setCopilotOpen(true)}
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-semibold text-zinc-300 transition hover:text-white cursor-pointer"
          >
            <MessageSquareText className="h-4 w-4 text-zinc-300" />
            <span>{lang === 'ar' ? 'اسأل AI' : 'Ask AI'}</span>
          </button>
          <button
            type="button"
            onClick={() => setBrainOpen(true)}
            className="relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-bold text-[#F5B82E] cursor-pointer"
          >
            <Brain className="h-4 w-4" />
            <span>{lang === 'ar' ? 'العقل' : 'Brain'}</span>
            <span className="absolute end-2 top-1 rounded-full bg-[#F5B82E] px-1 font-mono text-[8px] font-extrabold leading-tight text-[#060608]">
              {allStrategies.filter((s) => s.enabled).length}
            </span>
          </button>
        </div>
      </nav>

      <OnlineStatusDrawer
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        lang={lang}
      />
      <AiCopilotDrawer
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        lang={lang}
        symbol={displaySymbol}
        timeframe={timeframe}
        analysis={effectiveAnalysis}
        macroIntel={
          macroIntel && macroIntel.symbol === displaySymbol ? macroIntel : null
        }
        activePosition={activePosition}
        strategies={allStrategies}
        disabledBuiltinIds={disabledBuiltins}
        aiSelection={aiSelection}
      />
      <JournalBacktestDrawer
        open={journalOpen}
        onClose={() => setJournalOpen(false)}
        lang={lang}
        symbol={displaySymbol}
        timeframe={timeframe}
        candles={displayCandles}
        closedTrades={closedTrades}
        stats={journalStats}
        killSwitchBypassed={killSwitchBypassed}
        onToggleBypassKillSwitch={() =>
          setKillSwitchBypassed((v) => {
            const next = !v;
            updateUiTabsClient({ killSwitchBypassed: next });
            return next;
          })
        }
        onOpenStudio={() => {
          setBacktestStrategyId(null);
          setBacktestOpen(true);
        }}
        strategies={allStrategies}
        onAddSuggestedRule={handleAddStrategy}
      />
      <BacktestStudioDrawer
        open={backtestOpen}
        onClose={() => setBacktestOpen(false)}
        lang={lang}
        symbol={displaySymbol}
        timeframe={timeframe}
        strategies={allStrategies}
        initialStrategyId={backtestStrategyId}
      />
      <StrategyBrainDrawer
        open={brainOpen}
        onClose={() => setBrainOpen(false)}
        lang={lang}
        dbReady={dbKnowledgeReady}
        strategies={allStrategies}
        aiSelection={aiSelection}
        onToggleStrategy={handleToggleStrategy}
        onAddStrategy={handleAddStrategy}
        onDeleteStrategy={handleDeleteStrategy}
        onTestStrategy={(id) => {
          setBrainOpen(false);
          setBacktestStrategyId(id);
          setBacktestOpen(true);
        }}
      />
    </div>
  );
}
