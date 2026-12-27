'use client';

import React from 'react';
import {
  BarChart3,
  Bell,
  BellOff,
  Brain,
  Clock,
  Globe,
  LogOut,
  MessageSquareText,
  ShieldCheck,
} from 'lucide-react';
import { BRAND, type Lang } from '@/config/brand';
import type { SymbolId } from '@/lib/market/types';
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
  session: SessionSnapshot;
  wsConnected: boolean;
  activeStrategyCount: number;
  alertsEnabled?: boolean;
  onToggleAlerts?: () => void;
  dailyLossLocked?: boolean;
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
  session,
  wsConnected,
  activeStrategyCount,
  alertsEnabled = false,
  onToggleAlerts,
  dailyLossLocked = false,
  onOpenJournal,
  onOpenCopilot,
  onOpenBrain,
  onOpenStatus,
  onLogout,
}: HeaderBarProps) {
  const isAr = lang === 'ar';

  return (
    <header className="sticky top-0 z-30 border-b border-[#1c1c21] bg-[#060606]/95 backdrop-blur-md">
      <div className="h-[2px] w-full bg-gradient-to-l from-[#ffd059] via-[#f5b82e] to-[#c9921c]" />
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 sm:px-5">
        {/* Brand */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F5B82E] text-[#060606] shadow-[0_0_20px_rgba(245,184,46,0.3)]">
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true">
              <path d="M12 2L20.5 12L12 22L3.5 12L12 2ZM12 6.6L7.4 12L12 17.4L16.6 12L12 6.6Z" />
            </svg>
          </div>
          <div className="flex flex-col leading-none">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-sm font-bold tracking-[0.14em] text-white">
                {BRAND.name}
              </span>
              <span className="hidden sm:inline rounded border border-[#2c2c32] bg-[#141416] px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-[#F5B82E]">
                {BRAND.modelTag}
              </span>
            </div>
            <span className="mt-1 hidden sm:inline text-[10px] text-[#71717a]">
              {isAr ? BRAND.taglineAr : BRAND.taglineEn}
            </span>
          </div>
        </div>

        {/* Live Asset Switcher Pills (GOLD & BITCOIN) */}
        <div className="flex items-center gap-2">
          {(['XAUUSD', 'BTCUSDT'] as SymbolId[]).map((id) => {
            const t = tickers[id];
            const active = symbol === id;
            const up = (t?.changePercent ?? 0) >= 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectSymbol(id)}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-1.5 text-start transition cursor-pointer ${
                  active
                    ? 'border-[#F5B82E]/70 bg-[#F5B82E]/[0.09] shadow-[0_0_20px_rgba(245,184,46,0.12)]'
                    : 'border-[#1e1e22] bg-[#0d0d10] hover:border-[#2e2e35]'
                }`}
              >
                <div className="leading-tight">
                  <div className="flex items-center gap-1">
                    <span className="font-mono text-[11px] font-bold text-white">
                      {id === 'XAUUSD' ? 'GOLD' : 'BTC'}
                    </span>
                    <span className="hidden md:inline text-[10px] text-[#a1a1aa]">
                      {id === 'XAUUSD' ? (isAr ? 'الذهب' : 'XAU') : isAr ? 'بيتكوين' : 'USDT'}
                    </span>
                  </div>
                  <div className="hidden sm:block font-mono text-[9px] text-[#71717a]">
                    {id === 'XAUUSD' ? 'PAXG 24/7' : 'BINANCE'}
                  </div>
                </div>
                <div className="text-end font-mono leading-tight tabular-nums" dir="ltr">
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

        {/* Right Controls: Killzone, Strategy Brain, Status, Lang, Logout */}
        <div className="flex items-center gap-1.5">
          {/* Session Killzone Pill */}
          <div
            className={`hidden xl:flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
              session.isKillzone
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-[#242429] bg-[#0e0e11] text-[#a1a1aa]'
            }`}
            title={isAr ? session.noteAr : session.noteEn}
          >
            <Clock className="h-3.5 w-3.5" />
            <span>{isAr ? session.labelAr : session.labelEn}</span>
            <span className="font-mono text-[10px] opacity-80" dir="ltr">
              {session.cairoTime}
            </span>
          </div>

          {/* Alerts Toggle (Sound + Browser Notifications) */}
          {onToggleAlerts && (
            <button
              type="button"
              onClick={onToggleAlerts}
              className={`flex items-center justify-center rounded-lg border p-1.5 text-xs transition cursor-pointer ${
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
              aria-label="Toggle Alerts"
            >
              {alertsEnabled ? (
                <Bell className="h-3.5 w-3.5" />
              ) : (
                <BellOff className="h-3.5 w-3.5" />
              )}
            </button>
          )}

          {/* Journal & Instant Backtest */}
          {onOpenJournal && (
            <button
              type="button"
              onClick={onOpenJournal}
              className="relative flex items-center justify-center rounded-lg border border-[#242429] bg-[#0e0e11] p-1.5 text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-[#F5B82E] cursor-pointer"
              title={isAr ? 'سجل الصفقات واختبار الاستراتيجية' : 'Trade Journal & Backtest'}
              aria-label="Trade Journal & Backtest"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              {dailyLossLocked && (
                <span className="absolute -end-1 -top-1 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[#060606]" />
              )}
            </button>
          )}

          {/* AI Co-Pilot Chat & Vision Button */}
          {onOpenCopilot && (
            <button
              type="button"
              onClick={onOpenCopilot}
              className="flex items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-400/10 px-2 py-1.5 text-xs font-bold text-sky-300 transition hover:bg-sky-400/20 cursor-pointer"
              title={isAr ? 'اسأل الذكاء + تحليل صور الشارت (C)' : 'Ask AI + Chart Vision (C)'}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">
                {isAr ? 'اسأل AI' : 'Ask AI'}
              </span>
            </button>
          )}

          {/* Strategy Brain Button */}
          <button
            type="button"
            onClick={onOpenBrain}
            className="flex items-center gap-1.5 rounded-lg border border-[#F5B82E]/40 bg-[#F5B82E]/10 px-2.5 py-1.5 text-xs font-bold text-[#F5B82E] transition hover:bg-[#F5B82E]/20 cursor-pointer"
            title={isAr ? 'مكتبة الاستراتيجيات وتدريب الذكاء' : 'Strategy Knowledge Brain'}
          >
            <Brain className="h-3.5 w-3.5" />
            <span className="hidden md:inline">
              {isAr ? 'عقل الذكاء' : 'Brain'}
            </span>
            <span className="rounded bg-[#F5B82E] px-1.5 py-0.2 font-mono text-[10px] font-extrabold text-[#060606]">
              {activeStrategyCount}
            </span>
          </button>

          {/* Status */}
          <button
            type="button"
            onClick={onOpenStatus}
            className="flex items-center gap-1.5 rounded-lg border border-[#242429] bg-[#0e0e11] px-2.5 py-1.5 text-xs font-medium text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-white cursor-pointer"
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

          {/* AR / EN */}
          <button
            type="button"
            onClick={onToggleLang}
            className="flex items-center gap-1 rounded-lg border border-[#242429] bg-[#0e0e11] px-2.5 py-1.5 font-mono text-xs font-bold text-[#F5B82E] transition hover:border-[#F5B82E]/50 cursor-pointer"
          >
            <Globe className="h-3.5 w-3.5" />
            <span>{isAr ? 'EN' : 'AR'}</span>
          </button>

          {/* Logout */}
          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-1 rounded-lg border border-[#242429] bg-[#0e0e11] px-2.5 py-1.5 text-xs font-medium text-[#d4d4d8] transition hover:border-red-500/50 hover:text-red-300 cursor-pointer"
            title={isAr ? 'تسجيل الخروج' : 'Sign Out'}
            aria-label={isAr ? 'تسجيل الخروج' : 'Sign Out'}
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
