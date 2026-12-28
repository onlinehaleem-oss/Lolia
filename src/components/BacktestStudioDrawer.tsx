'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Lock,
  Play,
  ShieldAlert,
  TrendingUp,
  Unlock,
  X,
} from 'lucide-react';
import type { Lang } from '@/config/brand';
import {
  DEFAULT_BACKTEST_CONFIG,
  inferPresetFromStrategy,
  type BacktestFilterConfig,
  type BacktestStudioResult,
  type BacktestVerdict,
  type StrategyEngineMode,
} from '@/lib/backtest/smcBacktester';
import type { StrategyModule } from '@/lib/knowledge/types';
import type { SymbolId, Timeframe } from '@/lib/market/types';
import {
  BROKER_COST_PROFILES,
  hashFrozenConfig,
  type BrokerCostProfileId,
} from '@/lib/quant/statsAndCosts';
import {
  clearFrozenForwardProfile,
  loadBacktestStudioPrefs,
  loadFrozenForwardProfile,
  saveBacktestStudioPrefs,
  saveFrozenForwardProfile,
  type FrozenForwardProfile,
} from '@/lib/prefs/viewPrefs';

type CompareMode = 'none' | 'baseline' | 'assets' | 'timeframes' | 'strategies';

interface ComparisonItem {
  id: string;
  labelAr: string;
  labelEn: string;
  result: BacktestStudioResult;
}

interface StudioApiResponse {
  ok: boolean;
  primary?: BacktestStudioResult;
  comparisons?: ComparisonItem[];
  latencyMs?: number;
  error?: string;
}

interface BacktestStudioDrawerProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  symbol: SymbolId;
  timeframe: Timeframe;
  strategies: StrategyModule[];
  initialStrategyId?: string | null;
}

