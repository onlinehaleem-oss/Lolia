'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  FlaskConical,
  History,
  Loader2,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Unlock,
  X,
} from 'lucide-react';
import type { Lang } from '@/config/brand';
import type { StrategyModule } from '@/lib/knowledge/types';
import type {
  AccuracyScoreboard,
  GradedSignalRow,
} from '@/lib/journal/signalGrader';
import {
  runInstantSmcBacktest,
  type BacktestSummary,
} from '@/lib/backtest/smcBacktester';
import type {
  ClosedTradeRecord,
  JournalStats,
} from '@/lib/journal/analytics';
import type { Candle, SymbolId, Timeframe } from '@/lib/market/types';
import { loadUiTabs, updateUiTabsClient } from '@/lib/prefs/viewPrefs';

interface CoachReport {
  ok: boolean;
  provider: string;
  model: string;
  latencyMs: number;
  diagnosisAr: string;
  diagnosisEn: string;
  weakSpots: string[];
  strengths: string[];
  suggestedRule: {
    title: string;
    titleAr: string;
    assetScope: 'ALL' | 'XAUUSD' | 'BTCUSDT';
    regimeScope: 'ALL' | 'TRENDING' | 'RANGING' | 'VOLATILITY_SHOCK';
    rules: string;
    priority: number;
  };
}

interface JournalBacktestDrawerProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  symbol: SymbolId;
  timeframe: Timeframe;
  candles: Candle[];
  closedTrades: ClosedTradeRecord[];
  stats: JournalStats;
  killSwitchBypassed: boolean;
  onToggleBypassKillSwitch: () => void;
  onOpenStudio?: () => void;
  strategies?: StrategyModule[];
  onAddSuggestedRule?: (
    item: Omit<StrategyModule, 'id' | 'enabled' | 'builtin'>,
  ) => void;
}

