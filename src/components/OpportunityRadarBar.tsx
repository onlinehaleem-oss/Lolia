'use client';

import React from 'react';
import { Radar, RefreshCw } from 'lucide-react';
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
  const cells = data?.cells ?? [];
  const actionableCount = cells.filter(
    (c) => c.verdict === 'ENTER_BUY' || c.verdict === 'ENTER_SELL',
  ).length;

  return (
    <div className="card-luxury mb-3 flex flex-col gap-2 rounded-xl px-3 py-2 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-center justify-between gap-2 lg:justify-start">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#F5B82E]">
            <Radar className="h-3.5 w-3.5" />
            <span>{isAr ? 'رادار الفرص' : 'Live Radar'}</span>
          </span>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-[#24242b] bg-[#101014] text-[#a1a1aa] hover:border-[#F5B82E]/50 hover:text-white cursor-pointer disabled:opacity-50"
            title={isAr ? 'تحديث الرادار' : 'Scan now'}
            aria-label="Refresh radar"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
        <span className="font-mono text-[10px] text-[#71717a] lg:hidden">
          {actionableCount > 0
            ? isAr
              ? `${actionableCount} فرصة نشطة`
              : `${actionableCount} live`
            : isAr
              ? 'مراقبة 6 إطارات'
              : '6 feeds'}
        </span>
      </div>

      {/* Mobile: symmetrical 2×3 grid | Desktop: single balanced horizontal strip */}
      <div
        className="grid grid-cols-3 gap-1.5 lg:flex lg:flex-wrap lg:items-center"
        dir="ltr"
      >
        {cells.length === 0 ? (
          <span className="col-span-3 py-1 text-center font-mono text-[10px] text-[#71717a] lg:text-start">
            {loading
              ? isAr
                ? 'جاري فحص الذهب والبيتكوين...'
                : 'Scanning GOLD & BTC...'
              : '—'}
          </span>
        ) : (
          cells.map((c) => {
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
                className={`inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border px-2 py-1 font-mono text-[10px] font-bold transition cursor-pointer lg:min-h-[30px] lg:gap-1.5 ${
                  isBuy
                    ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.2)]'
                    : isSell
                      ? 'border-red-400/70 bg-red-500/20 text-red-200 shadow-[0_0_12px_rgba(239,68,68,0.2)]'
                      : 'border-[#24242b] bg-[#0d0d11] text-[#a1a1aa] hover:border-[#3a3a44] hover:text-white'
                } ${isActive ? 'ring-2 ring-[#F5B82E]' : ''}`}
                title={isAr ? c.headlineAr : c.headlineEn}
              >
                <span className="truncate text-white">
                  {c.symbol === 'XAUUSD' ? 'GOLD' : 'BTC'} {tfLabel(c.timeframe)}
                </span>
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
                            : 'text-[#a1a1aa]'
                  }
                >
                  {c.side === 'BUY' ? '↑' : c.side === 'SELL' ? '↓' : '•'}
                </span>
                <span className={isActionable ? 'font-extrabold' : 'opacity-80'}>
                  {isBuy
                    ? 'BUY'
                    : isSell
                      ? 'SELL'
                      : `${c.gateScore}/${c.gateMax}`}
                </span>
                {c.grade && c.grade !== 'WAIT' && (
                  <span
                    className={`rounded px-1 py-px text-[8px] font-extrabold leading-none ${
                      c.grade === 'A+'
                        ? 'bg-[#F5B82E] text-[#060606]'
                        : c.grade === 'A'
                          ? 'bg-emerald-400 text-[#060606]'
                          : 'bg-white/10 text-[#d4d4d8]'
                    }`}
                  >
                    {c.grade}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
