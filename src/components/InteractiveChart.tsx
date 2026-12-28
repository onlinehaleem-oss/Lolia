'use client';

import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type AreaData,
  type CandlestickData,
  type HistogramData,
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
  Clock,
  Crosshair,
  Expand,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { BRAND, type Lang } from '@/config/brand';
import {
  isValidLiveTick,
  sanitizeCandles,
} from '@/lib/chart/chartState';
import {
  easeOutCubic,
  formatCandleCountdown,
  toHeikinAshi,
  toNextHeikinAshi,
} from '@/lib/chart/heikinAshi';
import {
  CHART_THEME_LIST,
  CHART_THEME_STORAGE_KEY,
  CHART_THEMES,
  type ChartThemeId,
} from '@/lib/chart/chartThemes';
import {
  loadChartCustomLines,
  loadChartLayerPrefs,
  saveChartCustomLines,
  saveChartLayerPrefs,
} from '@/lib/prefs/viewPrefs';
import { SmcOverlayPrimitive } from '@/lib/chart/smcPrimitives';
import type {
  Candle,
  GoldFeedSource,
  SymbolId,
  Timeframe,
} from '@/lib/market/types';
import type { ActivePosition, SmcAnalysisResult } from '@/lib/smc/types';

export type ChartMode = 'lolia' | 'tv' | 'replay';
export type ChartStyle = 'candles' | 'ha' | 'area';

// Module-level stores survive per-symbol remounts cleanly without sharing chart instances
let clientChartPrefsHydrated = false;
const persistedCustomLinePrices: Record<SymbolId, number[]> = {
  XAUUSD: [],
  BTCUSDT: [],
};

const persistedLayerPrefs = {
  showTrend: true,
  showMarkers: true,
  showFvg: true,
  showLevels: true,
  showEma: true,
  showAsianBySymbol: { XAUUSD: true, BTCUSDT: false } as Record<SymbolId, boolean>,
  showVol: true,
  showKeyLevels: true,
  showVwap: true,
};

export interface InteractiveChartHandle {
  pushLiveTick: (tickSymbol: SymbolId, rawCandle: Candle) => void;
}

interface InteractiveChartProps {
  lang: Lang;
  symbol: SymbolId;
  timeframe: Timeframe;
  datasetId: number;
  loading?: boolean;
  feedLabel: string;
  candles: Candle[];
  analysis: SmcAnalysisResult;
  activePosition: ActivePosition | null;
  chartMode: ChartMode;
  chartStyle?: ChartStyle;
  onSelectChartStyle?: (style: ChartStyle) => void;
  chartTheme?: ChartThemeId;
  onChangeChartTheme?: (theme: ChartThemeId) => void;
  wsConnected: boolean;
  marketClosed?: boolean;
  goldSource?: GoldFeedSource;
  onChangeGoldSource?: (src: GoldFeedSource) => void;
  zenMode?: boolean;
  onSelectTimeframe: (tf: Timeframe) => void;
  onSelectChartMode: (m: ChartMode) => void;
  onCustomLinesChange?: (symbol: SymbolId, prices: number[]) => void;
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

const CAIRO_DATETIME_FMT = new Intl.DateTimeFormat('en-GB', {
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: BRAND.defaultTz,
});

const CAIRO_TIME_FMT = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: BRAND.defaultTz,
});

