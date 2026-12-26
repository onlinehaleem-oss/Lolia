'use client';

import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { BRAND, type Lang } from '@/config/brand';
import type { Candle, SymbolId, Timeframe } from '@/lib/market/types';
import type { ActivePosition, SmcAnalysisResult } from '@/lib/smc/types';

interface SmcChartProps {
  lang: Lang;
  symbol: SymbolId;
  timeframe: Timeframe;
  feedLabel: string;
  candles: Candle[];
  analysis: SmcAnalysisResult;
  activePosition: ActivePosition | null;
  mode: 'live' | 'replay';
  wsConnected: boolean;
  // Replay controls
  isPlaying?: boolean;
  onTogglePlay?: () => void;
  onStepPrev?: () => void;
  onStepNext?: () => void;
  onResetReplay?: () => void;
  replaySource?: 'preset' | 'live';
  onSwitchReplaySource?: (src: 'preset' | 'live') => void;
  speed?: 1 | 2;
  onToggleSpeed?: () => void;
  compact916?: boolean;
}

function formatAxisTime(unixSec: number, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: tz,
    }).format(new Date(unixSec * 1000));
  } catch {
    return '00:00';
  }
}

function formatPrice(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: value >= 1000 ? 0 : 2,
    maximumFractionDigits: value >= 1000 ? 1 : 2,
  });
}

