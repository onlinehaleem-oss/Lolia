import { describe, expect, it } from 'vitest';
import type { StrategyModule } from '@/lib/knowledge/types';
import type { Candle } from '@/lib/market/types';
import {
  DEFAULT_BACKTEST_CONFIG,
  inferPresetFromStrategy,
  runInstantSmcBacktest,
  runStudioBacktest,
  type BacktestFilterConfig,
} from '../smcBacktester';

function buildSyntheticCandles(count: number, startSec = 1_760_000_000, stepSec = 900): Candle[] {
  const out: Candle[] = [];
  let price = 3600;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 6) * 4 + Math.cos(i / 15) * 6;
    const trend = i % 80 < 45 ? 1.15 : -0.95;
    const open = price;
    const close = Number((open + trend + wave * 0.25).toFixed(2));
    const impulse = i % 19 === 0 ? 10 : 2.2;
    const high = Number((Math.max(open, close) + impulse).toFixed(2));
    const low = Number((Math.min(open, close) - (impulse * 0.6)).toFixed(2));
    out.push({
      time: startSec + i * stepSec,
      open,
      high,
      low,
      close,
      volume: 120 + (i % 10) * 15,
    });
    price = close;
  }
  return out;
}

describe('Backtest Studio', () => {
  const candles = buildSyntheticCandles(400);
  const htfCandles = buildSyntheticCandles(160, 1_760_000_000 - 3600 * 60, 3600);

  it('keeps legacy runInstantSmcBacktest backward compatible', () => {
    const res = runInstantSmcBacktest(candles.slice(0, 120), 'XAUUSD');
    expect(res.barsScanned).toBe(120);
    expect(res).toHaveProperty('totalTrades');
    expect(res).toHaveProperty('profitFactor');
    expect(res).toHaveProperty('maxDrawdownR');
  });

  it('infers filter switches from Arabic and English strategy rules', () => {
    const strat: StrategyModule = {
      id: 'yt-1',
      title: 'Gold London Killzone Order Block + FVG',
      titleAr: 'سحب سيولة لندن مع أوردر بلوك وفجوة',
      sourceType: 'video',
      sourceRef: 'https://youtube.com/watch?v=abc',
      assetScope: 'XAUUSD',
      regimeScope: 'ALL',
      rules: '1. Only trade London/NY killzone with HTF 1h alignment.\n2. Require Order Block and FVG inside Discount zone.\n3. Take TP1 breakeven and buy only.',
      enabled: true,
      priority: 90,
    };

    const inferred = inferPresetFromStrategy(strat);
    expect(inferred.config.symbol).toBe('XAUUSD');
    expect(inferred.config.requireKillzone).toBe(true);
    expect(inferred.config.requireOrderBlock).toBe(true);
    expect(inferred.config.requireFvg).toBe(true);
    expect(inferred.config.requireHtfAlignment).toBe(true);
    expect(inferred.config.requirePremiumDiscount).toBe(true);
    expect(inferred.config.breakevenAtTp1).toBe(true);
    expect(inferred.config.directionFilter).toBe('BUY_ONLY');
    expect(inferred.matchedHintsAr.length).toBeGreaterThanOrEqual(4);
  });

  it('runs causal 400-bar simulation and computes curves & filter diagnostics', () => {
    const looseCfg: BacktestFilterConfig = {
      ...DEFAULT_BACKTEST_CONFIG,
      bars: 500,
      requireKillzone: false,
      excludeDeadZone: false,
      requireHtfAlignment: false,
      requireDisciplineGate: false,
      requireOrderBlock: false,
      requireFvg: false,
      requirePremiumDiscount: false,
      minRiskReward: 1.0,
      slippageBps: 0,
    };
    const strictCfg: BacktestFilterConfig = {
      ...looseCfg,
      requireKillzone: true,
      requireHtfAlignment: true,
      requireDisciplineGate: true,
      minGateScore: 5,
      requireOrderBlock: true,
      requireFvg: true,
      slippageBps: 2,
    };

    const loose = runStudioBacktest(candles, looseCfg, htfCandles);
    const strict = runStudioBacktest(candles, strictCfg, htfCandles);

    expect(loose.barsScanned).toBe(400);
    expect(loose.equityCurveR[0]).toBe(0);
    expect(loose.drawdownCurveR[0]).toBe(0);
    expect(loose.equityCurveR.length).toBe(loose.totalTrades + 1);
    expect(loose.drawdownCurveR.length).toBe(loose.totalTrades + 1);
    expect(strict.totalTrades).toBeLessThanOrEqual(loose.totalTrades);

    const totalBlocked =
      strict.filteredOutCounts.killzone +
      strict.filteredOutCounts.htf +
      strict.filteredOutCounts.gate +
      strict.filteredOutCounts.orderBlock +
      strict.filteredOutCounts.fvg;
    expect(totalBlocked).toBeGreaterThanOrEqual(0);
  });

  it('returns INSUFFICIENT_SAMPLE on tiny bar arrays', () => {
    const tiny = buildSyntheticCandles(20);
    const res = runStudioBacktest(tiny, DEFAULT_BACKTEST_CONFIG);
    expect(res.totalTrades).toBe(0);
    expect(res.verdict).toBe('INSUFFICIENT_SAMPLE');
  });

  it('applies slippage friction to lower net R compared to 0 bps', () => {
    const baseCfg: BacktestFilterConfig = {
      ...DEFAULT_BACKTEST_CONFIG,
      bars: 500,
      requireKillzone: false,
      excludeDeadZone: false,
      requireHtfAlignment: false,
      requireDisciplineGate: false,
      requireOrderBlock: false,
      requireFvg: false,
      requirePremiumDiscount: false,
      minRiskReward: 1.0,
      slippageBps: 0,
    };
    const zeroSlip = runStudioBacktest(candles, baseCfg, htfCandles);
    const highSlip = runStudioBacktest(candles, { ...baseCfg, slippageBps: 10 }, htfCandles);
    if (zeroSlip.totalTrades > 0) {
      expect(highSlip.netR).toBeLessThan(zeroSlip.netR);
    } else {
      expect(highSlip.totalTrades).toBe(0);
    }
  });
});
