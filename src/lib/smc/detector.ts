import type { Candle } from '@/lib/market/types';
import type { EmaPoint } from '@/lib/strategy/goldPlaybook';
import type {
  DoublePattern,
  FairValueGap,
  LiquiditySweepEvent,
  OrderBlock,
  PremiumDiscountZone,
  SmcStructure,
  StructureBreak,
  SwingPoint,
  TrendlineEvent,
} from './types';

export function computeAtr(candles: Candle[], period = 14): number {
  if (candles.length < 2) {
    return candles[0] ? Math.max(candles[0].high - candles[0].low, 0.0001) : 1;
  }
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close),
    );
    trs.push(tr);
  }
  const slice = trs.slice(-period);
  const avg = slice.reduce((acc, v) => acc + v, 0) / slice.length;
  return Math.max(avg, candles[candles.length - 1].close * 0.0003);
}

export function detectSwings(
  candles: Candle[],
  left = 2,
  right = 2,
): SwingPoint[] {
  const swings: SwingPoint[] = [];
  for (let i = left; i < candles.length - right; i++) {
    const cur = candles[i];
    let isHigh = true;
    let isLow = true;
    let hasLowerLeft = false;
    let hasLowerRight = false;
    let hasHigherLeft = false;
    let hasHigherRight = false;

    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (candles[j].high > cur.high) isHigh = false;
      else if (candles[j].high < cur.high) {
        if (j < i) hasLowerLeft = true;
        else hasLowerRight = true;
      } else if (j > i) {
        // Only the latest bar of a tweezer/equal-high cluster becomes the pivot
        isHigh = false;
      }

      if (candles[j].low < cur.low) isLow = false;
      else if (candles[j].low > cur.low) {
        if (j < i) hasHigherLeft = true;
        else hasHigherRight = true;
      } else if (j > i) {
        isLow = false;
      }
    }

    if (isHigh && hasLowerLeft && hasLowerRight) {
      swings.push({ index: i, time: cur.time, price: cur.high, kind: 'HIGH' });
    }
    if (isLow && hasHigherLeft && hasHigherRight) {
      swings.push({ index: i, time: cur.time, price: cur.low, kind: 'LOW' });
    }
  }
  return swings;
}

function detectStructureBreaks(
  candles: Candle[],
  swings: SwingPoint[],
): { breaks: StructureBreak[]; bias: 'BULLISH' | 'BEARISH' | 'RANGING' } {
  const breaks: StructureBreak[] = [];
  let trend: 'BULLISH' | 'BEARISH' | 'RANGING' = 'RANGING';

  let lastHigh: SwingPoint | null = null;
  let lastLow: SwingPoint | null = null;
  const brokenHighIndices = new Set<number>();
  const brokenLowIndices = new Set<number>();

  let swingCursor = 0;

  for (let i = 0; i < candles.length; i++) {
    while (swingCursor < swings.length && swings[swingCursor].index + 2 <= i) {
      const s = swings[swingCursor];
      if (s.kind === 'HIGH') lastHigh = s;
      else lastLow = s;
      swingCursor++;
    }

    const close = candles[i].close;

    if (lastHigh && !brokenHighIndices.has(lastHigh.index) && close > lastHigh.price) {
      const type: 'BOS' | 'CHoCH' = trend === 'BEARISH' ? 'CHoCH' : 'BOS';
      breaks.push({
        type,
        direction: 'BULLISH',
        price: lastHigh.price,
        fromIndex: lastHigh.index,
        breakIndex: i,
      });
      brokenHighIndices.add(lastHigh.index);
      trend = 'BULLISH';
    }

    if (lastLow && !brokenLowIndices.has(lastLow.index) && close < lastLow.price) {
      const type: 'BOS' | 'CHoCH' = trend === 'BULLISH' ? 'CHoCH' : 'BOS';
      breaks.push({
        type,
        direction: 'BEARISH',
        price: lastLow.price,
        fromIndex: lastLow.index,
        breakIndex: i,
      });
      brokenLowIndices.add(lastLow.index);
      trend = 'BEARISH';
    }
  }

  return { breaks, bias: trend };
}

