import { describe, expect, it } from 'vitest';
import type { Candle } from '@/lib/market/types';
import {
  computeCandleChangePercent,
  detectCrossedLevels,
  isValidLiveTick,
  sanitizeCandles,
} from '../chartState';

describe('chartState helpers', () => {
  it('sanitizeCandles sorts, deduplicates keeping latest, drops invalid bars, and normalizes OHLCV', () => {
    const input: Candle[] = [
      { time: 300, open: 100, high: 99, low: 102, close: 101, volume: -5 },
      { time: 100, open: 50, high: 55, low: 49, close: 52, volume: 10 },
      { time: 200, open: 52, high: 58, low: 51, close: 54, volume: 20 },
      { time: 200, open: 52, high: 60, low: 50, close: 59, volume: 25 },
      { time: 0, open: 1, high: 2, low: 1, close: 2, volume: 1 },
      { time: 400, open: Number.NaN, high: 2, low: 1, close: 2, volume: 1 },
      { time: 500, open: 10, high: Number.POSITIVE_INFINITY, low: 9, close: 10, volume: 1 },
    ];

    const result = sanitizeCandles(input);
    expect(result).toHaveLength(3);
    expect(result.map((c) => c.time)).toEqual([100, 200, 300]);
    expect(result[1].close).toBe(59);
    expect(result[1].volume).toBe(25);
    expect(result[2].high).toBe(102);
    expect(result[2].low).toBe(99);
    expect(result[2].volume).toBe(0);
  });

  it('isValidLiveTick guards symbol mismatch, older timestamps, and invalid prices', () => {
    const baseTick: Candle = {
      time: 1000,
      open: 3000,
      high: 3010,
      low: 2995,
      close: 3005,
      volume: 12,
    };

    expect(
      isValidLiveTick({
        tickSymbol: 'XAUUSD',
        activeSymbol: 'BTCUSDT',
        tick: baseTick,
        lastRenderedTime: 1000,
      }),
    ).toBe(false);

    expect(
      isValidLiveTick({
        tickSymbol: 'BTCUSDT',
        activeSymbol: 'BTCUSDT',
        tick: { ...baseTick, time: 999 },
        lastRenderedTime: 1000,
      }),
    ).toBe(false);

    expect(
      isValidLiveTick({
        tickSymbol: 'BTCUSDT',
        activeSymbol: 'BTCUSDT',
        tick: { ...baseTick, time: 1000 },
        lastRenderedTime: 1000,
      }),
    ).toBe(true);

    expect(
      isValidLiveTick({
        tickSymbol: 'BTCUSDT',
        activeSymbol: 'BTCUSDT',
        tick: { ...baseTick, time: 1005 },
        lastRenderedTime: 1000,
      }),
    ).toBe(true);

    expect(
      isValidLiveTick({
        tickSymbol: 'BTCUSDT',
        activeSymbol: 'BTCUSDT',
        tick: { ...baseTick, close: 0 },
        lastRenderedTime: 1000,
      }),
    ).toBe(false);

    expect(
      isValidLiveTick({
        tickSymbol: 'BTCUSDT',
        activeSymbol: 'BTCUSDT',
        tick: { ...baseTick, close: Number.NaN },
        lastRenderedTime: null,
      }),
    ).toBe(false);
  });

  it('computeCandleChangePercent calculates positive/negative change and handles empty/zero open', () => {
    expect(computeCandleChangePercent([])).toBe(0);
    expect(
      computeCandleChangePercent([
        { time: 1, open: 0, high: 10, low: 0, close: 5, volume: 1 },
      ]),
    ).toBe(0);

    const bars: Candle[] = [
      { time: 1, open: 100, high: 105, low: 99, close: 102, volume: 1 },
      { time: 2, open: 102, high: 112, low: 101, close: 110, volume: 1 },
    ];
    expect(computeCandleChangePercent(bars)).toBe(10);
    expect(computeCandleChangePercent(bars, 95)).toBe(-5);
  });

  it('detectCrossedLevels fires ABOVE and BELOW alerts accurately without false triggers', () => {
    expect(
      detectCrossedLevels({ prevPrice: 3610, nextPrice: 3620, levels: [3615, 3630] }),
    ).toEqual([{ price: 3615, direction: 'ABOVE' }]);

    expect(
      detectCrossedLevels({ prevPrice: 3620, nextPrice: 3610, levels: [3615, 3600] }),
    ).toEqual([{ price: 3615, direction: 'BELOW' }]);

    expect(
      detectCrossedLevels({ prevPrice: 3610, nextPrice: 3612, levels: [3615] }),
    ).toEqual([]);

    expect(
      detectCrossedLevels({ prevPrice: null, nextPrice: 3620, levels: [3615] }),
    ).toEqual([]);
  });
});
