'use client';

import React from 'react';
import {
  Activity,
  AlertTriangle,
  Compass,
  Globe2,
  Layers,
  ShieldCheck,
  Timer,
} from 'lucide-react';
import type { Lang } from '@/config/brand';
import type { MacroIntelResponse } from '@/lib/market/macroIntel';
import type { SmcAnalysisResult } from '@/lib/smc/types';
import { KillzoneTimelineBar } from './DecisionVisuals';

interface MarketIntelStripProps {
  lang: Lang;
  analysis: SmcAnalysisResult;
  macroIntel?: MacroIntelResponse | null;
}

function fmt(v: number | null): string {
  if (v === null) return '—';
  return v.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function MarketIntelStrip({
  lang,
  analysis,
  macroIntel,
}: MarketIntelStripProps) {
  const isAr = lang === 'ar';
  const { regime, session, htfBias, disciplineGate } = analysis;
  const pd = analysis.structure.premiumDiscount;

  const regimeLabel =
    regime.regime === 'TRENDING_BULL'
      ? isAr
        ? 'اتجاه صاعد'
        : 'Bull Trend'
      : regime.regime === 'TRENDING_BEAR'
        ? isAr
          ? 'اتجاه هابط'
          : 'Bear Trend'
        : regime.regime === 'VOLATILITY_SHOCK'
          ? isAr
            ? 'صدمة تقلب'
            : 'Vol Shock'
          : isAr
            ? 'نطاق عرضي'
            : 'Ranging';

  const volLabel =
    regime.volatilityState === 'CRITICAL_SHOCK'
      ? isAr
        ? 'خطر'
        : 'SHOCK'
      : regime.volatilityState === 'HIGH_VOLATILITY'
        ? isAr
          ? 'عالٍ'
          : 'HIGH'
        : isAr
          ? 'مستقر'
          : 'NORMAL';

  const htfLabel = !htfBias
    ? isAr
      ? 'الفريم الحالي'
      : 'Local TF'
    : htfBias.bias === 'BULLISH'
      ? isAr
        ? `${htfBias.timeframe.toUpperCase()} صاعد`
        : `${htfBias.timeframe.toUpperCase()} Bullish`
      : htfBias.bias === 'BEARISH'
        ? isAr
          ? `${htfBias.timeframe.toUpperCase()} هابط`
          : `${htfBias.timeframe.toUpperCase()} Bearish`
        : isAr
          ? `${htfBias.timeframe.toUpperCase()} عرضي`
          : `${htfBias.timeframe.toUpperCase()} Range`;

  const sweepText =
    session.asianSweep === 'SWEPT_LOW_BULLISH'
      ? isAr
        ? 'تم سحب قاع آسيا ↑'
        : 'Swept Asian Low ↑'
      : session.asianSweep === 'SWEPT_HIGH_BEARISH'
        ? isAr
          ? 'تم سحب قمة آسيا ↓'
          : 'Swept Asian High ↓'
        : session.asianHigh && session.asianLow
          ? `H ${fmt(session.asianHigh)} · L ${fmt(session.asianLow)}`
          : isAr
            ? 'قيد بناء النطاق'
            : 'Building range';

  const news = macroIntel?.news;
  const goldMacro = macroIntel?.goldMacro;
  const btcDeriv = macroIntel?.btcDerivatives;
  const mtfMatrix = macroIntel?.mtfMatrix ?? [];

  return (
    <div className="space-y-2.5">
      {/* Institutional Macro, News Shield, Order Flow & MTF Ribbon */}
      {(macroIntel || pd) && (
        <div className="card-luxury flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px]">
          {/* MTF Matrix */}
          {mtfMatrix.length > 0 && (
            <div className="flex items-center gap-1" dir="ltr">
              <Layers className="me-0.5 h-3.5 w-3.5 text-[#F5B82E]" />
              {mtfMatrix.map((m) => (
                <span
                  key={m.timeframe}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                    m.bias === 'BULLISH'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : m.bias === 'BEARISH'
                        ? 'bg-red-500/20 text-red-300'
                        : 'bg-[#1e1e22] text-[#a1a1aa]'
                  }`}
                >
                  {m.timeframe.toUpperCase()}{' '}
                  {m.bias === 'BULLISH' ? '↑' : m.bias === 'BEARISH' ? '↓' : '→'}
                </span>
              ))}
            </div>
          )}

          {/* USD News Filter */}
          {news && (
            <div
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 font-semibold ${
                news.blackoutActive
                  ? 'border-red-500/60 bg-red-500/15 text-red-200 animate-pulse-soft'
                  : 'border-[#26262d] bg-[#0e0e12] text-[#d4d4d8]'
              }`}
            >
              <AlertTriangle
                className={`h-3 w-3 shrink-0 ${
                  news.blackoutActive ? 'text-red-400' : 'text-emerald-400'
                }`}
              />
              <span className="max-w-[260px] truncate">
                {isAr ? news.statusAr : news.statusEn}
              </span>
            </div>
          )}

          {/* Gold DXY / COMEX or BTC Funding / OI / Flow */}
          {goldMacro && goldMacro.dxyPrice !== null && (
            <div
              className="inline-flex items-center gap-2 rounded-lg border border-[#26262d] bg-[#0e0e12] px-2 py-0.5 font-mono text-[10px] tabular-nums"
              dir="ltr"
            >
              <Globe2 className="h-3 w-3 text-sky-400" />
              <span className="text-white">
                DXY {goldMacro.dxyPrice.toFixed(2)}
              </span>
              {goldMacro.dxyChangePercent !== null && (
                <span
                  className={
                    goldMacro.dxyChangePercent >= 0
                      ? 'text-red-300'
                      : 'text-emerald-300'
                  }
                >
                  {goldMacro.dxyChangePercent >= 0 ? '+' : ''}
                  {goldMacro.dxyChangePercent}%
                </span>
              )}
              {goldMacro.paxgSpreadPercent !== null && (
                <span className="text-[#a1a1aa]">
                  PAXG/COMEX Δ {goldMacro.paxgSpreadPercent >= 0 ? '+' : ''}
                  {goldMacro.paxgSpreadPercent}%
                </span>
              )}
            </div>
          )}

          {btcDeriv &&
            (btcDeriv.fundingRatePercent !== null ||
              btcDeriv.openInterestBtc !== null ||
              btcDeriv.takerBuySellRatio !== null) && (
            <div
              className="inline-flex items-center gap-2 rounded-lg border border-[#26262d] bg-[#0e0e12] px-2 py-0.5 font-mono text-[10px] tabular-nums"
              dir="ltr"
              title={isAr ? btcDeriv.noteAr : btcDeriv.noteEn}
            >
              <Globe2 className="h-3 w-3 text-[#F5B82E]" />
              {btcDeriv.fundingRatePercent !== null && (
                <span
                  className={
                    btcDeriv.fundingRatePercent >= 0.05
                      ? 'text-red-300'
                      : btcDeriv.fundingRatePercent <= -0.03
                        ? 'text-emerald-300'
                        : 'text-white'
                  }
                >
                  FR {btcDeriv.fundingRatePercent}%
                </span>
              )}
              {btcDeriv.openInterestBtc !== null && (
                <span className="text-[#a1a1aa]">
                  OI {(btcDeriv.openInterestBtc / 1000).toFixed(1)}K
                </span>
              )}
              {btcDeriv.takerBuySellRatio !== null && (
                <span
                  className={
                    btcDeriv.takerBuySellRatio >= 1.1
                      ? 'text-emerald-300'
                      : btcDeriv.takerBuySellRatio <= 0.9
                        ? 'text-red-300'
                        : 'text-zinc-200'
                  }
                >
                  Flow {btcDeriv.takerBuySellRatio}x
                </span>
              )}
            </div>
          )}

          {/* Premium / Discount Zone */}
          {pd && (
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                pd.zone === 'DISCOUNT'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : pd.zone === 'PREMIUM'
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'bg-[#1e1e22] text-[#d4d4d8]'
              }`}
            >
              {pd.zone === 'DISCOUNT'
                ? isAr
                  ? `خصم ${pd.pct}%`
                  : `DISC ${pd.pct}%`
                : pd.zone === 'PREMIUM'
                  ? isAr
                    ? `علاوة ${pd.pct}%`
                    : `PREM ${pd.pct}%`
                  : isAr
                    ? `توازن ${pd.pct}%`
                    : `EQ ${pd.pct}%`}
            </span>
          )}
        </div>
      )}

      {/* 24h Live Session Killzone Timeline */}
      <KillzoneTimelineBar lang={lang} session={session} />

      {/* 4 Core KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {/* 1. Regime & ADX */}
        <div className="card-luxury flex h-full min-w-0 flex-col justify-between rounded-xl p-3">
          <div className="flex items-center justify-between text-[11px] text-[#a1a1aa]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Activity className="h-3.5 w-3.5 text-[#F5B82E]" />
              {isAr ? 'نظام السوق' : 'Regime'}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                regime.volatilityState === 'CRITICAL_SHOCK'
                  ? 'bg-red-500/20 text-red-300'
                  : regime.volatilityState === 'HIGH_VOLATILITY'
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-emerald-500/15 text-emerald-300'
              }`}
            >
              {volLabel}
            </span>
          </div>
          <div className="mt-1.5 text-sm font-bold text-white">{regimeLabel}</div>
          <div className="mt-0.5 font-mono text-[11px] text-[#a1a1aa] tabular-nums" dir="ltr">
            ADX {regime.adx} ({regime.adx >= 25 ? (isAr ? 'قوي' : 'Strong') : regime.adx >= 20 ? (isAr ? 'متوسط' : 'Mid') : isAr ? 'عرضي' : 'Weak'}) · Z {regime.atrZScore}
          </div>
        </div>

        {/* 2. Higher Timeframe Bias */}
        <div className="card-luxury flex h-full min-w-0 flex-col justify-between rounded-xl p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#a1a1aa]">
            <Compass className="h-3.5 w-3.5 text-sky-400" />
            {isAr ? 'الفريم الأكبر' : 'HTF Bias'}
          </div>
          <div
            className={`mt-1.5 text-sm font-bold ${
              htfBias?.bias === 'BULLISH'
                ? 'text-emerald-300'
                : htfBias?.bias === 'BEARISH'
                  ? 'text-red-300'
                  : 'text-white'
            }`}
          >
            {htfLabel}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-[#a1a1aa] tabular-nums" dir="ltr">
            {htfBias ? `E20 ${fmt(htfBias.ema20)} / E50 ${fmt(htfBias.ema50)}` : 'EMA 20 / 50'}
          </div>
        </div>

        {/* 3. Gold Killzone & Asian Sweep */}
        <div className="card-luxury flex h-full min-w-0 flex-col justify-between rounded-xl p-3">
          <div className="flex items-center justify-between text-[11px] text-[#a1a1aa]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Timer className="h-3.5 w-3.5 text-violet-400" />
              {isAr ? 'جلسة السيولة' : 'Killzone'}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                session.isKillzone
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-[#1e1e22] text-[#a1a1aa]'
              }`}
            >
              {session.isKillzone ? (isAr ? 'ذروة' : 'ACTIVE') : isAr ? 'هادئ' : 'CALM'}
            </span>
          </div>
          <div className="mt-1.5 truncate text-sm font-bold text-white">
            {isAr ? session.labelAr : session.labelEn}
          </div>
          <div className="mt-0.5 truncate font-mono text-[10px] text-violet-300 tabular-nums" dir="ltr">
            {sweepText}
          </div>
        </div>

        {/* 4. Pre-Trade Discipline Gate Score */}
        <div className="card-luxury flex h-full min-w-0 flex-col justify-between rounded-xl p-3">
          <div className="flex items-center justify-between text-[11px] text-[#a1a1aa]">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <ShieldCheck className="h-3.5 w-3.5 text-[#F5B82E]" />
              {isAr ? 'بوابة الانضباط' : 'Gate Score'}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                disciplineGate.approved
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-[#F5B82E]/15 text-[#F5B82E]'
              }`}
            >
              {disciplineGate.approved ? (isAr ? 'مسموح' : 'GO') : isAr ? 'انتظر' : 'WAIT'}
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-base font-extrabold text-white tabular-nums" dir="ltr">
              {disciplineGate.score}/{disciplineGate.maxScore}
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#222227]">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  disciplineGate.approved ? 'bg-emerald-400' : 'bg-[#F5B82E]'
                }`}
                style={{
                  width: `${Math.round((disciplineGate.score / disciplineGate.maxScore) * 100)}%`,
                }}
              />
            </div>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-[#d4d4d8]">
            {disciplineGate.approved
              ? isAr
                ? 'جميع الشروط الحرجة محققة'
                : 'All critical checks passed'
              : isAr
                ? disciplineGate.blockedReasonAr
                : disciplineGate.blockedReasonEn}
          </div>
        </div>
      </div>
    </div>
  );
}