function fmt(v: number): string {
  return v.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function MiniEquityCurve({ points }: { points: number[] }) {
  const width = 460;
  const height = 88;
  const pad = 8;

  if (points.length < 2) {
    return (
      <div className="flex h-[88px] items-center justify-center rounded-xl border border-[#1e1e22] bg-[#0a0a0c] text-xs text-[#71717a]">
        —
      </div>
    );
  }

  const min = Math.min(...points, 0);
  const max = Math.max(...points, 1);
  const span = Math.max(max - min, 1);

  const coords = points.map((p, i) => {
    const x = pad + (i / (points.length - 1)) * (width - pad * 2);
    const y = height - pad - ((p - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const zeroY = height - pad - ((0 - min) / span) * (height - pad * 2);
  const lastVal = points[points.length - 1];
  const stroke = lastVal >= 0 ? '#10b981' : '#ef4444';

  return (
    <div className="rounded-xl border border-[#1e1e22] bg-[#09090b] p-2.5" dir="ltr">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[88px] w-full overflow-visible"
        aria-label="Equity curve in R-multiples"
      >
        <line
          x1={pad}
          y1={zeroY}
          x2={width - pad}
          y2={zeroY}
          stroke="#27272a"
          strokeDasharray="4 4"
        />
        <polyline
          fill="none"
          stroke={stroke}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={coords.join(' ')}
        />
      </svg>
    </div>
  );
}

export function JournalBacktestDrawer({
  open,
  onClose,
  lang,
  symbol,
  timeframe,
  candles,
  closedTrades,
  stats,
  killSwitchBypassed,
  onToggleBypassKillSwitch,
  onOpenStudio,
  strategies = [],
  onAddSuggestedRule,
}: JournalBacktestDrawerProps) {
  const isAr = lang === 'ar';
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointerDownOnBackdropRef = useRef(false);
  const [tab, setTab] = useState<'journal' | 'backtest' | 'signals'>('journal');
  const handleSelectTab = (next: 'journal' | 'backtest' | 'signals') => {
    setTab(next);
    updateUiTabsClient({ journalTab: next });
  };
  useEffect(() => {
    setTab(loadUiTabs().journalTab);
  }, []);
  const [btResult, setBtResult] = useState<BacktestSummary | null>(null);
  const [signals, setSignals] = useState<GradedSignalRow[]>([]);
  const [scoreboard, setScoreboard] = useState<AccuracyScoreboard | null>(null);
  const [signalsLoading, setSignalsLoading] = useState(false);
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [coachReport, setCoachReport] = useState<CoachReport | null>(null);
  const [ruleAdded, setRuleAdded] = useState(false);

  // Clear instant backtest summary when symbol or timeframe changes
  useEffect(() => {
    setBtResult(null);
  }, [symbol, timeframe]);

  // Load graded signals whenever the drawer opens so AI Coach always sees live signals
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setSignalsLoading(true);
    void fetch('/api/signals?limit=200&grade=1', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          d: {
            signals?: GradedSignalRow[];
            scoreboard?: AccuracyScoreboard | null;
          } | null,
        ) => {
          if (controller.signal.aborted) return;
          if (d?.signals) setSignals(d.signals);
          if (d?.scoreboard !== undefined) setScoreboard(d.scoreboard);
        },
      )
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setSignalsLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [open]);

  const handleRunCoach = async () => {
    setCoachLoading(true);
    setCoachError(null);
    setRuleAdded(false);
    try {
      const res = await fetch('/api/ai/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lang,
          symbol,
          closedTrades: closedTrades.slice(0, 30).map((t) => ({
            symbol: t.symbol,
            timeframe: t.timeframe,
            side: t.side,
            rMultiple: t.rMultiple,
            entryPrice: t.entryPrice,
            exitPrice: t.exitPrice,
            closedAt: t.closedAt,
          })),
          gradedSignals: signals.slice(0, 30).map((s) => ({
            symbol: s.symbol,
            timeframe: s.timeframe,
            verdict: s.verdict,
            gradeStatus: s.gradeStatus,
            rMultiple: s.rMultiple,
            confidence: s.confidence,
          })),
          scoreboard: scoreboard
            ? {
                gradedCount: scoreboard.gradedCount,
                winRate: scoreboard.winRate,
                tp1HitRate: scoreboard.tp1HitRate,
                netR: scoreboard.netR,
                avgR: scoreboard.avgR,
              }
            : null,
          activeStrategies: strategies
            .filter((s) => s.enabled)
            .slice(0, 12)
            .map((s) => (isAr ? s.titleAr : s.title)),
        }),
      });
      if (!res.ok) {
        setCoachError(isAr ? 'تعذر تشغيل تدقيق الذكاء' : 'Failed to run AI coach');
        return;
      }
      const data = (await res.json()) as CoachReport;
      if (data.ok) setCoachReport(data);
      else setCoachError(isAr ? 'استجابة غير صالحة' : 'Invalid coach response');
    } catch {
      setCoachError(isAr ? 'خطأ في الاتصال بالخادم' : 'Network error');
    } finally {
      setCoachLoading(false);
    }
  };

  const handleInjectSuggestedRule = () => {
    if (!coachReport || !onAddSuggestedRule || ruleAdded) return;
    onAddSuggestedRule({
      title: coachReport.suggestedRule.title,
      titleAr: coachReport.suggestedRule.titleAr,
      sourceType: 'custom',
      sourceRef: 'AI Coach Audit',
      assetScope: coachReport.suggestedRule.assetScope,
      regimeScope: coachReport.suggestedRule.regimeScope,
      rules: coachReport.suggestedRule.rules,
      priority: coachReport.suggestedRule.priority,
    });
    setRuleAdded(true);
  };

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  const handleRunBacktest = () => {
    if (candles.length < 35) return;
    setBtResult(runInstantSmcBacktest(candles, symbol));
  };

  const recentTrades = useMemo(
    () => [...closedTrades].sort((a, b) => b.closedAt - a.closedAt).slice(0, 30),
    [closedTrades],
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="journal-drawer-title"
      onClose={onClose}
      onPointerDown={(e) => {
        pointerDownOnBackdropRef.current = e.target === dialogRef.current;
      }}
      onClick={(e) => {
        if (pointerDownOnBackdropRef.current && e.target === dialogRef.current) onClose();
        pointerDownOnBackdropRef.current = false;
      }}
      className="status-dialog m-auto max-w-2xl"
    >
      <div className="max-h-[88dvh] overflow-y-auto p-5">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1e1e22] pb-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-[#F5B82E]" />
            <div>
              <h2 id="journal-drawer-title" className="text-base font-bold text-white">
                {isAr
                  ? 'سجل الصفقات واختبار الاستراتيجية'
                  : 'Trade Journal & Instant Backtest'}
              </h2>
              <p className="text-[11px] text-[#a1a1aa]">
                {isAr
                  ? 'تحليل R-Multiple، مفتاح إيقاف الخسارة اليومي (-2R)، واختبار سريع على الشموع الحية'
                  : 'R-Multiple analytics, daily -2R kill-switch, and historical SMC backtester'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#a1a1aa] hover:bg-[#1e1e22] hover:text-white cursor-pointer"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label={isAr ? 'أقسام سجل الصفقات' : 'Journal drawer tabs'}
          className="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-1 text-xs font-bold"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'journal'}
            onClick={() => handleSelectTab('journal')}
            className={`rounded-lg py-2 transition cursor-pointer ${
              tab === 'journal'
                ? 'bg-[#F5B82E] text-[#060606]'
                : 'text-[#a1a1aa] hover:text-white'
            }`}
          >
            {isAr ? 'الأداء والسجل' : 'Journal'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'backtest'}
            onClick={() => handleSelectTab('backtest')}
            className={`rounded-lg py-2 transition cursor-pointer ${
              tab === 'backtest'
                ? 'bg-[#F5B82E] text-[#060606]'
                : 'text-[#a1a1aa] hover:text-white'
            }`}
          >
            {isAr ? 'اختبار الاستراتيجية' : 'Backtest'}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'signals'}
            onClick={() => handleSelectTab('signals')}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-2 transition cursor-pointer ${
              tab === 'signals'
                ? 'bg-[#F5B82E] text-[#060606]'
                : 'text-[#a1a1aa] hover:text-white'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>{isAr ? 'سجل التوصيات' : 'Signals'}</span>
          </button>
        </div>

        {/* TAB 1: JOURNAL & KILL-SWITCH */}
        {tab === 'journal' && (
          <div className="mt-4 space-y-3.5">
            {stats.dailyLossLocked && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" />
                  <span>
                    {killSwitchBypassed
                      ? isAr
                        ? 'تنبيه: تم تجاوز قفل الخسارة اليومية يدوياً (-2R) — تداول بحذر.'
                        : 'Warning: Daily -2R kill-switch bypassed manually.'
                      : isAr
                        ? 'تم تفعيل قفل الخسارة اليومية (-2R): الدخول محظور لحماية الحساب.'
                        : 'Daily -2R kill-switch active: fresh entries blocked today.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onToggleBypassKillSwitch}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-400/50 bg-red-500/20 px-2.5 py-1 font-mono text-[10px] font-bold text-white hover:bg-red-500/30 cursor-pointer"
                >
                  <Unlock className="h-3 w-3" />
                  {killSwitchBypassed
                    ? isAr
                      ? 'إعادة القفل'
                      : 'Re-lock'
                    : isAr
                      ? 'فك يدوي'
                      : 'Unlock'}
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                {
                  label: isAr ? 'نسبة النجاح' : 'Win Rate',
                  val: `${stats.winRate}%`,
                  sub: `${stats.wins}W / ${stats.losses}L`,
                  cls: stats.winRate >= 50 ? 'text-emerald-300' : 'text-white',
                },
                {
                  label: isAr ? 'صافي الأداء' : 'Net R',
                  val: `${stats.totalR >= 0 ? '+' : ''}${stats.totalR}R`,
                  sub: `Exp ${stats.expectancyR >= 0 ? '+' : ''}${stats.expectancyR}R`,
                  cls: stats.totalR >= 0 ? 'text-emerald-300' : 'text-red-300',
                },
                {
                  label: isAr ? 'معامل الربح' : 'Profit Factor',
                  val: stats.profitFactor.toFixed(2),
                  sub: `${stats.totalTrades} ${isAr ? 'صفقة' : 'trades'}`,
                  cls: stats.profitFactor >= 1.3 ? 'text-[#F5B82E]' : 'text-white',
                },
                {
                  label: isAr ? 'أداء اليوم' : 'Today R',
                  val: `${stats.todayR >= 0 ? '+' : ''}${stats.todayR}R`,
                  sub: isAr ? 'الحد: -2.0R' : 'Limit: -2.0R',
                  cls: stats.dailyLossLocked
                    ? 'text-red-400'
                    : stats.todayR >= 0
                      ? 'text-emerald-300'
                      : 'text-amber-300',
                },
              ].map((k) => (
                <div
                  key={k.label}
                  className="rounded-xl border border-[#1e1e22] bg-[#101013] p-3"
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

            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[#d4d4d8]">
                <TrendingUp className="h-3.5 w-3.5 text-[#F5B82E]" />
                {isAr ? 'منحنى الرصيد التراكمي (R-Multiple)' : 'Cumulative Equity Curve (R)'}
              </div>
              <MiniEquityCurve points={stats.equityCurveR} />
            </div>

            {/* AI Accuracy Coach Audit */}
            <div className="rounded-xl border border-[#F5B82E]/30 bg-[#101015] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Sparkles className="h-4 w-4 text-[#F5B82E]" />
                  <span>
                    {isAr
                      ? 'تدقيق الدقة بالذكاء (AI Coach)'
                      : 'AI Accuracy Coach Audit'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRunCoach()}
                  disabled={coachLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B82E] px-3 py-1.5 text-[11px] font-extrabold text-[#060606] hover:bg-[#ffd059] disabled:opacity-50 cursor-pointer"
                >
                  {coachLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {coachLoading
                      ? isAr
                        ? 'جاري التدقيق...'
                        : 'Auditing...'
                      : isAr
                        ? 'تدقيق الدقة بالذكاء'
                        : 'Run AI Audit'}
                  </span>
                </button>
              </div>
              {coachError && (
                <p className="mt-2 text-[11px] text-red-300">{coachError}</p>
              )}
              {coachReport && (
                <div className="mt-3 space-y-2.5 border-t border-[#1e1e22] pt-2.5 text-[11px]">
                  <div className="flex items-center justify-between font-mono text-[10px] text-[#71717a]" dir="ltr">
                    <span>
                      {coachReport.provider.toUpperCase()} · {coachReport.model}
                    </span>
                    <span>{coachReport.latencyMs}ms</span>
                  </div>
                  <p className="leading-relaxed text-[#e4e4e7]">
                    {isAr ? coachReport.diagnosisAr : coachReport.diagnosisEn}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2">
                      <div className="mb-1 text-[10px] font-bold text-emerald-300">
                        {isAr ? 'نقاط القوة' : 'Strengths'}
                      </div>
                      <ul className="space-y-1 text-[#d4d4d8]">
                        {coachReport.strengths.map((s, idx) => (
                          <li key={idx}>• {s}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-2">
                      <div className="mb-1 text-[10px] font-bold text-amber-300">
                        {isAr ? 'نقاط التحسين' : 'Weak Spots'}
                      </div>
                      <ul className="space-y-1 text-[#d4d4d8]">
                        {coachReport.weakSpots.map((w, idx) => (
                          <li key={idx}>• {w}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#F5B82E]/35 bg-[#F5B82E]/10 p-2.5">
                    <div className="font-bold text-[#F5B82E]">
                      {isAr
                        ? coachReport.suggestedRule.titleAr
                        : coachReport.suggestedRule.title}
                    </div>
                    <pre className="mt-1 whitespace-pre-wrap font-sans text-[11px] text-[#e4e4e7]">
                      {coachReport.suggestedRule.rules}
                    </pre>
                    {onAddSuggestedRule && (
                      <button
                        type="button"
                        onClick={handleInjectSuggestedRule}
                        disabled={ruleAdded}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#F5B82E]/50 bg-[#09090b] px-3 py-1.5 text-[11px] font-bold text-[#F5B82E] hover:bg-[#F5B82E] hover:text-[#060606] disabled:opacity-60 cursor-pointer"
                      >
                        {ruleAdded ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {ruleAdded
                            ? isAr
                              ? 'تمت الإضافة لعقل الذكاء'
                              : 'Added to AI Brain'
                            : isAr
                              ? 'إضافة القاعدة المقترحة لعقل الذكاء'
                              : 'Add Suggested Rule to AI Brain'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div>
              <div className="mb-1.5 text-xs font-bold text-[#d4d4d8]">
                {isAr ? 'آخر الصفقات المغلقة' : 'Recent Closed Trades'}
              </div>
              {recentTrades.length === 0 ? (
                <div className="rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-5 text-center text-xs text-[#a1a1aa]">
                  {isAr
                    ? 'لا توجد صفقات مغلقة بعد — عند تتبّع صفقة وإغلاقها سيظهر أداؤها هنا تلقائياً.'
                    : 'No closed trades yet — track and close a trade to build your live journal.'}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[#1e1e22]">
                  <table className="w-full text-start font-mono text-[11px]" dir="ltr">
                    <thead className="bg-[#111114] text-[#a1a1aa]">
                      <tr>
                        <th className="px-3 py-2 text-start">PAIR</th>
                        <th className="px-3 py-2 text-start">SIDE</th>
                        <th className="px-3 py-2 text-end">ENTRY → EXIT</th>
                        <th className="px-3 py-2 text-end">R</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#18181c] bg-[#09090b]">
                      {recentTrades.map((t) => (
                        <tr key={t.id}>
                          <td className="px-3 py-2 font-bold text-white">
                            {t.symbol === 'XAUUSD' ? 'GOLD' : 'BTC'} · {t.timeframe}
                          </td>
                          <td className="px-3 py-2">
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
                          <td className="px-3 py-2 text-end text-[#d4d4d8] tabular-nums">
                            {fmt(t.entryPrice)} → {fmt(t.exitPrice)}
                          </td>
                          <td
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
              )}
            </div>
          </div>
        )}

        {/* TAB 2: INSTANT BACKTESTER */}
        {tab === 'backtest' && (
          <div className="mt-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-3">
              <div className="text-xs text-[#d4d4d8]">
                <div className="font-bold text-white">
                  {isAr
                    ? `اختبار محرك SMC على ${candles.length} شمعة (${symbol} · ${timeframe.toUpperCase()})`
                    : `Backtest SMC Engine on ${candles.length} bars (${symbol} · ${timeframe.toUpperCase()})`}
                </div>
                <div className="mt-0.5 text-[11px] text-[#a1a1aa]">
                  {isAr
                    ? 'يحاكي الدخول الفعلي مع حجز نصف الربح عند TP1 ونقل الستوب للدخول.'
                    : 'Simulates strict entries with 50% partial at TP1 + breakeven SL shift.'}
                </div>
              </div>
              <button
                type="button"
                onClick={handleRunBacktest}
                disabled={candles.length < 35}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B82E] px-3.5 py-2 text-xs font-extrabold text-[#060606] hover:bg-[#ffd059] disabled:opacity-50 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" />
                {isAr ? 'تشغيل الاختبار الآن' : 'Run Backtest'}
              </button>
            </div>

            {onOpenStudio && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenStudio();
                }}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/45 bg-emerald-500/10 px-4 py-2 text-xs font-extrabold text-emerald-300 transition hover:bg-emerald-500/20 cursor-pointer"
              >
                <FlaskConical className="h-4 w-4" />
                <span>
                  {isAr
                    ? 'فتح مختبر الاختبار المتقدّم (500–1000 شمعة + فلاتر الاستراتيجيات)'
                    : 'Open Advanced Backtest Studio (500–1000 bars + Filters)'}
                </span>
              </button>
            )}

            {btResult && (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    {
                      label: isAr ? 'الصفقات' : 'Trades',
                      val: String(btResult.totalTrades),
                      sub: `${btResult.wins}W / ${btResult.losses}L`,
                      cls: 'text-white',
                    },
                    {
                      label: isAr ? 'نسبة النجاح' : 'Win Rate',
                      val: `${btResult.winRate}%`,
                      sub: `${btResult.barsScanned} bars`,
                      cls: btResult.winRate >= 50 ? 'text-emerald-300' : 'text-amber-300',
                    },
                    {
                      label: isAr ? 'صافي العائد' : 'Net R',
                      val: `${btResult.netR >= 0 ? '+' : ''}${btResult.netR}R`,
                      sub: `PF ${btResult.profitFactor}`,
                      cls: btResult.netR >= 0 ? 'text-emerald-300' : 'text-red-300',
                    },
                    {
                      label: isAr ? 'أقصى تراجع' : 'Max DD',
                      val: `-${btResult.maxDrawdownR}R`,
                      sub: isAr ? 'إدارة مخاطر' : 'Peak-to-trough',
                      cls: 'text-amber-300',
                    },
                  ].map((k) => (
                    <div
                      key={k.label}
                      className="rounded-xl border border-[#1e1e22] bg-[#101013] p-3"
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

                {btResult.trades.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-4 text-xs text-[#a1a1aa]">
                    <Activity className="h-4 w-4 text-[#F5B82E]" />
                    <span>
                      {isAr
                        ? 'لم تكتمل شروط دخول صارمة (75%+ SMC + البوابة) داخل هذه الفترة — جرّب فريم M15 أو H1.'
                        : 'No strict entries (75%+ SMC + Gate) fired in this window — try M15 or H1.'}
                    </span>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#1e1e22]">
                    <table className="w-full font-mono text-[11px]" dir="ltr">
                      <thead className="bg-[#111114] text-[#a1a1aa]">
                        <tr>
                          <th className="px-3 py-2 text-start">SIDE</th>
                          <th className="px-3 py-2 text-end">ENTRY</th>
                          <th className="px-3 py-2 text-end">EXIT</th>
                          <th className="px-3 py-2 text-center">OUTCOME</th>
                          <th className="px-3 py-2 text-end">R</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#18181c] bg-[#09090b]">
                        {btResult.trades.slice(0, 15).map((t, idx) => (
                          <tr key={`${t.time}-${idx}`}>
                            <td className="px-3 py-2">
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
                            <td className="px-3 py-2 text-end text-[#d4d4d8] tabular-nums">
                              {fmt(t.entryPrice)}
                            </td>
                            <td className="px-3 py-2 text-end text-[#d4d4d8] tabular-nums">
                              {fmt(t.exitPrice)}
                            </td>
                            <td className="px-3 py-2 text-center text-[10px] text-[#a1a1aa]">
                              {t.outcome}
                            </td>
                            <td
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
                )}

                <p className="text-[10px] text-[#71717a]">
                  {isAr
                    ? 'الأداء التاريخي لا يضمن النتائج المستقبلية (لا يشمل السبريد أو الانزلاق السعري).'
                    : 'Historical simulation excludes spreads/slippage and does not guarantee future results.'}
                </p>
              </>
            )}
          </div>
        )}

        {/* TAB 3: SUPABASE SIGNAL AUDIT FEED + LIVE VERIFIED ACCURACY */}
        {tab === 'signals' && (
          <div className="mt-4 space-y-3">
            {scoreboard && (
              <div className="space-y-2.5">
                {/* Forward Test Sample Progress (N / 200) */}
                <div className="rounded-xl border border-[#24242d] bg-[#0b0b10] p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#F5B82E]">
                      {isAr
                        ? 'تقدّم عيّنة الاختبار الأمامي (بعد التكاليف)'
                        : 'Forward-Test Sample Progress (Net of Costs)'}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-white" dir="ltr">
                      {scoreboard.gradedCount} / {scoreboard.forwardSampleTarget}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#1a1a22]">
                    <div
                      className={`h-full rounded-full transition-all ${
                        scoreboard.gradedCount >= scoreboard.forwardSampleTarget
                          ? 'bg-emerald-400'
                          : scoreboard.gradedCount >= 30
                            ? 'bg-[#F5B82E]'
                            : 'bg-sky-400'
                      }`}
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (scoreboard.gradedCount /
                              Math.max(1, scoreboard.forwardSampleTarget)) *
                              100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                  {scoreboard.gradedCount < 30 && (
                    <p className="mt-1.5 text-[11px] text-amber-200/90">
                      {isAr
                        ? `عيّنة غير كافية للاستنتاج الإحصائي (${scoreboard.gradedCount} صفقة منتهية فقط) — اترك السجل يجمع 200 صفقة قبل الحكم على الدقة.`
                        : `Insufficient sample (${scoreboard.gradedCount} resolved) — collect 200 forward-logged trades before judging accuracy.`}
                    </p>
                  )}
                </div>

                {/* Expectancy-First Scoreboard */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    {
                      label: isAr ? 'التوقع / صفقة (صافي)' : 'Expectancy (Net)',
                      val: `${scoreboard.avgR >= 0 ? '+' : ''}${scoreboard.avgR}R`,
                      sub: `t=${scoreboard.tStat} · p=${scoreboard.pValue}`,
                      cls:
                        scoreboard.avgR > 0
                          ? 'text-emerald-300'
                          : scoreboard.avgR < 0
                            ? 'text-red-300'
                            : 'text-white',
                    },
                    {
                      label: isAr ? 'نسبة النجاح + CI 95%' : 'Win Rate [95% CI]',
                      val: `${scoreboard.winRate}%`,
                      sub:
                        scoreboard.gradedCount > 0
                          ? `[${scoreboard.winRateCi95.lowerPct}%–${scoreboard.winRateCi95.upperPct}%] n=${scoreboard.gradedCount}`
                          : 'n=0',
                      cls:
                        scoreboard.gradedCount < 30
                          ? 'text-[#a1a1aa]'
                          : scoreboard.winRate >= 50
                            ? 'text-emerald-300'
                            : 'text-amber-300',
                    },
                    {
                      label: isAr ? 'TP2 مقابل TP1→BE' : 'TP2 vs TP1→BE',
                      val: `${scoreboard.tp2Count} / ${scoreboard.tp1BeCount}`,
                      sub: `SL ${scoreboard.losses} · Open ${scoreboard.openCount}`,
                      cls: 'text-[#F5B82E]',
                    },
                    {
                      label: isAr ? 'صافي R (Raw ECN)' : 'Net R (Net)',
                      val: `${scoreboard.netR >= 0 ? '+' : ''}${scoreboard.netR}R`,
                      sub: `${scoreboard.totalActionable} ${isAr ? 'مُسجّلة' : 'logged'}`,
                      cls:
                        scoreboard.netR > 0
                          ? 'text-emerald-300'
                          : scoreboard.netR < 0
                            ? 'text-red-300'
                            : 'text-white',
                    },
                  ].map((k) => (
                    <div
                      key={k.label}
                      className="rounded-xl border border-[#1e1e22] bg-[#101013] p-2.5"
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
              </div>
            )}

            {signalsLoading ? (
              <div className="rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-5 text-center text-xs text-[#a1a1aa]">
                {isAr ? 'جاري تقييم وتحميل سجل التوصيات...' : 'Grading & loading signal audit feed...'}
              </div>
            ) : signals.length === 0 ? (
              <div className="rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-5 text-center text-xs text-[#a1a1aa]">
                {isAr
                  ? 'لا توجد توصيات مسجلة في Supabase بعد.'
                  : 'No logged signal snapshots in Supabase yet.'}
              </div>
            ) : (
              <div className="space-y-2">
                {signals.map((sig) => {
                  const isBuy = sig.verdict === 'ENTER_BUY';
                  const isSell = sig.verdict === 'ENTER_SELL';
                  const pill =
                    sig.gradeStatus === 'HIT_TP2'
                      ? {
                          label: 'HIT TP2',
                          cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
                        }
                      : sig.gradeStatus === 'HIT_TP1'
                        ? {
                            label: 'HIT TP1',
                            cls: 'bg-[#F5B82E]/20 text-[#F5B82E] border-[#F5B82E]/40',
                          }
                        : sig.gradeStatus === 'HIT_SL'
                          ? {
                              label: 'HIT SL',
                              cls: 'bg-red-500/20 text-red-300 border-red-500/40',
                            }
                          : sig.gradeStatus === 'OPEN'
                            ? {
                                label: 'OPEN',
                                cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
                              }
                            : null;
                  return (
                    <div
                      key={sig.id}
                      className="rounded-xl border border-[#1e1e22] bg-[#0d0d11] p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                          <span className="font-bold text-white">
                            {sig.symbol === 'XAUUSD' ? 'GOLD' : 'BTC'} ·{' '}
                            {sig.timeframe.toUpperCase()}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                              isBuy
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : isSell
                                  ? 'bg-red-500/20 text-red-300'
                                  : 'bg-[#F5B82E]/15 text-[#F5B82E]'
                            }`}
                          >
                            {sig.verdict}
                          </span>
                          {pill && (
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[9px] font-bold ${pill.cls}`}
                            >
                              {pill.label}
                              {sig.rMultiple !== null
                                ? ` · ${sig.rMultiple >= 0 ? '+' : ''}${sig.rMultiple}R`
                                : ''}
                            </span>
                          )}
                          {sig.confidence !== null && (
                            <span className="text-[#a1a1aa]">{sig.confidence}%</span>
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-[#71717a]" dir="ltr">
                          {new Date(sig.created_at).toLocaleString('en-GB', {
                            month: 'short',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-[#d4d4d8]">
                        {isAr ? sig.headline_ar : sig.headline_en}
                      </div>
                      {sig.entry_price !== null && (
                        <div
                          className="mt-1.5 flex flex-wrap gap-3 font-mono text-[10px] text-[#a1a1aa] tabular-nums"
                          dir="ltr"
                        >
                          <span>E {fmt(Number(sig.entry_price))}</span>
                          {sig.stop_loss !== null && (
                            <span className="text-red-300/90">
                              SL {fmt(Number(sig.stop_loss))}
                            </span>
                          )}
                          {sig.tp2 !== null && (
                            <span className="text-emerald-300/90">
                              TP2 {fmt(Number(sig.tp2))}
                            </span>
                          )}
                          {sig.risk_reward !== null && (
                            <span className="text-[#F5B82E]">
                              R:R 1:{sig.risk_reward}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
