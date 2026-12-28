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
  bands: Array<{
    key: string;
    label: string;
    leftPct: number;
    widthPct: number;
    cls: string;
    title: string;
  }>;
}

function getTzHourFloat(nowMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(nowMs));
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return h + m / 60;
}

function findUtcWindowPct(nowMs: number, timeZone: string, startLocalHour: number, endLocalHour: number): Array<{ leftPct: number; widthPct: number }> {
  const d = new Date(nowMs);
  const baseUtcMidnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const activeMins: number[] = [];
  for (let m = 0; m < 1440; m += 15) {
    const h = getTzHourFloat(baseUtcMidnight + m * 60_000, timeZone);
    if (h >= startLocalHour && h < endLocalHour) activeMins.push(m);
  }
  if (activeMins.length === 0) return [];
  const segments: Array<{ leftPct: number; widthPct: number }> = [];
  let segStart = activeMins[0];
  let prev = activeMins[0];
  for (let i = 1; i < activeMins.length; i++) {
    if (activeMins[i] !== prev + 15) {
      segments.push({
        leftPct: (segStart / 1440) * 100,
        widthPct: ((prev + 15 - segStart) / 1440) * 100,
      });
      segStart = activeMins[i];
    }
    prev = activeMins[i];
  }
  segments.push({
    leftPct: (segStart / 1440) * 100,
    widthPct: ((prev + 15 - segStart) / 1440) * 100,
  });
  return segments;
}

