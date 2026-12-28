import { describe, expect, it } from 'vitest';
import {
  computeExpectancyStats,
  estimateRoundTripCostPerUnit,
  hashFrozenConfig,
  wilsonConfidenceInterval,
} from '../statsAndCosts';

describe('statsAndCosts quant helpers', () => {
  it('computes accurate Wilson 95% confidence intervals matching published small-sample bounds', () => {
    // 3/3 -> report cites ~44% to 100%
    const ci3 = wilsonConfidenceInterval(3, 3);
    expect(ci3.lowerPct).toBeGreaterThanOrEqual(42);
    expect(ci3.lowerPct).toBeLessThanOrEqual(45);
    expect(ci3.upperPct).toBe(100);

    // 20/31 -> report cites ~47% to 79%
    const ci31 = wilsonConfidenceInterval(20, 31);
    expect(ci31.lowerPct).toBeGreaterThanOrEqual(46);
    expect(ci31.lowerPct).toBeLessThanOrEqual(48);
    expect(ci31.upperPct).toBeGreaterThanOrEqual(78);
    expect(ci31.upperPct).toBeLessThanOrEqual(80);

    // Empty sample
    expect(wilsonConfidenceInterval(0, 0)).toEqual({ lowerPct: 0, upperPct: 0 });
  });

  it('computes expectancy stats, t-stat, p-value, and implied annual Sharpe', () => {
    const empty = computeExpectancyStats([]);
    expect(empty.count).toBe(0);
    expect(empty.pValue).toBe(1);

    const flat = computeExpectancyStats([1, -1, 1, -1, 1, -1]);
    expect(flat.meanR).toBe(0);
    expect(flat.tStat).toBe(0);
    expect(flat.pValue).toBe(1);
    expect(flat.impliedAnnualSharpe).toBe(0);

    const strong = computeExpectancyStats([1.5, 1.5, 1.5, 1.5, -1, 1.5, 1.5, -1, 1.5, 1.5]);
    expect(strong.meanR).toBe(1);
    expect(strong.tStat).toBeGreaterThan(2.5);
    expect(strong.pValue).toBeLessThan(0.02);
    expect(strong.impliedAnnualSharpe).toBeGreaterThan(5);
  });

  it('models broker costs realistically across Raw ECN, Fixed Spread, CFD Swap, and Zero', () => {
    const goldRaw = estimateRoundTripCostPerUnit({
      symbol: 'XAUUSD',
      entryPrice: 3600,
      stopDistance: 9,
      costProfile: 'RAW_ECN',
      slippageBps: 0,
      holdHours: 2,
    });
    expect(goldRaw.spreadCommissionPerUnit).toBe(0.16);
    expect(goldRaw.swapPerUnit).toBe(0);
    expect(goldRaw.costPctOf1R).toBeCloseTo(1.78, 1);

    const goldFixed = estimateRoundTripCostPerUnit({
      symbol: 'XAUUSD',
      entryPrice: 3600,
      stopDistance: 3,
      costProfile: 'FIXED_SPREAD',
      slippageBps: 0,
      holdHours: 2,
    });
    expect(goldFixed.spreadCommissionPerUnit).toBe(0.3);
    expect(goldFixed.costPctOf1R).toBe(10);

    const btcCfd = estimateRoundTripCostPerUnit({
      symbol: 'BTCUSDT',
      entryPrice: 100_000,
      stopDistance: 500,
      costProfile: 'CFD_SWAP',
      slippageBps: 0,
      holdHours: 24,
    });
    expect(btcCfd.spreadCommissionPerUnit).toBe(35);
    expect(btcCfd.swapPerUnit).toBeCloseTo(41.1, 1); // 0.0411%/day on $100k
    expect(btcCfd.costPctOf1R).toBeCloseTo(15.22, 1);

    const zero = estimateRoundTripCostPerUnit({
      symbol: 'XAUUSD',
      entryPrice: 3600,
      stopDistance: 5,
      costProfile: 'ZERO',
      slippageBps: 0,
      holdHours: 48,
    });
    expect(zero.totalCostPerUnit).toBe(0);
    expect(zero.costPctOf1R).toBe(0);
  });

  it('produces deterministic key-order-independent config hashes', () => {
    const h1 = hashFrozenConfig({ a: 1, b: { y: 2, x: 3 } });
    const h2 = hashFrozenConfig({ b: { x: 3, y: 2 }, a: 1 });
    const h3 = hashFrozenConfig({ a: 2, b: { x: 3, y: 2 } });
    expect(h1).toHaveLength(8);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });
});
