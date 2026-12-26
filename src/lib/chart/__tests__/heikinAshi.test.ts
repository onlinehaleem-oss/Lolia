import { describe, expect, it } from 'vitest';
import type { Candle } from '@/lib/market/types';
import {
  easeOutCubic,
  formatCandleCountdown,
  toHeikinAshi,
  toNextHeikinAshi,
} from '../heikinAshi';

const SAMPLE: Candle[] = [
  { time: 1000, open: 100, high: 110, low: 95, close: 108, volume: 10 },
  { time: 1300, open: 108, high: 115, low: 104, close: 112, volume: 14 },
  { time: 1600, open: 112, high: 114, low: 101, close: 103, volume: 9 },
];

describe('Chart smoothness utilities', () => {
  it('computes valid Heikin-Ashi OHLC invariants matching incremental updates', () => {
    const batch = toHeikinAshi(SAMPLE);
    expect(batch).toHaveLength(3);

    for (const bar of batch) {
      expect(bar.high).toBeGreaterThanOrEqual(Math.max(bar.open, bar.close));
      expect(bar.low).toBeLessThanOrEqual(Math.min(bar.open, bar.close));
    }

    const inc1 = toNextHeikinAshi(null, SAMPLE[0]);
    const inc2 = toNextHeikinAshi(inc1, SAMPLE[1]);
    const inc3 = toNextHeikinAshi(inc2, SAMPLE[2]);
    expect(inc3).toEqual(batch[2]);
  });

  it('formats candle close countdowns cleanly for M5 and H4', () => {
    const m5 = formatCandleCountdown('5m', 65_000);
    expect(m5).toBe('03:55');
    const h4 = formatCandleCountdown('4h', 60_000);
    expect(h4).toMatch(/^3:59:00$/);
  });

  it('clamps easeOutCubic cleanly between 0 and 1', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
    expect(easeOutCubic(-2)).toBe(0);
    expect(easeOutCubic(2)).toBe(1);
  });
});
