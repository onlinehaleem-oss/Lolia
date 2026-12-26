'use client';

import React from 'react';
import { Activity, Globe, LogOut, Play, Radio, ShieldCheck } from 'lucide-react';
import { BRAND, type Lang } from '@/config/brand';
import type { SymbolId, Timeframe } from '@/lib/market/types';

export interface AssetTicker {
  price: number;
  changePercent: number;
  feedLabel: string;
}

interface HeaderBarProps {
  lang: Lang;
  onToggleLang: () => void;
  symbol: SymbolId;
  onSelectSymbol: (s: SymbolId) => void;
  timeframe: Timeframe;
  onSelectTimeframe: (tf: Timeframe) => void;
  mode: 'live' | 'replay';
  onSelectMode: (m: 'live' | 'replay') => void;
  activeStep: number; // 0=MODEL, 1..6=Steps, 7=RECAP
  eyebrow: string;
  headline: string;
  headlineHighlight: string;
  tickers: Record<SymbolId, AssetTicker | null>;
  wsConnected: boolean;
  onOpenStatus: () => void;
  onLogout: () => void;
}

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1h', '4h'];

function formatTickerPrice(symbol: SymbolId, price: number | undefined): string {
  if (!price) return '—';
  return price.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

function renderHeadline(headline: string, highlight: string) {
  if (!highlight || !headline.includes(highlight)) {
    return <span>{headline}</span>;
  }
  const idx = headline.indexOf(highlight);
  const before = headline.slice(0, idx);
  const after = headline.slice(idx + highlight.length);
  return (
    <>
      <span>{before}</span>
      <span className="text-[#F5B82E]">{highlight}</span>
      <span>{after}</span>
    </>
  );
}

export function HeaderBar({
  lang,
  onToggleLang,
  symbol,
  onSelectSymbol,
  timeframe,
  onSelectTimeframe,
  mode,
  onSelectMode,
  activeStep,
  eyebrow,
  headline,
  headlineHighlight,
  tickers,
  wsConnected,
  onOpenStatus,
  onLogout,
}: HeaderBarProps) {
  const isAr = lang === 'ar';
  const progressPercent = mode === 'live' ? 100 : Math.round((activeStep / 7) * 100);
  const stageLabel =
    activeStep === 0
      ? 'MODEL'
      : activeStep === 7
        ? 'RECAP'
        : `0${activeStep}/06`;

  return (
    <header className="relative w-full">
      {/* Global top gold progress line */}
      <div className="h-[3px] w-full bg-[#18181b]">
        <div
          className="h-full bg-gradient-to-l from-[#ffd059] via-[#f5b82e] to-[#c9921c] transition-all duration-500"
          style={{ width: `${Math.max(progressPercent, 8)}%` }}
        />
      </div>

      <div className="hero-glow">
        <div className="mx-auto max-w-6xl px-3 sm:px-5 pt-4 pb-3">
          {/* Top Brand Bar (mirrors video top header) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F5B82E] text-[#060606] shadow-[0_0_20px_rgba(245,184,46,0.35)]">
                <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current" aria-hidden="true">
                  <path d="M12 2L20.5 12L12 22L3.5 12L12 2ZM12 6.6L7.4 12L12 17.4L16.6 12L12 6.6Z" />
                </svg>
              </div>
              <div className="flex flex-col leading-none">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold tracking-[0.14em] text-white">
                    {BRAND.name}
                  </span>
                  <span className="rounded border border-[#2c2c32] bg-[#141416] px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-[#a1a1aa]">
                    {BRAND.modelTag}
                  </span>
                </div>
                <span className="mt-1 text-[10px] text-[#71717a]">
                  {isAr ? BRAND.taglineAr : BRAND.taglineEn}
                </span>
              </div>
            </div>

            {/* Right: 6-segment step indicator + controls */}
            <div className="flex flex-wrap items-center gap-2.5">
              {/* 6-segment progress pills */}
              <div className="hidden sm:flex items-center gap-1.5 rounded-full border border-[#1e1e22] bg-[#0d0d0d] px-3 py-1.5">
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5, 6].map((idx) => (
                    <span
                      key={idx}
                      className={`h-[3px] w-4 rounded-full transition-colors ${
                        mode === 'live' || activeStep >= idx
                          ? 'bg-[#F5B82E]'
                          : 'bg-[#2c2c32]'
                      }`}
                    />
                  ))}
                </div>
                <span className="ms-1.5 font-mono text-[11px] font-semibold text-[#F5B82E] tabular-nums">
                  {mode === 'live' ? (wsConnected ? 'LIVE' : 'SYNC') : stageLabel}
                </span>
              </div>

              {/* Online Status button */}
              <button
                type="button"
                onClick={onOpenStatus}
                className="flex items-center gap-1.5 rounded-lg border border-[#26262b] bg-[#0d0d0d] px-2.5 py-1.5 text-xs font-medium text-[#d4d4d8] transition hover:border-[#F5B82E]/60 hover:text-white cursor-pointer"
                title={isAr ? 'حالة الاتصال والنشر' : 'Online Status & Deploy'}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    wsConnected ? 'bg-emerald-400 animate-pulse-soft' : 'bg-[#F5B82E]'
                  }`}
                />
                <ShieldCheck className="h-3.5 w-3.5 text-[#F5B82E]" />
                <span className="hidden md:inline">
                  {isAr ? 'حالة النظام' : 'Status'}
                </span>
              </button>

              {/* AR / EN Toggle */}
              <button
                type="button"
                onClick={onToggleLang}
                className="flex items-center gap-1.5 rounded-lg border border-[#26262b] bg-[#0d0d0d] px-2.5 py-1.5 font-mono text-xs font-semibold text-[#F5B82E] transition hover:border-[#F5B82E]/60 cursor-pointer"
              >
                <Globe className="h-3.5 w-3.5" />
                <span>{isAr ? 'EN' : 'AR'}</span>
              </button>

              {/* Sign Out */}
              <button
                type="button"
                onClick={onLogout}
                className="flex items-center gap-1.5 rounded-lg border border-[#26262b] bg-[#0d0d0d] px-2.5 py-1.5 text-xs font-medium text-[#d4d4d8] transition hover:border-red-500/50 hover:text-red-300 cursor-pointer"
                title={isAr ? 'تسجيل الخروج' : 'Sign Out'}
                aria-label={isAr ? 'تسجيل الخروج' : 'Sign Out'}
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden md:inline">
                  {isAr ? 'خروج' : 'Sign Out'}
                </span>
              </button>
            </div>
          </div>

          {/* Asset Switcher + Mode + Timeframes */}
          <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            {/* GOLD & BITCOIN Live Cards */}
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-2.5">
              {(['XAUUSD', 'BTCUSDT'] as SymbolId[]).map((id) => {
                const t = tickers[id];
                const active = symbol === id;
                const up = (t?.changePercent ?? 0) >= 0;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelectSymbol(id)}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-start transition cursor-pointer sm:min-w-[205px] ${
                      active
                        ? 'border-[#F5B82E]/70 bg-[#F5B82E]/[0.08] shadow-[0_0_24px_rgba(245,184,46,0.12)]'
                        : 'border-[#1e1e22] bg-[#0d0d0d] hover:border-[#2c2c32]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-bold tracking-wider text-white">
                          {id === 'XAUUSD' ? 'XAUUSD' : 'BTCUSDT'}
                        </span>
                        <span className="text-[11px] font-medium text-[#a1a1aa]">
                          {id === 'XAUUSD'
                            ? isAr
                              ? 'الذهب'
                              : 'GOLD'
                            : isAr
                              ? 'بيتكوين'
                              : 'BTC'}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[#71717a]">
                        {id === 'XAUUSD' ? 'PAXG 24/7' : 'BINANCE LIVE'}
                      </div>
                    </div>
                    <div className="text-end font-mono tabular-nums">
                      <div className="text-sm font-bold text-[#F5B82E]">
                        {formatTickerPrice(id, t?.price)}
                      </div>
                      <div
                        className={`text-[10px] font-semibold ${
                          up ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {t ? `${up ? '+' : ''}${t.changePercent.toFixed(2)}%` : '—'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Timeframes & Mode Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
              <div className="flex items-center gap-1 rounded-xl border border-[#1e1e22] bg-[#0d0d0d] p-1">
                {TIMEFRAMES.map((tf) => {
                  const active = timeframe === tf;
                  return (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => onSelectTimeframe(tf)}
                      className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold uppercase transition cursor-pointer ${
                        active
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
                  );
                })}
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-[#1e1e22] bg-[#0d0d0d] p-1">
                <button
                  type="button"
                  onClick={() => onSelectMode('live')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                    mode === 'live'
                      ? 'bg-[#F5B82E]/15 text-[#F5B82E] ring-1 ring-[#F5B82E]/40'
                      : 'text-[#a1a1aa] hover:text-white'
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" />
                  <span>{isAr ? 'رادار مباشر' : 'Live AI'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectMode('replay')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                    mode === 'replay'
                      ? 'bg-[#F5B82E]/15 text-[#F5B82E] ring-1 ring-[#F5B82E]/40'
                      : 'text-[#a1a1aa] hover:text-white'
                  }`}
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{isAr ? 'عرض 9:16' : '9:16 Replay'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Hero Eyebrow & Arabic Headline */}
          <div className="mt-5 text-center">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-[0.18em] text-[#F5B82E]/90 uppercase">
              <Activity className="h-3 w-3" />
              <span>{eyebrow}</span>
            </div>
            <h1 className="mt-1.5 text-2xl font-extrabold tracking-tight text-white sm:text-4xl leading-snug">
              {renderHeadline(headline, headlineHighlight)}
            </h1>
          </div>
        </div>
      </div>
    </header>
  );
}