export function computeKillzoneTimeline(nowMs = Date.now()): KillzoneTimelineInfo {
  const d = new Date(nowMs);
  const utcHourFloat = d.getUTCHours() + d.getUTCMinutes() / 60;
  const markerPct = Number(((utcHourFloat / 24) * 100).toFixed(2));
  const londonH = getTzHourFloat(nowMs, 'Europe/London');
  const nyH = getTzHourFloat(nowMs, 'America/New_York');
  const tokyoH = getTzHourFloat(nowMs, 'Asia/Tokyo');

  const fmtMins = (hoursLeft: number) => {
    const total = Math.max(1, Math.round(hoursLeft * 60));
    const h = Math.floor(total / 60);
    const m = total % 60;
    return h > 0
      ? { ar: `${h}س ${m}د`, en: `${h}h ${m}m` }
      : { ar: `${m}د`, en: `${m}m` };
  };

  const asiaSegs = findUtcWindowPct(nowMs, 'Asia/Tokyo', 9, 15);
  const ldnSegs = findUtcWindowPct(nowMs, 'Europe/London', 8, 16);
  const nySegs = findUtcWindowPct(nowMs, 'America/New_York', 8, 12);

  // Compute overlap segment directly from LDN & NY intersection
  const dUtcMid = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const ovMins: number[] = [];
  for (let m = 0; m < 1440; m += 15) {
    const t = dUtcMid + m * 60_000;
    const lh = getTzHourFloat(t, 'Europe/London');
    const nh = getTzHourFloat(t, 'America/New_York');
    if (lh >= 8 && lh < 16 && nh >= 8 && nh < 12) ovMins.push(m);
  }
  const ovSegs: Array<{ leftPct: number; widthPct: number }> = [];
  if (ovMins.length > 0) {
    ovSegs.push({
      leftPct: (ovMins[0] / 1440) * 100,
      widthPct: ((ovMins[ovMins.length - 1] + 15 - ovMins[0]) / 1440) * 100,
    });
  }

  const bands: KillzoneTimelineInfo['bands'] = [
    ...asiaSegs.map((s, i) => ({
      key: `asia-${i}`,
      label: 'ASIA',
      ...s,
      cls: 'bg-violet-500/35',
      title: 'Asian Session (09:00–15:00 Tokyo)',
    })),
    ...ldnSegs.map((s, i) => ({
      key: `ldn-${i}`,
      label: 'LDN',
      ...s,
      cls: 'bg-emerald-500/45',
      title: 'London Session (08:00–16:00 London)',
    })),
    ...nySegs.map((s, i) => ({
      key: `ny-${i}`,
      label: 'NY',
      ...s,
      cls: 'bg-sky-400/50',
      title: 'NY Killzone (08:00–12:00 NY)',
    })),
    ...ovSegs.map((s, i) => ({
      key: `ov-${i}`,
      label: 'LDN×NY',
      ...s,
      cls: 'bg-[#F5B82E]/80',
      title: 'London × NY Peak Overlap',
    })),
  ];

  // DST-safe active window labels aligned with sessions.ts
  if (londonH >= 8 && londonH < 16 && nyH >= 8 && nyH < 12) {
    const rem = fmtMins(Math.min(16 - londonH, 12 - nyH));
    return {
      utcHourFloat,
      markerPct,
      activeLabelAr: 'ذروة تداخل لندن × نيويورك',
      activeLabelEn: 'London × NY Peak Overlap',
      countdownAr: `متبقي ${rem.ar}`,
      countdownEn: `${rem.en} left`,
      isKillzoneNow: true,
      bands,
    };
  }
  if (londonH >= 8 && londonH < 16) {
    const rem = fmtMins(16 - londonH);
    return {
      utcHourFloat,
      markerPct,
      activeLabelAr: 'افتتاح لندن (Killzone)',
      activeLabelEn: 'London Killzone',
      countdownAr: `متبقي ${rem.ar}`,
      countdownEn: `${rem.en} left`,
      isKillzoneNow: true,
      bands,
    };
  }
  if (nyH >= 8 && nyH < 12) {
    const rem = fmtMins(12 - nyH);
    return {
      utcHourFloat,
      markerPct,
      activeLabelAr: 'جلسة نيويورك (Killzone)',
      activeLabelEn: 'NY Killzone',
      countdownAr: `متبقي ${rem.ar}`,
      countdownEn: `${rem.en} left`,
      isKillzoneNow: true,
      bands,
    };
  }
  if (tokyoH >= 9 && tokyoH < 15) {
    const hoursToLdn = londonH < 8 ? 8 - londonH : 24 - londonH + 8;
    const rem = fmtMins(hoursToLdn);
    return {
      utcHourFloat,
      markerPct,
      activeLabelAr: 'جلسة آسيا · تجميع النطاق',
      activeLabelEn: 'Asian Session · Range',
      countdownAr: `لندن بعد ${rem.ar}`,
      countdownEn: `London in ${rem.en}`,
      isKillzoneNow: false,
      bands,
    };
  }

  const nextLondon = londonH < 8 ? 8 - londonH : 24 - londonH + 8;
  const rem = fmtMins(nextLondon);
  return {
    utcHourFloat,
    markerPct,
    activeLabelAr: 'فترة هدوء السيولة',
    activeLabelEn: 'Low-Liquidity Window',
    countdownAr: `لندن بعد ${rem.ar}`,
    countdownEn: `London in ${rem.en}`,
    isKillzoneNow: false,
    bands,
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
  lang = 'ar',
}: {
  value: number;
  verdict: SignalVerdict;
  label: string;
  lang?: Lang;
}) {
  const isAr = lang === 'ar';
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const r = 24;
  const c = 2 * Math.PI * r;
  const dashOffset = c - (clamped / 100) * c;
  const color = verdictStroke(verdict);

  return (
    <div className="flex flex-wrap items-center gap-2.5">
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
          {clamped >= 75
            ? isAr ? 'توافق عالٍ' : 'HIGH CONFLUENCE'
            : clamped >= 50
              ? isAr ? 'قيد التشكّل' : 'DEVELOPING'
              : isAr ? 'مبكر' : 'EARLY'}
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
        <span className={pos.isBuy ? 'text-[#F5B82E]' : 'text-emerald-300/80'}>
          {pos.isBuy ? 'ENTRY' : 'TP1'}
        </span>
        <span className={pos.isBuy ? 'text-emerald-300/80' : 'text-[#F5B82E]'}>
          {pos.isBuy ? 'TP1' : 'ENTRY'}
        </span>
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
  embedded = false,
}: {
  lang: Lang;
  session: SessionSnapshot;
  embedded?: boolean;
}) {
  const isAr = lang === 'ar';
  const [nowMs, setNowMs] = React.useState<number | null>(null);

  React.useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const info = nowMs !== null ? computeKillzoneTimeline(nowMs) : null;

  return (
    <div
      className={embedded ? 'px-3 py-2' : 'card-luxury rounded-xl px-3 py-2'}
      dir="ltr"
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <div className="flex items-center gap-2">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              info?.isKillzoneNow
                ? 'bg-emerald-400 animate-pulse-soft'
                : 'bg-[#F5B82E]'
            }`}
          />
          <span className="font-bold text-white" dir={isAr ? 'rtl' : 'ltr'}>
            {info
              ? isAr
                ? info.activeLabelAr
                : info.activeLabelEn
              : isAr
                ? session.labelAr
                : session.labelEn}
          </span>
        </div>
        <div className="flex items-center gap-2.5 font-mono text-[10px] text-[#a1a1aa]">
          {info && (
            <span
              className={info.isKillzoneNow ? 'font-bold text-emerald-300' : 'text-[#F5B82E]'}
              dir={isAr ? 'rtl' : 'ltr'}
            >
              {isAr ? info.countdownAr : info.countdownEn}
            </span>
          )}
          <span>CAIRO {session.cairoTime}</span>
        </div>
      </div>

      {/* 24h UTC DST-Safe Session Track */}
      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[#16161d]">
        {info?.bands.map((b) => (
          <div
            key={b.key}
            className={`absolute inset-y-0 ${b.cls}`}
            style={{ left: `${b.leftPct.toFixed(2)}%`, width: `${b.widthPct.toFixed(2)}%` }}
            title={b.title}
          />
        ))}

        {/* Live Marker */}
        {info && (
          <span
            className="absolute -top-0.5 h-3.5 w-[2.5px] rounded-full bg-white shadow-[0_0_8px_#fff]"
            style={{ left: `${info.markerPct}%`, transform: 'translateX(-50%)' }}
          />
        )}
      </div>

      <div className="relative mt-1 h-3 font-mono text-[8.5px] text-[#71717a]">
        <span className="absolute left-0">00Z</span>
        <span className="absolute left-[12.5%] -translate-x-1/2 text-violet-300/80">ASIA</span>
        <span className="absolute left-[38%] -translate-x-1/2 text-emerald-300/90">LDN</span>
        <span className="absolute left-[58%] -translate-x-1/2 text-[#F5B82E]">LDN×NY</span>
        <span className="absolute left-[72%] -translate-x-1/2 text-sky-300/85">NY</span>
        <span className="absolute right-0">24Z</span>
      </div>
    </div>
  );
}
