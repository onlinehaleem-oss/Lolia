'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Expand, Minimize2 } from 'lucide-react';
import { BRAND, type Lang } from '@/config/brand';
import type { SymbolId, Timeframe } from '@/lib/market/types';
import type { ChartMode } from './InteractiveChart';

interface TradingViewEmbedProps {
  lang: Lang;
  symbol: SymbolId;
  timeframe: Timeframe;
  onSelectTimeframe: (tf: Timeframe) => void;
  onSelectChartMode: (m: ChartMode) => void;
}

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1h', '4h'];

const TV_INTERVAL_MAP: Record<Timeframe, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '1h': '60',
  '4h': '240',
};

export function TradingViewEmbed({
  lang,
  symbol,
  timeframe,
  onSelectTimeframe,
  onSelectChartMode,
}: TradingViewEmbedProps) {
  const isAr = lang === 'ar';
  const containerRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);

  const tvSymbol = symbol === 'XAUUSD' ? 'OANDA:XAUUSD' : 'BINANCE:BTCUSDT';
  const tvInterval = TV_INTERVAL_MAP[timeframe];
  const locale = lang === 'ar' ? 'ar_AE' : 'en';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    el.innerHTML = '';

    const widgetHost = document.createElement('div');
    widgetHost.className = 'tradingview-widget-container__widget';
    widgetHost.style.height = '100%';
    widgetHost.style.width = '100%';
    el.appendChild(widgetHost);

    const script = document.createElement('script');
    script.src =
      'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.type = 'text/javascript';
    script.async = true;
    script.innerHTML = JSON.stringify({
      autosize: true,
      symbol: tvSymbol,
      interval: tvInterval,
      timezone: BRAND.defaultTz,
      theme: 'dark',
      style: '1',
      locale,
      backgroundColor: '#070709',
      gridColor: '#141418',
      allow_symbol_change: true,
      hide_side_toolbar: false,
      hide_top_toolbar: false,
      save_image: false,
      calendar: false,
      support_host: 'https://www.tradingview.com',
    });

    if (!cancelled) {
      el.appendChild(script);
    }
    return () => {
      cancelled = true;
      el.innerHTML = '';
    };
  }, [tvSymbol, tvInterval, locale]);

  return (
    <div
      className={
        fullscreen
          ? 'fixed inset-0 z-50 flex flex-col bg-[#060606] p-2 sm:p-3'
          : 'card-luxury overflow-hidden rounded-2xl'
      }
    >
      {/* Matching Top Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1e1e22] bg-[#0a0a0c] px-3 py-2 sm:px-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded-lg border border-[#1e1e22] bg-[#060606] p-0.5">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onSelectTimeframe(tf)}
                className={`rounded-md px-2 py-1 font-mono text-[11px] font-bold uppercase transition cursor-pointer ${
                  timeframe === tf
                    ? 'bg-[#F5B82E] text-[#060606]'
                    : 'text-[#a1a1aa] hover:text-white'
                }`}
              >
                {tf === '1m'
                  ? 'M1'
                  : tf === '5m'
                    ? 'M5'
                    : tf === '15m'
                      ? 'M15'
                      : tf === '1h'
                        ? 'H1'
                        : 'H4'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 rounded-lg border border-[#1e1e22] bg-[#060606] p-0.5">
            {[
              { id: 'lolia' as ChartMode, label: isAr ? 'LOLIA برو' : 'LOLIA Pro' },
              { id: 'tv' as ChartMode, label: 'TradingView' },
              { id: 'replay' as ChartMode, label: isAr ? 'إعادة 9:16' : '9:16' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectChartMode(m.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  m.id === 'tv'
                    ? 'bg-[#F5B82E]/15 text-[#F5B82E] ring-1 ring-[#F5B82E]/40'
                    : 'text-[#a1a1aa] hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline font-mono text-[10px] text-[#71717a]">
            {tvSymbol}
          </span>
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            className="rounded-lg border border-[#242429] bg-[#111114] p-1.5 text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-white cursor-pointer"
            aria-label="Toggle Fullscreen"
          >
            {fullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Expand className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Native TradingView Advanced Chart */}
      <div
        ref={containerRef}
        dir="ltr"
        className={`tradingview-widget-container w-full bg-[#070709] ${
          fullscreen
            ? 'h-[calc(100dvh-88px)]'
            : 'h-[380px] sm:h-[460px] lg:h-[550px]'
        }`}
      />
    </div>
  );
}
