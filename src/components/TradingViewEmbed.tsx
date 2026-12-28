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
      {/* Matching Obsidian Studio Single-Row Toolbar */}
      <div
        role="toolbar"
        aria-label={isAr ? 'شريط أدوات TradingView' : 'TradingView chart toolbar'}
        className="flex min-h-[44px] flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0a0b0f] px-3 py-1.5 sm:px-3.5"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.07] bg-[#060608] p-0.5">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                aria-pressed={timeframe === tf}
                onClick={() => onSelectTimeframe(tf)}
                className={`min-h-[30px] rounded-md px-2 py-1 font-mono text-[11px] font-bold uppercase transition cursor-pointer ${
                  timeframe === tf
                    ? 'bg-[#F5B82E] text-[#060608]'
                    : 'text-zinc-400 hover:text-white'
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

          <div className="flex items-center gap-0.5 rounded-lg border border-white/[0.07] bg-[#060608] p-0.5">
            {[
              { id: 'lolia' as ChartMode, label: isAr ? 'LOLIA برو' : 'LOLIA Pro' },
              { id: 'tv' as ChartMode, label: 'TradingView' },
              { id: 'replay' as ChartMode, label: isAr ? 'إعادة 9:16' : '9:16' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={m.id === 'tv'}
                onClick={() => onSelectChartMode(m.id)}
                className={`min-h-[30px] rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  m.id === 'tv'
                    ? 'bg-[#1a1d26] text-[#F5B82E] ring-1 ring-[#F5B82E]/40'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden sm:inline font-mono text-[10px] text-zinc-500">
            {tvSymbol}
          </span>
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-white/[0.08] bg-[#12141a] text-zinc-300 transition hover:border-white/20 hover:text-white cursor-pointer"
            aria-label={isAr ? 'ملء الشاشة' : 'Toggle Fullscreen'}
            aria-pressed={fullscreen}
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
        className={`tradingview-widget-container w-full bg-[#07080b] ${
          fullscreen
            ? 'flex-1 min-h-0'
            : 'h-[380px] sm:h-[460px] lg:h-[520px] xl:h-[560px]'
        }`}
      />
    </div>
  );
}