function formatCairoTime(unixSec: number): string {
  try {
    return CAIRO_DATETIME_FMT.format(new Date(unixSec * 1000));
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

function CandleCountdown({ timeframe }: { timeframe: Timeframe }) {
  const [text, setText] = useState(() => formatCandleCountdown(timeframe));
  useEffect(() => {
    setText(formatCandleCountdown(timeframe));
    const id = window.setInterval(() => {
      setText(formatCandleCountdown(timeframe));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timeframe]);

  return (
    <span
      dir="ltr"
      className="inline-flex items-center gap-1 rounded border border-[#242429] bg-[#111114] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#F5B82E] tabular-nums"
      title="Candle close countdown"
    >
      <Clock className="h-2.5 w-2.5" />
      {text}
    </span>
  );
}

export const InteractiveChart = forwardRef<
  InteractiveChartHandle,
  InteractiveChartProps
>(function InteractiveChart(
  {
    lang,
    symbol,
    timeframe,
    datasetId,
    loading = false,
    feedLabel,
    candles,
    analysis,
    activePosition,
    chartMode,
    chartStyle: controlledChartStyle,
    onSelectChartStyle,
    chartTheme: controlledChartTheme,
    onChangeChartTheme,
    wsConnected,
    onSelectTimeframe,
    onSelectChartMode,
    onCustomLinesChange,
    marketClosed = false,
    goldSource = 'comex',
    onChangeGoldSource,
    zenMode = false,
    isPlaying = false,
    onTogglePlay,
    onStepPrev,
    onStepNext,
    onResetReplay,
    replaySource = 'preset',
    onSwitchReplaySource,
    speed = 1,
    onToggleSpeed,
  },
  ref,
) {
  const isAr = lang === 'ar';
  const isReplay = chartMode === 'replay';

  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick', Time> | null>(null);
  const areaSeriesRef = useRef<ISeriesApi<'Area', Time> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram', Time> | null>(null);
  const ema20Ref = useRef<ISeriesApi<'Line', Time> | null>(null);
  const ema50Ref = useRef<ISeriesApi<'Line', Time> | null>(null);
  const vwapRef = useRef<ISeriesApi<'Line', Time> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const primitiveRef = useRef<SmcOverlayPrimitive | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const customLinesRef = useRef<IPriceLine[]>([]);

  // Zero-re-render DOM refs for OHLCV HUD
  const hudOpenRef = useRef<HTMLSpanElement>(null);
  const hudHighRef = useRef<HTMLSpanElement>(null);
  const hudLowRef = useRef<HTMLSpanElement>(null);
  const hudCloseRef = useRef<HTMLSpanElement>(null);
  const hudTimeRef = useRef<HTMLSpanElement>(null);

  // Smooth interpolation & overlay cache refs
  const activeSymbolRef = useRef<SymbolId>(symbol);
  const candlesByTimeRef = useRef<Map<number, Candle>>(new Map());
  const lastRenderedTimeRef = useRef<number | null>(null);
  const lastDatasetKeyRef = useRef<string>('');
  const lastCameraKeyRef = useRef<string>('');
  const lastEmaDatasetKeyRef = useRef<string>('');
  const lastMarkersSigRef = useRef<string>('');
  const lastLinesSigRef = useRef<string>('');
  const targetBarRef = useRef<Candle | null>(null);
  const displayBarRef = useRef<Candle | null>(null);
  const prevHaBarRef = useRef<Candle | null>(null);
  const lerpRafRef = useRef<number | null>(null);
  const camRafRef = useRef<number | null>(null);
  const chartStyleRef = useRef<ChartStyle>('candles');
  const hoveringRef = useRef(false);
  const drawModeRef = useRef(false);
  const onCustomLinesChangeRef = useRef(onCustomLinesChange);
  onCustomLinesChangeRef.current = onCustomLinesChange;

  activeSymbolRef.current = symbol;

  const [internalChartStyle, setInternalChartStyle] = useState<ChartStyle>('candles');
  const chartStyle: ChartStyle = controlledChartStyle ?? internalChartStyle;
  const setChartStyle = (next: ChartStyle) => {
    setInternalChartStyle(next);
    onSelectChartStyle?.(next);
  };
  const cleanCandles = useMemo(() => sanitizeCandles(candles), [candles]);

  const [showTrend, setShowTrend] = useState(() => persistedLayerPrefs.showTrend);
  const [showMarkers, setShowMarkers] = useState(() => persistedLayerPrefs.showMarkers);
  const [showFvg, setShowFvg] = useState(() => persistedLayerPrefs.showFvg);
  const [showLevels, setShowLevels] = useState(() => persistedLayerPrefs.showLevels);
  const [showEma, setShowEma] = useState(() => persistedLayerPrefs.showEma);
  const [showAsian, setShowAsian] = useState(
    () => persistedLayerPrefs.showAsianBySymbol[symbol] ?? symbol === 'XAUUSD',
  );
  const [showVol, setShowVol] = useState(() => persistedLayerPrefs.showVol);
  const [showKeyLevels, setShowKeyLevels] = useState(() => persistedLayerPrefs.showKeyLevels);
  const [showVwap, setShowVwap] = useState(() => persistedLayerPrefs.showVwap);
  const [internalChartTheme, setInternalChartTheme] = useState<ChartThemeId>('gold');
  const chartTheme: ChartThemeId = controlledChartTheme ?? internalChartTheme;
  const chartThemeRef = useRef<ChartThemeId>(chartTheme);
  chartThemeRef.current = chartTheme;
  const [drawMode, setDrawMode] = useState(false);

  useEffect(() => {
    if (controlledChartTheme !== undefined) return;
    try {
      const saved = window.localStorage.getItem(CHART_THEME_STORAGE_KEY);
      if (saved === 'gold' || saved === 'pro' || saved === 'ice') {
        setInternalChartTheme(saved);
      }
    } catch {
      // Ignore storage errors
    }
  }, [controlledChartTheme]);

  const handleChangeTheme = (next: ChartThemeId) => {
    setInternalChartTheme(next);
    onChangeChartTheme?.(next);
    try {
      window.localStorage.setItem(CHART_THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  };
  const [customLineCount, setCustomLineCount] = useState(
    () => (persistedCustomLinePrices[symbol] ?? []).length,
  );
  const [fullscreen, setFullscreen] = useState(false);

  const [hydratedSymbol, setHydratedSymbol] = useState<SymbolId | null>(null);

  // Hydrate chart overlay layers + saved H-lines from localStorage once on client mount
  useEffect(() => {
    if (!clientChartPrefsHydrated) {
      const savedLayers = loadChartLayerPrefs();
      persistedLayerPrefs.showTrend = savedLayers.showTrend;
      persistedLayerPrefs.showMarkers = savedLayers.showMarkers;
      persistedLayerPrefs.showFvg = savedLayers.showFvg;
      persistedLayerPrefs.showLevels = savedLayers.showLevels;
      persistedLayerPrefs.showEma = savedLayers.showEma;
      persistedLayerPrefs.showVwap = savedLayers.showVwap;
      persistedLayerPrefs.showVol = savedLayers.showVol;
      persistedLayerPrefs.showKeyLevels = savedLayers.showKeyLevels;
      persistedLayerPrefs.showAsianBySymbol = { ...savedLayers.showAsianBySymbol };

      const savedLines = loadChartCustomLines();
      persistedCustomLinePrices.XAUUSD = [...savedLines.XAUUSD];
      persistedCustomLinePrices.BTCUSDT = [...savedLines.BTCUSDT];
      clientChartPrefsHydrated = true;
    }

    setShowTrend(persistedLayerPrefs.showTrend);
    setShowMarkers(persistedLayerPrefs.showMarkers);
    setShowFvg(persistedLayerPrefs.showFvg);
    setShowLevels(persistedLayerPrefs.showLevels);
    setShowEma(persistedLayerPrefs.showEma);
    setShowVwap(persistedLayerPrefs.showVwap);
    setShowVol(persistedLayerPrefs.showVol);
    setShowKeyLevels(persistedLayerPrefs.showKeyLevels);
    setShowAsian(
      persistedLayerPrefs.showAsianBySymbol[symbol] ?? symbol === 'XAUUSD',
    );
    setCustomLineCount((persistedCustomLinePrices[symbol] ?? []).length);
    syncCustomLinesForSymbol(symbol);
    onCustomLinesChangeRef.current?.(symbol, [
      ...(persistedCustomLinePrices[symbol] ?? []),
    ]);
    // Gate persistence on committed React state so StrictMode mount never overwrites localStorage with defaults!
    setHydratedSymbol(symbol);
  }, [symbol]);

  useEffect(() => {
    if (hydratedSymbol !== symbol) return;
    persistedLayerPrefs.showTrend = showTrend;
    persistedLayerPrefs.showMarkers = showMarkers;
    persistedLayerPrefs.showFvg = showFvg;
    persistedLayerPrefs.showLevels = showLevels;
    persistedLayerPrefs.showEma = showEma;
    persistedLayerPrefs.showAsianBySymbol[symbol] = showAsian;
    persistedLayerPrefs.showVol = showVol;
    persistedLayerPrefs.showKeyLevels = showKeyLevels;
    persistedLayerPrefs.showVwap = showVwap;
    saveChartLayerPrefs(persistedLayerPrefs);
  }, [
    hydratedSymbol,
    showTrend,
    showMarkers,
    showFvg,
    showLevels,
    showEma,
    showAsian,
    showVol,
    showKeyLevels,
    showVwap,
    symbol,
  ]);

  useEffect(() => {
    chartStyleRef.current = chartStyle;
  }, [chartStyle]);

  useEffect(() => {
    drawModeRef.current = drawMode;
  }, [drawMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullscreen(false);
        setDrawMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const clearHudDom = () => {
    if (hudOpenRef.current) hudOpenRef.current.textContent = '—';
    if (hudHighRef.current) hudHighRef.current.textContent = '—';
    if (hudLowRef.current) hudLowRef.current.textContent = '—';
    if (hudCloseRef.current) {
      hudCloseRef.current.textContent = '—';
      hudCloseRef.current.style.color = '#F5B82E';
    }
    if (hudTimeRef.current) hudTimeRef.current.textContent = '';
  };

  const syncCustomLinesForSymbol = (sym: SymbolId) => {
    const series = candleSeriesRef.current;
    if (!series) return;
    for (const line of customLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        // Ignore stale handle
      }
    }
    customLinesRef.current = [];
    const prices = persistedCustomLinePrices[sym] ?? [];
    for (const price of prices) {
      if (!Number.isFinite(price)) continue;
      customLinesRef.current.push(
        series.createPriceLine({
          price,
          color: '#ffd059',
          lineWidth: 1,
          lineStyle: LineStyle.LargeDashed,
          axisLabelVisible: true,
          title: 'S/R',
        }),
      );
    }
    setCustomLineCount(prices.length);
  };

  const writeHudDom = (bar: Candle | null) => {
    if (!bar) return;
    if (hudOpenRef.current) hudOpenRef.current.textContent = fmtPrice(bar.open);
    if (hudHighRef.current) hudHighRef.current.textContent = fmtPrice(bar.high);
    if (hudLowRef.current) hudLowRef.current.textContent = fmtPrice(bar.low);
    if (hudCloseRef.current) {
      hudCloseRef.current.textContent = fmtPrice(bar.close);
      hudCloseRef.current.style.color =
        bar.close >= bar.open ? '#F5B82E' : '#fca5a5';
    }
    if (hudTimeRef.current) {
      hudTimeRef.current.textContent = `${formatCairoTime(bar.time)} CAIRO`;
    }
  };

  // Single 60 FPS lerp step gliding live candle smoothly to target price
  const scheduleLerpRef = useRef<() => void>(() => {});
  scheduleLerpRef.current = () => {
    if (lerpRafRef.current !== null) return;

    const tick = () => {
      const target = targetBarRef.current;
      const candleSeries = candleSeriesRef.current;
      const areaSeries = areaSeriesRef.current;
      const volumeSeries = volumeSeriesRef.current;

      if (!target || !candleSeries || !areaSeries || !volumeSeries) {
        lerpRafRef.current = null;
        return;
      }

      if (
        lastRenderedTimeRef.current !== null &&
        target.time < lastRenderedTimeRef.current
      ) {
        lerpRafRef.current = null;
        return;
      }

      const pal = CHART_THEMES[chartThemeRef.current];
      let cur = displayBarRef.current;
      if (!cur || cur.time !== target.time) {
        // Promote the exact closed OHLC from candlesByTimeRef (never unfinished mid-lerp display bar)
        if (cur && chartStyleRef.current === 'ha') {
          const closedPrev = candlesByTimeRef.current.get(cur.time) ?? cur;
          prevHaBarRef.current = toNextHeikinAshi(prevHaBarRef.current, closedPrev);
        }
        cur = { ...target };
      } else {
        const diff = target.close - cur.close;
        const alpha = 0.45;
        const nextClose =
          Math.abs(diff) < Math.max(target.close * 0.000004, 0.005)
            ? target.close
            : cur.close + diff * alpha;
        cur = {
          time: target.time,
          open: target.open,
          high: Math.max(target.high, nextClose),
          low: Math.min(target.low, nextClose),
          close: nextClose,
          volume: target.volume,
        };
      }

      const style = chartStyleRef.current;
      const renderBar =
        style === 'ha' ? toNextHeikinAshi(prevHaBarRef.current, cur) : cur;

      try {
        candleSeries.update({
          time: renderBar.time as UTCTimestamp,
          open: renderBar.open,
          high: renderBar.high,
          low: renderBar.low,
          close: renderBar.close,
        });

        areaSeries.update({
          time: cur.time as UTCTimestamp,
          value: cur.close,
        });

        volumeSeries.update({
          time: cur.time as UTCTimestamp,
          value: cur.volume,
          color: cur.close >= cur.open ? pal.volUp : pal.volDown,
        });
      } catch {
        lerpRafRef.current = null;
        return;
      }

      displayBarRef.current = cur;
      candlesByTimeRef.current.set(cur.time, cur);
      lastRenderedTimeRef.current = cur.time;

      if (!hoveringRef.current) {
        writeHudDom(cur);
      }

      const remaining = Math.abs(target.close - cur.close);
      if (remaining > Math.max(target.close * 0.000004, 0.005)) {
        lerpRafRef.current = window.requestAnimationFrame(tick);
      } else {
        lerpRafRef.current = null;
      }
    };

    lerpRafRef.current = window.requestAnimationFrame(tick);
  };

  useImperativeHandle(
    ref,
    () => ({
      pushLiveTick(tickSymbol: SymbolId, rawCandle: Candle) {
        if (
          !isValidLiveTick({
            tickSymbol,
            activeSymbol: activeSymbolRef.current,
            tick: rawCandle,
            lastRenderedTime: lastRenderedTimeRef.current,
          })
        ) {
          return;
        }
        targetBarRef.current = rawCandle;
        scheduleLerpRef.current();
      },
    }),
    [],
  );

  // Mount Lightweight Charts v5 with kinetic scroll & autoSize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#070709' },
        textColor: '#a1a1aa',
        fontFamily: 'var(--font-jetbrains), ui-monospace, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#111115' },
        horzLines: { color: '#111115' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(245, 184, 46, 0.35)',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#18181b',
        },
        horzLine: {
          color: 'rgba(245, 184, 46, 0.35)',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#F5B82E',
        },
      },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.12, bottom: 0.2 },
      },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 12,
        barSpacing: 9.5,
        minBarSpacing: 2.5,
        shiftVisibleRangeOnNewBar: true,
        tickMarkFormatter: (time: Time) => {
          if (typeof time !== 'number') return '';
          try {
            return CAIRO_TIME_FMT.format(new Date(time * 1000));
          } catch {
            return '';
          }
        },
      },
      localization: {
        timeFormatter: (time: Time) =>
          typeof time === 'number' ? formatCairoTime(time) : '',
      },
      kineticScroll: {
        mouse: true,
        touch: true,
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
      priceLineColor: '#F5B82E',
      priceLineStyle: LineStyle.Dotted,
    });

    const areaSeries = chart.addSeries(AreaSeries, {
      visible: false,
      lineColor: '#F5B82E',
      lineWidth: 2,
      topColor: 'rgba(245, 184, 46, 0.28)',
      bottomColor: 'rgba(245, 184, 46, 0.01)',
      priceLineColor: '#F5B82E',
      crosshairMarkerRadius: 4,
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale('volume').applyOptions({
      scaleMargins: { top: 0.83, bottom: 0 },
    });

    const ema20Series = chart.addSeries(LineSeries, {
      color: 'rgba(245, 184, 46, 0.78)',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const ema50Series = chart.addSeries(LineSeries, {
      color: 'rgba(96, 165, 250, 0.72)',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const vwapSeries = chart.addSeries(LineSeries, {
      color: 'rgba(34, 211, 238, 0.78)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const markersPlugin = createSeriesMarkers(candleSeries, []);
    const overlayPrimitive = new SmcOverlayPrimitive();
    candleSeries.attachPrimitive(overlayPrimitive);

    // Zero-re-render DOM HUD updates on crosshair move
    chart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== 'number') {
        hoveringRef.current = false;
        writeHudDom(displayBarRef.current ?? targetBarRef.current);
        return;
      }
      const rawBar = candlesByTimeRef.current.get(param.time);
      if (rawBar) {
        hoveringRef.current = true;
        writeHudDom(rawBar);
        return;
      }
      const bar = param.seriesData.get(candleSeries) as
        | CandlestickData<Time>
        | undefined;
      if (bar) {
        hoveringRef.current = true;
        writeHudDom({
          time: param.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: 0,
        });
      }
    });

    // Click-to-place horizontal support/resistance line (scoped per symbol, disabled in Replay)
    chart.subscribeClick((param) => {
      if (!drawModeRef.current || !param.point) return;
      if (isReplay) {
        setDrawMode(false);
        return;
      }
      const price = candleSeries.coordinateToPrice(param.point.y);
      if (price === null || !Number.isFinite(price) || price <= 0) return;
      const cleanPrice = Number(price.toFixed(4));
      const sym = activeSymbolRef.current;
      const existing = persistedCustomLinePrices[sym] ?? [];
      if (existing.some((p) => Math.abs(p - cleanPrice) < 0.0001)) {
        setDrawMode(false);
        return;
      }
      const nextPrices = [...existing, cleanPrice].slice(-50);
      persistedCustomLinePrices[sym] = nextPrices;
      saveChartCustomLines(persistedCustomLinePrices);
      syncCustomLinesForSymbol(sym);
      onCustomLinesChangeRef.current?.(sym, [...nextPrices]);
      setDrawMode(false);
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    areaSeriesRef.current = areaSeries;
    volumeSeriesRef.current = volumeSeries;
    ema20Ref.current = ema20Series;
    ema50Ref.current = ema50Series;
    vwapRef.current = vwapSeries;
    markersRef.current = markersPlugin;
    primitiveRef.current = overlayPrimitive;
    syncCustomLinesForSymbol(activeSymbolRef.current);

    return () => {
      if (lerpRafRef.current !== null) cancelAnimationFrame(lerpRafRef.current);
      if (camRafRef.current !== null) cancelAnimationFrame(camRafRef.current);
      lerpRafRef.current = null;
      camRafRef.current = null;
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      areaSeriesRef.current = null;
      volumeSeriesRef.current = null;
      ema20Ref.current = null;
      ema50Ref.current = null;
      vwapRef.current = null;
      markersRef.current = null;
      primitiveRef.current = null;
      priceLinesRef.current = [];
      customLinesRef.current = [];
      lastRenderedTimeRef.current = null;
      lastDatasetKeyRef.current = '';
      lastCameraKeyRef.current = '';
      lastEmaDatasetKeyRef.current = '';
      lastMarkersSigRef.current = '';
      lastLinesSigRef.current = '';
    };
  }, []);

  // Keep candleSeries ALWAYS visible so overlays, price lines, crosshair & click-to-draw work in Area mode too
  // Also preserve the user's selected candle palette when switching Area -> Candles/HA
  useEffect(() => {
    const isArea = chartStyle === 'area';
    const pal = CHART_THEMES[chartThemeRef.current];
    candleSeriesRef.current?.applyOptions(
      isArea
        ? {
            visible: true,
            upColor: 'rgba(0,0,0,0)',
            downColor: 'rgba(0,0,0,0)',
            wickUpColor: 'rgba(0,0,0,0)',
            wickDownColor: 'rgba(0,0,0,0)',
            borderVisible: false,
            priceLineVisible: false,
            lastValueVisible: false,
            priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
          }
        : {
            visible: true,
            upColor: pal.upColor,
            downColor: pal.downColor,
            wickUpColor: pal.upColor,
            wickDownColor: pal.downColor,
            borderVisible: false,
            priceLineVisible: true,
            lastValueVisible: true,
            priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
          },
    );
    areaSeriesRef.current?.applyOptions({
      visible: isArea,
      lineColor: pal.areaLine,
      topColor: pal.areaTop,
      bottomColor: pal.areaBottom,
      priceLineVisible: isArea,
      lastValueVisible: isArea,
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    });
    volumeSeriesRef.current?.applyOptions({
      visible: showVol,
    });
    if (cleanCandles.length > 0 && volumeSeriesRef.current) {
      volumeSeriesRef.current.setData(
        cleanCandles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? pal.volUp : pal.volDown,
        })),
      );
    }
  }, [chartStyle, showVol, symbol, chartTheme]);

  // Populate initial/switched dataset cleanly keyed by explicit datasetId
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const areaSeries = areaSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    const chart = chartRef.current;
    if (!candleSeries || !areaSeries || !volumeSeries || !chart) return;

    if (candles.length === 0) {
      if (lerpRafRef.current !== null) {
        cancelAnimationFrame(lerpRafRef.current);
        lerpRafRef.current = null;
      }
      if (camRafRef.current !== null) {
        cancelAnimationFrame(camRafRef.current);
        camRafRef.current = null;
      }
      displayBarRef.current = null;
      targetBarRef.current = null;
      prevHaBarRef.current = null;
      candlesByTimeRef.current.clear();
      lastRenderedTimeRef.current = null;
      lastDatasetKeyRef.current = '';
      lastCameraKeyRef.current = '';
      lastEmaDatasetKeyRef.current = '';
      lastMarkersSigRef.current = '';
      lastLinesSigRef.current = '';
      candleSeries.setData([]);
      areaSeries.setData([]);
      volumeSeries.setData([]);
      ema20Ref.current?.setData([]);
      ema50Ref.current?.setData([]);
      vwapRef.current?.setData([]);
      markersRef.current?.setMarkers([]);
      for (const line of priceLinesRef.current) {
        try {
          candleSeries.removePriceLine(line);
        } catch {
          // Ignore
        }
      }
      priceLinesRef.current = [];
      for (const line of customLinesRef.current) {
        try {
          candleSeries.removePriceLine(line);
        } catch {
          // Ignore
        }
      }
      customLinesRef.current = [];
      clearHudDom();
      return;
    }

    if (cleanCandles.length === 0) return;

    const datasetKey = `${datasetId}:${symbol}:${timeframe}:${chartMode}:${replaySource}:${chartStyle}`;
    const cameraKey = `${datasetId}:${symbol}:${timeframe}:${chartMode}:${replaySource}`;
    const isFullReset = datasetKey !== lastDatasetKeyRef.current || isReplay;

    if (isFullReset) {
      const map = new Map<number, Candle>();
      for (const c of cleanCandles) map.set(c.time, c);
      candlesByTimeRef.current = map;

      if (lerpRafRef.current !== null) {
        cancelAnimationFrame(lerpRafRef.current);
        lerpRafRef.current = null;
      }
      if (camRafRef.current !== null) {
        cancelAnimationFrame(camRafRef.current);
        camRafRef.current = null;
      }

      const renderBars =
        chartStyle === 'ha' ? toHeikinAshi(cleanCandles) : cleanCandles;
      prevHaBarRef.current =
        chartStyle === 'ha' && renderBars.length >= 2
          ? renderBars[renderBars.length - 2]
          : null;

      const cData: CandlestickData<Time>[] = renderBars.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }));
      candleSeries.setData(cData);

      const aData: AreaData<Time>[] = cleanCandles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.close,
      }));
      areaSeries.setData(aData);

      const pal = CHART_THEMES[chartThemeRef.current];
      const vData: HistogramData<Time>[] = cleanCandles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? pal.volUp : pal.volDown,
      }));
      volumeSeries.setData(vData);

      const lastRaw = cleanCandles[cleanCandles.length - 1];
      lastRenderedTimeRef.current = lastRaw.time;
      targetBarRef.current = lastRaw;
      displayBarRef.current = { ...lastRaw };
      writeHudDom(lastRaw);

      lastMarkersSigRef.current = '';
      lastLinesSigRef.current = '';
      lastEmaDatasetKeyRef.current = '';
      syncCustomLinesForSymbol(symbol);

      if (cameraKey !== lastCameraKeyRef.current) {
        chart.priceScale('right').applyOptions({ autoScale: true });
        if (isReplay) {
          chart.timeScale().fitContent();
        } else {
          const len = cleanCandles.length;
          chart.timeScale().setVisibleLogicalRange({
            from: Math.max(0, len - 78),
            to: len + 10,
          });
        }
        lastCameraKeyRef.current = cameraKey;
      }

      lastDatasetKeyRef.current = datasetKey;
    } else {
      // Replay ALL bars at/after lastRenderedTimeRef so REST polls / tab wakeups never leave gaps!
      const minTime = lastRenderedTimeRef.current ?? -Infinity;
      const missingOrUpdated = cleanCandles.filter((c) => c.time >= minTime);
      const pal = CHART_THEMES[chartThemeRef.current];
      for (const bar of missingOrUpdated) {
        candlesByTimeRef.current.set(bar.time, bar);
        if (bar !== missingOrUpdated[missingOrUpdated.length - 1]) {
          // Commit intermediate closed bar synchronously
          const renderBar =
            chartStyleRef.current === 'ha'
              ? toNextHeikinAshi(prevHaBarRef.current, bar)
              : bar;
          if (chartStyleRef.current === 'ha') {
            prevHaBarRef.current = renderBar;
          }
          try {
            candleSeries.update({
              time: renderBar.time as UTCTimestamp,
              open: renderBar.open,
              high: renderBar.high,
              low: renderBar.low,
              close: renderBar.close,
            });
            areaSeries.update({
              time: bar.time as UTCTimestamp,
              value: bar.close,
            });
            volumeSeries.update({
              time: bar.time as UTCTimestamp,
              value: bar.volume,
              color: bar.close >= bar.open ? pal.volUp : pal.volDown,
            });
            lastRenderedTimeRef.current = bar.time;
            displayBarRef.current = bar;
          } catch {
            // Ignore out-of-order update errors
          }
        }
      }
      const last = cleanCandles[cleanCandles.length - 1];
      if (
        last &&
        isValidLiveTick({
          tickSymbol: symbol,
          activeSymbol: activeSymbolRef.current,
          tick: last,
          lastRenderedTime: lastRenderedTimeRef.current,
        })
      ) {
        targetBarRef.current = last;
        scheduleLerpRef.current();
      }
    }
  }, [cleanCandles, candles.length, datasetId, symbol, timeframe, chartMode, replaySource, chartStyle, isReplay]);

  // Update EMA 20 / 50 & Session VWAP overlays (incremental update on live ticks, full setData on reset)
  useEffect(() => {
    const e20 = ema20Ref.current;
    const e50 = ema50Ref.current;
    const vw = vwapRef.current;
    if (!e20 || !e50) return;

    const emaKey = `${datasetId}:${symbol}:${timeframe}:${chartMode}:${replaySource}:${showEma ? 1 : 0}:${showVwap ? 1 : 0}`;
    if (candles.length === 0) {
      e20.setData([]);
      e50.setData([]);
      vw?.setData([]);
      lastEmaDatasetKeyRef.current = emaKey;
      return;
    }

    const sortDedup = (pts: { time: number; value: number }[]): LineData<Time>[] => {
      const m = new Map<number, number>();
      for (const p of pts) {
        if (Number.isFinite(p.time) && Number.isFinite(p.value) && p.time > 0) {
          m.set(p.time, p.value);
        }
      }
      return Array.from(m.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([t, v]) => ({ time: t as UTCTimestamp, value: v }));
    };

    const d20 = showEma ? sortDedup(analysis.ema20) : [];
    const d50 = showEma ? sortDedup(analysis.ema50) : [];
    const dVw = showVwap && analysis.vwapSeries ? sortDedup(analysis.vwapSeries) : [];

    if (emaKey !== lastEmaDatasetKeyRef.current || isReplay) {
      e20.setData(d20);
      e50.setData(d50);
      vw?.setData(dVw);
      lastEmaDatasetKeyRef.current = emaKey;
      return;
    }

    try {
      const last20 = d20[d20.length - 1];
      const last50 = d50[d50.length - 1];
      const lastVw = dVw[dVw.length - 1];
      if (showEma && last20) e20.update(last20);
      if (showEma && last50) e50.update(last50);
      if (showVwap && lastVw) vw?.update(lastVw);
    } catch {
      e20.setData(d20);
      e50.setData(d50);
      vw?.setData(dVw);
    }
  }, [analysis.ema20, analysis.ema50, analysis.vwapSeries, showEma, showVwap, datasetId, symbol, timeframe, chartMode, replaySource, isReplay, candles.length]);

  // Update SMC markers ONLY when their signature changes (zero flicker)
  useEffect(() => {
    const plugin = markersRef.current;
    if (!plugin) return;

    if (!showMarkers || cleanCandles.length === 0) {
      const emptySig = `${datasetId}:${symbol}:empty`;
      if (lastMarkersSigRef.current !== emptySig) {
        plugin.setMarkers([]);
        lastMarkersSigRef.current = emptySig;
      }
      return;
    }

    const breaks = analysis.structure.breaks.slice(-6);
    const dp = analysis.structure.doublePattern;
    const sweep = analysis.structure.liquiditySweep ?? null;
    const brkIdx = showTrend ? analysis.structure.trendline?.breakIndex ?? null : null;
    const sig = JSON.stringify({
      id: datasetId,
      sym: symbol,
      tf: timeframe,
      b: breaks.map((x) => `${x.type}:${x.direction}:${cleanCandles[x.breakIndex]?.time ?? x.breakIndex}`),
      d: dp
        ? `${dp.type}:${cleanCandles[dp.firstIndex]?.time ?? dp.firstIndex}:${cleanCandles[dp.secondIndex]?.time ?? dp.secondIndex}`
        : null,
      sw: sweep ? `${sweep.type}:${cleanCandles[sweep.index]?.time ?? sweep.index}` : null,
      t: brkIdx !== null ? (cleanCandles[brkIdx]?.time ?? brkIdx) : null,
    });

    if (sig === lastMarkersSigRef.current) return;
    lastMarkersSigRef.current = sig;

    const markers: SeriesMarker<Time>[] = [];
    for (const brk of breaks) {
      const c = cleanCandles[brk.breakIndex];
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
    if (dp) {
      const isBottom = dp.type === 'DOUBLE_BOTTOM';
      const c1 = cleanCandles[dp.firstIndex];
      const c2 = cleanCandles[dp.secondIndex];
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
    if (brkIdx !== null && cleanCandles[brkIdx]) {
      markers.push({
        time: cleanCandles[brkIdx].time as UTCTimestamp,
        position: 'aboveBar',
        color: '#60a5fa',
        shape: 'arrowUp',
        text: 'BREAK',
      });
    }
    if (sweep && cleanCandles[sweep.index]) {
      const isBullSweep = sweep.type === 'BULLISH_SSL_SWEEP';
      markers.push({
        time: cleanCandles[sweep.index].time as UTCTimestamp,
        position: isBullSweep ? 'belowBar' : 'aboveBar',
        color: '#a855f7',
        shape: isBullSweep ? 'arrowUp' : 'arrowDown',
        text: isBullSweep ? 'SWEEP↑' : 'SWEEP↓',
      });
    }
    markers.sort((a, b) => Number(a.time) - Number(b.time));
    plugin.setMarkers(markers);
  }, [analysis.structure, cleanCandles, datasetId, symbol, timeframe, showMarkers, showTrend]);

  // Update Price Lines ONLY when values change (zero flicker on ticks)
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;

    if (candles.length === 0) {
      for (const line of priceLinesRef.current) {
        try {
          series.removePriceLine(line);
        } catch {
          // Ignore
        }
      }
      priceLinesRef.current = [];
      lastLinesSigRef.current = `${datasetId}:${symbol}:empty`;
      return;
    }

    const hideStalePlan =
      !activePosition &&
      (analysis.setup?.status === 'MISSED_RAN_AWAY' ||
        analysis.setup?.status === 'INVALIDATED');

    const levels = activePosition
      ? {
          entry: activePosition.entryPrice,
          stopLoss: activePosition.stopLoss,
          tp1: activePosition.tp1,
          tp2: activePosition.tp2,
        }
      : hideStalePlan
        ? null
        : analysis.setup;

    const isWatchlistOnly = !activePosition && analysis.verdict === 'WAIT';
    const pdEq = analysis.structure.premiumDiscount?.equilibrium ?? null;
    const pdh = analysis.structure.pdh ?? null;
    const pdl = analysis.structure.pdl ?? null;
    const sig = JSON.stringify({
      id: datasetId,
      sym: symbol,
      showLevels,
      showAsian,
      showKeyLevels,
      isWatchlistOnly,
      hideStalePlan,
      levels,
      ah: analysis.session.asianHigh,
      al: analysis.session.asianLow,
      pdEq,
      pdh,
      pdl,
    });
    if (sig === lastLinesSigRef.current) return;
    lastLinesSigRef.current = sig;

    for (const line of priceLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        // Ignore
      }
    }
    priceLinesRef.current = [];

    const created: IPriceLine[] = [];
    if (showLevels && levels) {
      created.push(
        series.createPriceLine({
          price: levels.entry,
          color: isWatchlistOnly ? 'rgba(245, 184, 46, 0.58)' : '#F5B82E',
          lineWidth: 1,
          lineStyle: isWatchlistOnly ? LineStyle.Dotted : LineStyle.Solid,
          axisLabelVisible: true,
          title: isWatchlistOnly ? 'PLAN E' : 'ENTRY',
        }),
        series.createPriceLine({
          price: levels.stopLoss,
          color: isWatchlistOnly ? 'rgba(239, 68, 68, 0.55)' : '#ef4444',
          lineWidth: 1,
          lineStyle: isWatchlistOnly ? LineStyle.Dotted : LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'SL',
        }),
        series.createPriceLine({
          price: levels.tp1,
          color: isWatchlistOnly ? 'rgba(52, 211, 153, 0.50)' : '#34d399',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: 'TP1',
        }),
        series.createPriceLine({
          price: levels.tp2,
          color: isWatchlistOnly ? 'rgba(16, 185, 129, 0.55)' : '#10b981',
          lineWidth: 1,
          lineStyle: isWatchlistOnly ? LineStyle.Dotted : LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'TP2',
        }),
      );
    }

    if (showAsian && analysis.session.asianHigh && analysis.session.asianLow) {
      created.push(
        series.createPriceLine({
          price: analysis.session.asianHigh,
          color: 'rgba(167, 139, 250, 0.65)',
          lineWidth: 1,
          lineStyle: LineStyle.SparseDotted,
          axisLabelVisible: true,
          title: 'ASIA H',
        }),
        series.createPriceLine({
          price: analysis.session.asianLow,
          color: 'rgba(167, 139, 250, 0.65)',
          lineWidth: 1,
          lineStyle: LineStyle.SparseDotted,
          axisLabelVisible: true,
          title: 'ASIA L',
        }),
      );
    }

    if (showKeyLevels) {
      if (pdh !== null && Number.isFinite(pdh)) {
        created.push(
          series.createPriceLine({
            price: pdh,
            color: 'rgba(56, 189, 248, 0.42)',
            lineWidth: 1,
            lineStyle: LineStyle.SparseDotted,
            axisLabelVisible: false,
            title: 'PDH',
          }),
        );
      }
      if (pdl !== null && Number.isFinite(pdl)) {
        created.push(
          series.createPriceLine({
            price: pdl,
            color: 'rgba(251, 113, 133, 0.42)',
            lineWidth: 1,
            lineStyle: LineStyle.SparseDotted,
            axisLabelVisible: false,
            title: 'PDL',
          }),
        );
      }
      if (pdEq !== null && Number.isFinite(pdEq)) {
        created.push(
          series.createPriceLine({
            price: pdEq,
            color: 'rgba(245, 184, 46, 0.34)',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: false,
            title: 'EQ 50%',
          }),
        );
      }
    }
    priceLinesRef.current = created;
  }, [
    candles.length,
    datasetId,
    symbol,
    analysis.verdict,
    analysis.setup,
    analysis.session.asianHigh,
    analysis.session.asianLow,
    analysis.structure.pdh,
    analysis.structure.pdl,
    analysis.structure.premiumDiscount?.equilibrium,
    activePosition,
    showLevels,
    showAsian,
    showKeyLevels,
  ]);

  // Note: Candle/Area/Volume theme colors are applied cleanly in the main chartStyle/chartTheme effect above
  // (removed duplicate effect that drew opaque candlesticks on top of Area mode & reset volume every 2.5s tick).

  // Update gradient Canvas Primitive (FVG / Trendline / RR zones)
  useEffect(() => {
    const primitive = primitiveRef.current;
    if (!primitive) return;

    const hideStalePlan =
      !activePosition &&
      (analysis.setup?.status === 'MISSED_RAN_AWAY' ||
        analysis.setup?.status === 'INVALIDATED');

    const levels = activePosition
      ? {
          side: activePosition.side,
          entry: activePosition.entryPrice,
          stopLoss: activePosition.stopLoss,
          tp1: activePosition.tp1,
          tp2: activePosition.tp2,
        }
      : hideStalePlan
        ? null
        : analysis.setup;

    primitive.updateData({
      candles: cleanCandles,
      fvgs: analysis.structure.fvgs,
      orderBlock: analysis.structure.orderBlock,
      trendline: analysis.structure.trendline,
      levels,
      showFvg,
      showTrend,
      showLevels,
      usePoiLabel: Boolean(analysis.activeCustomStrategy),
    });
  }, [
    cleanCandles,
    analysis.structure,
    analysis.setup,
    analysis.activeCustomStrategy,
    activePosition,
    showFvg,
    showTrend,
    showLevels,
  ]);

  // Smooth 220ms eased camera animation helper
  const animateLogicalRange = (targetFrom: number, targetTo: number) => {
    const ts = chartRef.current?.timeScale();
    if (!ts) return;
    const start = ts.getVisibleLogicalRange();
    if (!start) {
      ts.setVisibleLogicalRange({ from: targetFrom, to: targetTo });
      return;
    }

    if (camRafRef.current !== null) cancelAnimationFrame(camRafRef.current);
    const t0 = performance.now();
    const duration = 220;

    const step = (now: number) => {
      const p = easeOutCubic((now - t0) / duration);
      ts.setVisibleLogicalRange({
        from: start.from + (targetFrom - start.from) * p,
        to: start.to + (targetTo - start.to) * p,
      });
      if (p < 1) {
        camRafRef.current = requestAnimationFrame(step);
      } else {
        camRafRef.current = null;
      }
    };
    camRafRef.current = requestAnimationFrame(step);
  };

  const smoothZoom = (factor: number) => {
    const ts = chartRef.current?.timeScale();
    const r = ts?.getVisibleLogicalRange();
    if (!r) return;
    const center = (r.from + r.to) / 2;
    const half = Math.max(8, ((r.to - r.from) / 2) * factor);
    animateLogicalRange(center - half, center + half);
  };

  const smoothFitAll = () => {
    if (cleanCandles.length === 0) return;
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
    chartRef.current?.timeScale().fitContent();
  };

  const smoothFollowLive = () => {
    if (cleanCandles.length === 0) return;
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
    chartRef.current?.timeScale().scrollToRealTime();
  };

  const clearCustomLines = () => {
    if (isReplay) return;
    const series = candleSeriesRef.current;
    persistedCustomLinePrices[activeSymbolRef.current] = [];
    saveChartCustomLines(persistedCustomLinePrices);
    if (series) {
      for (const line of customLinesRef.current) {
        try {
          series.removePriceLine(line);
        } catch {
          // Ignore
        }
      }
    }
    customLinesRef.current = [];
    setCustomLineCount(0);
    onCustomLinesChangeRef.current?.(activeSymbolRef.current, []);
  };

  const chartHeightClass = fullscreen
    ? 'h-[calc(100dvh-138px)] sm:h-[calc(100dvh-114px)]'
    : isReplay
      ? 'h-[310px] sm:h-[370px]'
      : zenMode
        ? 'h-[440px] sm:h-[540px] lg:h-[620px] xl:h-[660px]'
        : 'h-[340px] sm:h-[430px] lg:h-[500px] xl:h-[540px]';

  return (
    <div
      className={
        fullscreen
          ? 'fixed inset-0 z-50 flex flex-col bg-[#060606] p-2 sm:p-3'
          : 'card-luxury overflow-hidden rounded-2xl'
      }
    >
      {/* Top Chart Ribbon (Symmetrical 2-row on Mobile, Single row on Desktop) */}
      <div className="flex flex-col gap-2 rounded-t-2xl border-b border-[#1e1e22] bg-[#0a0a0c] px-2.5 py-2 sm:px-4 lg:flex-row lg:items-center lg:justify-between">
        {/* Row 1: Timeframes + Mode */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 sm:justify-start">
          {/* Timeframes */}
          <div className="flex flex-1 items-center justify-between gap-0.5 rounded-lg border border-[#1e1e22] bg-[#060606] p-0.5 sm:flex-none">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onSelectTimeframe(tf)}
                className={`min-h-[30px] flex-1 rounded-md px-2 py-1 font-mono text-[11px] font-bold uppercase transition cursor-pointer sm:flex-none ${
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

          {/* Chart Engine Mode: LOLIA Pro | TradingView | 9:16 */}
          <div className="flex items-center gap-0.5 rounded-lg border border-[#1e1e22] bg-[#060606] p-0.5">
            {[
              { id: 'lolia' as ChartMode, label: isAr ? 'LOLIA' : 'LOLIA' },
              { id: 'tv' as ChartMode, label: 'TV' },
              { id: 'replay' as ChartMode, label: isAr ? '9:16' : '9:16' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectChartMode(m.id)}
                className={`min-h-[30px] rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  chartMode === m.id
                    ? 'bg-[#F5B82E]/15 text-[#F5B82E] ring-1 ring-[#F5B82E]/40'
                    : 'text-[#a1a1aa] hover:text-white'
                }`}
              >
                {m.id === 'lolia' && !isAr ? 'LOLIA Pro' : m.id === 'tv' ? 'TradingView' : m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Row 2: Series Style + Camera & Draw Tools */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 lg:justify-end">
          {/* Series Style Switch: Candles | HA | Area */}
          <div className="flex items-center gap-0.5 rounded-lg border border-[#1e1e22] bg-[#060606] p-0.5 font-mono text-[10px]">
            {[
              { id: 'candles' as ChartStyle, label: isAr ? 'شموع' : 'Candles' },
              { id: 'ha' as ChartStyle, label: 'HA' },
              { id: 'area' as ChartStyle, label: isAr ? 'منطقة' : 'Area' },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setChartStyle(st.id)}
                className={`min-h-[30px] rounded px-2 py-1 font-bold transition cursor-pointer ${
                  chartStyle === st.id
                    ? 'bg-[#232329] text-[#F5B82E]'
                    : 'text-[#71717a] hover:text-white'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {/* 3-Palette Candle Theme Switcher (Gold | Pro Classic | Ice) */}
          <div
            className="flex items-center gap-1 rounded-lg border border-[#1e1e22] bg-[#060606] px-1.5 py-1"
            role="group"
            aria-label={isAr ? 'ألوان الشموع' : 'Candle palette'}
          >
            {CHART_THEME_LIST.map((pal) => {
              const active = chartTheme === pal.id;
              return (
                <button
                  key={pal.id}
                  type="button"
                  onClick={() => handleChangeTheme(pal.id)}
                  title={isAr ? pal.labelAr : pal.labelEn}
                  aria-label={isAr ? pal.labelAr : pal.labelEn}
                  className={`flex h-6 w-6 items-center justify-center rounded-md transition cursor-pointer ${
                    active ? 'bg-[#23232b] ring-1 ring-white/40' : 'hover:bg-[#141418]'
                  }`}
                >
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{
                      background: `linear-gradient(135deg, ${pal.swatchPrimary} 50%, ${pal.swatchSecondary} 50%)`,
                    }}
                  />
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            {!isReplay && (
              <button
                type="button"
                onClick={() => setDrawMode((v) => !v)}
                className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2 py-1.5 font-mono text-[10px] font-bold transition cursor-pointer ${
                  drawMode
                    ? 'border-[#F5B82E] bg-[#F5B82E] text-[#060606]'
                    : 'border-[#242429] bg-[#111114] text-[#d4d4d8] hover:border-[#F5B82E]/50'
                }`}
                title={isAr ? 'رسم خط دعم/مقاومة أفقي' : 'Click chart to draw H-Line'}
              >
                <Minus className="h-3.5 w-3.5" />
                <span className="hidden md:inline">H-Line</span>
              </button>
            )}
            {!isReplay && customLineCount > 0 && (
              <button
                type="button"
                onClick={clearCustomLines}
                className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-red-500/40 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 cursor-pointer"
                title={isAr ? 'مسح الخطوط' : 'Clear H-Lines'}
                aria-label="Clear H-Lines"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => smoothZoom(0.72)}
              className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-[#242429] bg-[#111114] p-1.5 text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-[#F5B82E] cursor-pointer"
              title={isAr ? 'تكبير' : 'Zoom In'}
              aria-label="Zoom In"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => smoothZoom(1.38)}
              className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-[#242429] bg-[#111114] p-1.5 text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-[#F5B82E] cursor-pointer"
              title={isAr ? 'تصغير' : 'Zoom Out'}
              aria-label="Zoom Out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={smoothFitAll}
              className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-[#242429] bg-[#111114] p-1.5 text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-[#F5B82E] cursor-pointer"
              title={isAr ? 'عرض الكل' : 'Fit All'}
              aria-label="Fit All"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={smoothFollowLive}
              className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-[#242429] bg-[#111114] p-1.5 text-[#F5B82E] transition hover:border-[#F5B82E]/60 cursor-pointer"
              title={isAr ? 'متابعة السعر الحي' : 'Follow Live'}
              aria-label="Follow Live"
            >
              <Crosshair className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFullscreen((v) => !v)}
              className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg border border-[#242429] bg-[#111114] p-1.5 text-[#d4d4d8] transition hover:border-[#F5B82E]/50 hover:text-white cursor-pointer"
              title={fullscreen ? (isAr ? 'خروج من ملء الشاشة' : 'Exit Fullscreen') : isAr ? 'ملء الشاشة' : 'Fullscreen'}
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
      </div>

      {/* Zero-Re-Render Live OHLCV HUD + Layer Chips */}
      <div className="flex flex-col gap-1.5 border-b border-[#16161a] bg-[#08080a] px-2.5 py-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4">
        <div
          className="no-scrollbar flex items-center gap-2.5 overflow-x-auto whitespace-nowrap font-mono text-[11px] tabular-nums"
          dir="ltr"
        >
          <span className="inline-flex shrink-0 items-center gap-1.5 font-bold text-white">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                !isReplay &&
                (wsConnected ||
                  (symbol === 'XAUUSD' &&
                    !marketClosed &&
                    feedLabel.includes('SPOT')))
                  ? 'bg-emerald-400 animate-pulse-soft'
                  : 'bg-[#F5B82E]'
              }`}
            />
            {symbol}
          </span>
          {!isReplay && (
            marketClosed && symbol === 'XAUUSD' ? (
              <span className="inline-flex shrink-0 items-center rounded border border-amber-400/45 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                {isAr ? 'سوق مغلق (عطلة)' : 'MARKET CLOSED'}
              </span>
            ) : (
              <CandleCountdown timeframe={timeframe} />
            )
          )}
          {!isReplay && symbol === 'XAUUSD' && onChangeGoldSource && (
            <div className="inline-flex shrink-0 items-center gap-0.5 rounded border border-[#24242b] bg-[#0d0d11] p-0.5 text-[9px] font-bold">
              <button
                type="button"
                onClick={() => onChangeGoldSource('comex')}
                className={`rounded px-1.5 py-0.5 transition cursor-pointer ${
                  goldSource === 'comex'
                    ? 'bg-[#F5B82E] text-[#060606]'
                    : 'text-[#a1a1aa] hover:text-white'
                }`}
                title={
                  feedLabel.includes('SPOT')
                    ? isAr
                      ? 'سعر سبوت الذهب الحي XAU/USD عبر Twelve Data'
                      : 'Live XAU/USD Spot Gold via Twelve Data'
                    : isAr
                      ? 'عقود الذهب العالمية الحقيقية COMEX'
                      : 'Real COMEX Gold Futures'
                }
              >
                {feedLabel.includes('SPOT') ? 'SPOT' : 'COMEX'}
              </button>
              <button
                type="button"
                onClick={() => onChangeGoldSource('paxg')}
                className={`rounded px-1.5 py-0.5 transition cursor-pointer ${
                  goldSource === 'paxg'
                    ? 'bg-[#F5B82E] text-[#060606]'
                    : 'text-[#a1a1aa] hover:text-white'
                }`}
                title={isAr ? 'رمز الذهب الرقمي 24/7 لعطلة نهاية الأسبوع' : 'PAXG 24/7 Crypto Gold'}
              >
                PAXG
              </button>
            </div>
          )}
          <span className="hidden lg:inline text-[10px] text-[#71717a]">{feedLabel}</span>
          <span className="text-[#a1a1aa]">
            O <span ref={hudOpenRef} className="text-white">—</span>
          </span>
          <span className="text-[#a1a1aa]">
            H <span ref={hudHighRef} className="text-emerald-400">—</span>
          </span>
          <span className="text-[#a1a1aa]">
            L <span ref={hudLowRef} className="text-red-400">—</span>
          </span>
          <span className="text-[#a1a1aa]">
            C <span ref={hudCloseRef} className="text-[#F5B82E]">—</span>
          </span>
          <span ref={hudTimeRef} className="hidden md:inline text-[10px] text-[#71717a]" />
        </div>

        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto font-mono text-[10px] sm:flex-wrap">
          {analysis.activeCustomStrategy && (
            <span
              className={`shrink-0 rounded border px-2 py-0.5 font-sans text-[10px] font-bold ${
                analysis.activeCustomStrategy.triggered
                  ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                  : analysis.activeCustomStrategy.pct >= 50
                    ? 'border-[#F5B82E]/60 bg-[#F5B82E]/15 text-[#F5B82E]'
                    : 'border-[#2c2c34] bg-[#141418] text-[#a1a1aa]'
              }`}
              title={
                isAr
                  ? analysis.activeCustomStrategy.titleAr
                  : analysis.activeCustomStrategy.title
              }
            >
              {isAr
                ? analysis.activeCustomStrategy.titleAr.slice(0, 22)
                : analysis.activeCustomStrategy.title.slice(0, 22)}
              {' · '}
              {analysis.activeCustomStrategy.triggered
                ? '✓'
                : `${analysis.activeCustomStrategy.matchedCount}/${analysis.activeCustomStrategy.totalChecks}`}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              const isNaked = !showEma && !showVwap;
              setShowEma(isNaked);
              setShowVwap(isNaked);
            }}
            className={`shrink-0 rounded border px-2 py-0.5 font-semibold transition cursor-pointer ${
              !showEma && !showVwap
                ? 'border-[#F5B82E] bg-[#F5B82E]/20 text-[#F5B82E]'
                : 'border-[#242429] bg-[#0e0e11] text-[#a1a1aa] hover:border-[#3a3a44] hover:text-white'
            }`}
            title={
              isAr
                ? 'شارت نظيف (إخفاء المؤشرات EMA/VWAP)'
                : 'Naked chart (hide EMA/VWAP indicators)'
            }
          >
            Naked
          </button>
          {[
            { label: 'SMC', active: showMarkers, toggle: () => setShowMarkers((v) => !v), cls: 'border-[#F5B82E]/50 bg-[#F5B82E]/10 text-[#F5B82E]' },
            { label: 'FVG', active: showFvg, toggle: () => setShowFvg((v) => !v), cls: 'border-sky-400/50 bg-sky-400/10 text-sky-300' },
            { label: 'TREND', active: showTrend, toggle: () => setShowTrend((v) => !v), cls: 'border-blue-400/50 bg-blue-400/10 text-blue-300' },
            { label: 'EMA', active: showEma, toggle: () => setShowEma((v) => !v), cls: 'border-amber-300/50 bg-amber-300/10 text-amber-200' },
            { label: 'VWAP', active: showVwap, toggle: () => setShowVwap((v) => !v), cls: 'border-cyan-400/50 bg-cyan-400/10 text-cyan-300' },
            { label: 'ASIA', active: showAsian, toggle: () => setShowAsian((v) => !v), cls: 'border-violet-400/50 bg-violet-400/10 text-violet-300' },
            { label: 'PDH/EQ', active: showKeyLevels, toggle: () => setShowKeyLevels((v) => !v), cls: 'border-sky-300/50 bg-sky-300/10 text-sky-200' },
            { label: 'VOL', active: showVol, toggle: () => setShowVol((v) => !v), cls: 'border-zinc-400/50 bg-zinc-400/10 text-zinc-200' },
            { label: 'SL/TP', active: showLevels, toggle: () => setShowLevels((v) => !v), cls: 'border-emerald-400/50 bg-emerald-400/10 text-emerald-300' },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={chip.toggle}
              className={`shrink-0 rounded border px-2 py-0.5 font-semibold transition cursor-pointer ${
                chip.active ? chip.cls : 'border-[#242429] text-[#52525b]'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Chart Canvas with Subtle Institutional Watermark */}
      <div className={`relative w-full bg-[#070709] ${chartHeightClass}`}>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center select-none"
        >
          <span className="font-mono text-3xl font-extrabold tracking-[0.22em] text-white/[0.03] sm:text-5xl">
            {symbol} · {timeframe.toUpperCase()}
          </span>
        </div>
        {drawMode && (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex justify-center">
            <span className="rounded-full border border-[#F5B82E] bg-[#0a0a0c]/95 px-3 py-1 text-[11px] font-bold text-[#F5B82E]">
              {isAr ? 'انقر على الشارت لوضع خط دعم/مقاومة أفقي' : 'Click anywhere on chart to place H-Line'}
            </span>
          </div>
        )}
        {loading && candles.length === 0 && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#070709]/80 backdrop-blur-[2px]">
            <div className="flex items-center gap-2.5 rounded-full border border-[#F5B82E]/40 bg-[#0d0d10]/95 px-4 py-2 text-xs font-semibold text-[#F5B82E] shadow-[0_0_24px_rgba(245,184,46,0.12)]">
              <span className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-[#F5B82E] border-t-transparent" />
              <span>
                {isAr
                  ? `جاري تحميل بيانات ${symbol}...`
                  : `Loading ${symbol} live feed...`}
              </span>
            </div>
          </div>
        )}
        <div
          ref={containerRef}
          dir="ltr"
          className={`relative z-10 h-full w-full ${drawMode ? 'cursor-crosshair' : ''}`}
        />
      </div>

      {/* Footer Hint / Replay Controls */}
      {isReplay ? (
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
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#16161a] bg-[#08080a] px-3 py-1.5 text-[10px] text-[#71717a] sm:px-3.5">
          <span className="hidden sm:inline">
            {isAr
              ? 'حركة سلسة 60 FPS · اسحب للتمرير الحر · عجلة الماوس للتكبير · انقر مرتين على محور السعر للضبط'
              : '60 FPS smooth interpolation · Kinetic drag-pan · Wheel/pinch zoom · Double-click price axis to auto-fit'}
          </span>
          <span className="sm:hidden">
            {isAr
              ? 'اسحب للتمرير · قرص بإصبعين للتكبير'
              : 'Swipe to pan · Pinch to zoom'}
          </span>
          <span className="font-mono text-[#a1a1aa]" dir="ltr">
            {candles.length} bars · {chartStyle.toUpperCase()}
          </span>
        </div>
      )}
    </div>
  );
});