function detectDoublePattern(
  candles: Candle[],
  swings: SwingPoint[],
  atr: number,
  totalBars: number,
): DoublePattern | null {
  const tolerance = atr * 0.85;
  const minSecondIndex = Math.max(0, totalBars - 30);
  const lows = swings.filter((s) => s.kind === 'LOW');
  const highs = swings.filter((s) => s.kind === 'HIGH');

  let bestBottom: DoublePattern | null = null;
  for (let i = lows.length - 1; i >= 1; i--) {
    const second = lows[i];
    if (second.index < minSecondIndex) break;
    const first = lows[i - 1];
    if (second.index - first.index < 3) continue;
    if (Math.abs(second.price - first.price) <= tolerance) {
      const level = Math.min(first.price, second.price);
      // Invalidate if any subsequent candle closed below the double bottom floor
      const broken = candles
        .slice(second.index + 1)
        .some((c) => c.close < level - atr * 0.05);
      if (broken) continue;
      const between = highs.filter(
        (h) => h.index > first.index && h.index < second.index,
      );
      if (between.length > 0) {
        const neckline = Math.max(...between.map((b) => b.price));
        bestBottom = {
          type: 'DOUBLE_BOTTOM',
          firstIndex: first.index,
          secondIndex: second.index,
          level,
          neckline,
        };
        break;
      }
    }
  }

  let bestTop: DoublePattern | null = null;
  for (let i = highs.length - 1; i >= 1; i--) {
    const second = highs[i];
    if (second.index < minSecondIndex) break;
    const first = highs[i - 1];
    if (second.index - first.index < 3) continue;
    if (Math.abs(second.price - first.price) <= tolerance) {
      const level = Math.max(first.price, second.price);
      // Invalidate if any subsequent candle closed above the double top ceiling
      const broken = candles
        .slice(second.index + 1)
        .some((c) => c.close > level + atr * 0.05);
      if (broken) continue;
      const between = lows.filter(
        (l) => l.index > first.index && l.index < second.index,
      );
      if (between.length > 0) {
        const neckline = Math.min(...between.map((b) => b.price));
        bestTop = {
          type: 'DOUBLE_TOP',
          firstIndex: first.index,
          secondIndex: second.index,
          level,
          neckline,
        };
        break;
      }
    }
  }

  if (bestBottom && bestTop) {
    return bestBottom.secondIndex >= bestTop.secondIndex ? bestBottom : bestTop;
  }
  return bestBottom ?? bestTop;
}