function formatPillPrice(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function SmcChart({
  lang,
  symbol,
  timeframe,
  feedLabel,
  candles,
  analysis,
  activePosition,
  mode,
  wsConnected,
  isPlaying = false,
  onTogglePlay,
  onStepPrev,
  onStepNext,
  onResetReplay,
  replaySource = 'preset',
  onSwitchReplaySource,
  speed = 1,
  onToggleSpeed,
  compact916 = false,
}: SmcChartProps) {
  const isAr = lang === 'ar';
  const [showTrend, setShowTrend] = useState(true);
  const [showChoch, setShowChoch] = useState(true);
  const [showFvg, setShowFvg] = useState(true);
  const [showLevels, setShowLevels] = useState(true);

  // Display latest 55 candles max in live mode for crisp readability
  const { visibleCandles, offset } = useMemo(() => {
    const maxVisible = compact916 ? 46 : 60;
    if (candles.length <= maxVisible) {
      return { visibleCandles: candles, offset: 0 };
    }
    const start = candles.length - maxVisible;
    return { visibleCandles: candles.slice(start), offset: start };
  }, [candles, compact916]);

  const W = compact916 ? 560 : 920;
  const H = compact916 ? 370 : 410;
  const PAD_L = 16;
  const PAD_R = 76;
  const PAD_T = 24;
  const PAD_B = 34;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const { minPrice, maxPrice } = useMemo(() => {
    if (visibleCandles.length === 0) return { minPrice: 0, maxPrice: 100 };
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of visibleCandles) {
      if (c.low < lo) lo = c.low;
      if (c.high > hi) hi = c.high;
    }

    // Expand slightly to keep SL/TP lines visible when toggled on
    const refSetup = activePosition
      ? {
          sl: activePosition.stopLoss,
          tp2: activePosition.tp2,
          entry: activePosition.entryPrice,
        }
      : analysis.setup && showLevels
        ? {
            sl: analysis.setup.stopLoss,
            tp2: analysis.setup.tp2,
            entry: analysis.setup.entry,
          }
        : null;

    if (refSetup && showLevels) {
      const span = Math.max(hi - lo, 1);
      if (refSetup.sl >= lo - span * 1.5 && refSetup.sl <= hi + span * 1.5) {
        lo = Math.min(lo, refSetup.sl);
        hi = Math.max(hi, refSetup.sl);
      }
      if (refSetup.tp2 >= lo - span * 1.5 && refSetup.tp2 <= hi + span * 1.5) {
        lo = Math.min(lo, refSetup.tp2);
        hi = Math.max(hi, refSetup.tp2);
      }
    }

    const range = Math.max(hi - lo, 0.5);
    return {
      minPrice: lo - range * 0.08,
      maxPrice: hi + range * 0.08,
    };
  }, [visibleCandles, analysis.setup, activePosition, showLevels]);

  const count = Math.max(visibleCandles.length, 1);
  const slotW = plotW / Math.max(count, mode === 'replay' ? 42 : count);
  const bodyW = Math.max(3, Math.min(11, slotW * 0.62));

  const xOf = (localIdx: number) => PAD_L + localIdx * slotW + slotW / 2;
  const yOf = (price: number) => {
    const ratio = (price - minPrice) / Math.max(maxPrice - minPrice, 0.0001);
    return PAD_T + plotH - ratio * plotH;
  };

  const lastCandle = visibleCandles[visibleCandles.length - 1];
  const lastTimeLabel = lastCandle
    ? formatAxisTime(lastCandle.time, BRAND.defaultTz)
    : '--:--';

  const priceTicks = useMemo(() => {
    const ticks: number[] = [];
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      ticks.push(minPrice + ((maxPrice - minPrice) * i) / steps);
    }
    return ticks;
  }, [minPrice, maxPrice]);

  const timeTickIndices = useMemo(() => {
    const out: number[] = [];
    const maxTickX = W - PAD_R - 36;
    const minPxGap = compact916 ? 70 : 88;
    let lastX = -Infinity;
    for (let i = 0; i < visibleCandles.length; i++) {
      const x = PAD_L + i * slotW + slotW / 2;
      if (x > maxTickX) break;
      if (x - lastX >= minPxGap) {
        out.push(i);
        lastX = x;
      }
    }
    return out;
  }, [visibleCandles.length, W, PAD_R, PAD_L, slotW, compact916]);

  const levels = activePosition
    ? {
        side: activePosition.side,
        entry: activePosition.entryPrice,
        stopLoss: activePosition.stopLoss,
        tp1: activePosition.tp1,
        tp2: activePosition.tp2,
      }
    : analysis.setup;

  const tfLabel =
    timeframe === '1m'
      ? 'M1'
      : timeframe === '5m'
        ? 'M5'
        : timeframe === '15m'
          ? 'M15'
          : timeframe === '1h'
            ? 'H1'
            : 'H4';

  return (
    <div className="card-luxury overflow-hidden rounded-2xl">
      {/* Chart Header Toolbar (mirrors video chart header) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1e1e22] px-3.5 py-2.5 sm:px-4">
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm font-bold tracking-wider text-white">
            {symbol}
          </span>
          <span className="rounded-md border border-[#F5B82E]/50 bg-[#F5B82E]/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[#F5B82E]">
            {tfLabel}
          </span>
          <span className="hidden sm:inline font-mono text-[10px] tracking-wider text-[#71717a]">
            {feedLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Live Cairo Clock Pill */}
          <div className="flex items-center gap-1.5 rounded-full border border-[#2c2c32] bg-[#111113] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-white tabular-nums">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                mode === 'live' && wsConnected
                  ? 'bg-emerald-400 animate-pulse-soft'
                  : 'bg-[#F5B82E]'
              }`}
            />
            <span>{lastTimeLabel}</span>
          </div>

          {/* Toggleable Legend Chips */}
          <div className="flex items-center gap-1.5 text-[10px] font-mono">
            <button
              type="button"
              onClick={() => setShowTrend((v) => !v)}
              className={`flex items-center gap-1 rounded border px-1.5 py-0.5 transition cursor-pointer ${
                showTrend
                  ? 'border-[#60a5fa]/40 bg-[#60a5fa]/10 text-[#93c5fd]'
                  : 'border-[#26262b] text-[#52525b]'
              }`}
            >
              <span className="h-[2px] w-2.5 bg-[#60a5fa]" />
              TREND
            </button>
            <button
              type="button"
              onClick={() => setShowChoch((v) => !v)}
              className={`flex items-center gap-1 rounded border px-1.5 py-0.5 transition cursor-pointer ${
                showChoch
                  ? 'border-[#F5B82E]/40 bg-[#F5B82E]/10 text-[#F5B82E]'
                  : 'border-[#26262b] text-[#52525b]'
              }`}
            >
              <span className="h-2 w-2 rounded-[2px] bg-[#F5B82E]" />
              CHoCH
            </button>
            <button
              type="button"
              onClick={() => setShowFvg((v) => !v)}
              className={`flex items-center gap-1 rounded border px-1.5 py-0.5 transition cursor-pointer ${
                showFvg
                  ? 'border-[#60a5fa]/40 bg-[#60a5fa]/10 text-[#93c5fd]'
                  : 'border-[#26262b] text-[#52525b]'
              }`}
            >
              <span className="h-2 w-2 rounded-[2px] border border-[#60a5fa] bg-[#60a5fa]/30" />
              FVG
            </button>
            <button
              type="button"
              onClick={() => setShowLevels((v) => !v)}
              className={`flex items-center gap-1 rounded border px-1.5 py-0.5 transition cursor-pointer ${
                showLevels
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : 'border-[#26262b] text-[#52525b]'
              }`}
            >
              <span className="h-2 w-2 rounded-[2px] bg-orange-500" />
              SL/TP
            </button>
          </div>
        </div>
      </div>

      {/* Main Custom SVG Candlestick Canvas */}
      <div className="relative bg-[#070708] px-1 pt-2 pb-1">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full select-none"
          role="img"
          aria-label={`${symbol} ${tfLabel} SMC chart`}
        >
          {/* Subtle Horizontal Grid */}
          {priceTicks.map((t, i) => {
            const y = yOf(t);
            return (
              <g key={i}>
                <line
                  x1={PAD_L}
                  y1={y}
                  x2={W - PAD_R}
                  y2={y}
                  stroke="#18181b"
                  strokeWidth={1}
                />
                <text
                  x={W - PAD_R + 8}
                  y={y + 3.5}
                  fill="#71717a"
                  fontSize="10"
                  fontFamily="var(--font-jetbrains), monospace"
                >
                  {formatPrice(t)}
                </text>
              </g>
            );
          })}

          {/* Risk/Reward Zone Shaded Fills (drawn BEHIND candles) */}
          {showLevels && levels && (() => {
            const zoneX = Math.max(PAD_L + plotW * 0.56, xOf(Math.max(0, visibleCandles.length - 12)));
            const zoneW = W - PAD_R - zoneX;
            const yEntry = yOf(levels.entry);
            const yTp2 = yOf(levels.tp2);
            const ySl = yOf(levels.stopLoss);

            const profitTop = Math.min(yEntry, yTp2);
            const profitH = Math.abs(yTp2 - yEntry);
            const lossTop = Math.min(yEntry, ySl);
            const lossH = Math.abs(ySl - yEntry);

            return (
              <g>
                <rect
                  x={zoneX}
                  y={profitTop}
                  width={Math.max(zoneW, 40)}
                  height={Math.max(profitH, 2)}
                  fill="rgba(16, 185, 129, 0.10)"
                />
                <rect
                  x={zoneX}
                  y={lossTop}
                  width={Math.max(zoneW, 40)}
                  height={Math.max(lossH, 2)}
                  fill="rgba(239, 68, 68, 0.11)"
                />
              </g>
            );
          })()}

          {/* FVG Zone Boxes */}
          {showFvg &&
            analysis.structure.fvgs
              .filter((f) => !f.mitigated && f.startIndex >= offset)
              .slice(-2)
              .map((fvg, i) => {
                const startLocal = fvg.startIndex - offset;
                const x1 = xOf(Math.max(0, startLocal));
                const x2 = W - PAD_R;
                const topY = yOf(fvg.top);
                const botY = yOf(fvg.bottom);
                const boxH = Math.max(botY - topY, 6);
                const retestLocal =
                  fvg.retestIndex !== null ? fvg.retestIndex - offset : null;
                return (
                  <g key={`fvg-${i}`}>
                    <rect
                      x={x1}
                      y={topY}
                      width={Math.max(x2 - x1, 20)}
                      height={boxH}
                      fill="rgba(96, 165, 250, 0.16)"
                      stroke="#60a5fa"
                      strokeWidth={1}
                    />
                    <g transform={`translate(${Math.min(x2 - 42, x1 + 6)}, ${topY - 17})`}>
                      <rect width="36" height="15" rx="3" fill="#0c1929" stroke="#60a5fa" strokeWidth="1" />
                      <text x="18" y="10.5" textAnchor="middle" fill="#93c5fd" fontSize="8.5" fontWeight="700" fontFamily="var(--font-jetbrains), monospace">
                        FVG
                      </text>
                    </g>
                    {retestLocal !== null &&
                      retestLocal >= 0 &&
                      retestLocal < visibleCandles.length && (
                        <circle
                          cx={xOf(retestLocal)}
                          cy={yOf(visibleCandles[retestLocal].low)}
                          r={9}
                          fill="rgba(245, 184, 46, 0.18)"
                          stroke="#F5B82E"
                          strokeWidth={1.5}
                        />
                      )}
                  </g>
                );
              })}

          {/* Candlesticks (Gold bullish / Off-white bearish) */}
          {visibleCandles.map((c, idx) => {
            const x = xOf(idx);
            const isBull = c.close >= c.open;
            const yHigh = yOf(c.high);
            const yLow = yOf(c.low);
            const yOpen = yOf(c.open);
            const yClose = yOf(c.close);
            const bodyTop = Math.min(yOpen, yClose);
            const bodyH = Math.max(Math.abs(yClose - yOpen), 1.5);
            const color = isBull ? '#F5B82E' : '#F4F4F5';

            return (
              <g key={`${c.time}-${idx}`}>
                <line
                  x1={x}
                  y1={yHigh}
                  x2={x}
                  y2={yLow}
                  stroke={color}
                  strokeWidth={1.3}
                />
                <rect
                  x={x - bodyW / 2}
                  y={bodyTop}
                  width={bodyW}
                  height={bodyH}
                  rx={1}
                  fill={color}
                />
              </g>
            );
          })}

          {/* Descending/Ascending Trendline + BREAK badge */}
          {showTrend && analysis.structure.trendline && (() => {
            const tl = analysis.structure.trendline;
            if (tl.endIndex < offset) return null;
            const i1 = tl.startIndex - offset;
            const i2 = tl.endIndex - offset;
            const slope = (tl.endPrice - tl.startPrice) / Math.max(tl.endIndex - tl.startIndex, 1);
            const extEnd = Math.min(
              visibleCandles.length - 1,
              (tl.breakIndex !== null ? tl.breakIndex - offset + 4 : i2 + 8),
            );
            const pExt = tl.startPrice + slope * (extEnd - i1);

            const x1 = xOf(Math.max(0, i1));
            const y1 = yOf(tl.startPrice + slope * (Math.max(0, i1) - i1));
            const x2 = xOf(extEnd);
            const y2 = yOf(pExt);
            const brkLocal = tl.breakIndex !== null ? tl.breakIndex - offset : null;

            return (
              <g>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="#60a5fa"
                  strokeWidth={1.8}
                />
                {brkLocal !== null &&
                  brkLocal >= 0 &&
                  brkLocal < visibleCandles.length && (
                    <g transform={`translate(${xOf(brkLocal) - 24}, ${yOf(visibleCandles[brkLocal].high) - 24})`}>
                      <rect width="48" height="17" rx="4" fill="#F5B82E" />
                      <text x="24" y="11.5" textAnchor="middle" fill="#060606" fontSize="9" fontWeight="800" fontFamily="var(--font-jetbrains), monospace">
                        BREAK
                      </text>
                    </g>
                  )}
              </g>
            );
          })()}

          {/* BOS & CHoCH Horizontal Structure Breaks */}
          {showChoch &&
            analysis.structure.breaks
              .filter((b) => b.breakIndex >= offset)
              .slice(-4)
              .map((brk, i) => {
                const x1 = xOf(Math.max(0, brk.fromIndex - offset));
                const x2 = xOf(Math.min(visibleCandles.length - 1, brk.breakIndex - offset));
                const y = yOf(brk.price);
                const isChoch = brk.type === 'CHoCH';
                const midX = (x1 + x2) / 2;

                return (
                  <g key={`brk-${i}`}>
                    <line
                      x1={x1}
                      y1={y}
                      x2={x2}
                      y2={y}
                      stroke={isChoch ? '#F5B82E' : '#d4d4d8'}
                      strokeWidth={isChoch ? 1.4 : 1}
                      strokeDasharray="3 3"
                    />
                    <g transform={`translate(${midX - 24}, ${y - 20})`}>
                      <rect
                        width={isChoch ? '50' : '38'}
                        height="16"
                        rx="3"
                        fill="#09090b"
                        stroke={isChoch ? '#F5B82E' : '#d4d4d8'}
                        strokeWidth={isChoch ? 1.2 : 0.9}
                      />
                      <text
                        x={isChoch ? '25' : '19'}
                        y="11"
                        textAnchor="middle"
                        fill={isChoch ? '#F5B82E' : '#f4f4f5'}
                        fontSize="9"
                        fontWeight="700"
                        fontFamily="var(--font-jetbrains), monospace"
                      >
                        {brk.type}
                      </text>
                    </g>
                  </g>
                );
              })}

          {/* Double Bottom / Double Top Markers */}
          {analysis.structure.doublePattern &&
            analysis.structure.doublePattern.secondIndex >= offset && (() => {
              const dp = analysis.structure.doublePattern;
              const i1 = Math.max(0, dp.firstIndex - offset);
              const i2 = dp.secondIndex - offset;
              if (i2 >= visibleCandles.length) return null;
              const isBottom = dp.type === 'DOUBLE_BOTTOM';
              const yLine = yOf(dp.level);
              const yBadge = isBottom ? yLine + 8 : yLine - 24;
              const label1 = isBottom ? 'BOTTOM 1' : 'TOP 1';
              const label2 = isBottom ? 'BOTTOM 2' : 'TOP 2';

              return (
                <g>
                  <line
                    x1={xOf(i1)}
                    y1={yLine}
                    x2={xOf(i2)}
                    y2={yLine}
                    stroke="#f97316"
                    strokeWidth={1.3}
                    strokeDasharray="4 3"
                  />
                  <circle cx={xOf(i1)} cy={yLine} r={4} fill="#060606" stroke="#f97316" strokeWidth={1.8} />
                  <circle cx={xOf(i2)} cy={yLine} r={4} fill="#060606" stroke="#f97316" strokeWidth={1.8} />
                  <g transform={`translate(${xOf(i1) - 30}, ${yBadge})`}>
                    <rect width="60" height="16" rx="3" fill="#0d0d0d" stroke="#f97316" strokeWidth="1" />
                    <text x="30" y="11" textAnchor="middle" fill="#fdba74" fontSize="8.5" fontWeight="700" fontFamily="var(--font-jetbrains), monospace">
                      {label1}
                    </text>
                  </g>
                  <g transform={`translate(${xOf(i2) - 30}, ${yBadge})`}>
                    <rect width="60" height="16" rx="3" fill="#0d0d0d" stroke="#f97316" strokeWidth="1" />
                    <text x="30" y="11" textAnchor="middle" fill="#fdba74" fontSize="8.5" fontWeight="700" fontFamily="var(--font-jetbrains), monospace">
                      {label2}
                    </text>
                  </g>
                </g>
              );
            })()}

          {/* Risk/Reward Lines & Pills (drawn ABOVE candles for crystal readability) */}
          {showLevels && levels && (() => {
            const zoneX = Math.max(PAD_L + plotW * 0.56, xOf(Math.max(0, visibleCandles.length - 12)));
            const yEntry = yOf(levels.entry);
            const yTp2 = yOf(levels.tp2);
            const yTp1 = yOf(levels.tp1);
            const ySl = yOf(levels.stopLoss);
            const pillLeftX = Math.max(PAD_L + 4, zoneX - 108);

            return (
              <g>
                {/* TP2 Line & Pill */}
                <line x1={zoneX} y1={yTp2} x2={W - PAD_R} y2={yTp2} stroke="#10b981" strokeWidth={1} strokeDasharray="4 3" />
                <g transform={`translate(${pillLeftX}, ${yTp2 - 9})`}>
                  <rect width="102" height="18" rx="4" fill="#0d0d0d" stroke="#F5B82E" strokeWidth="1" />
                  <text x="51" y="12.5" textAnchor="middle" fill="#F5B82E" fontSize="9.5" fontWeight="700" fontFamily="var(--font-jetbrains), monospace">
                    TP2 {formatPrice(levels.tp2)}
                  </text>
                </g>

                {/* TP1 Line & Pill */}
                <line x1={zoneX} y1={yTp1} x2={W - PAD_R} y2={yTp1} stroke="#F5B82E" strokeWidth={1} strokeDasharray="4 3" opacity={0.75} />
                <g transform={`translate(${pillLeftX}, ${yTp1 - 9})`}>
                  <rect width="102" height="18" rx="4" fill="#0d0d0d" stroke="#F5B82E" strokeWidth="0.9" opacity="0.96" />
                  <text x="51" y="12.5" textAnchor="middle" fill="#fcd34d" fontSize="9.5" fontWeight="600" fontFamily="var(--font-jetbrains), monospace">
                    TP1 {formatPrice(levels.tp1)}
                  </text>
                </g>

                {/* SL Line & Pill */}
                <line x1={zoneX} y1={ySl} x2={W - PAD_R} y2={ySl} stroke="#ef4444" strokeWidth={1.1} strokeDasharray="5 3" />
                <g transform={`translate(${pillLeftX}, ${ySl - 9})`}>
                  <rect width="102" height="18" rx="4" fill="#180a0a" stroke="#ef4444" strokeWidth="1" />
                  <text x="51" y="12.5" textAnchor="middle" fill="#fca5a5" fontSize="9.5" fontWeight="700" fontFamily="var(--font-jetbrains), monospace">
                    SL {formatPrice(levels.stopLoss)}
                  </text>
                </g>

                {/* ENTRY Line & Pill (anchored cleanly left of candles/FVG zone) */}
                <line x1={zoneX} y1={yEntry} x2={W - PAD_R} y2={yEntry} stroke="#F5B82E" strokeWidth={1.3} />
                <g transform={`translate(${pillLeftX}, ${yEntry - 10})`}>
                  <rect width="106" height="20" rx="5" fill="#F5B82E" />
                  <text x="53" y="13.5" textAnchor="middle" fill="#060606" fontSize="9.5" fontWeight="800" fontFamily="var(--font-jetbrains), monospace">
                    ENTRY {formatPrice(levels.entry)}
                  </text>
                </g>
              </g>
            );
          })()}

          {/* Live Current Price Line + Gold Axis Pill */}
          {lastCandle && (() => {
            const y = yOf(lastCandle.close);
            return (
              <g>
                <line
                  x1={PAD_L}
                  y1={y}
                  x2={W - PAD_R}
                  y2={y}
                  stroke="#F5B82E"
                  strokeWidth={0.9}
                  strokeDasharray="2 3"
                  opacity={0.65}
                />
                <g transform={`translate(${W - PAD_R + 2}, ${y - 10})`}>
                  <rect width={PAD_R - 6} height="20" rx="4" fill="#F5B82E" />
                  <text
                    x={(PAD_R - 6) / 2}
                    y="13.5"
                    textAnchor="middle"
                    fill="#060606"
                    fontSize="10"
                    fontWeight="800"
                    fontFamily="var(--font-jetbrains), monospace"
                  >
                    {formatPillPrice(lastCandle.close)}
                  </text>
                </g>
              </g>
            );
          })()}

          {/* Bottom X-axis Time Labels + CAIRO tag */}
          <line
            x1={PAD_L}
            y1={H - PAD_B}
            x2={W - PAD_R}
            y2={H - PAD_B}
            stroke="#1e1e22"
            strokeWidth={1}
          />
          {timeTickIndices.map((idx) => {
            const c = visibleCandles[idx];
            if (!c) return null;
            return (
              <text
                key={`t-${idx}`}
                x={xOf(idx)}
                y={H - 13}
                textAnchor="middle"
                fill="#71717a"
                fontSize="9.5"
                fontFamily="var(--font-jetbrains), monospace"
              >
                {formatAxisTime(c.time, BRAND.defaultTz)}
              </text>
            );
          })}
          <text
            x={W - PAD_R + 8}
            y={H - 13}
            fill="#F5B82E"
            fontSize="9.5"
            fontWeight="700"
            fontFamily="var(--font-jetbrains), monospace"
          >
            CAIRO
          </text>
        </svg>
      </div>

      {/* Replay Controls Bar (only in 9:16 REPLAY mode) */}
      {mode === 'replay' && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1e1e22] bg-[#0b0b0c] px-3.5 py-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onStepPrev}
              className="rounded-lg border border-[#26262b] bg-[#121215] p-1.5 text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-[#F5B82E] cursor-pointer"
              aria-label="Previous step"
            >
              {isAr ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              className="flex items-center gap-1.5 rounded-lg bg-[#F5B82E] px-3 py-1.5 text-xs font-bold text-[#060606] transition hover:bg-[#ffd059] cursor-pointer"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              <span>{isPlaying ? (isAr ? 'إيقاف' : 'Pause') : isAr ? 'تشغيل' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={onStepNext}
              className="rounded-lg border border-[#26262b] bg-[#121215] p-1.5 text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-[#F5B82E] cursor-pointer"
              aria-label="Next step"
            >
              {isAr ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onResetReplay}
              className="rounded-lg border border-[#26262b] bg-[#121215] p-1.5 text-[#a1a1aa] transition hover:text-white cursor-pointer"
              aria-label="Reset replay"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleSpeed}
              className="rounded-lg border border-[#26262b] bg-[#121215] px-2 py-1 font-mono text-[11px] font-bold text-[#F5B82E] cursor-pointer"
            >
              {speed}x
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSwitchReplaySource?.('preset')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                replaySource === 'preset'
                  ? 'bg-[#F5B82E]/15 text-[#F5B82E] ring-1 ring-[#F5B82E]/40'
                  : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span>{isAr ? 'نموذج الفيديو DB×FVG' : 'Video DB×FVG'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSwitchReplaySource?.('live')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                replaySource === 'live'
                  ? 'bg-[#F5B82E]/15 text-[#F5B82E] ring-1 ring-[#F5B82E]/40'
                  : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              {isAr ? 'إعادة الشموع الحية' : 'Live Candles'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
