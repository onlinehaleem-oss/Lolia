import type {
  ISeriesApi,
  ISeriesPrimitive,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  SeriesAttachedParameter,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';
import type { Candle } from '@/lib/market/types';
import type { FairValueGap, TradeSetup, TrendlineEvent } from '@/lib/smc/types';

export interface SmcPrimitiveData {
  candles: Candle[];
  fvgs: FairValueGap[];
  trendline: TrendlineEvent | null;
  levels: Pick<TradeSetup, 'side' | 'entry' | 'stopLoss' | 'tp1' | 'tp2'> | null;
  showFvg: boolean;
  showTrend: boolean;
  showLevels: boolean;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

class SmcOverlayRenderer implements IPrimitivePaneRenderer {
  constructor(private readonly source: SmcOverlayPrimitive) {}

  draw(target: {
    useBitmapCoordinateSpace: (
      callback: (scope: {
        context: CanvasRenderingContext2D;
        bitmapSize: { width: number; height: number };
        horizontalPixelRatio: number;
        verticalPixelRatio: number;
      }) => void,
    ) => void;
  }) {
    const chart = this.source.chart;
    const series = this.source.series;
    const data = this.source.data;
    if (!chart || !series || data.candles.length === 0) return;

    const timeScale = chart.timeScale();

    target.useBitmapCoordinateSpace(
      ({ context: ctx, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
        const hpr = horizontalPixelRatio;
        const vpr = verticalPixelRatio;
        const rightEdge = bitmapSize.width;

        ctx.save();

        // 1. Soft gradient Risk / Reward zones
        if (data.showLevels && data.levels) {
          const yEntry = series.priceToCoordinate(data.levels.entry);
          const yTp2 = series.priceToCoordinate(data.levels.tp2);
          const ySl = series.priceToCoordinate(data.levels.stopLoss);
          if (yEntry !== null && yTp2 !== null && ySl !== null) {
            const anchorIdx = Math.max(0, data.candles.length - 16);
            const anchorTime = data.candles[anchorIdx].time as UTCTimestamp;
            const rawX = timeScale.timeToCoordinate(anchorTime);
            const startX =
              rawX !== null
                ? Math.max(0, rawX * hpr)
                : Math.max(0, rightEdge * 0.65);
            const boxW = Math.max(40 * hpr, rightEdge - startX);

            const profitTop = Math.min(yEntry, yTp2) * vpr;
            const profitH = Math.max(Math.abs(yTp2 - yEntry) * vpr, 2);
            const pGrad = ctx.createLinearGradient(startX, 0, rightEdge, 0);
            pGrad.addColorStop(0, 'rgba(16, 185, 129, 0.03)');
            pGrad.addColorStop(1, 'rgba(16, 185, 129, 0.13)');
            ctx.fillStyle = pGrad;
            ctx.fillRect(startX, profitTop, boxW, profitH);

            const lossTop = Math.min(yEntry, ySl) * vpr;
            const lossH = Math.max(Math.abs(ySl - yEntry) * vpr, 2);
            const lGrad = ctx.createLinearGradient(startX, 0, rightEdge, 0);
            lGrad.addColorStop(0, 'rgba(239, 68, 68, 0.03)');
            lGrad.addColorStop(1, 'rgba(239, 68, 68, 0.13)');
            ctx.fillStyle = lGrad;
            ctx.fillRect(startX, lossTop, boxW, lossH);
          }
        }

        // 2. Smooth Gradient Fair Value Gap (FVG) Zones with rounded badges
        if (data.showFvg) {
          const activeFvgs = data.fvgs.filter((f) => !f.mitigated).slice(-3);
          for (const fvg of activeFvgs) {
            const startCandle = data.candles[fvg.startIndex];
            if (!startCandle) continue;
            const xCoord = timeScale.timeToCoordinate(
              startCandle.time as UTCTimestamp,
            );
            const yTop = series.priceToCoordinate(fvg.top);
            const yBot = series.priceToCoordinate(fvg.bottom);
            if (xCoord === null || yTop === null || yBot === null) continue;

            const x = xCoord * hpr;
            const topPx = Math.min(yTop, yBot) * vpr;
            const hPx = Math.max(Math.abs(yBot - yTop) * vpr, 5 * vpr);
            const wPx = Math.max(34 * hpr, rightEdge - x);
            const isBull = fvg.type === 'BULLISH';

            const fGrad = ctx.createLinearGradient(x, 0, rightEdge, 0);
            if (isBull) {
              fGrad.addColorStop(0, 'rgba(96, 165, 250, 0.22)');
              fGrad.addColorStop(1, 'rgba(96, 165, 250, 0.05)');
            } else {
              fGrad.addColorStop(0, 'rgba(245, 184, 46, 0.20)');
              fGrad.addColorStop(1, 'rgba(245, 184, 46, 0.04)');
            }
            ctx.fillStyle = fGrad;
            ctx.fillRect(x, topPx, wPx, hPx);

            ctx.strokeStyle = isBull
              ? 'rgba(96, 165, 250, 0.55)'
              : 'rgba(245, 184, 46, 0.55)';
            ctx.lineWidth = Math.max(1, hpr);
            ctx.beginPath();
            ctx.moveTo(x, topPx);
            ctx.lineTo(rightEdge, topPx);
            ctx.moveTo(x, topPx + hPx);
            ctx.lineTo(rightEdge, topPx + hPx);
            ctx.stroke();

            // Rounded anti-aliased FVG badge
            const label = isBull ? 'FVG+' : 'FVG-';
            const badgeW = 38 * hpr;
            const badgeH = 15 * vpr;
            const badgeX = Math.max(
              4 * hpr,
              Math.min(rightEdge - badgeW - 6 * hpr, x + 6 * hpr),
            );
            const badgeY = Math.max(4 * vpr, topPx + 3 * vpr);

            roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 4 * vpr);
            ctx.fillStyle = isBull
              ? 'rgba(12, 25, 41, 0.92)'
              : 'rgba(36, 27, 7, 0.92)';
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = isBull ? '#93c5fd' : '#F5B82E';
            ctx.font = `700 ${Math.round(9.5 * vpr)}px ui-monospace, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
              label,
              badgeX + badgeW / 2,
              badgeY + badgeH / 2 + 0.4 * vpr,
            );
          }
        }

        // 3. Anti-aliased Trendline Overlay
        if (data.showTrend && data.trendline) {
          const tl = data.trendline;
          const c1 = data.candles[tl.startIndex];
          const c2 = data.candles[tl.endIndex];
          if (c1 && c2) {
            const slope =
              (tl.endPrice - tl.startPrice) /
              Math.max(tl.endIndex - tl.startIndex, 1);
            const extIdx = Math.min(
              data.candles.length - 1,
              tl.breakIndex !== null ? tl.breakIndex + 4 : tl.endIndex + 8,
            );
            const cExt = data.candles[extIdx];
            const pExt = tl.startPrice + slope * (extIdx - tl.startIndex);

            const x1 = timeScale.timeToCoordinate(c1.time as UTCTimestamp);
            const y1 = series.priceToCoordinate(tl.startPrice);
            const x2 = timeScale.timeToCoordinate(cExt.time as UTCTimestamp);
            const y2 = series.priceToCoordinate(pExt);

            if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
              ctx.beginPath();
              ctx.strokeStyle = 'rgba(96, 165, 250, 0.9)';
              ctx.lineWidth = Math.max(1.8 * hpr, 1.5);
              ctx.lineCap = 'round';
              ctx.setLineDash([6 * hpr, 3 * hpr]);
              ctx.moveTo(x1 * hpr, y1 * vpr);
              ctx.lineTo(x2 * hpr, y2 * vpr);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          }
        }

        ctx.restore();
      },
    );
  }
}

class SmcOverlayPaneView implements IPrimitivePaneView {
  private readonly rendererInstance: SmcOverlayRenderer;

  constructor(source: SmcOverlayPrimitive) {
    this.rendererInstance = new SmcOverlayRenderer(source);
  }

  zOrder(): 'bottom' {
    return 'bottom';
  }

  renderer(): IPrimitivePaneRenderer {
    return this.rendererInstance;
  }
}

export class SmcOverlayPrimitive implements ISeriesPrimitive<Time> {
  chart: SeriesAttachedParameter<Time>['chart'] | null = null;
  series: ISeriesApi<'Candlestick', Time> | null = null;
  data: SmcPrimitiveData = {
    candles: [],
    fvgs: [],
    trendline: null,
    levels: null,
    showFvg: true,
    showTrend: true,
    showLevels: true,
  };
  private requestUpdateFn: (() => void) | null = null;
  private readonly views: readonly IPrimitivePaneView[];

  constructor() {
    this.views = [new SmcOverlayPaneView(this)];
  }

  attached(param: SeriesAttachedParameter<Time>) {
    this.chart = param.chart;
    this.series = param.series as ISeriesApi<'Candlestick', Time>;
    this.requestUpdateFn = param.requestUpdate;
  }

  detached() {
    this.chart = null;
    this.series = null;
    this.requestUpdateFn = null;
  }

  updateData(next: SmcPrimitiveData) {
    this.data = next;
    this.requestUpdateFn?.();
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }
}