function detectTrendline(
  candles: Candle[],
  swings: SwingPoint[],
  doublePattern: DoublePattern | null,
): TrendlineEvent | null {
  if (doublePattern?.type === 'DOUBLE_BOTTOM') {
    const priorHighs = swings.filter(
      (s) => s.kind === 'HIGH' && s.index < doublePattern.secondIndex,
    );
    if (priorHighs.length >= 2) {
      const p2 = priorHighs[priorHighs.length - 1];
      const p1 = priorHighs[priorHighs.length - 2];
      if (p2.price < p1.price) {
        const slope = (p2.price - p1.price) / (p2.index - p1.index);
        let breakIndex: number | null = null;
        for (let i = doublePattern.secondIndex + 1; i < candles.length; i++) {
          const linePrice = p1.price + slope * (i - p1.index);
          if (candles[i].close > linePrice) {
            breakIndex = i;
            break;
          }
        }
        return {
          startIndex: p1.index,
          startPrice: p1.price,
          endIndex: p2.index,
          endPrice: p2.price,
          breakIndex,
          direction: 'DOWN',
        };
      }
    }
  }

  if (doublePattern?.type === 'DOUBLE_TOP') {
    const priorLows = swings.filter(
      (s) => s.kind === 'LOW' && s.index < doublePattern.secondIndex,
    );
    if (priorLows.length >= 2) {
      const p2 = priorLows[priorLows.length - 1];
      const p1 = priorLows[priorLows.length - 2];
      if (p2.price > p1.price) {
        const slope = (p2.price - p1.price) / (p2.index - p1.index);
        let breakIndex: number | null = null;
        for (let i = doublePattern.secondIndex + 1; i < candles.length; i++) {
          const linePrice = p1.price + slope * (i - p1.index);
          if (candles[i].close < linePrice) {
            breakIndex = i;
            break;
          }
        }
        return {
          startIndex: p1.index,
          startPrice: p1.price,
          endIndex: p2.index,
          endPrice: p2.price,
          breakIndex,
          direction: 'UP',
        };
      }
    }
  }

  // Fallback: latest pair of descending highs or ascending lows
  const highs = swings.filter((s) => s.kind === 'HIGH').slice(-2);
  if (highs.length === 2 && highs[1].price < highs[0].price) {
    const slope = (highs[1].price - highs[0].price) / (highs[1].index - highs[0].index);
    let breakIndex: number | null = null;
    for (let i = highs[1].index + 1; i < candles.length; i++) {
      const linePrice = highs[0].price + slope * (i - highs[0].index);
      if (candles[i].close > linePrice) {
        breakIndex = i;
        break;
      }
    }
    return {
      startIndex: highs[0].index,
      startPrice: highs[0].price,
      endIndex: highs[1].index,
      endPrice: highs[1].price,
      breakIndex,
      direction: 'DOWN',
    };
  }

  const lows = swings.filter((s) => s.kind === 'LOW').slice(-2);
  if (lows.length === 2 && lows[1].price > lows[0].price) {
    const slope = (lows[1].price - lows[0].price) / (lows[1].index - lows[0].index);
    let breakIndex: number | null = null;
    for (let i = lows[1].index + 1; i < candles.length; i++) {
      const linePrice = lows[0].price + slope * (i - lows[0].index);
      if (candles[i].close < linePrice) {
        breakIndex = i;
        break;
      }
    }
    return {
      startIndex: lows[0].index,
      startPrice: lows[0].price,
      endIndex: lows[1].index,
      endPrice: lows[1].price,
      breakIndex,
      direction: 'UP',
    };
  }

  return null;
}

function hasCandleDisplacement(candle: Candle, atr: number): boolean {
  const range = Math.max(candle.high - candle.low, 0.0001);
  const body = Math.abs(candle.close - candle.open);
  return body >= atr * 0.7 && body / range >= 0.48;
}

export function detectRejectionConfirmation(
  candles: Candle[],
  direction: 'BUY' | 'SELL',
): boolean {
  if (candles.length < 2) return false;
  const isBull = direction === 'BUY';

  // Inspect the last 2 closed candles (array passed should be closed candles or full series where we check last 2)
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];

  // 1) Pin-bar / rejection wick >= 40% of total range closing in direction
  const checkPin = (c: Candle): boolean => {
    const range = Math.max(c.high - c.low, 0);
    if (range <= 0) return false;
    const bodyTop = Math.max(c.open, c.close);
    const bodyBottom = Math.min(c.open, c.close);
    if (isBull) {
      const lowerWick = bodyBottom - c.low;
      const wickRatio = lowerWick / range;
      const closedUpperHalf = c.close >= c.low + range * 0.5;
      return wickRatio >= 0.4 && closedUpperHalf;
    }
    const upperWick = c.high - bodyTop;
    const wickRatio = upperWick / range;
    const closedLowerHalf = c.close <= c.high - range * 0.5;
    return wickRatio >= 0.4 && closedLowerHalf;
  };

  if (checkPin(last)) return true;

  // 2) Directional engulfing on last 2 bars
  const lastBody = Math.abs(last.close - last.open);
  const prevBody = Math.abs(prev.close - prev.open);
  if (lastBody > 0 && lastBody >= prevBody * 0.9) {
    if (
      isBull &&
      prev.close < prev.open &&
      last.close > last.open &&
      last.close >= prev.open &&
      last.open <= prev.close
    ) {
      return true;
    }
    if (
      !isBull &&
      prev.close > prev.open &&
      last.close < last.open &&
      last.close <= prev.open &&
      last.open >= prev.close
    ) {
      return true;
    }
  }

  return false;
}

