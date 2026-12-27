'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  FlaskConical,
  History,
  Play,
  ShieldAlert,
  TrendingUp,
  Unlock,
  X,
} from 'lucide-react';
import type { Lang } from '@/config/brand';
import {
  runInstantSmcBacktest,
  type BacktestSummary,
} from '@/lib/backtest/smcBacktester';
import type {
  ClosedTradeRecord,
  JournalStats,
} from '@/lib/journal/analytics';
import type { Candle, SymbolId, Timeframe } from '@/lib/market/types';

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
}: JournalBacktestDrawerProps) {
  const isAr = lang === 'ar';
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<'journal' | 'backtest' | 'signals'>('journal');
  const [btResult, setBtResult] = useState<BacktestSummary | null>(null);
  const [signals, setSignals] = useState<
    Array<{
      id: number;
      symbol: string;
      timeframe: string;
      verdict: string;
      confidence: number | null;
      entry_price: number | string | null;
      stop_loss: number | string | null;
      tp2: number | string | null;
      risk_reward: number | string | null;
      headline_ar: string | null;
      headline_en: string | null;
      created_at: string;
    }>
  >([]);
  const [signalsLoading, setSignalsLoading] = useState(false);

  useEffect(() => {
    if (!open || tab !== 'signals') return;
    setSignalsLoading(true);
    void fetch('/api/signals?limit=30')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { signals?: typeof signals } | null) => {
        if (d?.signals) setSignals(d.signals);
      })
      .catch(() => {})
      .finally(() => setSignalsLoading(false));
  }, [open, tab]);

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
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="status-dialog m-auto max-w-2xl"
    >
      <div className="max-h-[88vh] overflow-y-auto p-5">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1e1e22] pb-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-[#F5B82E]" />
            <div>
              <h2 className="text-base font-bold text-white">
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
        <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setTab('journal')}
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
            onClick={() => setTab('backtest')}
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
            onClick={() => setTab('signals')}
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

        {/* TAB 3: SUPABASE SIGNAL AUDIT FEED */}
        {tab === 'signals' && (
          <div className="mt-4 space-y-2.5">
            {signalsLoading ? (
              <div className="rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-5 text-center text-xs text-[#a1a1aa]">
                {isAr ? 'جاري تحميل سجل التوصيات...' : 'Loading signal audit feed...'}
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
                  return (
                    <div
                      key={sig.id}
                      className="rounded-xl border border-[#1e1e22] bg-[#0d0d11] p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-mono text-[11px]">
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
