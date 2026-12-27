'use client';

import React from 'react';
import type { Lang } from '@/config/brand';
import type { SignalVerdict } from '@/lib/smc/types';
import type { GateCheck, SessionSnapshot } from '@/lib/strategy/types';

/* -------------------------------------------------------------------------- */
/* Pure Geometry Helpers (Exported for Unit Testing)                          */
/* -------------------------------------------------------------------------- */

export interface LadderPositions {
  slPct: number;
  entryPct: number;
  tp1Pct: number;
  tp2Pct: number;
  livePct: number;
  isBuy: boolean;
}

export function computeLadderPositions(params: {
  side: 'BUY' | 'SELL';
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  livePrice: number;
}): LadderPositions | null {
  const { side, entry, stopLoss, tp1, tp2, livePrice } = params;
  const values = [entry, stopLoss, tp1, tp2, livePrice];
  if (values.some((v) => !Number.isFinite(v) || v <= 0)) return null;

  const minP = Math.min(entry, stopLoss, tp1, tp2);
  const maxP = Math.max(entry, stopLoss, tp1, tp2);
  const span = maxP - minP;
  if (span <= 0) return null;

  const pct = (p: number) =>
    Number(Math.max(0, Math.min(100, ((p - minP) / span) * 100)).toFixed(1));

  return {
    slPct: pct(stopLoss),
    entryPct: pct(entry),
    tp1Pct: pct(tp1),
    tp2Pct: pct(tp2),
    livePct: pct(livePrice),
    isBuy: side === 'BUY',
  };
}

export interface KillzoneTimelineInfo {
  utcHourFloat: number;
  markerPct: number;
  activeLabelAr: string;
  activeLabelEn: string;
  countdownAr: string;
  countdownEn: string;
  isKillzoneNow: boolean;
}

export function computeKillzoneTimeline(nowMs = Date.now()): KillzoneTimelineInfo {
  const d = new Date(nowMs);
  const utcHourFloat = d.getUTCHours() + d.getUTCMinutes() / 60;
  const markerPct = Number(((utcHourFloat / 24) * 100).toFixed(2));

  // Windows in UTC hours (institutional approximations aligned with sessions.ts)
  // Asia: 00:00 - 07:00 | London KZ: 07:00 - 10:00 | Overlap Peak: 13:00 - 16:00 | NY KZ: 16:00 - 17:00
  const fmtMins = (hoursLeft: number) => {
    const total = Math.max(1, Math.round(hoursLeft * 60));
    const h = Math.floor(total / 60);
    const m = total % 60;
    return h > 0
      ? { ar: `${h}س ${m}د`, en: `${h}h ${m}m` }
      : { ar: `${m}د`, en: `${m}m` };
  };

  if (utcHourFloat >= 13 && utcHourFloat < 16) {
    const rem = fmtMins(16 - utcHourFloat);
    return {
      utcHourFloat,
      markerPct,
      activeLabelAr: 'ذروة تداخل لندن × نيويورك',
      activeLabelEn: 'London × NY Peak Overlap',
      countdownAr: `متبقي ${rem.ar}`,
      countdownEn: `${rem.en} left`,
      isKillzoneNow: true,
    };
  }
  if (utcHourFloat >= 7 && utcHourFloat < 10) {
    const rem = fmtMins(10 - utcHourFloat);
    return {
      utcHourFloat,
      markerPct,
      activeLabelAr: 'افتتاح لندن (Killzone)',
      activeLabelEn: 'London Open Killzone',
      countdownAr: `متبقي ${rem.ar}`,
      countdownEn: `${rem.en} left`,
      isKillzoneNow: true,
    };
  }
  if (utcHourFloat >= 12 && utcHourFloat < 13) {
    const rem = fmtMins(13 - utcHourFloat);
    return {
      utcHourFloat,
      markerPct,
      activeLabelAr: 'افتتاح نيويورك (Killzone)',
      activeLabelEn: 'NY Open Killzone',
      countdownAr: `التداخل بعد ${rem.ar}`,
      countdownEn: `Overlap in ${rem.en}`,
      isKillzoneNow: true,
    };
  }
  if (utcHourFloat >= 0 && utcHourFloat < 7) {
    const rem = fmtMins(7 - utcHourFloat);
    return {
      utcHourFloat,
      markerPct,
      activeLabelAr: 'جلسة آسيا · تجميع النطاق',
      activeLabelEn: 'Asian Session · Range',
      countdownAr: `لندن بعد ${rem.ar}`,
      countdownEn: `London in ${rem.en}`,
      isKillzoneNow: false,
    };
  }
  if (utcHourFloat >= 10 && utcHourFloat < 12) {
    const rem = fmtMins(13 - utcHourFloat);
    return {
      utcHourFloat,
      markerPct,
      activeLabelAr: 'هدوء منتصف أوروبا',
      activeLabelEn: 'EU Mid-Session Calm',
      countdownAr: `التداخل بعد ${rem.ar}`,
      countdownEn: `Overlap in ${rem.en}`,
      isKillzoneNow: false,
    };
  }

  const nextLondon = utcHourFloat < 7 ? 7 - utcHourFloat : 24 - utcHourFloat + 7;
  const rem = fmtMins(nextLondon);
  return {
    utcHourFloat,
    markerPct,
    activeLabelAr: 'فترة هدوء السيولة',
    activeLabelEn: 'Low-Liquidity Window',
    countdownAr: `لندن بعد ${rem.ar}`,
    countdownEn: `London in ${rem.en}`,
    isKillzoneNow: false,
  };
}