function detectFvgs(candles: Candle[], atr: number): FairValueGap[] {
  const fvgs: FairValueGap[] = [];
  const minGap = atr * 0.2;

  for (let i = 1; i < candles.length - 1; i++) {
    const prev = candles[i - 1];
    const mid = candles[i];
    const next = candles[i + 1];
    const hasDisplacement = hasCandleDisplacement(mid, atr);

    // Bullish FVG
    if (next.low > prev.high && next.low - prev.high >= minGap) {
      const bottom = prev.high;
      const top = next.low;
      let retestIndex: number | null = null;
      let mitigated = false;

      for (let j = i + 2; j < candles.length; j++) {
        const c = candles[j];
        // Unconditional mitigation catches gap-through closes as well as touches
        if (c.close < bottom) {
          mitigated = true;
          break;
        }
        if (c.low <= top && c.high >= bottom) {
          retestIndex = j;
        }
      }

      fvgs.push({
        type: 'BULLISH',
        startIndex: i,
        top,
        bottom,
        retestIndex,
        mitigated,
        hasDisplacement,
      });
    }

    // Bearish FVG
    if (prev.low > next.high && prev.low - next.high >= minGap) {
      const top = prev.low;
      const bottom = next.high;
      let retestIndex: number | null = null;
      let mitigated = false;

      for (let j = i + 2; j < candles.length; j++) {
        const c = candles[j];
        if (c.close > top) {
          mitigated = true;
          break;
        }
        if (c.high >= bottom && c.low <= top) {
          retestIndex = j;
        }
      }

      fvgs.push({
        type: 'BEARISH',
        startIndex: i,
        top,
        bottom,
        retestIndex,
        mitigated,
        hasDisplacement,
      });
    }
  }

  return fvgs;
}

function computePremiumDiscount(
  structCandles: Candle[],
): PremiumDiscountZone | null {
  if (structCandles.length < 15) return null;
  const slice = structCandles.slice(-60);
  const high = Math.max(...slice.map((c) => c.high));
  const low = Math.min(...slice.map((c) => c.low));
  const span = high - low;
  if (!Number.isFinite(span) || span <= 0) return null;
  const lastClose = slice[slice.length - 1].close;
  const equilibrium = Number(((high + low) / 2).toFixed(2));
  const pct = Math.max(
    0,
    Math.min(100, Math.round(((lastClose - low) / span) * 100)),
  );
  const zone: PremiumDiscountZone['zone'] =
    pct >= 55 ? 'PREMIUM' : pct <= 45 ? 'DISCOUNT' : 'EQUILIBRIUM';
  return {
    high: Number(high.toFixed(2)),
    low: Number(low.toFixed(2)),
    equilibrium,
    zone,
    pct,
  };
}

function computePreviousDayLevels(candles: Candle[]): {
  pdh: number | null;
  pdl: number | null;
} {
  if (candles.length < 24) return { pdh: null, pdl: null };
  const last = candles[candles.length - 1];
  const lastDay = Math.floor(last.time / 86_400);

  // Group prior trading days and pick the most recent day with meaningful coverage
  // (skips thin 1-hour Sunday open bars on Monday so Friday's session is used for Gold).
  const byDay = new Map<number, Candle[]>();
  for (const c of candles) {
    const day = Math.floor(c.time / 86_400);
    if (day >= lastDay) continue;
    const arr = byDay.get(day);
    if (arr) arr.push(c);
    else byDay.set(day, [c]);
  }
  const priorDays = Array.from(byDay.entries()).sort((a, b) => b[0] - a[0]);
  const medianStep =
    candles.length >= 3
      ? Math.max(60, candles[candles.length - 1].time - candles[candles.length - 2].time)
      : 900;
  const minBarsForFullDay = medianStep >= 14_400 ? 2 : medianStep >= 3_600 ? 6 : 24;

  const picked =
    priorDays.find(([, bars]) => bars.length >= minBarsForFullDay)?.[1] ??
    priorDays.find(([, bars]) => bars.length >= 4)?.[1] ??
    (candles.length >= 60 ? candles.slice(-60, -12) : []);

  if (picked.length === 0) return { pdh: null, pdl: null };
  return {
    pdh: Number(Math.max(...picked.map((c) => c.high)).toFixed(2)),
    pdl: Number(Math.min(...picked.map((c) => c.low)).toFixed(2)),
  };
}

