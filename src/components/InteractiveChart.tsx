'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type CandlestickData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type LineData,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { BRAND, type Lang } from '@/config/brand';
import { SmcOverlayPrimitive } from '@/lib/chart/smcPrimitives';
import type { Candle, SymbolId, Timeframe } from '@/lib/market/types';
import type { ActivePosition, SmcAnalysisResult } from '@/lib/smc/types';

interface InteractiveChartProps {
  lang: Lang;
  symbol: SymbolId;
  timeframe: Timeframe;
  feedLabel: string;
  candles: Candle[];
  analysis: SmcAnalysisResult;
  activePosition: ActivePosition | null;
  mode: 'live' | 'replay';
  wsConnected: boolean;
  onSelectTimeframe: (tf: Timeframe) => void;
  onSelectMode: (m: 'live' | 'replay') => void;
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
}

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1h', '4h'];

function formatCairoTime(unixSec: number): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: BRAND.defaultTz,
    }).format(new Date(unixSec * 1000));
  } catch {
    return '';
  }
}

function fmtPrice(v: number): string {
  return v.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function InteractiveChart({
  lang,
  symbol,
  timeframe,
  feedLabel,
  candles,
  analysis,
  activePosition,
  mode,
  wsConnected,
  onSelectTimeframe,
  onSelectMode,
  isPlaying = false,
  onTogglePlay,
  onStepPrev,
  onStepNext,
  onResetReplay,
  replaySource = 'preset',
  onSwitchReplaySource,
  speed = 1,
  onToggleSpeed,
}: InteractiveChartProps) {
  const isAr = lang === 'ar';
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick', Time> | null>(null);
  const ema20Ref = useRef<ISeriesApi<'Line', Time> | null>(null);
  const ema50Ref = useRef<ISeriesApi<'Line', Time> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const primitiveRef = useRef<SmcOverlayPrimitive | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const seriesKeyRef = useRef<string>('');

  const [showTrend, setShowTrend] = useState(true);
  const [showMarkers, setShowMarkers] = useState(true);
  const [showFvg, setShowFvg] = useState(true);
  const [showLevels, setShowLevels] = useState(true);
  const [showEma, setShowEma] = useState(true);
  const [showAsian, setShowAsian] = useState(true);

  const [hovered, setHovered] = useState<Candle | null>(null);

  const displayCandle = hovered ?? candles[candles.length - 1] ?? null;
  const displayChange =
    displayCandle && displayCandle.open > 0
      ? ((displayCandle.close - displayCandle.open) / displayCandle.open) * 100
      : 0;

  // Initialize Lightweight Charts v5 instance once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: mode === 'replay' ? 370 : 470,
      layout: {
        background: { type: ColorType.Solid, color: '#070709' },
        textColor: '#a1a1aa',
        fontFamily: 'var(--font-jetbrains), ui-monospace, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#141418' },
        horzLines: { color: '#141418' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(245, 184, 46, 0.35)',
          labelBackgroundColor: '#18181b',
        },
        horzLine: {
          color: 'rgba(245, 184, 46, 0.35)',
          labelBackgroundColor: '#F5B82E',
        },
      },
      rightPriceScale: {
        borderColor: '#1e1e22',
        scaleMargins: { top: 0.14, bottom: 0.14 },
      },
      timeScale: {
        borderColor: '#1e1e22',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 10,
        barSpacing: 9,
        minBarSpacing: 2.5,
        tickMarkFormatter: (time: Time) => {
          if (typeof time !== 'number') return '';
          try {
            return new Intl.DateTimeFormat('en-GB', {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
              timeZone: BRAND.defaultTz,
            }).format(new Date(time * 1000));
          } catch {
            return '';
          }
        },
      },
      localization: {
        timeFormatter: (time: Time) =>
          typeof time === 'number' ? formatCairoTime(time) : '',
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#F5B82E',
      downColor: '#E4E4E7',
      borderVisible: false,
      wickUpColor: '#F5B82E',
      wickDownColor: '#E4E4E7',
    });

    const ema20Series = chart.addSeries(LineSeries, {
      color: 'rgba(245, 184, 46, 0.72)',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const ema50Series = chart.addSeries(LineSeries, {
      color: 'rgba(96, 165, 250, 0.72)',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const markersPlugin = createSeriesMarkers(candleSeries, []);
    const overlayPrimitive = new SmcOverlayPrimitive();
    candleSeries.attachPrimitive(overlayPrimitive);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== 'number') {
        setHovered(null);
        return;
      }
      const bar = param.seriesData.get(candleSeries) as CandlestickData<Time> | undefined;
      if (bar) {
        setHovered({
          time: param.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: 0,
        });
      }
    });

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      chart.applyOptions({
        width: Math.max(260, Math.floor(entry.contentRect.width)),
      });
    });
    observer.observe(el);

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    ema20Ref.current = ema20Series;
    ema50Ref.current = ema50Series;
    markersRef.current = markersPlugin;
    primitiveRef.current = overlayPrimitive;

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      ema20Ref.current = null;
      ema50Ref.current = null;
      markersRef.current = null;
      primitiveRef.current = null;
      seriesKeyRef.current = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Adjust height when switching between Live Cockpit and 9:16 Replay
  useEffect(() => {
    chartRef.current?.applyOptions({
      height: mode === 'replay' ? 360 : 470,
    });
  }, [mode]);

  // Update candle series smoothly without destroying user zoom/pan on live ticks
  useEffect(() => {
    const series = candleSeriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart || candles.length === 0) return;

    const key = `${symbol}:${timeframe}:${mode}:${replaySource}:${candles[0].time}`;
    const isFullReset = key !== seriesKeyRef.current || candles.length <= 45;

    if (isFullReset) {
      const data: CandlestickData<Time>[] = candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }));
      series.setData(data);
      seriesKeyRef.current = key;
      if (mode === 'replay') {
        chart.timeScale().fitContent();
      } else {
        const len = candles.length;
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, len - 75),
          to: len + 8,
        });
      }
    } else {
      const last = candles[candles.length - 1];
      series.update({
        time: last.time as UTCTimestamp,
        open: last.open,
        high: last.high,
        low: last.low,
        close: last.close,
      });
    }
  }, [candles, symbol, timeframe, mode, replaySource]);

  // Update EMA 20 & EMA 50 line overlays
  useEffect(() => {
    const e20 = ema20Ref.current;
    const e50 = ema50Ref.current;
    if (!e20 || !e50) return;

    if (!showEma) {
      e20.setData([]);
      e50.setData([]);
      return;
    }

    const d20: LineData<Time>[] = analysis.ema20.map((p) => ({
      time: p.time as UTCTimestamp,
      value: p.value,
    }));
    const d50: LineData<Time>[] = analysis.ema50.map((p) => ({
      time: p.time as UTCTimestamp,
      value: p.value,
    }));
    e20.setData(d20);
    e50.setData(d50);
  }, [analysis.ema20, analysis.ema50, showEma]);

  // Update SMC Series Markers (BOS, CHoCH, BOTTOM 1/2, TOP 1/2, BREAK)
  useEffect(() => {
    const plugin = markersRef.current;
    if (!plugin) return;

    if (!showMarkers || candles.length === 0) {
      plugin.setMarkers([]);
      return;
    }

    const markers: SeriesMarker<Time>[] = [];

    // BOS / CHoCH breaks
    for (const brk of analysis.structure.breaks.slice(-6)) {
      const c = candles[brk.breakIndex];
      if (!c) continue;
      const isBull = brk.direction === 'BULLISH';
      markers.push({
        time: c.time as UTCTimestamp,
        position: isBull ? 'aboveBar' : 'belowBar',
        color: brk.type === 'CHoCH' ? '#F5B82E' : '#d4d4d8',
        shape: isBull ? 'arrowUp' : 'arrowDown',
        text: brk.type,
      });
    }

    // Double Bottom / Top
    if (analysis.structure.doublePattern) {
      const dp = analysis.structure.doublePattern;
      const isBottom = dp.type === 'DOUBLE_BOTTOM';
      const c1 = candles[dp.firstIndex];
      const c2 = candles[dp.secondIndex];
      if (c1) {
        markers.push({
          time: c1.time as UTCTimestamp,
          position: isBottom ? 'belowBar' : 'aboveBar',
          color: '#f97316',
          shape: 'circle',
          text: isBottom ? 'DB1' : 'DT1',
        });
      }
      if (c2) {
        markers.push({
          time: c2.time as UTCTimestamp,
          position: isBottom ? 'belowBar' : 'aboveBar',
          color: '#f97316',
          shape: 'circle',
          text: isBottom ? 'DB2' : 'DT2',
        });
      }
    }

    // Trendline break marker
    if (
      showTrend &&
      analysis.structure.trendline?.breakIndex !== null &&
      analysis.structure.trendline?.breakIndex !== undefined
    ) {
      const c = candles[analysis.structure.trendline.breakIndex];
      if (c) {
        markers.push({
          time: c.time as UTCTimestamp,
          position: 'aboveBar',
          color: '#60a5fa',
          shape: 'arrowUp',
          text: 'BREAK',
        });
      }
    }

    markers.sort((a, b) => Number(a.time) - Number(b.time));
    plugin.setMarkers(markers);
  }, [analysis.structure, candles, showMarkers, showTrend]);

  // Update Price Lines (ENTRY / SL / TP1 / TP2 + Asian High / Low)
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;

    for (const line of priceLinesRef.current) {
      series.removePriceLine(line);
    }
    priceLinesRef.current = [];

    const created: IPriceLine[] = [];

    const levels = activePosition
      ? {
          entry: activePosition.entryPrice,
          stopLoss: activePosition.stopLoss,
          tp1: activePosition.tp1,
          tp2: activePosition.tp2,
        }
      : analysis.setup;

    if (showLevels && levels) {
      created.push(
        series.createPriceLine({
          price: levels.entry,
          color: '#F5B82E',
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: 'ENTRY',
        }),
      );
      created.push(
        series.createPriceLine({
          price: levels.stopLoss,
          color: '#ef4444',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'SL',
        }),
      );
      created.push(
        series.createPriceLine({
          price: levels.tp1,
          color: '#34d399',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: 'TP1',
        }),
      );
      created.push(
        series.createPriceLine({
          price: levels.tp2,
          color: '#10b981',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'TP2',
        }),
      );
    }

    if (showAsian && analysis.session.asianHigh && analysis.session.asianLow) {
      created.push(
        series.createPriceLine({
          price: analysis.session.asianHigh,
          color: 'rgba(167, 139, 250, 0.7)',
          lineWidth: 1,
          lineStyle: LineStyle.SparseDotted,
          axisLabelVisible: true,
          title: 'ASIA H',
        }),
      );
      created.push(
        series.createPriceLine({
          price: analysis.session.asianLow,
          color: 'rgba(167, 139, 250, 0.7)',
          lineWidth: 1,
          lineStyle: LineStyle.SparseDotted,
          axisLabelVisible: true,
          title: 'ASIA L',
        }),
      );
    }

    priceLinesRef.current = created;
  }, [
    analysis.setup,
    analysis.session.asianHigh,
    analysis.session.asianLow,
    activePosition,
    showLevels,
    showAsian,
  ]);

  // Update Canvas Primitive (FVG zones, Trendline, Risk/Reward shaded boxes)
  useEffect(() => {
    const primitive = primitiveRef.current;
    if (!primitive) return;

    const levels = activePosition
      ? {
          side: activePosition.side,
          entry: activePosition.entryPrice,
          stopLoss: activePosition.stopLoss,
          tp1: activePosition.tp1,
          tp2: activePosition.tp2,
        }
      : analysis.setup;

    primitive.updateData({
      candles,
      fvgs: analysis.structure.fvgs,
      trendline: analysis.structure.trendline,
      levels,
      showFvg,
      showTrend,
      showLevels,
    });
  }, [candles, analysis.structure, analysis.setup, activePosition, showFvg, showTrend, showLevels]);

  const zoom = (factor: number) => {
    const ts = chartRef.current?.timeScale();
    if (!ts) return;
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const center = (range.from + range.to) / 2;
    const halfSpan = Math.max(8, ((range.to - range.from) / 2) * factor);
    ts.setVisibleLogicalRange({
      from: center - halfSpan,
      to: center + halfSpan,
    });
  };

  const fitAll = () => chartRef.current?.timeScale().fitContent();
  const followLive = () => chartRef.current?.timeScale().scrollToRealTime();

  return (
    <div className="card-luxury overflow-hidden rounded-2xl">
      {/* Top Chart Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1e1e22] px-3 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Timeframes */}
          <div className="flex items-center gap-0.5 rounded-lg border border-[#1e1e22] bg-[#0a0a0c] p-0.5">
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

          {/* Live / 9:16 Replay Switch */}
          <div className="flex items-center gap-0.5 rounded-lg border border-[#1e1e22] bg-[#0a0a0c] p-0.5">
            <button
              type="button"
              onClick={() => onSelectMode('live')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                mode === 'live'
                  ? 'bg-[#F5B82E]/15 text-[#F5B82E] ring-1 ring-[#F5B82E]/40'
                  : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              {isAr ? 'مباشر' : 'Live'}
            </button>
            <button
              type="button"
              onClick={() => onSelectMode('replay')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                mode === 'replay'
                  ? 'bg-[#F5B82E]/15 text-[#F5B82E] ring-1 ring-[#F5B82E]/40'
                  : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              {isAr ? 'إعادة 9:16' : '9:16 Replay'}
            </button>
          </div>
        </div>

        {/* Zoom / Pan Toolbar */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => zoom(0.75)}
            className="rounded-lg border border-[#242429] bg-[#0f0f12] p-1.5 text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-[#F5B82E] cursor-pointer"
            title={isAr ? 'تكبير' : 'Zoom In'}
            aria-label="Zoom In"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => zoom(1.33)}
            className="rounded-lg border border-[#242429] bg-[#0f0f12] p-1.5 text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-[#F5B82E] cursor-pointer"
            title={isAr ? 'تصغير' : 'Zoom Out'}
            aria-label="Zoom Out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={fitAll}
            className="rounded-lg border border-[#242429] bg-[#0f0f12] p-1.5 text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-[#F5B82E] cursor-pointer"
            title={isAr ? 'عرض الكل' : 'Fit All'}
            aria-label="Fit All"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={followLive}
            className="rounded-lg border border-[#242429] bg-[#0f0f12] p-1.5 text-[#F5B82E] transition hover:border-[#F5B82E]/60 cursor-pointer"
            title={isAr ? 'متابعة السعر الحي' : 'Follow Live'}
            aria-label="Follow Live"
          >
            <Crosshair className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Live OHLCV HUD + Overlay Layer Toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#16161a] bg-[#09090b] px-3 py-1.5 sm:px-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums" dir="ltr">
          <span className="inline-flex items-center gap-1.5 font-bold text-white">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                mode === 'live' && wsConnected
                  ? 'bg-emerald-400 animate-pulse-soft'
                  : 'bg-[#F5B82E]'
              }`}
            />
            {symbol}
          </span>
          <span className="hidden sm:inline text-[#71717a]">{feedLabel}</span>
          {displayCandle && (
            <>
              <span className="text-[#a1a1aa]">
                O <span className="text-white">{fmtPrice(displayCandle.open)}</span>
              </span>
              <span className="text-[#a1a1aa]">
                H <span className="text-emerald-400">{fmtPrice(displayCandle.high)}</span>
              </span>
              <span className="text-[#a1a1aa]">
                L <span className="text-red-400">{fmtPrice(displayCandle.low)}</span>
              </span>
              <span className="text-[#a1a1aa]">
                C{' '}
                <span className={displayChange >= 0 ? 'text-[#F5B82E]' : 'text-red-300'}>
                  {fmtPrice(displayCandle.close)}
                </span>
              </span>
              <span className="hidden md:inline text-[#71717a]">
                {formatCairoTime(displayCandle.time)} CAIRO
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
          {[
            { label: 'SMC', active: showMarkers, toggle: () => setShowMarkers((v) => !v), cls: 'border-[#F5B82E]/50 bg-[#F5B82E]/10 text-[#F5B82E]' },
            { label: 'FVG', active: showFvg, toggle: () => setShowFvg((v) => !v), cls: 'border-sky-400/50 bg-sky-400/10 text-sky-300' },
            { label: 'TREND', active: showTrend, toggle: () => setShowTrend((v) => !v), cls: 'border-blue-400/50 bg-blue-400/10 text-blue-300' },
            { label: 'EMA', active: showEma, toggle: () => setShowEma((v) => !v), cls: 'border-amber-300/50 bg-amber-300/10 text-amber-200' },
            { label: 'ASIA', active: showAsian, toggle: () => setShowAsian((v) => !v), cls: 'border-violet-400/50 bg-violet-400/10 text-violet-300' },
            { label: 'SL/TP', active: showLevels, toggle: () => setShowLevels((v) => !v), cls: 'border-emerald-400/50 bg-emerald-400/10 text-emerald-300' },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={chip.toggle}
              className={`rounded border px-1.5 py-0.5 font-semibold transition cursor-pointer ${
                chip.active ? chip.cls : 'border-[#242429] text-[#52525b]'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Lightweight Charts Canvas Container (LTR enforced for price axis) */}
      <div
        ref={containerRef}
        dir="ltr"
        className="w-full touch-pan-x bg-[#070709]"
        style={{ minHeight: mode === 'replay' ? 360 : 470 }}
      />

      {/* Hint / Replay Controls */}
      {mode === 'replay' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1e1e22] bg-[#0b0b0d] px-3.5 py-2.5">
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
      ) : (
        <div className="flex items-center justify-between border-t border-[#16161a] bg-[#09090b] px-3.5 py-1.5 text-[10px] text-[#71717a]">
          <span>
            {isAr
              ? 'اسحب للتنقل · عجلة الماوس أو الإصبعين للتكبير والتصغير · انقر مرتين على محور السعر للضبط التلقائي'
              : 'Drag to pan · Scroll or pinch to zoom · Double-click price axis to auto-fit'}
          </span>
          <span className="font-mono text-[#a1a1aa]" dir="ltr">
            {candles.length} bars
          </span>
        </div>
      )}
    </div>
  );
}
