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
  MoreVertical,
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
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const mobileMenuContainerRef = useRef<HTMLDivElement>(null);
  const [flashDir, setFlashDir] = useState<Partial<Record<SymbolId, 'up' | 'down'>>>({});
  const [menuOpen, setMenuOpen] = useState(false);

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

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        menuContainerRef.current?.contains(target) ||
        mobileMenuContainerRef.current?.contains(target)
      ) {
        return;
      }
      setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const renderSettingsMenu = () => (
    <div
      role="menu"
      aria-label={isAr ? 'الإعدادات والمزيد' : 'Settings and more'}
      className="studio-popover absolute end-0 top-full z-50 mt-2 w-64 rounded-xl border border-white/[0.1] bg-[#0d0f14]/98 p-1.5 shadow-2xl backdrop-blur-xl"
    >
      {onOpenJournal && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            setMenuOpen(false);
            onOpenJournal();
          }}
          className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.06] hover:text-white cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-zinc-400" />
            <span>{isAr ? 'سجل الصفقات' : 'Trade Journal'}</span>
          </span>
          {dailyLossLocked ? (
            <span className="rounded bg-red-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-red-300">
              {isAr ? 'مقفول' : 'LOCKED'}
            </span>
          ) : (
            <span className="font-mono text-[10px] text-zinc-500">J</span>
          )}
        </button>
      )}

      {onToggleAlerts && (
        <div className="space-y-1">
          <button
            type="button"
            role="menuitem"
            aria-pressed={alertsEnabled}
            onClick={onToggleAlerts}
            className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.06] hover:text-white cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {alertsEnabled ? (
                <Bell className="h-4 w-4 text-[#F5B82E]" />
              ) : (
                <BellOff className="h-4 w-4 text-zinc-400" />
              )}
              <span>{isAr ? 'تنبيهات الإشارات' : 'Signal Alerts'}</span>
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                alertsEnabled
                  ? 'bg-[#F5B82E]/15 text-[#F5B82E]'
                  : 'bg-white/[0.06] text-zinc-400'
              }`}
            >
              {alertsEnabled ? (isAr ? 'مفعّل' : 'ON') : isAr ? 'إيقاف' : 'OFF'}
            </span>
          </button>

          {alertsEnabled && onToggleSniperAlerts && (
            <div className="flex items-center justify-between rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-zinc-300">
              <span>{isAr ? 'نطاق التنبيه' : 'Alert Filter'}</span>
              <button
                type="button"
                aria-pressed={sniperAlertsOnly}
                onClick={onToggleSniperAlerts}
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold transition cursor-pointer ${
                  sniperAlertsOnly
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/[0.1] bg-[#14161d] text-zinc-300 hover:text-white'
                }`}
              >
                {sniperAlertsOnly ? (isAr ? 'A+ / A فقط' : 'A+/A Only') : isAr ? 'الكل' : 'ALL'}
              </button>
            </div>
          )}
        </div>
      )}

      {onToggleZenMode && (
        <button
          type="button"
          role="menuitem"
          aria-pressed={zenMode}
          onClick={() => {
            setMenuOpen(false);
            onToggleZenMode();
          }}
          className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.06] hover:text-white cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Scan className={`h-4 w-4 ${zenMode ? 'text-[#F5B82E]' : 'text-zinc-400'}`} />
            <span>{isAr ? 'وضع التركيز (Zen)' : 'Zen Focus Mode'}</span>
          </span>
          <span className="font-mono text-[10px] text-zinc-500">
            {zenMode ? (isAr ? 'مفعّل' : 'ON') : 'Z'}
          </span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          setMenuOpen(false);
          onOpenStatus();
        }}
        className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.06] hover:text-white cursor-pointer"
      >
        <span className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-zinc-400" />
          <span>{isAr ? 'حالة النظام' : 'System Status'}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-zinc-400">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              wsConnected ? 'bg-emerald-400' : 'bg-[#F5B82E]'
            }`}
          />
          {wsConnected ? 'LIVE' : 'SYNC'}
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          setMenuOpen(false);
          onToggleLang();
        }}
        className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.06] hover:text-white cursor-pointer"
      >
        <span className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-zinc-400" />
          <span>{isAr ? 'اللغة' : 'Language'}</span>
        </span>
        <span className="font-mono text-[10px] font-bold text-[#F5B82E]">
          {isAr ? 'English' : 'العربية'}
        </span>
      </button>

      <div className="my-1 h-px bg-white/[0.07]" role="separator" />

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          setMenuOpen(false);
          onLogout();
        }}
        className="flex min-h-[38px] w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-300 transition hover:bg-red-500/10 hover:text-red-200 cursor-pointer"
      >
        <LogOut className="h-4 w-4" />
        <span>{isAr ? 'تسجيل الخروج' : 'Sign Out'}</span>
      </button>
    </div>
  );

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#060608]/92 backdrop-blur-xl">
      <div className="h-px w-full bg-gradient-to-l from-transparent via-[#F5B82E]/55 to-transparent" />
      <div className="mx-auto max-w-[1440px] px-3 py-2 sm:px-5 lg:py-0">
        <div className="flex flex-col gap-2 lg:grid lg:h-[56px] lg:grid-cols-[1fr_auto_1fr] lg:items-center lg:gap-3">
          {/* Start Column: Brand + Live Status Pill + Killzone Clock (2xl) */}
          <div className="flex items-center justify-between gap-2 lg:justify-start">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F5B82E] text-[#060608]">
                <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
                  <path d="M12 2L20.5 12L12 22L3.5 12L12 2ZM12 6.6L7.4 12L12 17.4L16.6 12L12 6.6Z" />
                </svg>
              </div>
              <span className="font-mono text-sm font-bold tracking-[0.14em] text-white">
                {BRAND.name}
              </span>
              <button
                type="button"
                onClick={onOpenStatus}
                className="inline-flex h-7 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#0c0d11] px-2 font-mono text-[10px] font-bold text-zinc-300 transition hover:border-white/20 hover:text-white cursor-pointer"
                title={isAr ? 'حالة النظام' : 'System Status'}
                aria-label={isAr ? 'حالة النظام' : 'System Status'}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    wsConnected ? 'bg-emerald-400 animate-pulse-soft' : 'bg-[#F5B82E]'
                  }`}
                />
                <span>{wsConnected ? 'LIVE' : 'SYNC'}</span>
              </button>

              <div
                className={`hidden 2xl:flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[10px] font-semibold ${
                  session.isKillzone
                    ? 'border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-300'
                    : 'border-white/[0.07] bg-[#0c0d11] text-zinc-400'
                }`}
                title={isAr ? session.noteAr : session.noteEn}
              >
                <Clock className="h-3 w-3" />
                <span className="whitespace-nowrap">{isAr ? session.labelAr : session.labelEn}</span>
                <span className="font-mono text-[10px] opacity-80" dir="ltr">
                  {session.cairoTime}
                </span>
              </div>
            </div>

            {/* Mobile-only compact utility cluster: Language + More Menu */}
            <div className="flex items-center gap-1.5 lg:hidden">
              <button
                type="button"
                onClick={onToggleLang}
                className="flex min-h-[40px] min-w-[44px] items-center justify-center rounded-lg border border-white/[0.08] bg-[#0e1015] px-2 font-mono text-[11px] font-bold text-zinc-200 transition hover:border-white/20 cursor-pointer"
                aria-label={isAr ? 'Switch to English' : 'التبديل للعربية'}
              >
                {isAr ? 'EN' : 'AR'}
              </button>

              <div className="relative" ref={mobileMenuContainerRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label={isAr ? 'المزيد والإعدادات' : 'Settings and more'}
                  className="relative flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-white/[0.08] bg-[#0e1015] text-zinc-200 transition hover:border-white/20 hover:text-white cursor-pointer"
                >
                  <MoreVertical className="h-4 w-4" />
                  {(dailyLossLocked || alertsEnabled) && (
                    <span
                      className={`absolute end-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${
                        dailyLossLocked ? 'bg-red-500' : 'bg-[#F5B82E]'
                      }`}
                    />
                  )}
                </button>
                {menuOpen && renderSettingsMenu()}
              </div>
            </div>
          </div>

          {/* Center Column: Unified Segmented Twin Asset Switcher */}
          <div
            className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-[#0c0d11] p-1 lg:flex lg:items-center"
            role="tablist"
            aria-label={isAr ? 'اختيار الأصل' : 'Select asset'}
          >
            {(['XAUUSD', 'BTCUSDT'] as SymbolId[]).map((id) => {
              const t = tickers[id];
              const active = symbol === id;
              const up = (t?.changePercent ?? 0) >= 0;
              const flash = flashDir[id];
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectSymbol(id)}
                  className={`flex min-h-[40px] min-w-0 items-center justify-between gap-2 rounded-lg px-3 py-1 text-start transition cursor-pointer lg:min-h-[36px] lg:w-[172px] ${
                    flash === 'up'
                      ? 'tick-flash-up'
                      : flash === 'down'
                        ? 'tick-flash-down'
                        : ''
                  } ${
                    active
                      ? 'bg-[#161922] ring-1 ring-[#F5B82E]/45 shadow-sm'
                      : 'bg-transparent hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="min-w-0 leading-tight">
                    <div className="flex items-center gap-1">
                      <span className="font-mono text-[11px] font-bold text-white">
                        {id === 'XAUUSD' ? 'GOLD' : 'BTC'}
                      </span>
                      <span className="hidden truncate text-[10px] text-zinc-400 sm:inline">
                        {id === 'XAUUSD' ? (isAr ? 'الذهب' : 'XAU') : isAr ? 'بيتكوين' : 'USDT'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 font-mono text-[9px] text-zinc-500">
                      <span className="truncate">
                        {id === 'XAUUSD'
                          ? goldSource === 'paxg'
                            ? 'PAXG 24/7'
                            : t?.feedLabel?.includes('SPOT')
                              ? 'XAU/USD SPOT'
                              : 'COMEX'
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
                    <div
                      className={`text-xs font-bold sm:text-[13px] ${
                        active ? 'text-[#F5B82E]' : 'text-zinc-200'
                      }`}
                    >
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

          {/* Desktop End Column: 3 Unified Workspace Controls + 1 Settings Menu */}
          <div className="hidden lg:flex lg:items-center lg:justify-end lg:gap-1.5">
            {onOpenBacktest && (
              <button
                type="button"
                onClick={onOpenBacktest}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#0e1015] px-2.5 text-xs font-semibold text-zinc-200 transition hover:border-white/20 hover:text-white cursor-pointer"
                title={isAr ? 'مختبر الاختبار المتقدّم (T)' : 'Backtest Studio (T)'}
                aria-label={isAr ? 'المختبر' : 'Backtest Studio'}
              >
                <FlaskConical className="h-3.5 w-3.5 text-zinc-400" />
                <span className="hidden xl:inline">{isAr ? 'المختبر' : 'Studio'}</span>
              </button>
            )}

            {onOpenCopilot && (
              <button
                type="button"
                onClick={onOpenCopilot}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#0e1015] px-2.5 text-xs font-semibold text-zinc-200 transition hover:border-white/20 hover:text-white cursor-pointer"
                title={isAr ? 'اسأل الذكاء + تحليل صور الشارت (C)' : 'Ask AI + Chart Vision (C)'}
                aria-label={isAr ? 'اسأل AI' : 'Ask AI'}
              >
                <MessageSquareText className="h-3.5 w-3.5 text-zinc-400" />
                <span className="hidden xl:inline">{isAr ? 'اسأل AI' : 'Ask AI'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenBrain}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-[#F5B82E]/30 bg-[#F5B82E]/[0.08] px-2.5 text-xs font-bold text-[#F5B82E] transition hover:border-[#F5B82E]/50 hover:bg-[#F5B82E]/[0.14] cursor-pointer"
              title={isAr ? 'مكتبة الاستراتيجيات وتدريب الذكاء (K)' : 'Strategy Knowledge Brain (K)'}
            >
              <Brain className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{isAr ? 'عقل الذكاء' : 'Brain'}</span>
              <span className="rounded bg-[#F5B82E] px-1.5 font-mono text-[10px] font-extrabold text-[#060608]">
                {activeStrategyCount}
              </span>
            </button>

            <div className="relative" ref={menuContainerRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label={isAr ? 'المزيد والإعدادات' : 'Settings and more'}
                title={isAr ? 'المزيد والإعدادات' : 'Settings & More'}
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-[#0e1015] text-zinc-300 transition hover:border-white/20 hover:text-white cursor-pointer"
              >
                <MoreVertical className="h-4 w-4" />
                {(dailyLossLocked || alertsEnabled) && (
                  <span
                    className={`absolute end-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${
                      dailyLossLocked ? 'bg-red-500' : 'bg-[#F5B82E]'
                    }`}
                  />
                )}
              </button>
              {menuOpen && renderSettingsMenu()}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