function detectLatestOrderBlock(
  structCandles: Candle[],
  breaks: StructureBreak[],
  atr: number,
): OrderBlock | null {
  if (breaks.length === 0 || structCandles.length < 10) return null;
  const lastBreak = breaks[breaks.length - 1];
  if (lastBreak.breakIndex < structCandles.length - 35) return null;
  const isBull = lastBreak.direction === 'BULLISH';
  const breakBar = structCandles[lastBreak.breakIndex];
  const hasDisplacement = breakBar ? hasCandleDisplacement(breakBar, atr) : false;

  for (
    let i = lastBreak.breakIndex - 1;
    i >= Math.max(0, lastBreak.breakIndex - 8);
    i--
  ) {
    const c = structCandles[i];
    if (!c) continue;
    const isOpposing = isBull ? c.close < c.open : c.close > c.open;
    if (!isOpposing) continue;

    let mitigated = false;
    for (let j = lastBreak.breakIndex + 1; j < structCandles.length; j++) {
      const post = structCandles[j];
      if (isBull ? post.close < c.low : post.close > c.high) {
        mitigated = true;
        break;
      }
    }

    return {
      type: isBull ? 'BULLISH' : 'BEARISH',
      index: i,
      top: c.high,
      bottom: c.low,
      mitigated,
      hasDisplacement,
    };
  }

  return null;
}

