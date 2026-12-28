import type {
  ISeriesApi,
  ISeriesPrimitive,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  Logical,
  SeriesAttachedParameter,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';
import type { Candle } from '@/lib/market/types';
import type {
  FairValueGap,
  OrderBlock,
  TradeSetup,
  TrendlineEvent,
} from '@/lib/smc/types';

export interface SmcPrimitiveData {
  candles: Candle[];
  fvgs: FairValueGap[];
  orderBlock?: OrderBlock | null;
  trendline: TrendlineEvent | null;
  levels: Pick<TradeSetup, 'side' | 'entry' | 'stopLoss' | 'tp1' | 'tp2'> | null;
  showFvg: boolean;
  showTrend: boolean;
  showLevels: boolean;
  usePoiLabel?: boolean;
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

function indexToX(
  timeScale: ReturnType<SeriesAttachedParameter<Time>['chart']['timeScale']>,
  candles: Candle[],
  index: number,
): number | null {
  // Always resolve by timestamp FIRST so overlays never drift after 220+ live bars
  const c = candles[index];
  if (c) {
    const tX = timeScale.timeToCoordinate(c.time as UTCTimestamp);
    if (tX !== null && Number.isFinite(tX)) return tX;
  }
  const logicalX = timeScale.logicalToCoordinate(index as Logical);
  return logicalX !== null && Number.isFinite(logicalX) ? logicalX : null;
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
        const bottomEdge = bitmapSize.height;
        if (rightEdge <= 0 || bottomEdge <= 0) return;

        ctx.save();

        // 1. Soft gradient Risk / Reward zones
        if (data.showLevels && data.levels) {
          const yEntry = series.priceToCoordinate(data.levels.entry);
          const yTp2 = series.priceToCoordinate(data.levels.tp2);
          const ySl = series.priceToCoordinate(data.levels.stopLoss);
          if (
            yEntry !== null &&
            yTp2 !== null &&
            ySl !== null &&
            Number.isFinite(yEntry) &&
            Number.isFinite(yTp2) &&
            Number.isFinite(ySl)
          ) {
            const anchorIdx = Math.max(0, data.candles.length - 16);
            const rawX = indexToX(timeScale, data.candles, anchorIdx);
            if (rawX !== null && rawX * hpr >= rightEdge) {
              // Zone lies completely past right edge while viewing history
            } else {
              const startX =
                rawX !== null
                  ? Math.max(0, rawX * hpr)
                  : Math.max(0, rightEdge * 0.65);
              const boxW = Math.max(2, rightEdge - startX);

              if (startX < rightEdge && boxW > 0) {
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
          }
        }

        // 2. Smooth Gradient Fair Value Gap (FVG) Zones with rounded badges
        if (data.showFvg) {
          const activeFvgs = data.fvgs.filter((f) => !f.mitigated).slice(-3);
          for (const fvg of activeFvgs) {
            const rawX = indexToX(timeScale, data.candles, fvg.startIndex);
            const yTop = series.priceToCoordinate(fvg.top);
            const yBot = series.priceToCoordinate(fvg.bottom);
            if (
              rawX === null ||
              yTop === null ||
              yBot === null ||
              !Number.isFinite(yTop) ||
              !Number.isFinite(yBot)
            ) {
              continue;
            }
            if (rawX * hpr >= rightEdge) continue;

            const x = Math.max(0, rawX * hpr);
            const wPx = Math.max(2, rightEdge - x);
            if (wPx <= 0 || x >= rightEdge) continue;

            const topPx = Math.min(yTop, yBot) * vpr;
            const hPx = Math.max(Math.abs(yBot - yTop) * vpr, 5 * vpr);
            if (topPx + hPx < 0 || topPx > bottomEdge) continue;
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
            const badgeY = Math.max(
              4 * vpr,
              Math.min(bottomEdge - badgeH - 4 * vpr, topPx + 3 * vpr),
            );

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

        // 2b. Subtle Unmitigated Institutional Order Block (OB+ / OB-)
        if (data.showFvg && data.orderBlock && !data.orderBlock.mitigated) {
          const ob = data.orderBlock;
          const rawX = indexToX(timeScale, data.candles, ob.index);
          const yTop = series.priceToCoordinate(ob.top);
          const yBot = series.priceToCoordinate(ob.bottom);
          if (
            rawX !== null &&
            yTop !== null &&
            yBot !== null &&
            Number.isFinite(yTop) &&
            Number.isFinite(yBot) &&
            rawX * hpr < rightEdge
          ) {
            const x = Math.max(0, rawX * hpr);
            const wPx = Math.max(2, rightEdge - x);
            const topPx = Math.min(yTop, yBot) * vpr;
            const hPx = Math.max(Math.abs(yBot - yTop) * vpr, 6 * vpr);
            if (topPx + hPx >= 0 && topPx <= bottomEdge) {
            const isBull = ob.type === 'BULLISH';

            ctx.fillStyle = isBull
              ? 'rgba(139, 92, 246, 0.14)'
              : 'rgba(244, 63, 94, 0.14)';
            ctx.fillRect(x, topPx, wPx, hPx);
            ctx.strokeStyle = isBull
              ? 'rgba(167, 139, 250, 0.45)'
              : 'rgba(251, 113, 133, 0.45)';
            ctx.setLineDash([4 * hpr, 3 * hpr]);
            ctx.strokeRect(x, topPx, wPx, hPx);
            ctx.setLineDash([]);

            const label = data.usePoiLabel
              ? isBull ? 'POI · OB+' : 'POI · OB-'
              : isBull ? 'OB+' : 'OB-';
            const bW = (data.usePoiLabel ? 64 : 32) * hpr;
            const bH = 14 * vpr;
            const bX = Math.max(
              4 * hpr,
              Math.min(rightEdge - bW - 6 * hpr, x + 4 * hpr),
            );
            const bY = Math.max(
              4 * vpr,
              Math.min(bottomEdge - bH - 4 * vpr, topPx + 2 * vpr),
            );
            roundRectPath(ctx, bX, bY, bW, bH, 3 * vpr);
            ctx.fillStyle = isBull
              ? 'rgba(29, 17, 51, 0.90)'
              : 'rgba(51, 16, 26, 0.90)';
            ctx.fill();
            ctx.fillStyle = isBull ? '#c4b5fd' : '#fda4af';
            ctx.font = `700 ${Math.round(9 * vpr)}px ui-monospace, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, bX + bW / 2, bY + bH / 2 + 0.4 * vpr);
            }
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
            const pExt = tl.startPrice + slope * (extIdx - tl.startIndex);

            const x1 = indexToX(timeScale, data.candles, tl.startIndex);
            const y1 = series.priceToCoordinate(tl.startPrice);
            const x2 = indexToX(timeScale, data.candles, extIdx);
            const y2 = series.priceToCoordinate(pExt);

            if (
              x1 !== null &&
              y1 !== null &&
              x2 !== null &&
              y2 !== null &&
              Number.isFinite(x1) &&
              Number.isFinite(y1) &&
              Number.isFinite(x2) &&
              Number.isFinite(y2)
            ) {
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
