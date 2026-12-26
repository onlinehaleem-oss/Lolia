import type { Candle } from '@/lib/market/types';
import type {
  DoublePattern,
  FairValueGap,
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

    for (let j = i - left; j <= i + right; j++) {
      if (j === i) continue;
      if (candles[j].high >= cur.high) isHigh = false;
      if (candles[j].low <= cur.low) isLow = false;
    }

    if (isHigh) {
      swings.push({ index: i, time: cur.time, price: cur.high, kind: 'HIGH' });
    }
    if (isLow) {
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
  swings: SwingPoint[],
  atr: number,
): DoublePattern | null {
  const tolerance = atr * 0.85;
  const lows = swings.filter((s) => s.kind === 'LOW');
  const highs = swings.filter((s) => s.kind === 'HIGH');

  let bestBottom: DoublePattern | null = null;
  for (let i = lows.length - 1; i >= 1; i--) {
    const second = lows[i];
    const first = lows[i - 1];
    if (second.index - first.index < 3) continue;
    if (Math.abs(second.price - first.price) <= tolerance) {
      const between = highs.filter(
        (h) => h.index > first.index && h.index < second.index,
      );
      if (between.length > 0) {
        const neckline = Math.max(...between.map((b) => b.price));
        bestBottom = {
          type: 'DOUBLE_BOTTOM',
          firstIndex: first.index,
          secondIndex: second.index,
          level: Math.min(first.price, second.price),
          neckline,
        };
        break;
      }
    }
  }

  let bestTop: DoublePattern | null = null;
  for (let i = highs.length - 1; i >= 1; i--) {
    const second = highs[i];
    const first = highs[i - 1];
    if (second.index - first.index < 3) continue;
    if (Math.abs(second.price - first.price) <= tolerance) {
      const between = lows.filter(
        (l) => l.index > first.index && l.index < second.index,
      );
      if (between.length > 0) {
        const neckline = Math.min(...between.map((b) => b.price));
        bestTop = {
          type: 'DOUBLE_TOP',
          firstIndex: first.index,
          secondIndex: second.index,
          level: Math.max(first.price, second.price),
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

function detectFvgs(candles: Candle[], atr: number): FairValueGap[] {
  const fvgs: FairValueGap[] = [];
  const minGap = atr * 0.15;

  for (let i = 1; i < candles.length - 1; i++) {
    const prev = candles[i - 1];
    const next = candles[i + 1];

    // Bullish FVG
    if (next.low > prev.high && next.low - prev.high >= minGap) {
      const bottom = prev.high;
      const top = next.low;
      let retestIndex: number | null = null;
      let mitigated = false;

      for (let j = i + 2; j < candles.length; j++) {
        const c = candles[j];
        if (c.low <= top && c.high >= bottom) {
          retestIndex = retestIndex ?? j;
          if (c.close < bottom) {
            mitigated = true;
            break;
          }
        }
      }

      fvgs.push({
        type: 'BULLISH',
        startIndex: i,
        top,
        bottom,
        retestIndex,
        mitigated,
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
        if (c.high >= bottom && c.low <= top) {
          retestIndex = retestIndex ?? j;
          if (c.close > top) {
            mitigated = true;
            break;
          }
        }
      }

      fvgs.push({
        type: 'BEARISH',
        startIndex: i,
        top,
        bottom,
        retestIndex,
        mitigated,
      });
    }
  }

  return fvgs;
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
    };
  }

  const useClosed = options?.excludeFormingBar !== false && candles.length >= 9;
  const structCandles = useClosed ? candles.slice(0, -1) : candles;

  const atr = computeAtr(structCandles, 14);
  const swings = detectSwings(structCandles, 2, 2);
  const { breaks, bias } = detectStructureBreaks(structCandles, swings);
  const doublePattern = detectDoublePattern(swings, atr);
  const trendline = detectTrendline(structCandles, swings, doublePattern);
  const fvgs = detectFvgs(structCandles, atr);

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
          ? f.type === 'BULLISH'
          : bias === 'BEARISH'
            ? f.type === 'BEARISH'
            : true,
      ) ?? unmitigated[unmitigated.length - 1] ?? null;

  return {
    atr,
    bias,
    swings,
    breaks,
    doublePattern,
    trendline,
    fvgs,
    activeFvg,
  };
}