export function detectLiquiditySweep(
  structCandles: Candle[],
  swings: SwingPoint[],
  pdh: number | null,
  pdl: number | null,
  atr: number,
): LiquiditySweepEvent | null {
  if (structCandles.length < 8) return null;
  const safeAtr = Math.max(atr, 0.0001);
  const wickTol = safeAtr * 0.05;
  const eqTol = safeAtr * 0.25;
  const scanStart = Math.max(5, structCandles.length - 10);
  const lastDay = Math.floor(structCandles[structCandles.length - 1].time / 86_400);

  for (let i = structCandles.length - 1; i >= scanStart; i--) {
    const bar = structCandles[i];
    const isCurrentDay = Math.floor(bar.time / 86_400) === lastDay;
    const priorLows = swings.filter(
      (s) => s.kind === 'LOW' && s.index < i - 1 && s.index >= i - 45,
    );
    const priorHighs = swings.filter(
      (s) => s.kind === 'HIGH' && s.index < i - 1 && s.index >= i - 45,
    );

    const sslLevels: Array<{ price: number; source: LiquiditySweepEvent['source'] }> = [];
    // Only test PDH/PDL on bars belonging to the current trading day (prevents look-ahead)
    if (isCurrentDay && pdl !== null && Number.isFinite(pdl)) {
      sslLevels.push({ price: pdl, source: 'PDL_PDH' });
    }
    for (let a = 0; a < priorLows.length; a++) {
      let eqExtreme: number | null = null;
      for (let b = a + 1; b < priorLows.length; b++) {
        if (Math.abs(priorLows[a].price - priorLows[b].price) <= eqTol) {
          eqExtreme = Math.min(priorLows[a].price, priorLows[b].price);
          break;
        }
      }
      if (eqExtreme !== null) {
        sslLevels.push({ price: eqExtreme, source: 'EQ_POOL' });
      }
    }
    const recentLow = priorLows[priorLows.length - 1];
    if (recentLow) {
      sslLevels.push({ price: recentLow.price, source: 'SWING' });
    }

    const bslLevels: Array<{ price: number; source: LiquiditySweepEvent['source'] }> = [];
    if (isCurrentDay && pdh !== null && Number.isFinite(pdh)) {
      bslLevels.push({ price: pdh, source: 'PDL_PDH' });
    }
    for (let a = 0; a < priorHighs.length; a++) {
      let eqExtreme: number | null = null;
      for (let b = a + 1; b < priorHighs.length; b++) {
        if (Math.abs(priorHighs[a].price - priorHighs[b].price) <= eqTol) {
          eqExtreme = Math.max(priorHighs[a].price, priorHighs[b].price);
          break;
        }
      }
      if (eqExtreme !== null) {
        bslLevels.push({ price: eqExtreme, source: 'EQ_POOL' });
      }
    }
    const recentHigh = priorHighs[priorHighs.length - 1];
    if (recentHigh) {
      bslLevels.push({ price: recentHigh.price, source: 'SWING' });
    }

    const sslHit = sslLevels.find(
      (lvl) => bar.low < lvl.price - wickTol && bar.close > lvl.price,
    );
    const bslHit = bslLevels.find(
      (lvl) => bar.high > lvl.price + wickTol && bar.close < lvl.price,
    );

    if (sslHit && !bslHit) {
      return {
        type: 'BULLISH_SSL_SWEEP',
        index: i,
        time: bar.time,
        sweptLevel: Number(sslHit.price.toFixed(2)),
        source: sslHit.source,
      };
    }
    if (bslHit && !sslHit) {
      return {
        type: 'BEARISH_BSL_SWEEP',
        index: i,
        time: bar.time,
        sweptLevel: Number(bslHit.price.toFixed(2)),
        source: bslHit.source,
      };
    }
    if (sslHit && bslHit) {
      const mid = (bar.high + bar.low) / 2;
      const pickBull = bar.close >= mid;
      return {
        type: pickBull ? 'BULLISH_SSL_SWEEP' : 'BEARISH_BSL_SWEEP',
        index: i,
        time: bar.time,
        sweptLevel: Number((pickBull ? sslHit.price : bslHit.price).toFixed(2)),
        source: pickBull ? sslHit.source : bslHit.source,
      };
    }
  }

  return null;
}

export function computeRelativeVolume(
  structCandles: Candle[],
  period = 20,
): number | null {
  if (structCandles.length < 6) return null;
  const last = structCandles[structCandles.length - 1];
  if (!last || !Number.isFinite(last.volume) || last.volume <= 0) return null;

  const prior = structCandles
    .slice(Math.max(0, structCandles.length - 1 - period), structCandles.length - 1)
    .map((c) => c.volume)
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);

  if (prior.length < 5) return null;
  const mid = Math.floor(prior.length / 2);
  const median =
    prior.length % 2 === 0 ? (prior[mid - 1] + prior[mid]) / 2 : prior[mid];
  if (median <= 0) return null;
  return Number((last.volume / median).toFixed(2));
}

export function computeSessionVwap(candles: Candle[]): {
  current: number | null;
  series: EmaPoint[];
} {
  if (candles.length === 0) return { current: null, series: [] };
  const series: EmaPoint[] = [];
  let curDay = -1;
  let cumPv = 0;
  let cumVol = 0;

  for (const c of candles) {
    const day = Math.floor(c.time / 86_400);
    if (day !== curDay) {
      curDay = day;
      cumPv = 0;
      cumVol = 0;
    }
    const tp = (c.high + c.low + c.close) / 3;
    const w = Number.isFinite(c.volume) && c.volume > 0 ? c.volume : 1;
    cumPv += tp * w;
    cumVol += w;
    const val = cumVol > 0 ? cumPv / cumVol : c.close;
    const decimals = c.close >= 10 ? 2 : 4;
    series.push({
      time: c.time,
      value: Number(val.toFixed(decimals)),
    });
  }

  return {
    current: series[series.length - 1]?.value ?? null,
    series,
  };
}

