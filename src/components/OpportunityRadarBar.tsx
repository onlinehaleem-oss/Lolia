'use client';

import React, { useState } from 'react';
import { ChevronDown, Radar, RefreshCw } from 'lucide-react';
import type { Lang } from '@/config/brand';
import type { RadarCell, RadarScanResponse } from '@/lib/market/radarScanner';
import type { SymbolId, Timeframe } from '@/lib/market/types';

interface OpportunityRadarBarProps {
  lang: Lang;
  data: RadarScanResponse | null;
  loading: boolean;
  activeSymbol: SymbolId;
  activeTimeframe: Timeframe;
  onSelect: (symbol: SymbolId, timeframe: Timeframe) => void;
  onRefresh: () => void;
}

function tfLabel(tf: RadarCell['timeframe']): string {
  return tf === '5m' ? 'M5' : tf === '15m' ? 'M15' : 'H1';
}

export function OpportunityRadarBar({
  lang,
  data,
  loading,
  activeSymbol,
  activeTimeframe,
  onSelect,
  onRefresh,
}: OpportunityRadarBarProps) {
  const isAr = lang === 'ar';
  const [expanded, setExpanded] = useState(false);

  const cells = data?.cells ?? [];
  const activeSignals = cells.filter(
    (c) => c.verdict === 'ENTER_BUY' || c.verdict === 'ENTER_SELL',
  );
  const topCell = data?.bestOpportunity ?? null;

  return (
    <section
      aria-label={isAr ? 'رادار الفرص' : 'Live Opportunity Radar'}
      className="card-luxury mb-3 rounded-xl px-3 py-1.5"
    >
      {/* Calm Single-Line Collapsed Strip */}
      <div className="flex min-h-[34px] flex-wrap items-center justify-between gap-2">
        {/* Start: Radar title + Refresh */}
        <div className="flex shrink-0 items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#F5B82E]">
            <Radar className="h-3.5 w-3.5" />
            <span>{isAr ? 'رادار الفرص' : 'Live Radar'}</span>
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] bg-[#14161d] text-zinc-300 transition hover:border-white/20 hover:text-white disabled:opacity-50 cursor-pointer"
            title={isAr ? 'تحديث الرادار' : 'Scan now'}
            aria-label={isAr ? 'تحديث الرادار' : 'Refresh radar'}
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Center: Only active ENTER chips, or calm summary when quiet */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar sm:justify-center">
          {cells.length === 0 ? (
            <span className="font-mono text-[10px] text-zinc-500">
              {loading
                ? isAr
                  ? 'جاري فحص الذهب والبيتكوين...'
                  : 'Scanning GOLD & BTC...'
                : isAr
                  ? 'بانتظار بيانات الرادار'
                  : 'Waiting for radar scan'}
            </span>
          ) : activeSignals.length > 0 ? (
            activeSignals.map((c) => {
              const isActive =
                c.symbol === activeSymbol && c.timeframe === activeTimeframe;
              const isBuy = c.verdict === 'ENTER_BUY';
              return (
                <button
                  key={`${c.symbol}:${c.timeframe}`}
                  type="button"
                  onClick={() => onSelect(c.symbol, c.timeframe)}
                  dir="ltr"
                  className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 font-mono text-[10px] font-bold transition cursor-pointer ${
                    isBuy
                      ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/20'
                      : 'border-red-400/50 bg-red-500/15 text-red-200 hover:bg-red-500/20'
                  } ${isActive ? 'ring-1 ring-[#F5B82E]' : ''}`}
                  title={isAr ? c.headlineAr : c.headlineEn}
                >
                  <span className="text-white">
                    {c.symbol === 'XAUUSD' ? 'GOLD' : 'BTC'} {tfLabel(c.timeframe)}
                  </span>
                  <span className="font-extrabold">{isBuy ? '↑ BUY' : '↓ SELL'}</span>
                  {c.grade && c.grade !== 'WAIT' && (
                    <span
                      className={`rounded px-1 py-px text-[8px] font-extrabold leading-none ${
                        c.grade === 'A+'
                          ? 'bg-[#F5B82E] text-[#060608]'
                          : 'bg-white/15 text-white'
                      }`}
                    >
                      {c.grade}
                    </span>
                  )}
                </button>
              );
            })
          ) : topCell ? (
            <button
              type="button"
              onClick={() => onSelect(topCell.symbol, topCell.timeframe)}
              className="inline-flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] text-zinc-400 transition hover:bg-white/[0.04] hover:text-zinc-200 cursor-pointer"
              title={isAr ? topCell.headlineAr : topCell.headlineEn}
            >
              <span className="truncate">
                {isAr ? 'مراقبة 6 إطارات · الأقرب:' : 'Monitoring 6 feeds · Top:'}
              </span>
              <span className="shrink-0 font-mono text-[10px] font-bold text-zinc-200" dir="ltr">
                {topCell.symbol === 'XAUUSD' ? 'GOLD' : 'BTC'} {tfLabel(topCell.timeframe)} ({topCell.gateScore}/{topCell.gateMax})
              </span>
            </button>
          ) : null}
        </div>

        {/* End: Expand/Collapse 6-Feed Grid */}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-white/[0.08] bg-[#14161d] px-2.5 text-[10px] font-semibold text-zinc-300 transition hover:border-white/20 hover:text-white cursor-pointer"
        >
          <span>{isAr ? 'رادار 6 إطارات' : '6 Feeds'}</span>
          <ChevronDown
            className={`h-3 w-3 transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {/* Expandable Symmetrical 6-Cell Grid */}
      {expanded && cells.length > 0 && (
        <div
          className="mt-2 grid grid-cols-2 gap-1.5 border-t border-white/[0.06] pt-2 sm:grid-cols-3 lg:grid-cols-6"
          dir="ltr"
        >
          {cells.map((c) => {
            const isActive =
              c.symbol === activeSymbol && c.timeframe === activeTimeframe;
            const isBuy = c.verdict === 'ENTER_BUY';
            const isSell = c.verdict === 'ENTER_SELL';
            const isActionable = isBuy || isSell;

            return (
              <button
                key={`${c.symbol}:${c.timeframe}`}
                type="button"
                onClick={() => onSelect(c.symbol, c.timeframe)}
                className={`flex min-h-[38px] items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[10px] font-bold transition cursor-pointer ${
                  isBuy
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : isSell
                      ? 'border-red-400/50 bg-red-500/15 text-red-200'
                      : 'border-white/[0.07] bg-[#0c0d11] text-zinc-300 hover:border-white/20 hover:text-white'
                } ${isActive ? 'ring-1 ring-[#F5B82E]' : ''}`}
                title={isAr ? c.headlineAr : c.headlineEn}
              >
                <span className="truncate text-white">
                  {c.symbol === 'XAUUSD' ? 'GOLD' : 'BTC'} {tfLabel(c.timeframe)}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <span
                    className={
                      isBuy
                        ? 'text-emerald-300'
                        : isSell
                          ? 'text-red-300'
                          : c.side === 'BUY'
                            ? 'text-emerald-400/80'
                            : c.side === 'SELL'
                              ? 'text-red-400/80'
                              : 'text-zinc-500'
                    }
                  >
                    {c.side === 'BUY' ? '↑' : c.side === 'SELL' ? '↓' : '•'}
                  </span>
                  <span className={isActionable ? 'font-extrabold' : 'text-zinc-400'}>
                    {isBuy ? 'BUY' : isSell ? 'SELL' : `${c.gateScore}/${c.gateMax}`}
                  </span>
                  {c.grade && c.grade !== 'WAIT' && (
                    <span
                      className={`rounded px-1 py-px text-[8px] font-extrabold leading-none ${
                        c.grade === 'A+'
                          ? 'bg-[#F5B82E] text-[#060608]'
                          : c.grade === 'A'
                            ? 'bg-emerald-400 text-[#060608]'
                            : 'bg-white/10 text-zinc-200'
                      }`}
                    >
                      {c.grade}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