function fmt(v: number): string {
  return v.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtDate(unixSec: number): string {
  if (!unixSec) return '—';
  return new Date(unixSec * 1000).toLocaleDateString('en-GB', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function verdictStyle(v: BacktestVerdict): {
  cls: string;
  labelAr: string;
  labelEn: string;
} {
  switch (v) {
    case 'READY':
      return {
        cls: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200',
        labelAr: 'مؤهّلة للاختبار الأمامي',
        labelEn: 'PASSES SCREENING',
      };
    case 'PRELIMINARY':
      return {
        cls: 'border-sky-400/50 bg-sky-500/10 text-sky-200',
        labelAr: 'مؤشر أولي فقط',
        labelEn: 'PRELIMINARY',
      };
    case 'NEEDS_TUNING':
      return {
        cls: 'border-amber-400/50 bg-amber-500/10 text-amber-200',
        labelAr: 'تحتاج ضبط الفلاتر',
        labelEn: 'NEEDS TUNING',
      };
    case 'UNPROFITABLE':
      return {
        cls: 'border-red-500/50 bg-red-500/10 text-red-200',
        labelAr: 'غير مربحة حالياً',
        labelEn: 'UNPROFITABLE',
      };
    default:
      return {
        cls: 'border-[#33333d] bg-[#141418] text-[#d4d4d8]',
        labelAr: 'عيّنة صغيرة',
        labelEn: 'SMALL SAMPLE',
      };
  }
}

function DualEquityDrawdownChart({
  equity,
  drawdown,
  baselineEquity,
  lang,
}: {
  equity: number[];
  drawdown: number[];
  baselineEquity?: number[];
  lang: Lang;
}) {
  const isAr = lang === 'ar';
  const width = 640;
  const eqH = 120;
  const ddH = 60;
  const pad = 10;

  if (equity.length < 2) {
    return (
      <div className="flex h-[160px] items-center justify-center rounded-xl border border-[#1e1e22] bg-[#0a0a0c] text-xs text-[#71717a]">
        {isAr ? 'لا توجد صفقات كافية لرسم المنحنى' : 'Not enough trades to plot curve'}
      </div>
    );
  }

  const allEq = baselineEquity ? [...equity, ...baselineEquity, 0] : [...equity, 0];
  const minEq = Math.min(...allEq);
  const maxEq = Math.max(...allEq, 1);
  const spanEq = Math.max(maxEq - minEq, 1);

  const mapEq = (arr: number[]) =>
    arr.map((p, idx) => {
      const x = pad + (idx / Math.max(arr.length - 1, 1)) * (width - pad * 2);
      const y = eqH - pad - ((p - minEq) / spanEq) * (eqH - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });

  const zeroEqY = eqH - pad - ((0 - minEq) / spanEq) * (eqH - pad * 2);
  const eqPoints = mapEq(equity);
  const eqColor = equity[equity.length - 1] >= 0 ? '#10b981' : '#ef4444';
  const basePoints = baselineEquity && baselineEquity.length >= 2 ? mapEq(baselineEquity) : null;

  const minDd = Math.min(...drawdown, -1);
  const spanDd = Math.max(Math.abs(minDd), 1);
  const ddCoords = drawdown.map((p, idx) => {
    const x = pad + (idx / Math.max(drawdown.length - 1, 1)) * (width - pad * 2);
    const y = 4 + (Math.abs(Math.min(p, 0)) / spanDd) * (ddH - 12);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const ddArea = `${pad},4 ${ddCoords.join(' ')} ${width - pad},4`;

  return (
    <div className="space-y-2 rounded-xl border border-[#1e1e22] bg-[#09090b] p-3" dir="ltr">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#a1a1aa]">
        <span>EQUITY CURVE (R-MULTIPLE)</span>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="h-1.5 w-3 rounded-full" style={{ background: eqColor }} />
            Active
          </span>
          {basePoints && (
            <span className="inline-flex items-center gap-1">
              <span className="h-0.5 w-3 border-t border-dashed border-[#a1a1aa]" />
              Baseline
            </span>
          )}
        </div>
      </div>
      <svg viewBox={`0 0 ${width} ${eqH}`} className="h-[115px] w-full overflow-visible">
        <line
          x1={pad}
          y1={zeroEqY}
          x2={width - pad}
          y2={zeroEqY}
          stroke="#27272a"
          strokeDasharray="4 4"
        />
        {basePoints && (
          <polyline
            fill="none"
            stroke="#a1a1aa"
            strokeOpacity="0.6"
            strokeWidth="1.75"
            strokeDasharray="5 4"
            points={basePoints.join(' ')}
          />
        )}
        <polyline
          fill="none"
          stroke={eqColor}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={eqPoints.join(' ')}
        />
      </svg>

      <div className="border-t border-[#18181c] pt-2">
        <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-[#a1a1aa]">
          <span>UNDERWATER DRAWDOWN</span>
          <span className="text-red-300">Max {Math.min(...drawdown, 0).toFixed(2)}R</span>
        </div>
        <svg viewBox={`0 0 ${width} ${ddH}`} className="h-[52px] w-full">
          <line x1={pad} y1={4} x2={width - pad} y2={4} stroke="#27272a" />
          <polygon points={ddArea} fill="rgba(239,68,68,0.22)" />
          <polyline
            fill="none"
            stroke="#ef4444"
            strokeWidth="1.6"
            points={ddCoords.join(' ')}
          />
        </svg>
      </div>
    </div>
  );
}

export function BacktestStudioDrawer({
  open,
  onClose,
  lang,
  symbol,
  timeframe,
  strategies,
  initialStrategyId,
}: BacktestStudioDrawerProps) {
  const isAr = lang === 'ar';
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointerDownOnBackdropRef = useRef(false);
  const runAbortRef = useRef<AbortController | null>(null);
  const lastAppliedInitialIdRef = useRef<string | null>(null);
  const lastRunSigRef = useRef<string | null>(null);
  const hasUserPrefsRef = useRef(false);

  const [config, setConfig] = useState<BacktestFilterConfig>({
    ...DEFAULT_BACKTEST_CONFIG,
    symbol,
    timeframe: timeframe === '1m' ? '5m' : timeframe,
  });
  const [selectedStrategyId, setSelectedStrategyId] = useState<string>('');
  const [hints, setHints] = useState<{ ar: string[]; en: string[] }>({ ar: [], en: [] });
  const [compareMode, setCompareMode] = useState<CompareMode>('baseline');
  const [btHydrated, setBtHydrated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BacktestStudioResult | null>(null);
  const [comparisons, setComparisons] = useState<ComparisonItem[]>([]);
  const [latencyMs, setLatencyMs] = useState<number>(0);
  const [frozenProfile, setFrozenProfile] = useState<FrozenForwardProfile | null>(null);

  useEffect(() => {
    setFrozenProfile(loadFrozenForwardProfile());
  }, []);

  const handleToggleFreeze = () => {
    if (frozenProfile) {
      clearFrozenForwardProfile();
      setFrozenProfile(null);
      return;
    }
    const configHash = hashFrozenConfig(config);
    const next: FrozenForwardProfile = {
      id: `freeze-${Date.now()}`,
      configHash,
      frozenAt: new Date().toISOString(),
      targetTrades: 200,
      config,
    };
    saveFrozenForwardProfile(next);
    setFrozenProfile(next);
  };

  const currentSig = useMemo(
    () => JSON.stringify({ config, compareMode, selectedStrategyId }),
    [config, compareMode, selectedStrategyId],
  );
  const isResultStale = Boolean(
    result && lastRunSigRef.current && lastRunSigRef.current !== currentSig,
  );

  const userStrategies = useMemo(
    () => strategies.filter((s) => !s.builtin),
    [strategies],
  );
  const builtinStrategies = useMemo(
    () => strategies.filter((s) => s.builtin),
    [strategies],
  );
  const selectedStrategy = useMemo(
    () => strategies.find((s) => s.id === selectedStrategyId) ?? null,
    [strategies, selectedStrategyId],
  );

  // Restore saved Backtest Studio options once on client mount
  useEffect(() => {
    const saved = loadBacktestStudioPrefs();
    if (saved) {
      hasUserPrefsRef.current = true;
      setConfig(saved.config);
      setCompareMode(saved.compareMode);
      setSelectedStrategyId(saved.selectedStrategyId);
    }
    setBtHydrated(true);
  }, []);

  // Keep auto-mapped rule hint pills visible when selectedStrategyId resolves from saved prefs
  useEffect(() => {
    if (!selectedStrategyId || hints.ar.length > 0) return;
    const strat = strategies.find((s) => s.id === selectedStrategyId);
    if (!strat) return;
    const inferred = inferPresetFromStrategy(strat, config);
    setHints({ ar: inferred.matchedHintsAr, en: inferred.matchedHintsEn });
  }, [selectedStrategyId, strategies, hints.ar.length, config]);

  // Auto-save Backtest Studio selections only after hydration and explicit prefs exist
  useEffect(() => {
    if (!btHydrated || !hasUserPrefsRef.current) return;
    saveBacktestStudioPrefs({
      config,
      compareMode,
      selectedStrategyId,
    });
  }, [btHydrated, config, compareMode, selectedStrategyId]);

  useEffect(() => {
    return () => {
      runAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  // Apply pre-selected strategy once per open session when opened from Strategy Brain;
  // otherwise keep the user's saved Backtest Studio options untouched!
  useEffect(() => {
    if (!open) {
      lastAppliedInitialIdRef.current = null;
      return;
    }
    if (!btHydrated) return;
    const syncedTf: Timeframe = timeframe === '1m' ? '5m' : timeframe;
    if (initialStrategyId && lastAppliedInitialIdRef.current !== initialStrategyId) {
      const strat = strategies.find((s) => s.id === initialStrategyId);
      if (strat) {
        const inferred = inferPresetFromStrategy(strat, {
          symbol,
          timeframe: syncedTf,
        });
        hasUserPrefsRef.current = true;
        lastAppliedInitialIdRef.current = initialStrategyId;
        setSelectedStrategyId(strat.id);
        setConfig(inferred.config);
        setHints({ ar: inferred.matchedHintsAr, en: inferred.matchedHintsEn });
        return;
      }
    }
    if (!hasUserPrefsRef.current) {
      setConfig((prev) => ({
        ...prev,
        symbol,
        timeframe: syncedTf,
      }));
    }
  }, [open, btHydrated, initialStrategyId, strategies, symbol, timeframe]);

  const updateConfig = (updater: (prev: BacktestFilterConfig) => BacktestFilterConfig) => {
    hasUserPrefsRef.current = true;
    setConfig(updater);
  };

  const handleSelectStrategy = (id: string) => {
    hasUserPrefsRef.current = true;
    setSelectedStrategyId(id);
    if (!id) {
      setHints({ ar: [], en: [] });
      setConfig((prev) => ({
        ...DEFAULT_BACKTEST_CONFIG,
        symbol: prev.symbol,
        timeframe: prev.timeframe,
        bars: prev.bars,
      }));
      return;
    }
    const strat = strategies.find((s) => s.id === id);
    if (!strat) return;
    const inferred = inferPresetFromStrategy(strat, {
      symbol: config.symbol,
      timeframe: config.timeframe,
      bars: config.bars,
    });
    setConfig(inferred.config);
    setHints({ ar: inferred.matchedHintsAr, en: inferred.matchedHintsEn });
  };

  const handleRun = async () => {
    runAbortRef.current?.abort();
    const controller = new AbortController();
    runAbortRef.current = controller;
    const runSig = currentSig;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/backtest/studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          config,
          compareMode,
          ...(selectedStrategy && !selectedStrategy.builtin
            ? { strategy: selectedStrategy }
            : {}),
        }),
      });
      const body = (await res.json()) as StudioApiResponse;
      if (controller.signal.aborted) return;
      if (!res.ok || !body.ok || !body.primary) {
        setError(
          body.error ||
            (isAr ? 'تعذر تشغيل الاختبار التاريخي.' : 'Backtest simulation failed.'),
        );
        return;
      }
      lastRunSigRef.current = runSig;
      setResult(body.primary);
      setComparisons(body.comparisons ?? []);
      setLatencyMs(body.latencyMs ?? 0);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      if (runAbortRef.current === controller) {
        runAbortRef.current = null;
        setLoading(false);
      }
    }
  };

  const toggleBool = (key: keyof BacktestFilterConfig) => {
    updateConfig((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const baselineEq =
    compareMode === 'baseline'
      ? comparisons.find((c) => c.id === 'baseline')?.result.equityCurveR
      : undefined;

  const vStyle = result ? verdictStyle(result.verdict) : null;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="bt-studio-title"
      onClose={onClose}
      onPointerDown={(e) => {
        pointerDownOnBackdropRef.current = e.target === dialogRef.current;
      }}
      onClick={(e) => {
        if (pointerDownOnBackdropRef.current && e.target === dialogRef.current) onClose();
        pointerDownOnBackdropRef.current = false;
      }}
      className="status-dialog dialog-wide m-auto"
    >
      <div className="flex max-h-[92dvh] flex-col">
        {/* Sticky Top Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-[#1e1e22] bg-[#0d0d0d]/95 px-4 py-3 backdrop-blur-md sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#F5B82E]/40 bg-[#F5B82E]/10 text-[#F5B82E]">
              <FlaskConical className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 id="bt-studio-title" className="truncate text-sm font-extrabold text-white sm:text-base">
                {isAr
                  ? 'مختبر اختبار الاستراتيجيات المتقدّم (Backtest Studio)'
                  : 'Advanced Strategy Backtest Studio'}
              </h2>
              <p className="truncate text-[11px] text-[#a1a1aa]">
                {isAr
                  ? 'فحص تاريخي 300–1000 شمعة بفلاتر حقيقية (Killzone · HTF · OB · FVG · بوابة الانضباط)'
                  : 'Causal 300–1000 bar simulation with Killzone, HTF, OB, FVG & Gate filters'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#242429] bg-[#121216] text-[#a1a1aa] hover:border-[#F5B82E]/50 hover:text-white cursor-pointer"
            aria-label="Close Backtest Studio"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="space-y-4 overflow-y-auto p-3.5 sm:p-5">
          {/* Strategy Brain Preset Loader */}
          <div className="rounded-xl border border-[#26262e] bg-[#101014] p-3 space-y-2.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <label
                htmlFor="bt-strategy-select"
                className="text-xs font-bold text-[#F5B82E]"
              >
                {isAr
                  ? 'اختر قاعدة من عقل الذكاء (كتاب / فيديو / مدمجة)'
                  : 'Load Strategy Preset (Book / Video / Built-in)'}
              </label>
              <select
                id="bt-strategy-select"
                value={selectedStrategyId}
                onChange={(e) => handleSelectStrategy(e.target.value)}
                className="min-h-[38px] w-full rounded-lg border border-[#2c2c34] bg-[#08080b] px-3 text-xs text-white focus:border-[#F5B82E] focus:outline-none sm:w-auto sm:min-w-[260px]"
              >
                <option value="">
                  {isAr ? '— إعداد يدوي مخصّص —' : '— Manual Custom Setup —'}
                </option>
                {userStrategies.length > 0 && (
                  <optgroup label={isAr ? 'استراتيجياتك (فيديو / كتاب)' : 'Your Learned Rules'}>
                    {userStrategies.map((s) => (
                      <option key={s.id} value={s.id}>
                        {isAr ? s.titleAr || s.title : s.title}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label={isAr ? 'الاستراتيجيات المؤسسية المدمجة' : 'Built-in Playbooks'}>
                  {builtinStrategies.map((s) => (
                    <option key={s.id} value={s.id}>
                      {isAr ? s.titleAr || s.title : s.title}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            {hints.ar.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-[#a1a1aa]">
                  {isAr ? 'تم تفعيل تلقائياً:' : 'Auto-mapped:'}
                </span>
                {(isAr ? hints.ar : hints.en).map((h) => (
                  <span
                    key={h}
                    className="rounded-md border border-[#F5B82E]/35 bg-[#F5B82E]/10 px-2 py-0.5 text-[10px] font-semibold text-[#F5B82E]"
                  >
                    {h}
                  </span>
                ))}
              </div>
            )}

            {selectedStrategy && (
              <details className="rounded-lg border border-[#1e1e24] bg-[#0a0a0d] px-3 py-2 text-[11px] text-[#d4d4d8]">
                <summary className="cursor-pointer font-semibold text-[#a1a1aa] hover:text-white">
                  {isAr ? 'عرض نص قواعد الاستراتيجية المختارة' : 'View selected strategy rules'}
                </summary>
                <p className="mt-2 whitespace-pre-line leading-relaxed text-[#d4d4d8]">
                  {selectedStrategy.rules}
                </p>
              </details>
            )}
          </div>

          {/* Core Selectors (Symmetrical 2×2 Mobile / 4×1 Desktop) */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="space-y-1">
              <span className="text-[10px] font-semibold text-[#a1a1aa]">
                {isAr ? 'الأصل' : 'Asset'}
              </span>
              <select
                value={config.symbol}
                onChange={(e) =>
                  updateConfig((p) => ({ ...p, symbol: e.target.value as SymbolId }))
                }
                className="min-h-[40px] w-full rounded-lg border border-[#2c2c34] bg-[#0a0a0d] px-2.5 text-xs font-bold text-white focus:border-[#F5B82E] focus:outline-none"
              >
                <option value="XAUUSD">{isAr ? 'GOLD (الذهب)' : 'GOLD (XAUUSD)'}</option>
                <option value="BTCUSDT">{isAr ? 'BTC (بيتكوين)' : 'BTC (BTCUSDT)'}</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-semibold text-[#a1a1aa]">
                {isAr ? 'الإطار الزمني' : 'Timeframe'}
              </span>
              <select
                value={config.timeframe}
                onChange={(e) =>
                  updateConfig((p) => ({ ...p, timeframe: e.target.value as Timeframe }))
                }
                className="min-h-[40px] w-full rounded-lg border border-[#2c2c34] bg-[#0a0a0d] px-2.5 font-mono text-xs font-bold text-white focus:border-[#F5B82E] focus:outline-none"
              >
                <option value="5m">M5</option>
                <option value="15m">M15</option>
                <option value="1h">H1</option>
                <option value="4h">H4</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-semibold text-[#a1a1aa]">
                {isAr ? 'عدد الشموع' : 'History Depth'}
              </span>
              <select
                value={config.bars}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    bars: Number(e.target.value) as BacktestFilterConfig['bars'],
                  }))
                }
                className="min-h-[40px] w-full rounded-lg border border-[#2c2c34] bg-[#0a0a0d] px-2.5 font-mono text-xs font-bold text-white focus:border-[#F5B82E] focus:outline-none"
              >
                <option value={300}>300</option>
                <option value={500}>500</option>
                <option value={750}>750</option>
                <option value={1000}>1000</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-semibold text-[#a1a1aa]">
                {isAr ? 'وضع المقارنة' : 'Compare Mode'}
              </span>
              <select
                value={compareMode}
                onChange={(e) => {
                  hasUserPrefsRef.current = true;
                  setCompareMode(e.target.value as CompareMode);
                }}
                className="min-h-[40px] w-full rounded-lg border border-[#2c2c34] bg-[#0a0a0d] px-2.5 text-xs font-bold text-white focus:border-[#F5B82E] focus:outline-none"
              >
                <option value="none">{isAr ? 'بدون مقارنة' : 'Single Run'}</option>
                <option value="baseline">
                  {isAr ? 'قبل / بعد الفلاتر' : 'Filtered vs Baseline'}
                </option>
                <option value="assets">GOLD vs BTC</option>
                <option value="timeframes">M5 vs M15 vs H1</option>
                <option value="strategies">
                  {isAr ? 'SMC vs استمرار vs TSMOM' : 'SMC vs Sweep vs TSMOM'}
                </option>
              </select>
            </label>
          </div>

          {/* Research Engine, Broker Cost Profile & Freeze Forward Config Bar */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-[10px] font-semibold text-[#a1a1aa]">
                {isAr ? 'محرك الاستراتيجية' : 'Strategy Engine'}
              </span>
              <select
                value={config.strategyEngine ?? 'SMC_REVERSAL'}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    strategyEngine: e.target.value as StrategyEngineMode,
                  }))
                }
                className="min-h-[40px] w-full rounded-lg border border-[#2c2c34] bg-[#0a0a0d] px-2.5 text-xs font-bold text-white focus:border-[#F5B82E] focus:outline-none"
              >
                <option value="SMC_REVERSAL">
                  {isAr ? 'انعكاس SMC (الافتراضي)' : 'SMC Reversal (Default)'}
                </option>
                <option value="SWEEP_CONTINUATION">
                  {isAr ? 'استمرار السيولة (Mahadzva)' : 'Sweep Continuation (Mahadzva)'}
                </option>
                <option value="TSMOM_TREND">
                  {isAr ? 'زخم زمني TSMOM (Trend)' : 'TSMOM Trend Following'}
                </option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-semibold text-[#a1a1aa]">
                {isAr ? 'تكاليف الوسيط الحقيقية' : 'Broker Cost Model'}
              </span>
              <select
                value={config.costProfile ?? 'RAW_ECN'}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    costProfile: e.target.value as BrokerCostProfileId,
                  }))
                }
                className="min-h-[40px] w-full rounded-lg border border-[#2c2c34] bg-[#0a0a0d] px-2.5 text-xs font-bold text-white focus:border-[#F5B82E] focus:outline-none"
              >
                {(Object.keys(BROKER_COST_PROFILES) as BrokerCostProfileId[]).map((id) => (
                  <option key={id} value={id}>
                    {isAr
                      ? BROKER_COST_PROFILES[id].labelAr
                      : BROKER_COST_PROFILES[id].labelEn}
                  </option>
                ))}
              </select>
            </label>

            <div className="flex flex-col justify-end space-y-1">
              <span className="text-[10px] font-semibold text-[#a1a1aa]">
                {isAr ? 'تجميد للاختبار الأمامي (200)' : 'Forward-Test Lock (200)'}
              </span>
              <button
                type="button"
                onClick={handleToggleFreeze}
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-extrabold transition cursor-pointer ${
                  frozenProfile
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/20'
                    : 'border-[#F5B82E]/50 bg-[#F5B82E]/10 text-[#F5B82E] hover:bg-[#F5B82E]/20'
                }`}
              >
                {frozenProfile ? (
                  <>
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span className="font-mono" dir="ltr">
                      #{frozenProfile.configHash}
                    </span>
                    <Unlock className="ms-1 h-3 w-3 opacity-70" />
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {isAr ? 'تجميد الإعداد (200 صفقة)' : 'Freeze Config (200)'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Institutional Filter Toggles */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {(
              [
                { key: 'requireKillzone', ar: 'جلسات Killzone', en: 'Killzone Only' },
                { key: 'excludeDeadZone', ar: 'استبعاد الهدوء', en: 'Skip Dead Zone' },
                { key: 'requireHtfAlignment', ar: 'توافق HTF', en: 'HTF Alignment' },
                { key: 'requireDisciplineGate', ar: 'بوابة الانضباط', en: 'Discipline Gate' },
                { key: 'requireOrderBlock', ar: 'Order Block', en: 'Order Block' },
                { key: 'requireFvg', ar: 'فجوة FVG', en: 'FVG Confluence' },
                { key: 'requireLiquiditySweep', ar: 'سحب السيولة ($$)', en: 'Liquidity Sweep' },
                { key: 'requireRejectionConfirm', ar: 'شمعة التأكيد / MS', en: 'Confirm / MS' },
                { key: 'requirePremiumDiscount', ar: 'خصم/علاوة P/D', en: 'Prem / Discount' },
                { key: 'breakevenAtTp1', ar: 'تأمين TP1 (BE)', en: 'TP1 Breakeven' },
                { key: 'requireActionableVerdict', ar: 'إشارات ENTER فقط', en: 'ENTER Only (Live)' },
              ] as const
            ).map((f) => {
              const active = Boolean(config[f.key]);
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => toggleBool(f.key)}
                  className={`flex min-h-[40px] items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[11px] font-bold transition cursor-pointer ${
                    active
                      ? 'border-[#F5B82E]/70 bg-[#F5B82E]/15 text-[#F5B82E]'
                      : 'border-[#24242b] bg-[#0b0b0e] text-[#a1a1aa] hover:border-[#34343f] hover:text-white'
                  }`}
                >
                  <span className="truncate">{isAr ? f.ar : f.en}</span>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      active ? 'bg-[#F5B82E]' : 'bg-[#3f3f46]'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          {/* Fine Tuning Row */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <label className="space-y-1 col-span-2 sm:col-span-1">
              <span className="text-[10px] font-semibold text-[#a1a1aa]">
                {isAr ? 'وضع التنفيذ' : 'Execution Mode'}
              </span>
              <select
                value={config.executionMode ?? 'REALISTIC_LIMIT'}
                onChange={(e) =>
                  updateConfig((p) => ({
                    ...p,
                    executionMode: e.target.value as BacktestFilterConfig['executionMode'],
                  }))
                }
                className="min-h-[38px] w-full rounded-lg border border-[#2c2c34] bg-[#0a0a0d] px-2.5 text-xs font-bold text-white"
              >
                <option value="REALISTIC_LIMIT">
                  {isAr ? 'Limit حقيقي (FVG/OB)' : 'Realistic Limit'}
                </option>
                <option value="NEXT_BAR_OPEN">
                  {isAr ? 'سوق فوري (افتتاح الشمعة)' : 'Market (Next Open)'}
                </option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-semibold text-[#a1a1aa]">
                {isAr ? 'حد البوابة' : 'Min Gate'}
              </span>
              <select
                value={config.minGateScore}
                onChange={(e) =>
                  updateConfig((p) => ({ ...p, minGateScore: Number(e.target.value) }))
                }
                className="min-h-[38px] w-full rounded-lg border border-[#2c2c34] bg-[#0a0a0d] px-2.5 font-mono text-xs text-white"
              >
                <option value={3}>3 / 6</option>
                <option value={4}>4 / 6</option>
                <option value={5}>5 / 6</option>
                <option value={6}>6 / 6</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-semibold text-[#a1a1aa]">
                {isAr ? 'أدنى R:R' : 'Min R:R'}
              </span>
              <select
                value={config.minRiskReward}
                onChange={(e) => {
                  const nextMin = Number(e.target.value);
                  updateConfig((p) => ({
                    ...p,
                    minRiskReward: nextMin,
                    maxRiskRewardCap: Math.max(p.maxRiskRewardCap, nextMin),
                  }));
                }}
                className="min-h-[38px] w-full rounded-lg border border-[#2c2c34] bg-[#0a0a0d] px-2.5 font-mono text-xs text-white"
              >
                <option value={1.5}>1 : 1.5</option>
                <option value={2}>1 : 2.0</option>
                <option value={2.5}>1 : 2.5</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-semibold text-[#a1a1aa]">
                {isAr ? 'سقف R:R' : 'Max R:R Cap'}
              </span>
              <select
                value={config.maxRiskRewardCap}
                onChange={(e) => {
                  const nextCap = Number(e.target.value);
                  updateConfig((p) => ({
                    ...p,
                    maxRiskRewardCap: nextCap,
                    minRiskReward: Math.min(p.minRiskReward, nextCap),
                  }));
                }}
                className="min-h-[38px] w-full rounded-lg border border-[#2c2c34] bg-[#0a0a0d] px-2.5 font-mono text-xs text-white"
              >
                <option value={2}>1 : 2.0</option>
                <option value={2.5}>1 : 2.5</option>
                <option value={3}>1 : 3.0</option>
                <option value={3.5}>1 : 3.5</option>
                <option value={4}>1 : 4.0</option>
                {![2, 2.5, 3, 3.5, 4].includes(config.maxRiskRewardCap) && (
                  <option value={config.maxRiskRewardCap}>
                    1 : {config.maxRiskRewardCap.toFixed(1)}
                  </option>
                )}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] font-semibold text-[#a1a1aa]">
                {isAr ? 'انزلاق/عمولة' : 'Slippage'}
              </span>
              <select
                value={config.slippageBps}
                onChange={(e) =>
                  updateConfig((p) => ({ ...p, slippageBps: Number(e.target.value) }))
                }
                className="min-h-[38px] w-full rounded-lg border border-[#2c2c34] bg-[#0a0a0d] px-2.5 font-mono text-xs text-white"
              >
                <option value={0}>0 bps</option>
                <option value={2}>2 bps</option>
                <option value={5}>5 bps</option>
              </select>
            </label>
          </div>

          {/* Primary Action */}
          <button
            type="button"
            onClick={() => void handleRun()}
            disabled={loading}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#F5B82E] px-4 py-2.5 text-sm font-extrabold text-[#060606] shadow-[0_0_24px_rgba(245,184,46,0.2)] transition hover:bg-[#ffd059] disabled:opacity-60 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>
                  {isAr
                    ? `جاري اختبار ${config.bars} شمعة تاريخية...`
                    : `Simulating ${config.bars} historical bars...`}
                </span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4" />
                <span>
                  {isAr ? 'تشغيل الاختبار المتقدّم' : 'Run Advanced Backtest'}
                </span>
              </>
            )}
          </button>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Results */}
          {result && vStyle && (
            <div className="space-y-4 border-t border-[#1e1e22] pt-4">
              {isResultStale && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 py-2 text-[11px] font-bold text-amber-100">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <span>
                    {isAr
                      ? 'النتائج المعروضة من إعدادات سابقة — اضغط "تشغيل الاختبار المتقدّم" لتحديثها.'
                      : 'Displayed results are from previous settings — re-run backtest to update.'}
                  </span>
                </div>
              )}
              {/* Verdict Banner */}
              <div
                className={`flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between ${vStyle.cls}`}
              >
                <div className="flex items-start gap-2 text-xs">
                  {result.verdict === 'READY' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : result.verdict === 'UNPROFITABLE' ? (
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <TrendingUp className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <div>
                    <div className="font-extrabold">
                      {isAr ? vStyle.labelAr : vStyle.labelEn}
                    </div>
                    <div className="mt-0.5 opacity-90">
                      {isAr ? result.verdictAr : result.verdictEn}
                    </div>
                  </div>
                </div>
                <div
                  className="font-mono text-[10px] opacity-85 whitespace-nowrap"
                  dir="ltr"
                >
                  {result.feedLabel ? `${result.feedLabel} · ` : ''}
                  HTF {result.htfTimeframeUsed.toUpperCase()} · {result.barsScanned} bars ·{' '}
                  {fmtDate(result.startTime)} → {fmtDate(result.endTime)}
                  {latencyMs > 0 ? ` · ${latencyMs}ms` : ''}
                </div>
              </div>

              {/* Execution Parity & Data Depth Notices */}
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span
                  className={`rounded-lg border px-2.5 py-1 font-bold ${
                    result.config.requireActionableVerdict
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-[#2e2e38] bg-[#111116] text-[#d4d4d8]'
                  }`}
                >
                  {result.config.requireActionableVerdict
                    ? isAr
                      ? '✓ مطابقة إشارات الشارت الحية (ENTER فقط)'
                      : '✓ Live Chart Signal Parity (ENTER only)'
                    : isAr
                      ? 'وضع أبحاث الفلاتر (Setup Research — يشمل WAIT)'
                      : 'Setup Research Mode (includes WAIT setups)'}
                </span>
                <span className="rounded-lg border border-[#F5B82E]/35 bg-[#F5B82E]/10 px-2.5 py-1 font-bold text-[#F5B82E]">
                  {result.config.executionMode === 'NEXT_BAR_OPEN'
                    ? isAr
                      ? 'تنفيذ: سوق فوري (افتتاح الشمعة)'
                      : 'Fill: Next Bar Open'
                    : isAr
                      ? `تنفيذ: Limit حقيقي (${result.fillRatePct}% تفعيل · ${result.unfilledOrders} غير مفعّل)`
                      : `Fill: Realistic Limit (${result.fillRatePct}% filled · ${result.unfilledOrders} unfilled)`}
                </span>
                {result.usedCompiledStrategy && (
                  <span className="rounded-lg border border-sky-400/40 bg-sky-500/10 px-2.5 py-1 font-bold text-sky-200">
                    {isAr
                      ? `محرك الاستراتيجية المجمّع: ${result.compiledStrategyTitle ?? ''}`
                      : `Compiled Strategy Engine: ${result.compiledStrategyTitle ?? ''}`}
                  </span>
                )}
                {result.config.poiMatchMode === 'OR' &&
                  result.config.requireOrderBlock &&
                  result.config.requireFvg && (
                    <span className="rounded-lg border border-purple-400/40 bg-purple-500/10 px-2.5 py-1 font-bold text-purple-200">
                      {isAr ? 'شرط POI: OB أو FVG' : 'POI: OB or FVG'}
                    </span>
                  )}
              </div>

              {result.barsScanned < result.requestedBars && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {isAr
                      ? `المصدر أعاد ${result.barsScanned} شمعة فقط من أصل ${result.requestedBars} مطلوبة (${result.feedLabel ?? 'Source Limit'}).`
                      : `Feed returned ${result.barsScanned} of ${result.requestedBars} requested bars (${result.feedLabel ?? 'Source Limit'}).`}
                  </span>
                </div>
              )}

              {result.sharpeWarningAr && (
                <div className="flex items-start gap-2 rounded-xl border border-red-500/50 bg-red-500/15 px-3 py-2 text-[11px] font-bold text-red-100">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
                  <span>{isAr ? result.sharpeWarningAr : result.sharpeWarningEn}</span>
                </div>
              )}

              {/* 6 Expectancy-First Statistically Honest KPI Cards */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  {
                    label: isAr ? 'التوقع / صفقة (صافي)' : 'Expectancy (Net)',
                    val: `${result.expectancyR >= 0 ? '+' : ''}${result.expectancyR}R`,
                    sub: `t=${result.tStat} · p=${result.pValue}`,
                    cls:
                      result.expectancyR > 0
                        ? 'text-emerald-300'
                        : result.expectancyR < 0
                          ? 'text-red-300'
                          : 'text-white',
                  },
                  {
                    label: isAr ? 'نسبة النجاح [CI 95%]' : 'Win Rate [95% CI]',
                    val: `${result.winRate}%`,
                    sub: `[${result.winRateCi95.lowerPct}%–${result.winRateCi95.upperPct}%] n=${result.totalTrades}`,
                    cls:
                      result.totalTrades < 30
                        ? 'text-[#a1a1aa]'
                        : result.winRate >= 50
                          ? 'text-emerald-300'
                          : 'text-amber-200',
                  },
                  {
                    label: isAr ? 'TP2 مقابل TP1→BE' : 'TP2 vs TP1→BE',
                    val: `${result.tp2Wins} / ${result.tp1BePartials}`,
                    sub: `SL ${result.slLosses} · TO ${result.timeoutExits}`,
                    cls: 'text-[#F5B82E]',
                  },
                  {
                    label: isAr ? 'تفوّق على العشوائي' : 'Alpha vs Random',
                    val: `${result.benchmarks.randomPlacebo.alphaVsRandomR >= 0 ? '+' : ''}${result.benchmarks.randomPlacebo.alphaVsRandomR}R`,
                    sub: `P${result.benchmarks.randomPlacebo.percentileRank} (${result.benchmarks.randomPlacebo.trials} trials)`,
                    cls:
                      result.benchmarks.randomPlacebo.alphaVsRandomR > 0
                        ? 'text-emerald-300'
                        : 'text-red-300',
                  },
                  {
                    label: isAr ? 'تكلفة الوسيط / 1R' : 'Cost % of 1R',
                    val: `${result.avgCostPctOf1R}%`,
                    sub: `Total -${result.totalCostR}R`,
                    cls:
                      result.avgCostPctOf1R >= 10
                        ? 'text-red-300'
                        : result.avgCostPctOf1R >= 6
                          ? 'text-amber-200'
                          : 'text-emerald-300',
                  },
                  {
                    label: isAr ? 'أقصى تراجع / صافي' : 'Max DD / Net R',
                    val: `-${result.maxDrawdownR}R`,
                    sub: `Net ${result.netR >= 0 ? '+' : ''}${result.netR}R · PF ${result.profitFactor.toFixed(2)}`,
                    cls: result.maxDrawdownR <= 5 ? 'text-amber-200' : 'text-red-300',
                  },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="flex flex-col justify-between rounded-xl border border-[#1e1e22] bg-[#101014] p-2.5"
                  >
                    <div className="text-[10px] text-[#a1a1aa]">{k.label}</div>
                    <div
                      className={`mt-1 font-mono text-base font-extrabold tabular-nums ${k.cls}`}
                      dir="ltr"
                    >
                      {k.val}
                    </div>
                    <div className="font-mono text-[10px] text-[#71717a]" dir="ltr">
                      {k.sub}
                    </div>
                  </div>
                ))}
              </div>

              {/* Dumb Baselines & 70/30 Holdout Audit */}
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                <div className="rounded-xl border border-[#1e1e22] bg-[#0c0c10] p-3 text-[11px]">
                  <div className="mb-2 flex items-center justify-between font-bold text-[#d4d4d8]">
                    <span>
                      {isAr
                        ? 'خطوط الأساس (عشوائي vs Buy & Hold)'
                        : 'Dumb Baselines (Random vs Buy & Hold)'}
                    </span>
                    <span className="font-mono text-[9px] text-[#71717a]" dir="ltr">
                      Sharpe≈{result.impliedAnnualSharpe}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono text-[10px]" dir="ltr">
                    <div className="rounded-lg border border-[#1f1f27] bg-[#101016] p-2">
                      <div className="text-[#a1a1aa]">RANDOM ENTRY (200)</div>
                      <div className="mt-0.5 text-xs font-bold text-white">
                        {result.benchmarks.randomPlacebo.meanExpectancyR >= 0 ? '+' : ''}
                        {result.benchmarks.randomPlacebo.meanExpectancyR}R / trade
                      </div>
                      <div className="text-[#71717a]">
                        WR {result.benchmarks.randomPlacebo.meanWinRate}% · α{' '}
                        {result.benchmarks.randomPlacebo.alphaVsRandomR >= 0 ? '+' : ''}
                        {result.benchmarks.randomPlacebo.alphaVsRandomR}R
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#1f1f27] bg-[#101016] p-2">
                      <div className="text-[#a1a1aa]">BUY & HOLD</div>
                      <div
                        className={`mt-0.5 text-xs font-bold ${
                          result.benchmarks.buyAndHold.returnPct >= 0
                            ? 'text-emerald-300'
                            : 'text-red-300'
                        }`}
                      >
                        {result.benchmarks.buyAndHold.returnPct >= 0 ? '+' : ''}
                        {result.benchmarks.buyAndHold.returnPct}%
                      </div>
                      <div className="text-[#71717a]">
                        Max DD -{result.benchmarks.buyAndHold.maxDrawdownPct}%
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  className={`rounded-xl border p-3 text-[11px] ${
                    result.holdoutAudit.degraded
                      ? 'border-red-500/45 bg-red-500/10'
                      : 'border-[#1e1e22] bg-[#0c0c10]'
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between font-bold text-[#d4d4d8]">
                    <span>
                      {isAr
                        ? 'فحص خارج العينة (70% تدريب / 30% محجوز)'
                        : 'Out-of-Sample Split (70% IS / 30% Holdout)'}
                    </span>
                    {result.holdoutAudit.degraded && (
                      <span className="rounded bg-red-500/25 px-1.5 py-0.5 font-mono text-[9px] font-bold text-red-200">
                        {isAr ? 'مؤشر Curve-Fit!' : 'DEGRADED'}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono text-[10px]" dir="ltr">
                    <div className="rounded-lg border border-[#1f1f27] bg-[#101016] p-2">
                      <div className="text-[#a1a1aa]">
                        IN-SAMPLE ({result.holdoutAudit.inSample.bars}b)
                      </div>
                      <div className="mt-0.5 text-xs font-bold text-white">
                        {result.holdoutAudit.inSample.expectancyR >= 0 ? '+' : ''}
                        {result.holdoutAudit.inSample.expectancyR}R (n={result.holdoutAudit.inSample.trades})
                      </div>
                      <div className="text-[#71717a]">
                        WR {result.holdoutAudit.inSample.winRate}% · PF{' '}
                        {result.holdoutAudit.inSample.profitFactor}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#1f1f27] bg-[#101016] p-2">
                      <div className="text-[#a1a1aa]">
                        HOLDOUT ({result.holdoutAudit.holdout.bars}b)
                      </div>
                      <div
                        className={`mt-0.5 text-xs font-bold ${
                          result.holdoutAudit.holdout.expectancyR > 0
                            ? 'text-emerald-300'
                            : result.holdoutAudit.holdout.trades === 0
                              ? 'text-[#a1a1aa]'
                              : 'text-red-300'
                        }`}
                      >
                        {result.holdoutAudit.holdout.expectancyR >= 0 ? '+' : ''}
                        {result.holdoutAudit.holdout.expectancyR}R (n={result.holdoutAudit.holdout.trades})
                      </div>
                      <div className="text-[#71717a]">
                        WR {result.holdoutAudit.holdout.winRate}% · PF{' '}
                        {result.holdoutAudit.holdout.profitFactor}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Dual Equity & Underwater Drawdown Chart */}
              <DualEquityDrawdownChart
                equity={result.equityCurveR}
                drawdown={result.drawdownCurveR}
                baselineEquity={baselineEq}
                lang={lang}
              />

              {/* Side-by-Side Comparison Table */}
              {comparisons.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-[#d4d4d8]">
                    {isAr ? 'مقارنة الأداء جنباً إلى جنب' : 'Side-by-Side Comparison'}
                  </div>
                  <div
                    className="responsive-table-wrap"
                    tabIndex={0}
                    role="region"
                    aria-label={isAr ? 'جدول مقارنة الأداء' : 'Backtest comparison table'}
                  >
                    <table className="stack-mobile font-mono text-[11px]" dir={isAr ? 'rtl' : 'ltr'}>
                      <thead className="bg-[#111114] text-[#a1a1aa]">
                        <tr>
                          <th className="px-3 py-2 text-start">{isAr ? 'السيناريو' : 'SCENARIO'}</th>
                          <th className="px-3 py-2 text-end">{isAr ? 'الصفقات' : 'TRADES'}</th>
                          <th className="px-3 py-2 text-end">{isAr ? 'النجاح %' : 'WIN %'}</th>
                          <th className="px-3 py-2 text-end">PF</th>
                          <th className="px-3 py-2 text-end">{isAr ? 'صافي R' : 'NET R'}</th>
                          <th className="px-3 py-2 text-end">{isAr ? 'أقصى تراجع' : 'MAX DD'}</th>
                          <th className="px-3 py-2 text-center">{isAr ? 'الحكم' : 'VERDICT'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#18181c]">
                        {comparisons.map((c) => (
                          <tr key={c.id}>
                            <td
                              data-label={isAr ? 'السيناريو' : 'SCENARIO'}
                              className="px-3 py-2 font-sans font-bold text-white"
                            >
                              {isAr ? c.labelAr : c.labelEn}
                            </td>
                            <td data-label={isAr ? 'الصفقات' : 'TRADES'} className="px-3 py-2 text-end tabular-nums">
                              {c.result.totalTrades}
                            </td>
                            <td data-label={isAr ? 'النجاح %' : 'WIN %'} className="px-3 py-2 text-end tabular-nums">
                              {c.result.winRate}%
                            </td>
                            <td
                              data-label="PF"
                              className="px-3 py-2 text-end font-bold text-[#F5B82E] tabular-nums"
                            >
                              {c.result.profitFactor.toFixed(2)}
                            </td>
                            <td
                              data-label={isAr ? 'صافي R' : 'NET R'}
                              className={`px-3 py-2 text-end font-bold tabular-nums ${
                                c.result.netR >= 0 ? 'text-emerald-300' : 'text-red-300'
                              }`}
                              dir="ltr"
                            >
                              {c.result.netR >= 0 ? '+' : ''}
                              {c.result.netR}R
                            </td>
                            <td
                              data-label={isAr ? 'أقصى تراجع' : 'MAX DD'}
                              className="px-3 py-2 text-end text-amber-200 tabular-nums"
                              dir="ltr"
                            >
                              -{c.result.maxDrawdownR}R
                            </td>
                            <td data-label={isAr ? 'الحكم' : 'VERDICT'} className="px-3 py-2 text-center">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${verdictStyle(c.result.verdict).cls}`}
                              >
                                {isAr
                                  ? verdictStyle(c.result.verdict).labelAr
                                  : verdictStyle(c.result.verdict).labelEn}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Session Breakdown & Filter Funnel */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-[#1e1e22] bg-[#0c0c10] p-3">
                  <div className="mb-2 text-xs font-bold text-[#d4d4d8]">
                    {isAr ? 'الأداء حسب جلسة التداول' : 'Performance by Session'}
                  </div>
                  {result.sessionBreakdown.length === 0 ? (
                    <div className="text-[11px] text-[#71717a]">—</div>
                  ) : (
                    <div className="space-y-1.5">
                      {result.sessionBreakdown.map((sb) => (
                        <div
                          key={sb.session}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#1b1b22] bg-[#101015] px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="font-semibold text-white">
                            {isAr ? sb.labelAr : sb.labelEn}
                          </span>
                          <div className="flex items-center gap-2 font-mono tabular-nums" dir="ltr">
                            <span className="text-[#a1a1aa]">
                              {sb.trades}T · {sb.winRate}%
                            </span>
                            <span
                              className={`font-bold ${
                                sb.netR >= 0 ? 'text-emerald-300' : 'text-red-300'
                              }`}
                            >
                              {sb.netR >= 0 ? '+' : ''}
                              {sb.netR}R
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-[#1e1e22] bg-[#0c0c10] p-3">
                  <div className="mb-2 text-xs font-bold text-[#d4d4d8]">
                    {isAr ? 'تشخيص الفلاتر (صفقات مرفوضة)' : 'Filter Funnel (Blocked Setups)'}
                  </div>
                  <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                    {[
                      { k: 'Killzone', v: result.filteredOutCounts.killzone },
                      { k: 'DeadZone', v: result.filteredOutCounts.deadZone },
                      { k: 'HTF', v: result.filteredOutCounts.htf },
                      { k: 'Verdict', v: result.filteredOutCounts.verdict },
                      { k: 'Gate', v: result.filteredOutCounts.gate },
                      { k: 'Sweep', v: result.filteredOutCounts.liquiditySweep },
                      { k: 'Confirm', v: result.filteredOutCounts.rejection },
                      { k: 'OB', v: result.filteredOutCounts.orderBlock },
                      { k: 'FVG', v: result.filteredOutCounts.fvg },
                      { k: 'P/D', v: result.filteredOutCounts.premiumDiscount },
                      { k: 'R:R', v: result.filteredOutCounts.rr },
                      { k: 'Dir', v: result.filteredOutCounts.direction },
                      { k: 'Missed/Inv', v: result.filteredOutCounts.missedOrInvalid },
                      { k: 'Unfilled', v: result.filteredOutCounts.unfilled },
                    ].map((it) => (
                      <span
                        key={it.k}
                        className={`rounded-md border px-2 py-1 ${
                          it.v > 0
                            ? 'border-[#F5B82E]/35 bg-[#F5B82E]/10 text-[#F5B82E]'
                            : 'border-[#1e1e24] bg-[#0a0a0d] text-[#71717a]'
                        }`}
                      >
                        {it.k}: {it.v}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Trade-by-Trade Audit Ledger */}
              {result.trades.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-[#d4d4d8]">
                    {isAr
                      ? `سجل الصفقات التاريخية (آخر ${Math.min(result.trades.length, 40)} من ${result.trades.length})`
                      : `Trade Ledger (last ${Math.min(result.trades.length, 40)} of ${result.trades.length})`}
                  </div>
                  <div
                    className="responsive-table-wrap max-h-[300px] overflow-y-auto"
                    tabIndex={0}
                    role="region"
                    aria-label={isAr ? 'سجل الصفقات' : 'Backtest trade ledger'}
                  >
                    <table className="stack-mobile font-mono text-[11px]" dir="ltr">
                      <thead className="bg-[#111114] text-[#a1a1aa]">
                        <tr>
                          <th className="px-3 py-2 text-start">TIME</th>
                          <th className="px-3 py-2 text-start">SIDE</th>
                          <th className="px-3 py-2 text-center">FILL</th>
                          <th className="px-3 py-2 text-end">ENTRY → EXIT</th>
                          <th className="px-3 py-2 text-center">GATE</th>
                          <th className="px-3 py-2 text-center">OUTCOME</th>
                          <th className="px-3 py-2 text-end">R</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#18181c]">
                        {result.trades.slice(0, 40).map((t, idx) => (
                          <tr key={`${t.time}-${idx}`}>
                            <td data-label="TIME" className="px-3 py-2 text-[#a1a1aa]">
                              {fmtDate(t.time)}
                            </td>
                            <td data-label="SIDE" className="px-3 py-2">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                  t.side === 'BUY'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-red-500/20 text-red-300'
                                }`}
                              >
                                {t.side}
                              </span>
                            </td>
                            <td data-label="FILL" className="px-3 py-2 text-center">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                  t.fillType === 'LIMIT'
                                    ? 'bg-sky-500/15 text-sky-300'
                                    : 'bg-amber-500/15 text-amber-200'
                                }`}
                              >
                                {t.fillType === 'LIMIT' ? `LIMIT +${t.waitBars}b` : 'MKT'}
                              </span>
                            </td>
                            <td
                              data-label="ENTRY → EXIT"
                              className="px-3 py-2 text-end text-[#d4d4d8] tabular-nums"
                            >
                              {fmt(t.entryPrice)} → {fmt(t.exitPrice)}
                            </td>
                            <td data-label="GATE" className="px-3 py-2 text-center text-[#a1a1aa]">
                              {t.gateScore}/6
                            </td>
                            <td data-label="OUTCOME" className="px-3 py-2 text-center text-[10px]">
                              {t.outcome}
                            </td>
                            <td
                              data-label="R"
                              className={`px-3 py-2 text-end font-bold tabular-nums ${
                                t.rMultiple >= 0 ? 'text-emerald-300' : 'text-red-300'
                              }`}
                            >
                              {t.rMultiple >= 0 ? '+' : ''}
                              {t.rMultiple}R
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <p className="text-[10px] text-[#71717a]">
                {isAr
                  ? 'المحاكاة تستخدم إغلاق الفريم الأكبر السببي فقط (دون استشراف مستقبلي) وتحسب تكلفة الانزلاق المختارة. النتائج التاريخية لا تضمن الأداء المستقبلي.'
                  : 'Simulation uses strictly closed HTF bars (zero look-ahead) and configured slippage. Past results do not guarantee future performance.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