export function detectSmcStructure(
  candles: Candle[],
  options?: { excludeFormingBar?: boolean },
): SmcStructure {
  if (candles.length < 7) {
    return {
      atr: computeAtr(candles),
      bias: 'RANGING',
      swings: [],
      breaks: [],
      doublePattern: null,
      trendline: null,
      fvgs: [],
      activeFvg: null,
      orderBlock: null,
      premiumDiscount: null,
      pdh: null,
      pdl: null,
      rejectionConfirmed: false,
      liquiditySweep: null,
      rvol: null,
      vwap: null,
    };
  }

  const useClosed = options?.excludeFormingBar !== false && candles.length >= 9;
  const structCandles = useClosed ? candles.slice(0, -1) : candles;

  const atr = computeAtr(structCandles, 14);
  const swings = detectSwings(structCandles, 2, 2);
  const { breaks, bias } = detectStructureBreaks(structCandles, swings);
  const doublePattern = detectDoublePattern(
    structCandles,
    swings,
    atr,
    structCandles.length,
  );
  const trendline = detectTrendline(structCandles, swings, doublePattern);
  const fvgs = detectFvgs(structCandles, atr);
  const orderBlock = detectLatestOrderBlock(structCandles, breaks, atr);
  const premiumDiscount = computePremiumDiscount(structCandles);
  const { pdh, pdl } = computePreviousDayLevels(structCandles);
  const liquiditySweep = detectLiquiditySweep(structCandles, swings, pdh, pdl, atr);
  const rvol = computeRelativeVolume(structCandles, 20);
  const vwap = computeSessionVwap(structCandles).current;
  const rejectionDir: 'BUY' | 'SELL' =
    liquiditySweep?.type === 'BULLISH_SSL_SWEEP'
      ? 'BUY'
      : liquiditySweep?.type === 'BEARISH_BSL_SWEEP'
        ? 'SELL'
        : bias === 'BEARISH'
          ? 'SELL'
          : 'BUY';
  const rejectionConfirmed = detectRejectionConfirmation(
    structCandles,
    rejectionDir,
  );

  // Check if the live forming bar is retesting an unmitigated closed FVG
  // (never mark mitigated mid-candle; only closed candles mitigate FVGs)
  if (useClosed && candles.length > structCandles.length) {
    const liveBar = candles[candles.length - 1];
    const liveIdx = candles.length - 1;
    for (const fvg of fvgs) {
      if (fvg.mitigated) continue;
      if (liveBar.low <= fvg.top && liveBar.high >= fvg.bottom) {
        fvg.retestIndex = fvg.retestIndex ?? liveIdx;
      }
    }
  }

  const unmitigated = fvgs.filter((f) => !f.mitigated);
  const activeFvg =
    unmitigated
      .slice()
      .reverse()
      .find((f) =>
        bias === 'BULLISH'
          ? f.type === 'BULLISH' && Boolean(f.hasDisplacement)
          : bias === 'BEARISH'
            ? f.type === 'BEARISH' && Boolean(f.hasDisplacement)
            : Boolean(f.hasDisplacement),
      ) ??
    unmitigated
      .slice()
      .reverse()
      .find((f) =>
        bias === 'BULLISH'
          ? f.type === 'BULLISH'
          : bias === 'BEARISH'
            ? f.type === 'BEARISH'
            : true,
      ) ??
    unmitigated[unmitigated.length - 1] ??
    null;

  return {
    atr,
    bias,
    swings,
    breaks,
    doublePattern,
    trendline,
    fvgs,
    activeFvg,
    orderBlock,
    premiumDiscount,
    pdh,
    pdl,
    rejectionConfirmed,
    liquiditySweep,
    rvol,
    vwap,
  };
}
