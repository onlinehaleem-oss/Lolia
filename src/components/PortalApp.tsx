'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BRAND, type Lang } from '@/config/brand';
import { REPLAY_PRESET_CANDLES, REPLAY_STEP_REVEAL } from '@/lib/market/replayPreset';
import type { Candle, MarketFeedResponse, SymbolId, Timeframe } from '@/lib/market/types';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';
import type { ActivePosition, SmcAnalysisResult } from '@/lib/smc/types';
import { DecisionCard } from './DecisionCard';
import { HeaderBar, type AssetTicker } from './HeaderBar';
import { OnlineStatusDrawer } from './OnlineStatusDrawer';
import { SmcChart } from './SmcChart';

const STORAGE_POS_KEY = 'trading-os:active-positions:v1';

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
  const [mode, setMode] = useState<'live' | 'replay'>('live');
  const [activeStep, setActiveStep] = useState<number>(6);
  const [statusOpen, setStatusOpen] = useState(false);

  // Market data state
  const [candles, setCandles] = useState<Candle[]>(REPLAY_PRESET_CANDLES);
  const [feedLabel, setFeedLabel] = useState('XAUUSD · PAXG LIVE 24/7');
  const [wsUrl, setWsUrl] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [tickers, setTickers] = useState<Record<SymbolId, AssetTicker | null>>({
    XAUUSD: null,
    BTCUSDT: null,
  });

  // Replay state
  const [replaySource, setReplaySource] = useState<'preset' | 'live'>('preset');
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2>(1);

  // Active tracked positions per symbol
  const [positions, setPositions] = useState<Partial<Record<SymbolId, ActivePosition>>>({});
  const activePosition = positions[symbol] ?? null;

  // AI enrichment state
  const [aiOverride, setAiOverride] = useState<SmcAnalysisResult | null>(null);
  const [aiSource, setAiSource] = useState<'gemini-helium' | 'deterministic-smc'>(
    'deterministic-smc',
  );
  const [aiLoading, setAiLoading] = useState(false);
  const lastAnalyzedCandleRef = useRef<number>(0);

  // Sync <html lang dir> and document title with language toggle
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title =
      lang === 'ar'
        ? 'LOLIA — رادار الذهب والبيتكوين بالذكاء الاصطناعي'
        : 'LOLIA — Live AI Gold & Bitcoin SMC Radar';
  }, [lang]);

  // Persist positions locally whenever changed
  const persistPositions = useCallback(
    (next: Partial<Record<SymbolId, ActivePosition>>) => {
      setPositions(next);
      try {
        window.localStorage.setItem(STORAGE_POS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
    },
    [],
  );

  // Load saved positions locally first, then hydrate open rows from Supabase if present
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

  // Fetch initial candles for active symbol + secondary ticker price
  useEffect(() => {
    let cancelled = false;
    setFeedLabel(
      symbol === 'XAUUSD' ? 'XAUUSD · SYNCING...' : 'BTC/USDT · SYNCING...',
    );

    const load = async () => {
      try {
        const [activeRes, otherRes] = await Promise.all([
          fetch(`/api/market/candles?symbol=${symbol}&timeframe=${timeframe}&limit=90`),
          fetch(
            `/api/market/candles?symbol=${
              symbol === 'XAUUSD' ? 'BTCUSDT' : 'XAUUSD'
            }&timeframe=${timeframe}&limit=30`,
          ),
        ]);

        if (activeRes.ok && !cancelled) {
          const data = (await activeRes.json()) as MarketFeedResponse;
          setCandles(data.candles);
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
        // Keep previous candles on transient network failure
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [symbol, timeframe]);

  // Live Binance Vision WebSocket subscription for real-time candle updates
  useEffect(() => {
    if (!wsUrl || mode !== 'live') {
      setWsConnected(false);
      return;
    }

    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => setWsConnected(false);
      ws.onerror = () => setWsConnected(false);
      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data as string) as {
            k?: { t: number; o: string; h: string; l: string; c: string; v: string };
          };
          if (!payload.k) return;
          const k = payload.k;
          const incoming: Candle = {
            time: Math.floor(k.t / 1000),
            open: Number(k.o),
            high: Number(k.h),
            low: Number(k.l),
            close: Number(k.c),
            volume: Number(k.v),
          };

          setCandles((prev) => {
            if (prev.length === 0) return [incoming];
            const last = prev[prev.length - 1];
            if (incoming.time === last.time) {
              const copy = [...prev];
              copy[copy.length - 1] = incoming;
              return copy;
            }
            if (incoming.time > last.time) {
              return [...prev.slice(-119), incoming];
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
        } catch {
          // Ignore malformed WS frame
        }
      };
    } catch {
      setWsConnected(false);
    }

    return () => {
      if (ws) ws.close();
      setWsConnected(false);
    };
  }, [wsUrl, mode, symbol, feedLabel]);

  // Replay timer
  useEffect(() => {
    if (mode !== 'replay' || !isPlaying) return;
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
  }, [mode, isPlaying, speed]);

  // Choose active candles for chart & SMC math
  const displayCandles = useMemo(() => {
    if (mode === 'replay') {
      const base = replaySource === 'preset' ? REPLAY_PRESET_CANDLES : candles;
      if (replaySource === 'preset') {
        const reveal = REPLAY_STEP_REVEAL[activeStep] ?? base.length;
        return base.slice(0, Math.min(reveal, base.length));
      }
      const ratio = Math.max(0.28, (activeStep + 1) / 8);
      return base.slice(0, Math.max(12, Math.floor(base.length * ratio)));
    }
    return candles;
  }, [mode, replaySource, candles, activeStep]);

  // Deterministic SMC analysis (runs instantaneously on every live tick)
  const deterministicAnalysis = useMemo(
    () => analyzeMarketSmc(displayCandles, mode === 'live' ? activePosition : null),
    [displayCandles, activePosition, mode],
  );

  // Merge AI commentary only when candle/verdict stays valid (live mode)
  const effectiveAnalysis =
    mode === 'live' && aiOverride && aiOverride.verdict === deterministicAnalysis.verdict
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
            candles: candles.slice(-80),
            activePosition,
            forceRefresh,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          source: 'gemini-helium' | 'deterministic-smc';
          analysis: SmcAnalysisResult;
        };
        setAiSource(data.source);
        setAiOverride(data.analysis);
        lastAnalyzedCandleRef.current = candles[candles.length - 1]?.time ?? 0;
      } catch {
        // Stay gracefully on deterministic analysis
      } finally {
        setAiLoading(false);
      }
    },
    [symbol, timeframe, candles, activePosition],
  );

  // Trigger AI enrichment on load and on each new closed candle
  useEffect(() => {
    if (mode !== 'live' || candles.length < 10) return;
    const latestTime = candles[candles.length - 1]?.time ?? 0;
    if (latestTime && latestTime !== lastAnalyzedCandleRef.current) {
      void runAiRefresh(false);
    }
  }, [mode, candles, runAiRefresh]);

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

    // Optional Supabase persistence (no-op gracefully when unconfigured)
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

  const displaySymbol: SymbolId =
    mode === 'replay' && replaySource === 'preset' ? 'XAUUSD' : symbol;

  const eyebrow =
    mode === 'replay' && activeStep >= 1 && activeStep <= 6
      ? lang === 'ar'
        ? effectiveAnalysis.steps[activeStep - 1]?.eyebrowAr ?? ''
        : effectiveAnalysis.steps[activeStep - 1]?.eyebrowEn ?? ''
      : mode === 'replay' && activeStep === 7
        ? 'RECAP · THE MODEL'
        : `${BRAND.name} · ${displaySymbol} ${timeframe.toUpperCase()} · ${BRAND.modelTag}`;

  const headline =
    mode === 'replay' && activeStep >= 1 && activeStep <= 6
      ? lang === 'ar'
        ? effectiveAnalysis.steps[activeStep - 1]?.titleAr ?? ''
        : effectiveAnalysis.steps[activeStep - 1]?.titleEn ?? ''
      : mode === 'replay' && activeStep === 7
        ? lang === 'ar'
          ? 'تلات إشارات قبل ما تدخل'
          : 'Three signals before you enter'
        : lang === 'ar'
          ? effectiveAnalysis.headlineAr
          : effectiveAnalysis.headlineEn;

  const headlineHighlight =
    mode === 'replay' && activeStep === 7
      ? lang === 'ar'
        ? 'قبل ما تدخل'
        : 'before you enter'
      : mode === 'live'
        ? lang === 'ar'
          ? effectiveAnalysis.headlineHighlightAr
          : effectiveAnalysis.headlineHighlightEn
        : '';

  return (
    <div className="min-h-screen bg-[#060606] flex flex-col">
      <HeaderBar
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
        symbol={symbol}
        onSelectSymbol={(s) => {
          setSymbol(s);
          setMode('live');
        }}
        timeframe={timeframe}
        onSelectTimeframe={setTimeframe}
        mode={mode}
        onSelectMode={(m) => {
          setMode(m);
          if (m === 'replay') {
            setActiveStep(0);
            setIsPlaying(true);
          } else {
            setIsPlaying(false);
            setActiveStep(6);
          }
        }}
        activeStep={activeStep}
        eyebrow={eyebrow}
        headline={headline}
        headlineHighlight={headlineHighlight}
        tickers={tickers}
        wsConnected={wsConnected}
        onOpenStatus={() => setStatusOpen(true)}
        onLogout={() => void handleLogout()}
      />

      <main
        className={`mx-auto w-full flex-1 px-3 sm:px-5 pb-6 transition-all ${
          mode === 'replay' ? 'max-w-[600px]' : 'max-w-6xl'
        }`}
      >
        <div className="space-y-3.5">
          <SmcChart
            lang={lang}
            symbol={displaySymbol}
            timeframe={timeframe}
            feedLabel={
              mode === 'replay' && replaySource === 'preset'
                ? 'DB × FVG · PLAYBOOK PRESET'
                : feedLabel
            }
            candles={displayCandles}
            analysis={effectiveAnalysis}
            activePosition={mode === 'live' ? activePosition : null}
            mode={mode}
            wsConnected={wsConnected}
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
            compact916={mode === 'replay'}
          />

          <DecisionCard
            lang={lang}
            symbol={displaySymbol}
            analysis={effectiveAnalysis}
            aiSource={aiSource}
            aiLoading={aiLoading}
            onRefreshAi={() => void runAiRefresh(true)}
            activeStep={activeStep}
            onSelectStep={(s) => {
              setActiveStep(s);
              setIsPlaying(false);
            }}
            activePosition={mode === 'live' ? activePosition : null}
            onTrackTrade={handleTrackTrade}
            onCloseTrade={handleCloseTrade}
          />
        </div>
      </main>

      {/* Footer matching video bottom bar */}
      <footer className="mx-auto w-full max-w-6xl border-t border-[#16161a] px-4 py-4">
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
    </div>
  );
}
