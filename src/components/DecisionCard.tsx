'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldAlert,
  Target,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { BRAND, type Lang } from '@/config/brand';
import type { SymbolId } from '@/lib/market/types';
import type { ActivePosition, SignalVerdict, SmcAnalysisResult } from '@/lib/smc/types';

interface DecisionCardProps {
  lang: Lang;
  symbol: SymbolId;
  analysis: SmcAnalysisResult;
  aiSource: 'gemini-helium' | 'deterministic-smc';
  aiLoading: boolean;
  onRefreshAi: () => void;
  activeStep: number; // 0=MODEL, 1..6=Steps, 7=RECAP
  onSelectStep: (step: number) => void;
  activePosition: ActivePosition | null;
  onTrackTrade: (custom?: {
    side: 'BUY' | 'SELL';
    entryPrice: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
  }) => void;
  onCloseTrade: () => void;
}

function fmt(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function verdictStyle(verdict: SignalVerdict) {
  switch (verdict) {
    case 'ENTER_BUY':
      return {
        badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50',
        bar: 'bg-emerald-400',
        icon: ArrowUpRight,
      };
    case 'ENTER_SELL':
      return {
        badge: 'bg-red-500/20 text-red-300 border-red-500/50',
        bar: 'bg-red-400',
        icon: ArrowDownRight,
      };
    case 'EXIT_PROFIT':
      return {
        badge: 'bg-emerald-500/25 text-emerald-200 border-emerald-400',
        bar: 'bg-emerald-400',
        icon: Target,
      };
    case 'EXIT_INVALIDATED':
      return {
        badge: 'bg-red-500/25 text-red-200 border-red-400',
        bar: 'bg-red-500',
        icon: ShieldAlert,
      };
    case 'HOLD_POSITION':
      return {
        badge: 'bg-sky-500/20 text-sky-300 border-sky-400/50',
        bar: 'bg-sky-400',
        icon: TrendingUp,
      };
    default:
      return {
        badge: 'bg-[#F5B82E]/15 text-[#F5B82E] border-[#F5B82E]/50',
        bar: 'bg-[#F5B82E]',
        icon: Clock,
      };
  }
}

export function DecisionCard({
  lang,
  symbol,
  analysis,
  aiSource,
  aiLoading,
  onRefreshAi,
  activeStep,
  onSelectStep,
  activePosition,
  onTrackTrade,
  onCloseTrade,
}: DecisionCardProps) {
  const isAr = lang === 'ar';
  const style = verdictStyle(analysis.verdict);
  const VerdictIcon = style.icon;
  const [showCustomEntry, setShowCustomEntry] = useState(false);
  const [customEntry, setCustomEntry] = useState('');
  const [customSl, setCustomSl] = useState('');
  const [customTp1, setCustomTp1] = useState('');
  const [customTp2, setCustomTp2] = useState('');

  const currentStep =
    activeStep >= 1 && activeStep <= 6 ? analysis.steps[activeStep - 1] : null;

  const progressWidth = Math.max(12, Math.round((activeStep / 7) * 100));

  const openCustomForm = () => {
    if (analysis.setup) {
      setCustomEntry(String(analysis.setup.entry));
      setCustomSl(String(analysis.setup.stopLoss));
      setCustomTp1(String(analysis.setup.tp1));
      setCustomTp2(String(analysis.setup.tp2));
    }
    setShowCustomEntry((v) => !v);
  };

  const submitCustomTrade = (e: React.FormEvent) => {
    e.preventDefault();
    const entry = Number(customEntry);
    const sl = Number(customSl);
    const tp1 = Number(customTp1);
    const tp2 = Number(customTp2);
    if (!entry || !sl || !tp1 || !tp2) return;
    onTrackTrade({
      side: analysis.setup?.side ?? (tp2 >= entry ? 'BUY' : 'SELL'),
      entryPrice: entry,
      stopLoss: sl,
      tp1,
      tp2,
    });
    setShowCustomEntry(false);
  };

  return (
    <div
      className="card-luxury relative overflow-hidden rounded-2xl"
      style={{
        borderInlineStart: '3px solid #F5B82E',
      }}
    >
      <div className="p-4 sm:p-5">
        {/* Verdict Header Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-extrabold tracking-wide ${style.badge}`}
            >
              <VerdictIcon className="h-4 w-4" />
              <span>
                {isAr ? analysis.actionTitleAr : analysis.actionTitleEn}
              </span>
            </span>

            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#26262b] bg-[#141416] px-2.5 py-1 font-mono text-[11px] text-[#a1a1aa]">
              <Bot className="h-3.5 w-3.5 text-[#F5B82E]" />
              <span>
                {aiSource === 'gemini-helium'
                  ? 'Gemini AI'
                  : isAr
                    ? 'محرك SMC'
                    : 'SMC Engine'}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-3">
            {/* Confidence Meter */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#a1a1aa]">
                {isAr ? 'الثقة' : 'Conf.'}
              </span>
              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#222227]">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${style.bar}`}
                  style={{ width: `${analysis.confidence}%` }}
                />
              </div>
              <span className="font-mono text-xs font-bold text-[#F5B82E] tabular-nums">
                {analysis.confidence}%
              </span>
            </div>

            <button
              type="button"
              onClick={onRefreshAi}
              disabled={aiLoading}
              className="flex items-center gap-1.5 rounded-lg border border-[#2c2c32] bg-[#141416] px-2.5 py-1.5 text-xs font-semibold text-white transition hover:border-[#F5B82E]/60 hover:text-[#F5B82E] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${aiLoading ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">
                {isAr ? 'تحليل AI' : 'AI Refresh'}
              </span>
            </button>
          </div>
        </div>

        {/* Exact Action Instruction Box */}
        <div className="mt-3.5 rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-3.5">
          <p className="text-sm leading-relaxed text-[#f4f4f5] font-medium">
            {isAr ? analysis.instructionAr : analysis.instructionEn}
          </p>
          <div className="mt-2 flex items-center gap-1.5 text-xs text-[#a1a1aa]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#F5B82E]" />
            <span>
              {isAr ? analysis.invalidationAr : analysis.invalidationEn}
            </span>
          </div>
        </div>

        {/* Step Navigation Tabs (MODEL, 01..06, RECAP) */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {[
            { idx: 0, label: 'MODEL' },
            { idx: 1, label: '01' },
            { idx: 2, label: '02' },
            { idx: 3, label: '03' },
            { idx: 4, label: '04' },
            { idx: 5, label: '05' },
            { idx: 6, label: '06' },
            { idx: 7, label: 'RECAP' },
          ].map((tab) => {
            const active = activeStep === tab.idx;
            const done =
              tab.idx >= 1 &&
              tab.idx <= 6 &&
              analysis.steps[tab.idx - 1]?.completed;
            return (
              <button
                key={tab.idx}
                type="button"
                onClick={() => onSelectStep(tab.idx)}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-bold transition cursor-pointer ${
                  active
                    ? 'border-[#F5B82E] bg-[#F5B82E] text-[#060606]'
                    : done
                      ? 'border-[#F5B82E]/35 bg-[#F5B82E]/[0.07] text-[#F5B82E] hover:border-[#F5B82E]/60'
                      : 'border-[#26262b] bg-[#121215] text-[#a1a1aa] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Dynamic Bottom Card Body */}
        <div className="mt-4">
          {activeStep === 0 && (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {analysis.recap.map((item) => (
                <div
                  key={item.code}
                  className="rounded-xl border border-[#222227] bg-[#101012] p-3"
                >
                  <div className="font-mono text-xs font-bold text-[#F5B82E]">
                    {item.code}
                  </div>
                  <div className="mt-1.5 text-sm font-bold text-white">
                    {isAr ? item.labelAr : item.labelEn}
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeStep >= 1 && activeStep <= 5 && currentStep && (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-3xl font-extrabold text-[#F5B82E]/25">
                    {currentStep.code}
                  </span>
                  <div>
                    <div className="font-mono text-[10px] tracking-widest text-[#F5B82E]">
                      {isAr ? currentStep.eyebrowAr : currentStep.eyebrowEn}
                    </div>
                    <h2 className="text-base font-bold text-white">
                      {isAr ? currentStep.titleAr : currentStep.titleEn}
                    </h2>
                  </div>
                </div>
                <ul className="mt-2.5 space-y-1.5 text-sm text-[#d4d4d8]">
                  {(isAr ? currentStep.bulletsAr : currentStep.bulletsEn).map(
                    (b, i) => (
                      <li key={i} className="flex items-start gap-2">
                        {currentStep.completed ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                        ) : (
                          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#71717a]" />
                        )}
                        <span>{b}</span>
                      </li>
                    ),
                  )}
                </ul>
              </div>
            </div>
          )}

          {activeStep === 6 && analysis.setup && (
            /* Exact Trade Setup Table matching video Step 06 */
            <div>
              <div className="flex items-center justify-between border-b border-[#1e1e22] pb-2.5">
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[11px] font-extrabold ${
                      analysis.setup.side === 'BUY'
                        ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                        : 'bg-red-500/20 text-red-300 ring-1 ring-red-500/40'
                    }`}
                  >
                    {analysis.setup.side}
                  </span>
                  <span className="font-mono text-sm font-bold text-white">
                    {symbol}
                  </span>
                </div>
                <div className="font-mono text-sm font-bold text-[#F5B82E] tabular-nums">
                  R:R 1 : {analysis.setup.riskReward}
                </div>
              </div>

              <div className="divide-y divide-[#1a1a1f]">
                {[
                  {
                    label: 'ENTRY',
                    price: analysis.setup.entry,
                    note: isAr
                      ? analysis.setup.entryRationaleAr
                      : analysis.setup.entryRationaleEn,
                  },
                  {
                    label: 'STOP',
                    price: analysis.setup.stopLoss,
                    note: isAr
                      ? analysis.setup.stopRationaleAr
                      : analysis.setup.stopRationaleEn,
                  },
                  {
                    label: 'TP 1',
                    price: analysis.setup.tp1,
                    note: isAr
                      ? analysis.setup.tp1RationaleAr
                      : analysis.setup.tp1RationaleEn,
                  },
                  {
                    label: 'TP 2',
                    price: analysis.setup.tp2,
                    note: isAr
                      ? analysis.setup.tp2RationaleAr
                      : analysis.setup.tp2RationaleEn,
                  },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="grid grid-cols-3 items-center py-2.5 text-sm"
                  >
                    <span className="font-mono text-xs font-semibold tracking-wider text-[#a1a1aa]">
                      {row.label}
                    </span>
                    <span className="text-center font-mono text-base font-bold text-[#F5B82E] tabular-nums">
                      {fmt(row.price)}
                    </span>
                    <span className="text-end font-mono text-[11px] font-medium text-[#d4d4d8]">
                      {row.note}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeStep === 7 && (
            /* RECAP Checklist matching video final screen */
            <div className="space-y-2.5">
              <div className="font-mono text-[10px] tracking-[0.18em] text-[#71717a] uppercase">
                RECAP · {BRAND.modelTag}
              </div>
              <div className="divide-y divide-[#1a1a1f]">
                {analysis.recap.map((item) => (
                  <div
                    key={item.code}
                    className="flex items-center justify-between py-2 text-sm"
                  >
                    <span className="font-mono text-xs font-bold text-[#F5B82E]">
                      {item.code}
                    </span>
                    <span className="font-semibold text-white">
                      {isAr ? item.labelAr : item.labelEn}
                    </span>
                  </div>
                ))}
              </div>
              <a
                href={BRAND.ctaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 block w-full rounded-xl bg-[#F5B82E] py-2.5 text-center font-mono text-sm font-extrabold text-[#060606] transition hover:bg-[#ffd059]"
              >
                {isAr ? BRAND.ctaLabelAr : BRAND.ctaLabelEn}
              </a>
            </div>
          )}
        </div>

        {/* Active Position Exit Monitor Bar */}
        <div className="mt-4 border-t border-[#1e1e22] pt-3.5">
          {!activePosition ? (
            <div>
              <div className="flex flex-wrap items-center gap-2">
                {analysis.setup && (
                  <button
                    type="button"
                    onClick={() => onTrackTrade()}
                    className="flex-1 rounded-xl bg-[#F5B82E] px-4 py-2.5 text-xs font-extrabold text-[#060606] transition hover:bg-[#ffd059] cursor-pointer sm:text-sm"
                  >
                    {isAr
                      ? `تتبع الصفقة (تم الدخول ${analysis.setup.side === 'BUY' ? 'شراء' : 'بيع'} @ ${fmt(analysis.setup.entry)})`
                      : `Track Entry (${analysis.setup.side} @ ${fmt(analysis.setup.entry)})`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={openCustomForm}
                  className="rounded-xl border border-[#2c2c32] bg-[#141416] px-3.5 py-2.5 text-xs font-semibold text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-white cursor-pointer"
                >
                  {isAr ? 'تعديل الأسعار يدوياً' : 'Custom Entry'}
                </button>
              </div>

              {showCustomEntry && (
                <form
                  onSubmit={submitCustomTrade}
                  className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-[#26262b] bg-[#09090b] p-3 sm:grid-cols-5"
                >
                  <input
                    type="number"
                    step="any"
                    required
                    value={customEntry}
                    onChange={(e) => setCustomEntry(e.target.value)}
                    placeholder="ENTRY"
                    className="rounded-lg border border-[#2c2c32] bg-[#141416] px-2.5 py-1.5 font-mono text-xs text-white focus:border-[#F5B82E] focus:outline-none"
                  />
                  <input
                    type="number"
                    step="any"
                    required
                    value={customSl}
                    onChange={(e) => setCustomSl(e.target.value)}
                    placeholder="SL"
                    className="rounded-lg border border-[#2c2c32] bg-[#141416] px-2.5 py-1.5 font-mono text-xs text-white focus:border-[#F5B82E] focus:outline-none"
                  />
                  <input
                    type="number"
                    step="any"
                    required
                    value={customTp1}
                    onChange={(e) => setCustomTp1(e.target.value)}
                    placeholder="TP1"
                    className="rounded-lg border border-[#2c2c32] bg-[#141416] px-2.5 py-1.5 font-mono text-xs text-white focus:border-[#F5B82E] focus:outline-none"
                  />
                  <input
                    type="number"
                    step="any"
                    required
                    value={customTp2}
                    onChange={(e) => setCustomTp2(e.target.value)}
                    placeholder="TP2"
                    className="rounded-lg border border-[#2c2c32] bg-[#141416] px-2.5 py-1.5 font-mono text-xs text-white focus:border-[#F5B82E] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="col-span-2 rounded-lg bg-[#F5B82E] px-3 py-1.5 text-xs font-bold text-[#060606] hover:bg-[#ffd059] cursor-pointer sm:col-span-1"
                  >
                    {isAr ? 'ابدأ المراقبة' : 'Monitor'}
                  </button>
                </form>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F5B82E]/40 bg-[#F5B82E]/[0.06] px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="rounded bg-[#F5B82E] px-2 py-0.5 font-mono font-extrabold text-[#060606]">
                  {activePosition.side}
                </span>
                <span className="font-mono text-[#e4e4e7] tabular-nums">
                  @ {fmt(activePosition.entryPrice)}
                </span>
                <span className="font-mono text-red-300 tabular-nums">
                  SL {fmt(activePosition.stopLoss)}
                </span>
                <span className="font-mono text-emerald-300 tabular-nums">
                  TP2 {fmt(activePosition.tp2)}
                </span>
                {analysis.positionMetrics && (
                  <span
                    dir="ltr"
                    className={`font-mono font-bold tabular-nums ${
                      analysis.positionMetrics.unrealizedPercent >= 0
                        ? 'text-emerald-400'
                        : 'text-red-400'
                    }`}
                  >
                    {analysis.positionMetrics.unrealizedPercent >= 0 ? '+' : ''}
                    {analysis.positionMetrics.unrealizedPercent.toFixed(2)}%
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onCloseTrade}
                className="rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1 text-xs font-bold text-red-200 transition hover:bg-red-500/25 cursor-pointer"
              >
                {isAr ? 'إغلاق الصفقة' : 'Close Trade'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Card Progress Bar */}
      <div className="h-[3px] w-full bg-[#18181b]">
        <div
          className="h-full bg-[#F5B82E] transition-all duration-500"
          style={{ width: `${progressWidth}%` }}
        />
      </div>
    </div>
  );
}