/* -------------------------------------------------------------------------- */
/* Visual Micro-Components                                                    */
/* -------------------------------------------------------------------------- */

function verdictStroke(verdict: SignalVerdict): { stroke: string; text: string } {
  switch (verdict) {
    case 'ENTER_BUY':
    case 'EXIT_PROFIT':
      return { stroke: '#10b981', text: 'text-emerald-300' };
    case 'ENTER_SELL':
    case 'EXIT_INVALIDATED':
      return { stroke: '#ef4444', text: 'text-red-300' };
    case 'HOLD_POSITION':
      return { stroke: '#38bdf8', text: 'text-sky-300' };
    default:
      return { stroke: '#F5B82E', text: 'text-[#F5B82E]' };
  }
}

export function ConfluenceRadialGauge({
  value,
  verdict,
  label,
}: {
  value: number;
  verdict: SignalVerdict;
  label: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const r = 24;
  const c = 2 * Math.PI * r;
  const dashOffset = c - (clamped / 100) * c;
  const color = verdictStroke(verdict);

  return (
    <div className="flex items-center gap-2.5">
      <div className="relative h-14 w-14 shrink-0" dir="ltr">
        <svg viewBox="0 0 60 60" className="h-full w-full -rotate-90">
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            stroke="#22222a"
            strokeWidth="5"
          />
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            stroke={color.stroke}
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={dashOffset}
            className="transition-all duration-500 ease-out"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className={`font-mono text-xs font-extrabold tabular-nums ${color.text}`}>
            {clamped}%
          </span>
        </div>
      </div>
      <div className="min-w-0 leading-tight">
        <div className="text-[11px] font-bold text-white">{label}</div>
        <div className="mt-0.5 font-mono text-[10px] text-[#a1a1aa]">
          {clamped >= 75 ? 'HIGH CONFLUENCE' : clamped >= 50 ? 'DEVELOPING' : 'EARLY'}
        </div>
      </div>
    </div>
  );
}

export function GateSixPips({
  checks,
  lang,
  onClick,
}: {
  checks: GateCheck[];
  lang: Lang;
  onClick?: () => void;
}) {
  const isAr = lang === 'ar';
  const passed = checks.filter((c) => c.passed).length;

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-end gap-1 rounded-lg border border-[#22222a] bg-[#0a0a0d] px-2.5 py-1.5 transition hover:border-[#F5B82E]/50 cursor-pointer"
      title={isAr ? 'اضغط لعرض تفاصيل بوابة الانضباط' : 'View Discipline Gate details'}
    >
      <div className="flex items-center gap-1" dir="ltr">
        {checks.map((chk) => (
          <span
            key={chk.id}
            title={isAr ? chk.labelAr : chk.labelEn}
            className={`h-2 w-3.5 rounded-full transition-colors ${
              chk.passed
                ? 'bg-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.55)]'
                : chk.critical
                  ? 'bg-red-500/80'
                  : 'bg-[#F5B82E]/45'
            }`}
          />
        ))}
      </div>
      <span className="font-mono text-[10px] font-bold text-[#d4d4d8] tabular-nums" dir="ltr">
        GATE {passed}/{checks.length}
      </span>
    </button>
  );
}

export function VisualPriceLadder({
  lang,
  side,
  entry,
  stopLoss,
  tp1,
  tp2,
  livePrice,
}: {
  lang: Lang;
  side: 'BUY' | 'SELL';
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  livePrice: number;
}) {
  const isAr = lang === 'ar';
  const pos = computeLadderPositions({ side, entry, stopLoss, tp1, tp2, livePrice });
  if (!pos) return null;

  const lossStart = Math.min(pos.slPct, pos.entryPct);
  const lossWidth = Math.abs(pos.entryPct - pos.slPct);
  const gainStart = Math.min(pos.entryPct, pos.tp2Pct);
  const gainWidth = Math.abs(pos.tp2Pct - pos.entryPct);

  return (
    <div className="rounded-xl border border-[#1f1f26] bg-[#0a0a0d] p-2.5" dir="ltr">
      <div className="mb-2 flex items-center justify-between text-[10px] font-mono">
        <span className="text-[#a1a1aa]">
          {isAr ? 'مسطرة السعر الحية' : 'LIVE PRICE LADDER'}
        </span>
        <span className="font-bold text-[#F5B82E] tabular-nums">
          LIVE {livePrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
      </div>

      <div className="relative h-6 flex items-center">
        {/* Track */}
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-[#1a1a21]">
          <div
            className="absolute inset-y-0 bg-red-500/35"
            style={{ left: `${lossStart}%`, width: `${lossWidth}%` }}
          />
          <div
            className="absolute inset-y-0 bg-emerald-500/35"
            style={{ left: `${gainStart}%`, width: `${gainWidth}%` }}
          />
        </div>

        {/* SL Tick */}
        <span
          className="absolute top-0.5 h-5 w-[2px] rounded-full bg-red-400"
          style={{ left: `${pos.slPct}%`, transform: 'translateX(-50%)' }}
          title={`SL ${stopLoss}`}
        />
        {/* ENTRY Tick */}
        <span
          className="absolute top-0.5 h-5 w-[2.5px] rounded-full bg-[#F5B82E]"
          style={{ left: `${pos.entryPct}%`, transform: 'translateX(-50%)' }}
          title={`ENTRY ${entry}`}
        />
        {/* TP1 Tick */}
        <span
          className="absolute top-1 h-4 w-[2px] rounded-full bg-emerald-300/80"
          style={{ left: `${pos.tp1Pct}%`, transform: 'translateX(-50%)' }}
          title={`TP1 ${tp1}`}
        />
        {/* TP2 Tick */}
        <span
          className="absolute top-0.5 h-5 w-[2px] rounded-full bg-emerald-400"
          style={{ left: `${pos.tp2Pct}%`, transform: 'translateX(-50%)' }}
          title={`TP2 ${tp2}`}
        />

        {/* Pulsing LIVE dot */}
        <span
          className="absolute h-3.5 w-3.5 rounded-full border-2 border-[#060606] bg-white shadow-[0_0_12px_rgba(245,184,46,0.95)] transition-all duration-300"
          style={{ left: `${pos.livePct}%`, transform: 'translateX(-50%)' }}
          title={`Live ${livePrice}`}
        />
      </div>

      <div className="mt-1 flex items-center justify-between font-mono text-[9px] text-[#a1a1aa]">
        <span className={pos.isBuy ? 'text-red-300' : 'text-emerald-300'}>
          {pos.isBuy ? 'SL' : 'TP2'}
        </span>
        <span className="text-[#F5B82E]">ENTRY</span>
        <span className="text-emerald-300/80">TP1</span>
        <span className={pos.isBuy ? 'text-emerald-300' : 'text-red-300'}>
          {pos.isBuy ? 'TP2' : 'SL'}
        </span>
      </div>
    </div>
  );
}

export function KillzoneTimelineBar({
  lang,
  session,
}: {
  lang: Lang;
  session: SessionSnapshot;
}) {
  const isAr = lang === 'ar';
  const info = computeKillzoneTimeline();

  return (
    <div className="card-luxury rounded-xl px-3 py-2" dir="ltr">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <div className="flex items-center gap-2">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              info.isKillzoneNow
                ? 'bg-emerald-400 animate-pulse-soft'
                : 'bg-[#F5B82E]'
            }`}
          />
          <span className="font-bold text-white" dir={isAr ? 'rtl' : 'ltr'}>
            {isAr ? info.activeLabelAr : info.activeLabelEn}
          </span>
        </div>
        <div className="flex items-center gap-2.5 font-mono text-[10px] text-[#a1a1aa]">
          <span className={info.isKillzoneNow ? 'font-bold text-emerald-300' : 'text-[#F5B82E]'} dir={isAr ? 'rtl' : 'ltr'}>
            {isAr ? info.countdownAr : info.countdownEn}
          </span>
          <span>CAIRO {session.cairoTime}</span>
        </div>
      </div>

      {/* 24h UTC Session Track */}
      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[#16161d]">
        {/* Asia 00-07 (0% -> 29.17%) */}
        <div
          className="absolute inset-y-0 bg-violet-500/35"
          style={{ left: '0%', width: '29.17%' }}
          title="Asia 00:00–07:00 UTC"
        />
        {/* London KZ 07-10 (29.17% -> 41.67%) */}
        <div
          className="absolute inset-y-0 bg-emerald-500/55"
          style={{ left: '29.17%', width: '12.5%' }}
          title="London Killzone 07:00–10:00 UTC"
        />
        {/* NY Open 12-13 (50% -> 54.17%) */}
        <div
          className="absolute inset-y-0 bg-sky-400/50"
          style={{ left: '50%', width: '4.17%' }}
          title="NY Open 12:00–13:00 UTC"
        />
        {/* Overlap Peak 13-16 (54.17% -> 66.67%) */}
        <div
          className="absolute inset-y-0 bg-[#F5B82E]/75"
          style={{ left: '54.17%', width: '12.5%' }}
          title="London × NY Overlap 13:00–16:00 UTC"
        />

        {/* Live Marker */}
        <span
          className="absolute -top-0.5 h-3.5 w-[2.5px] rounded-full bg-white shadow-[0_0_8px_#fff]"
          style={{ left: `${info.markerPct}%`, transform: 'translateX(-50%)' }}
        />
      </div>

      <div className="mt-1 flex justify-between font-mono text-[8.5px] text-[#71717a]">
        <span>00Z</span>
        <span className="text-violet-300/80">ASIA</span>
        <span className="text-emerald-300/90">LDN</span>
        <span className="text-[#F5B82E]">LDN×NY</span>
        <span>24Z</span>
      </div>
    </div>
  );
}
