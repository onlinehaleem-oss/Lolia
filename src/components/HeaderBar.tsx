'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BellOff,
  Brain,
  Clock,
  FlaskConical,
  Globe,
  LogOut,
  MessageSquareText,
  Scan,
  ShieldCheck,
} from 'lucide-react';
import { BRAND, type Lang } from '@/config/brand';
import type { GoldFeedSource, SymbolId } from '@/lib/market/types';
import type { SessionSnapshot } from '@/lib/strategy/types';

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
  tickers: Record<SymbolId, AssetTicker | null>;
  goldSource?: GoldFeedSource;
  goldMarketClosed?: boolean;
  session: SessionSnapshot;
  wsConnected: boolean;
  activeStrategyCount: number;
  alertsEnabled?: boolean;
  onToggleAlerts?: () => void;
  sniperAlertsOnly?: boolean;
  onToggleSniperAlerts?: () => void;
  dailyLossLocked?: boolean;
  zenMode?: boolean;
  onToggleZenMode?: () => void;
  onOpenBacktest?: () => void;
  onOpenJournal?: () => void;
  onOpenCopilot?: () => void;
  onOpenBrain: () => void;
  onOpenStatus: () => void;
  onLogout: () => void;
}

function formatTickerPrice(symbol: SymbolId, price: number | undefined): string {
  if (!price) return '—';
  return price.toLocaleString('en-US', {
    minimumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
    maximumFractionDigits: symbol === 'XAUUSD' ? 2 : 1,
  });
}

