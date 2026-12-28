import type { Candle, SymbolId } from '@/lib/market/types';

export function sanitizeCandles(raw: readonly Candle[]): Candle[] {
  if (raw.length === 0) return [];

  const byTime = new Map<number, Candle>();
  for (const bar of raw) {
    if (
      !Number.isFinite(bar.time) ||
      !Number.isFinite(bar.open) ||
      !Number.isFinite(bar.high) ||
      !Number.isFinite(bar.low) ||
      !Number.isFinite(bar.close) ||
      !Number.isFinite(bar.volume) ||
      bar.time <= 0 ||
      bar.open <= 0 ||
      bar.high <= 0 ||
      bar.low <= 0 ||
      bar.close <= 0
    ) {
      continue;
    }

    const high = Math.max(bar.open, bar.high, bar.low, bar.close);
    const low = Math.min(bar.open, bar.high, bar.low, bar.close);
    const volume = Math.max(0, bar.volume);

    byTime.set(bar.time, {
      time: bar.time,
      open: bar.open,
      high,
      low,
      close: bar.close,
      volume,
    });
  }

  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

export function isValidLiveTick(params: {
  tickSymbol: SymbolId;
  activeSymbol: SymbolId;
  tick: Candle;
  lastRenderedTime: number | null;
}): boolean {
  const { tickSymbol, activeSymbol, tick, lastRenderedTime } = params;
  if (tickSymbol !== activeSymbol) return false;
  if (
    !Number.isFinite(tick.time) ||
    !Number.isFinite(tick.open) ||
    !Number.isFinite(tick.high) ||
    !Number.isFinite(tick.low) ||
    !Number.isFinite(tick.close) ||
    !Number.isFinite(tick.volume) ||
    tick.time <= 0 ||
    tick.open <= 0 ||
    tick.high <= 0 ||
    tick.low <= 0 ||
    tick.close <= 0 ||
    tick.volume < 0
  ) {
    return false;
  }
  if (lastRenderedTime !== null && tick.time < lastRenderedTime) {
    return false;
  }
  return true;
}

export function computeCandleChangePercent(
  candles: readonly Candle[],
  currentClose?: number,
): number {
  if (candles.length === 0) return 0;
  const open = candles[0].open;
  const close = currentClose ?? candles[candles.length - 1].close;
  if (!Number.isFinite(open) || !Number.isFinite(close) || open <= 0) {
    return 0;
  }
  return Number((((close - open) / open) * 100).toFixed(2));
}

export function detectCrossedLevels(params: {
  prevPrice: number | null;
  nextPrice: number;
  levels: readonly number[];
}): Array<{ price: number; direction: 'ABOVE' | 'BELOW' }> {
  const { prevPrice, nextPrice, levels } = params;
  if (
    prevPrice === null ||
    !Number.isFinite(prevPrice) ||
    !Number.isFinite(nextPrice) ||
    levels.length === 0 ||
    prevPrice === nextPrice
  ) {
    return [];
  }

  const seen = new Set<number>();
  const crossed: Array<{ price: number; direction: 'ABOVE' | 'BELOW' }> = [];
  for (const level of levels) {
    if (!Number.isFinite(level) || level <= 0 || seen.has(level)) continue;
    seen.add(level);
    // Strict side crossing prevents false triggers when price kisses a level and bounces back
    if (prevPrice < level && nextPrice > level) {
      crossed.push({ price: level, direction: 'ABOVE' });
    } else if (prevPrice > level && nextPrice < level) {
      crossed.push({ price: level, direction: 'BELOW' });
    }
  }
  return crossed;
}
