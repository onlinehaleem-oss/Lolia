'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BRAND, type Lang } from '@/config/brand';
import type { AiProviderId } from '@/lib/ai/providers';
import { BUILTIN_STRATEGIES } from '@/lib/knowledge/builtinStrategies';
import type { StrategyModule } from '@/lib/knowledge/types';
import { REPLAY_PRESET_CANDLES, REPLAY_STEP_REVEAL } from '@/lib/market/replayPreset';
import type { Candle, MarketFeedResponse, SymbolId, Timeframe } from '@/lib/market/types';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';
import type { ActivePosition, SmcAnalysisResult } from '@/lib/smc/types';
import type { HtfBiasSnapshot } from '@/lib/strategy/types';
import { DecisionRail } from './DecisionRail';
import { HeaderBar, type AssetTicker } from './HeaderBar';
import {
  InteractiveChart,
  type ChartMode,
  type InteractiveChartHandle,
} from './InteractiveChart';
import { MarketIntelStrip } from './MarketIntelStrip';
import { OnlineStatusDrawer } from './OnlineStatusDrawer';
import { StrategyBrainDrawer } from './StrategyBrainDrawer';
import { TradingViewEmbed } from './TradingViewEmbed';

const STORAGE_POS_KEY = 'trading-os:active-positions:v1';
const STORAGE_CUSTOM_STRAT_KEY = 'lolia:custom-strategies:v1';
const STORAGE_DISABLED_BUILTIN_KEY = 'lolia:disabled-builtins:v1';
const STORAGE_AI_SELECTION_KEY = 'lolia:ai-selection:v1';

function loadSavedPositions(): Partial<Record<SymbolId, ActivePosition>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_POS_KEY);
    return raw ? (JSON.parse(raw) as Partial<Record<SymbolId, ActivePosition>>) : {};
  } catch {
    return {};
  }
}