export function HeaderBar({
  lang,
  onToggleLang,
  symbol,
  onSelectSymbol,
  tickers,
  goldSource = 'comex',
  goldMarketClosed = false,
  session,
  wsConnected,
  activeStrategyCount,
  alertsEnabled = false,
  onToggleAlerts,
  sniperAlertsOnly = true,
  onToggleSniperAlerts,
  dailyLossLocked = false,
  zenMode = false,
  onToggleZenMode,
  onOpenBacktest,
  onOpenJournal,
  onOpenCopilot,
  onOpenBrain,
  onOpenStatus,
  onLogout,
}: HeaderBarProps) {
  const isAr = lang === 'ar';
  const prevPricesRef = useRef<Partial<Record<SymbolId, number>>>({});
  const flashTimersRef = useRef<Partial<Record<SymbolId, number>>>({});
  const [flashDir, setFlashDir] = useState<Partial<Record<SymbolId, 'up' | 'down'>>>({});

  useEffect(() => {
    for (const id of ['XAUUSD', 'BTCUSDT'] as SymbolId[]) {
      const price = tickers[id]?.price;
      const prev = prevPricesRef.current[id];
      if (price && prev && price !== prev) {
        const dir: 'up' | 'down' = price > prev ? 'up' : 'down';
        setFlashDir((cur) => ({ ...cur, [id]: dir }));
        const prevTimer = flashTimersRef.current[id];
        if (prevTimer !== undefined) window.clearTimeout(prevTimer);
        flashTimersRef.current[id] = window.setTimeout(() => {
          setFlashDir((cur) => {
            if (!cur[id]) return cur;
            const next = { ...cur };
            delete next[id];
            return next;
          });
          delete flashTimersRef.current[id];
        }, 400);
      }
      if (price) prevPricesRef.current[id] = price;
    }
  }, [tickers]);

  useEffect(() => {
    const timers = flashTimersRef.current;
    return () => {
      for (const id of Object.keys(timers) as SymbolId[]) {
        const t = timers[id];
        if (t !== undefined) window.clearTimeout(t);
      }
    };
  }, []);

  return (
    <header className="sticky top-0 z-30 border-b border-[#1c1c21] bg-[#060606]/95 backdrop-blur-md">
      <div className="h-[2px] w-full bg-gradient-to-l from-[#ffd059] via-[#f5b82e] to-[#c9921c]" />
      <div className="mx-auto max-w-[1440px] px-3 py-2 sm:px-5 lg:py-2.5">
        {/* Desktop: symmetrical 3-column grid | Mobile/Tablet: 2 clean balanced rows */}
        <div className="flex flex-col gap-2 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center lg:gap-3">
          {/* Row 1 (Mobile) / Start Column (Desktop): Brand + Compact Mobile Utility Cluster */}
          <div className="flex items-center justify-between gap-2 lg:justify-start">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F5B82E] text-[#060606] shadow-[0_0_20px_rgba(245,184,46,0.3)]">
                <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                  <path d="M12 2L20.5 12L12 22L3.5 12L12 2ZM12 6.6L7.4 12L12 17.4L16.6 12L12 6.6Z" />
                </svg>
              </div>
              <div className="flex min-w-0 flex-col leading-none">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-sm font-bold tracking-[0.14em] text-white">
                    {BRAND.name}
                  </span>
                  <span className="hidden rounded border border-[#2c2c32] bg-[#141416] px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-[#F5B82E] sm:inline">
                    {BRAND.modelTag}
                  </span>
                </div>
                <span className="mt-1 hidden truncate text-[10px] text-[#71717a] sm:inline">
                  {isAr ? BRAND.taglineAr : BRAND.taglineEn}
                </span>
              </div>
            </div>

            {/* Mobile-only utility icons */}
            <div className="flex items-center gap-1.5 lg:hidden">
              {onToggleZenMode && (
              <button
                type="button"
                onClick={onToggleZenMode}
                className={`flex h-9 w-9 items-center justify-center rounded-lg border text-xs transition cursor-pointer ${
                  zenMode
                    ? 'border-[#F5B82E]/60 bg-[#F5B82E]/15 text-[#F5B82E]'
                    : 'border-[#242429] bg-[#0e0e11] text-[#a1a1aa] hover:border-[#F5B82E]/50 hover:text-white'
                }`}
                title={isAr ? 'وضع التركيز الخالص (Z)' : 'Zen Focus Mode (Z)'}
                aria-label={isAr ? 'وضع التركيز الخالص' : 'Toggle Zen Focus Mode'}
                aria-pressed={zenMode}
              >
                <Scan className="h-4 w-4" />
              </button>
            )}

            {onToggleAlerts && (
                <button
                  type="button"
                  onClick={onToggleAlerts}
                  className={`flex h-9 w-9 items-center justify-center rounded-lg border text-xs transition cursor-pointer ${
                    alertsEnabled
                      ? 'border-[#F5B82E]/50 bg-[#F5B82E]/15 text-[#F5B82E]'
                      : 'border-[#242429] bg-[#0e0e11] text-[#a1a1aa]'
                  }`}
                  aria-label={isAr ? 'تبديل التنبيهات' : 'Toggle Alerts'}
                  aria-pressed={alertsEnabled}
                >
                  {alertsEnabled ? (
                    <Bell className="h-4 w-4" />
                  ) : (
                    <BellOff className="h-4 w-4" />
                  )}
                </button>
              )}
              {alertsEnabled && onToggleSniperAlerts && (
                <button
                  type="button"
                  onClick={onToggleSniperAlerts}
                  className={`flex h-9 items-center justify-center rounded-lg border px-1.5 font-mono text-[10px] font-extrabold transition cursor-pointer ${
                    sniperAlertsOnly
                      ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-[#242429] bg-[#0e0e11] text-[#a1a1aa]'
                  }`}
                  title={
                    sniperAlertsOnly
                      ? isAr ? 'تنبيهات A+/A فقط' : 'Alerts: A+/A Sniper Only'
                      : isAr ? 'كل التنبيهات' : 'Alerts: All Signals'
                  }
                  aria-label={
                    sniperAlertsOnly
                      ? isAr ? 'تنبيهات A+/A فقط' : 'Sniper A+/A Alerts Only'
                      : isAr ? 'كل التنبيهات' : 'All Signal Alerts'
                  }
                  aria-pressed={sniperAlertsOnly}
                >
                  {sniperAlertsOnly ? 'A+' : 'ALL'}
                </button>
              )}

              {onOpenJournal && (
                <button
                  type="button"
                  onClick={onOpenJournal}
                  className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#242429] bg-[#0e0e11] text-[#d4d4d8] transition cursor-pointer"
                  aria-label={isAr ? 'سجل الصفقات' : 'Trade Journal'}
                >
                  <BarChart3 className="h-4 w-4" />
                  {dailyLossLocked && (
                    <span className="absolute -end-0.5 -top-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[#060606]" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={onOpenStatus}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#242429] bg-[#0e0e11] text-[#d4d4d8] transition cursor-pointer"
                aria-label={isAr ? 'حالة النظام' : 'System Status'}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    wsConnected ? 'bg-emerald-400 animate-pulse-soft' : 'bg-[#F5B82E]'
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={onToggleLang}
                className="flex h-9 min-w-[40px] items-center justify-center rounded-lg border border-[#242429] bg-[#0e0e11] px-2 font-mono text-[11px] font-bold text-[#F5B82E] cursor-pointer"
                aria-label="Toggle Language"
              >
                {isAr ? 'EN' : 'AR'}
              </button>

              <button
                type="button"
                onClick={onLogout}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#242429] bg-[#0e0e11] text-[#d4d4d8] cursor-pointer"
                aria-label={isAr ? 'تسجيل الخروج' : 'Sign Out'}
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Center Column (Desktop) / Symmetrical 50/50 Twin Cards (Mobile): GOLD & BTC */}
          <div className="grid grid-cols-2 gap-2 lg:flex lg:items-center lg:justify-center">
            {(['XAUUSD', 'BTCUSDT'] as SymbolId[]).map((id) => {
              const t = tickers[id];
              const active = symbol === id;
              const up = (t?.changePercent ?? 0) >= 0;
              const flash = flashDir[id];
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectSymbol(id)}
                  className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-start transition cursor-pointer lg:min-w-[168px] ${
                    flash === 'up'
                      ? 'tick-flash-up'
                      : flash === 'down'
                        ? 'tick-flash-down'
                        : ''
                  } ${
                    active
                      ? 'border-[#F5B82E]/70 bg-[#F5B82E]/[0.09] shadow-[0_0_20px_rgba(245,184,46,0.12)]'
                      : 'border-[#1e1e22] bg-[#0d0d10] hover:border-[#2e2e35]'
                  }`}
                >
                  <div className="min-w-0 leading-tight">
                    <div className="flex items-center gap-1">
                      <span className="font-mono text-[11px] font-bold text-white sm:text-xs">
                        {id === 'XAUUSD' ? 'GOLD' : 'BTC'}
                      </span>
                      <span className="hidden truncate text-[10px] text-[#a1a1aa] sm:inline">
                        {id === 'XAUUSD' ? (isAr ? 'الذهب' : 'XAU') : isAr ? 'بيتكوين' : 'USDT'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 font-mono text-[9px] text-[#71717a]">
                      <span>
                        {id === 'XAUUSD'
                          ? goldSource === 'paxg'
                            ? 'PAXG 24/7'
                            : t?.feedLabel?.includes('SPOT')
                              ? 'XAU/USD SPOT'
                              : 'COMEX GC=F'
                          : 'BINANCE'}
                      </span>
                      {id === 'XAUUSD' && goldSource === 'comex' && goldMarketClosed && (
                        <span className="rounded bg-amber-500/20 px-1 text-[8px] font-bold text-amber-300">
                          {isAr ? 'مغلق' : 'CLOSED'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-end font-mono leading-tight tabular-nums" dir="ltr">
                    <div className="text-xs font-bold text-[#F5B82E] sm:text-sm">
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

          {/* Desktop End Column: Killzone + All Tool Controls */}
          <div className="hidden lg:flex lg:items-center lg:justify-end lg:gap-1.5">
            <div
              className={`hidden 2xl:flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                session.isKillzone
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-[#242429] bg-[#0e0e11] text-[#a1a1aa]'
              }`}
              title={isAr ? session.noteAr : session.noteEn}
            >
              <Clock className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">{isAr ? session.labelAr : session.labelEn}</span>
              <span className="font-mono text-[10px] opacity-80" dir="ltr">
                {session.cairoTime}
              </span>
            </div>

            {onToggleZenMode && (
              <button
                type="button"
                onClick={onToggleZenMode}
                className={`flex h-8 w-8 items-center justify-center rounded-lg border text-xs transition cursor-pointer ${
                  zenMode
                    ? 'border-[#F5B82E]/60 bg-[#F5B82E]/15 text-[#F5B82E]'
                    : 'border-[#242429] bg-[#0e0e11] text-[#a1a1aa] hover:border-[#F5B82E]/50 hover:text-white'
                }`}
                title={isAr ? 'وضع التركيز الخالص (Z)' : 'Zen Focus Mode (Z)'}
                aria-label={isAr ? 'وضع التركيز الخالص' : 'Toggle Zen Focus Mode'}
                aria-pressed={zenMode}
              >
                <Scan className="h-3.5 w-3.5" />
              </button>
            )}

            {onToggleAlerts && (
              <button
                type="button"
                onClick={onToggleAlerts}
                className={`flex h-8 w-8 items-center justify-center rounded-lg border text-xs transition cursor-pointer ${
                  alertsEnabled
                    ? 'border-[#F5B82E]/50 bg-[#F5B82E]/15 text-[#F5B82E]'
                    : 'border-[#242429] bg-[#0e0e11] text-[#a1a1aa] hover:border-[#F5B82E]/50 hover:text-white'
                }`}
                title={
                  alertsEnabled
                    ? isAr
                      ? 'إيقاف التنبيهات الصوتية'
                      : 'Mute Signal Alerts'
                    : isAr
                      ? 'تفعيل تنبيهات الدخول والخروج'
                      : 'Enable Signal Alerts'
                }
                aria-label={isAr ? 'تبديل التنبيهات' : 'Toggle Alerts'}
                aria-pressed={alertsEnabled}
              >
                {alertsEnabled ? (
                  <Bell className="h-3.5 w-3.5" />
                ) : (
                  <BellOff className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            {alertsEnabled && onToggleSniperAlerts && (
              <button
                type="button"
                onClick={onToggleSniperAlerts}
                className={`flex h-8 items-center justify-center rounded-lg border px-1.5 font-mono text-[10px] font-extrabold transition cursor-pointer ${
                  sniperAlertsOnly
                    ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300'
                    : 'border-[#242429] bg-[#0e0e11] text-[#a1a1aa] hover:border-[#F5B82E]/50 hover:text-white'
                }`}
                title={
                  sniperAlertsOnly
                    ? isAr ? 'تنبيهات A+/A فقط (اضغط لتفعيل الكل)' : 'Sniper A+/A alerts only'
                    : isAr ? 'كل التنبيهات مفعّلة' : 'All signal alerts active'
                }
                aria-label={isAr ? 'تبديل تصفية تنبيهات القناص' : 'Toggle Sniper Alerts Filter'}
                aria-pressed={sniperAlertsOnly}
              >
                {sniperAlertsOnly ? 'A+' : 'ALL'}
              </button>
            )}

            {onOpenBacktest && (
              <button
                type="button"
                onClick={onOpenBacktest}
                className="flex h-8 items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/20 cursor-pointer"
                title={isAr ? 'مختبر الاختبار المتقدّم (T)' : 'Backtest Studio (T)'}
                aria-label="Backtest Studio"
              >
                <FlaskConical className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">{isAr ? 'المختبر' : 'Studio'}</span>
              </button>
            )}

            {onOpenJournal && (
              <button
                type="button"
                onClick={onOpenJournal}
                className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-[#242429] bg-[#0e0e11] text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-[#F5B82E] cursor-pointer"
                title={isAr ? 'سجل الصفقات واختبار الاستراتيجية (J)' : 'Trade Journal (J)'}
                aria-label="Trade Journal"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                {dailyLossLocked && (
                  <span className="absolute -end-1 -top-1 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[#060606]" />
                )}
              </button>
            )}

            {onOpenCopilot && (
              <button
                type="button"
                onClick={onOpenCopilot}
                className="flex h-8 items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-400/10 px-2 text-xs font-bold text-sky-300 transition hover:bg-sky-400/20 cursor-pointer"
                title={isAr ? 'اسأل الذكاء + تحليل صور الشارت (C)' : 'Ask AI + Chart Vision (C)'}
              >
                <MessageSquareText className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">{isAr ? 'اسأل AI' : 'Ask AI'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenBrain}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-[#F5B82E]/40 bg-[#F5B82E]/10 px-2.5 text-xs font-bold text-[#F5B82E] transition hover:bg-[#F5B82E]/20 cursor-pointer"
              title={isAr ? 'مكتبة الاستراتيجيات وتدريب الذكاء (K)' : 'Strategy Knowledge Brain (K)'}
            >
              <Brain className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{isAr ? 'عقل الذكاء' : 'Brain'}</span>
              <span className="rounded bg-[#F5B82E] px-1.5 font-mono text-[10px] font-extrabold text-[#060606]">
                {activeStrategyCount}
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenStatus}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-[#242429] bg-[#0e0e11] px-2 text-xs font-medium text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-white cursor-pointer"
              title={isAr ? 'حالة النظام' : 'System Status'}
              aria-label={isAr ? 'حالة النظام' : 'System Status'}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  wsConnected ? 'bg-emerald-400 animate-pulse-soft' : 'bg-[#F5B82E]'
                }`}
              />
              <ShieldCheck className="h-3.5 w-3.5 text-[#F5B82E]" />
            </button>

            <button
              type="button"
              onClick={onToggleLang}
              className="flex h-8 items-center gap-1 rounded-lg border border-[#242429] bg-[#0e0e11] px-2 font-mono text-xs font-bold text-[#F5B82E] transition hover:border-[#F5B82E]/50 cursor-pointer"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{isAr ? 'EN' : 'AR'}</span>
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#242429] bg-[#0e0e11] text-[#d4d4d8] transition hover:border-red-500/50 hover:text-red-300 cursor-pointer"
              title={isAr ? 'تسجيل الخروج' : 'Sign Out'}
              aria-label={isAr ? 'تسجيل الخروج' : 'Sign Out'}
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