export function PortalApp() {
  const [lang, setLang] = useState<Lang>('ar');
  const [symbol, setSymbol] = useState<SymbolId>('XAUUSD');
  const [timeframe, setTimeframe] = useState<Timeframe>('5m');
  const [chartMode, setChartMode] = useState<ChartMode>('lolia');
  const [activeStep, setActiveStep] = useState<number>(6);
  const [statusOpen, setStatusOpen] = useState(false);
  const [brainOpen, setBrainOpen] = useState(false);

  // Market data state
  const [candles, setCandles] = useState<Candle[]>(REPLAY_PRESET_CANDLES);
  const [htfBias, setHtfBias] = useState<HtfBiasSnapshot | null>(null);
  const [feedLabel, setFeedLabel] = useState('XAUUSD · PAXG LIVE 24/7');
  const [wsUrl, setWsUrl] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [tickers, setTickers] = useState<Record<SymbolId, AssetTicker | null>>({
    XAUUSD: null,
    BTCUSDT: null,
  });

  // High-frequency 60 FPS live chart pipeline refs (avoids React re-render storm!)
  const chartHandleRef = useRef<InteractiveChartHandle>(null);
  const liveCandleRef = useRef<Candle | null>(null);
  const lastReactSyncRef = useRef<number>(0);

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
  }>({ provider: 'groq', model: 'openai/gpt-oss-120b' });
  const [aiOverride, setAiOverride] = useState<SmcAnalysisResult | null>(null);
  const [aiSource, setAiSource] = useState<string>('deterministic-smc');
  const [aiProvider, setAiProvider] = useState<AiProviderId>('deterministic');
  const [aiLatencyMs, setAiLatencyMs] = useState<number>(0);
  const [aiModelNote, setAiModelNote] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const lastAnalyzedCandleRef = useRef<number>(0);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_AI_SELECTION_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as {
          provider?: AiProviderId;
          model?: string;
        };
        if (parsed.provider && parsed.model) {
          setAiSelection({ provider: parsed.provider, model: parsed.model });
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleChangeAiSelection = (next: {
    provider: AiProviderId;
    model: string;
  }) => {
    setAiSelection(next);
    setAiOverride(null);
    setAiModelNote(null);
    lastAnalyzedCandleRef.current = 0;
    try {
      window.localStorage.setItem(STORAGE_AI_SELECTION_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  };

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

  // Load saved positions + hydrate Supabase open positions
  useEffect(() => {
    const local = loadSavedPositions();
    setPositions(local);

    void fetch('/api/positions')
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
              tp1: number | string;
              tp2: number | string;
              opened_at: string;
            }>;
          } | null,
        ) => {
          if (!body?.persisted || !body.positions?.length) return;
          const merged: Partial<Record<SymbolId, ActivePosition>> = { ...local };
          for (const row of body.positions) {
            if (!merged[row.symbol]) {
              merged[row.symbol] = {
                id: String(row.id),
                symbol: row.symbol,
                timeframe: row.timeframe,
                side: row.side,
                entryPrice: Number(row.entry_price),
                stopLoss: Number(row.stop_loss),
                tp1: Number(row.tp1),
                tp2: Number(row.tp2),
                openedAt: new Date(row.opened_at).getTime(),
              };
            }
          }
          persistPositions(merged);
        },
      )
      .catch(() => {});
  }, [persistPositions]);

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
      return;
    }

    const next = customStrategies.map((c) => (c.id === id ? { ...c, enabled } : c));
    persistCustomStrategies(next);
    void fetch('/api/knowledge', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, enabled }),
    }).catch(() => {});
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
    persistCustomStrategies([localItem, ...customStrategies]);

    void fetch('/api/knowledge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { dbReady?: boolean; item?: StrategyModule } | null) => {
        if (body?.dbReady && body.item) {
          setDbKnowledgeReady(true);
          persistCustomStrategies([
            body.item,
            ...customStrategies.filter((c) => c.id !== localItem.id),
          ]);
        }
      })
      .catch(() => {});

    lastAnalyzedCandleRef.current = 0;
  };

  const handleDeleteStrategy = (id: string) => {
    persistCustomStrategies(customStrategies.filter((c) => c.id !== id));
    void fetch(`/api/knowledge?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }).catch(() => {});
  };

  // Fetch initial 180 candles + H1 HTF bias + secondary ticker
  useEffect(() => {
    let cancelled = false;
    setFeedLabel(
      symbol === 'XAUUSD' ? 'XAUUSD · SYNCING...' : 'BTC/USDT · SYNCING...',
    );

    const load = async () => {
      try {
        const [activeRes, otherRes] = await Promise.all([
          fetch(
            `/api/market/candles?symbol=${symbol}&timeframe=${timeframe}&limit=180&includeHtf=1`,
          ),
          fetch(
            `/api/market/candles?symbol=${
              symbol === 'XAUUSD' ? 'BTCUSDT' : 'XAUUSD'
            }&timeframe=${timeframe}&limit=30`,
          ),
        ]);

        if (activeRes.ok && !cancelled) {
          const data = (await activeRes.json()) as MarketFeedResponse;
          setCandles(data.candles);
          liveCandleRef.current = data.candles[data.candles.length - 1] ?? null;
          setHtfBias(data.htfBias ?? null);
          setFeedLabel(data.feedLabel);
          setWsUrl(data.wsUrl);
          setAiOverride(null);
          lastAnalyzedCandleRef.current = 0;
          setTickers((prev) => ({
            ...prev,
            [symbol]: {
              price: data.lastPrice,
              changePercent: data.changePercent,
              feedLabel: data.feedLabel,
            },
          }));
        }

        if (otherRes.ok && !cancelled) {
          const other = (await otherRes.json()) as MarketFeedResponse;
          setTickers((prev) => ({
            ...prev,
            [other.symbol]: {
              price: other.lastPrice,
              changePercent: other.changePercent,
              feedLabel: other.feedLabel,
            },
          }));
        }
      } catch {
        // Keep previous candles on transient failure
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [symbol, timeframe]);

  // Combined @aggTrade + @kline WebSocket stream with 60 FPS direct push & auto-reconnect
  useEffect(() => {
    if (!wsUrl || chartMode === 'replay') {
      setWsConnected(false);
      return;
    }

    let closedByEffect = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;

    const commitCandleToReact = (incoming: Candle) => {
      setCandles((prev) => {
        if (prev.length === 0) return [incoming];
        const last = prev[prev.length - 1];
        if (incoming.time === last.time) {
          const copy = [...prev];
          copy[copy.length - 1] = incoming;
          return copy;
        }
        if (incoming.time > last.time) {
          return [...prev.slice(-219), incoming];
        }
        return prev;
      });
      setTickers((prev) => {
        const existing = prev[symbol];
        return {
          ...prev,
          [symbol]: {
            price: incoming.close,
            changePercent: existing?.changePercent ?? 0,
            feedLabel: existing?.feedLabel ?? feedLabel,
          },
        };
      });
    };

    const connect = () => {
      if (closedByEffect) return;
      try {
        ws = new WebSocket(wsUrl);
        ws.onopen = () => setWsConnected(true);
        ws.onerror = () => setWsConnected(false);
        ws.onclose = () => {
          setWsConnected(false);
          if (!closedByEffect) {
            retryTimer = window.setTimeout(connect, 3000);
          }
        };
        ws.onmessage = (evt) => {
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

            // 1. High-frequency @aggTrade -> direct 60 FPS push to chart (zero React jank!)
            if (payload.p && !payload.k) {
              const price = Number(payload.p);
              const qty = Number(payload.q ?? 0);
              const cur = liveCandleRef.current;
              if (cur && Number.isFinite(price)) {
                const updated: Candle = {
                  time: cur.time,
                  open: cur.open,
                  high: Math.max(cur.high, price),
                  low: Math.min(cur.low, price),
                  close: price,
                  volume: cur.volume + (Number.isFinite(qty) ? qty : 0),
                };
                liveCandleRef.current = updated;
                chartHandleRef.current?.pushLiveTick(updated);

                if (now - lastReactSyncRef.current >= 1000) {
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
              const prevTime = liveCandleRef.current?.time ?? 0;
              liveCandleRef.current = incoming;
              chartHandleRef.current?.pushLiveTick(incoming);

              const isNewBar = incoming.time > prevTime;
              if (k.x || isNewBar || now - lastReactSyncRef.current >= 1000) {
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
  }, [wsUrl, chartMode, symbol, feedLabel]);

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
  const displaySymbol: SymbolId =
    isReplay && replaySource === 'preset' ? 'XAUUSD' : symbol;

  const displayCandles = useMemo(() => {
    if (isReplay) {
      const base = replaySource === 'preset' ? REPLAY_PRESET_CANDLES : candles;
      if (replaySource === 'preset') {
        const reveal = REPLAY_STEP_REVEAL[activeStep] ?? base.length;
        return base.slice(0, Math.min(reveal, base.length));
      }
      const ratio = Math.max(0.28, (activeStep + 1) / 8);
      return base.slice(0, Math.max(12, Math.floor(base.length * ratio)));
    }
    return candles;
  }, [isReplay, replaySource, candles, activeStep]);

  const deterministicAnalysis = useMemo(
    () =>
      analyzeMarketSmc(displayCandles, !isReplay ? activePosition : null, {
        symbol: displaySymbol,
        htfBias: !isReplay ? htfBias : null,
      }),
    [displayCandles, activePosition, isReplay, displaySymbol, htfBias],
  );

  const effectiveAnalysis =
    !isReplay && aiOverride && aiOverride.verdict === deterministicAnalysis.verdict
      ? {
          ...deterministicAnalysis,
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
        }
      : deterministicAnalysis;

  const runAiRefresh = useCallback(
    async (forceRefresh = false) => {
      if (candles.length < 10) return;
      setAiLoading(true);
      try {
        const res = await fetch('/api/ai/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol,
            timeframe,
            candles: candles.slice(-120),
            activePosition,
            htfBias,
            customStrategies: customStrategies.filter((s) => s.enabled),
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
        setAiSource(data.source);
        setAiProvider(data.provider ?? 'deterministic');
        setAiLatencyMs(data.latencyMs ?? 0);
        setAiModelNote(data.modelNote ?? null);
        setAiOverride(data.analysis);
        lastAnalyzedCandleRef.current = candles[candles.length - 1]?.time ?? 0;
      } catch {
        // Stay gracefully on deterministic analysis
      } finally {
        setAiLoading(false);
      }
    },
    [symbol, timeframe, candles, activePosition, htfBias, customStrategies, aiSelection],
  );

  useEffect(() => {
    if (isReplay || candles.length < 10) return;
    const latestTime = candles[candles.length - 1]?.time ?? 0;
    if (latestTime && latestTime !== lastAnalyzedCandleRef.current) {
      void runAiRefresh(false);
    }
  }, [isReplay, candles, runAiRefresh]);

  const handleTrackTrade = (custom?: {
    side: 'BUY' | 'SELL';
    entryPrice: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
  }) => {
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
      id: `${symbol}-${Date.now()}`,
      symbol,
      timeframe,
      side: src.side,
      entryPrice: src.entryPrice,
      stopLoss: src.stopLoss,
      tp1: src.tp1,
      tp2: src.tp2,
      openedAt: Date.now(),
    };

    const next = { ...positions, [symbol]: pos };
    persistPositions(next);
    setAiOverride(null);

    void fetch('/api/positions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol,
        timeframe,
        side: src.side,
        entryPrice: src.entryPrice,
        stopLoss: src.stopLoss,
        tp1: src.tp1,
        tp2: src.tp2,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { persisted?: boolean; position?: { id: number | string } } | null) => {
        if (body?.persisted && body.position?.id !== undefined) {
          persistPositions({
            ...next,
            [symbol]: { ...pos, id: String(body.position.id) },
          });
        }
      })
      .catch(() => {});
  };

  const handleCloseTrade = () => {
    const existing = positions[symbol];
    const next = { ...positions };
    delete next[symbol];
    persistPositions(next);
    setAiOverride(null);

    if (existing && /^\d+$/.test(existing.id)) {
      const currentPrice = tickers[symbol]?.price;
      void fetch('/api/positions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: Number(existing.id),
          status: 'CLOSED_MANUAL',
          exitPrice: currentPrice && currentPrice > 0 ? currentPrice : undefined,
        }),
      }).catch(() => {});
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

  return (
    <div className="min-h-screen bg-[#060606] flex flex-col">
      <HeaderBar
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
        symbol={symbol}
        onSelectSymbol={(s) => {
          setSymbol(s);
          if (chartMode === 'replay') setChartMode('lolia');
        }}
        tickers={tickers}
        session={effectiveAnalysis.session}
        wsConnected={wsConnected}
        activeStrategyCount={allStrategies.filter((s) => s.enabled).length}
        onOpenBrain={() => setBrainOpen(true)}
        onOpenStatus={() => setStatusOpen(true)}
        onLogout={() => void handleLogout()}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-3 py-4 sm:px-5">
        {isReplay ? (
          <div className="mx-auto max-w-[580px] space-y-3.5">
            <InteractiveChart
              ref={chartHandleRef}
              lang={lang}
              symbol={displaySymbol}
              timeframe={timeframe}
              feedLabel={
                replaySource === 'preset' ? 'DB × FVG · PLAYBOOK PRESET' : feedLabel
              }
              candles={displayCandles}
              analysis={effectiveAnalysis}
              activePosition={null}
              chartMode="replay"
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
                setActiveStep(0);
                setIsPlaying(true);
              }}
              speed={speed}
              onToggleSpeed={() => setSpeed((s) => (s === 1 ? 2 : 1))}
            />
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
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
            <div className="space-y-3 lg:col-span-8">
              {chartMode === 'tv' ? (
                <TradingViewEmbed
                  lang={lang}
                  symbol={displaySymbol}
                  timeframe={timeframe}
                  onSelectTimeframe={setTimeframe}
                  onSelectChartMode={handleSelectChartMode}
                />
              ) : (
                <InteractiveChart
                  ref={chartHandleRef}
                  lang={lang}
                  symbol={displaySymbol}
                  timeframe={timeframe}
                  feedLabel={feedLabel}
                  candles={displayCandles}
                  analysis={effectiveAnalysis}
                  activePosition={activePosition}
                  chartMode="lolia"
                  wsConnected={wsConnected}
                  onSelectTimeframe={setTimeframe}
                  onSelectChartMode={handleSelectChartMode}
                />
              )}
              <MarketIntelStrip lang={lang} analysis={effectiveAnalysis} />
            </div>

            <div className="lg:col-span-4">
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
                onSelectStep={setActiveStep}
                activePosition={activePosition}
                onTrackTrade={handleTrackTrade}
                onCloseTrade={handleCloseTrade}
                strategies={allStrategies}
                onOpenBrain={() => setBrainOpen(true)}
              />
            </div>
          </div>
        )}
      </main>

      <footer className="mx-auto w-full max-w-[1440px] border-t border-[#16161a] px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-mono font-semibold tracking-wider text-[#71717a]">
            {BRAND.name} · WIN WIN SITUATION
          </span>
          <span className="text-[#a1a1aa]">
            {lang === 'ar' ? BRAND.disclaimerAr : BRAND.disclaimerEn}
          </span>
        </div>
      </footer>

      <OnlineStatusDrawer
        open={statusOpen}
        onClose={() => setStatusOpen(false)}
        lang={lang}
      />
      <StrategyBrainDrawer
        open={brainOpen}
        onClose={() => setBrainOpen(false)}
        lang={lang}
        dbReady={dbKnowledgeReady}
        strategies={allStrategies}
        onToggleStrategy={handleToggleStrategy}
        onAddStrategy={handleAddStrategy}
        onDeleteStrategy={handleDeleteStrategy}
      />
    </div>
  );
}
