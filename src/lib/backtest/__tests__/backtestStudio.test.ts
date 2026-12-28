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

function buildSyntheticCandles(
  count: number,
  startSec = 1_760_000_000,
  stepSec = 900,
): Candle[] {
  const out: Candle[] = [];
  let price = 3600;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 6) * 4 + Math.cos(i / 15) * 6;
    const trend = i % 80 < 45 ? 1.15 : -0.95;
    const open = price;
    const close = Number((open + trend + wave * 0.25).toFixed(2));
    const impulse = i % 19 === 0 ? 10 : 2.2;
    const high = Number((Math.max(open, close) + impulse).toFixed(2));
    const low = Number((Math.min(open, close) - impulse * 0.6).toFixed(2));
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

  it('keeps legacy runInstantSmcBacktest backward compatible and phantom-free', () => {
    const slice = candles.slice(0, 180);
    const res = runInstantSmcBacktest(slice, 'XAUUSD');
    expect(res.barsScanned).toBe(180);
    expect(res).toHaveProperty('totalTrades');
    expect(res).toHaveProperty('profitFactor');
    expect(res).toHaveProperty('maxDrawdownR');

    for (const t of res.trades) {
      const bar = slice[t.entryIndex];
      expect(bar).toBeDefined();
      expect(t.entryPrice).toBeGreaterThanOrEqual(bar.low - 0.01);
      expect(t.entryPrice).toBeLessThanOrEqual(bar.high + 0.01);
    }
  });

  it('infers compiled strategy filters including sweep, confirmation, and POI OR mode', () => {
    const strat: StrategyModule = {
      id: 'yt-gold-sweep',
      title: 'Gold Scalping 1H/15m Liquidity Sweep & POI',
      titleAr: 'استراتيجية سكالبينج الذهب بسحب السيولة ومناطق الاهتمام (1H/15m)',
      sourceType: 'video',
      sourceRef: 'https://youtube.com/watch?v=en8RMFRqSME',
      assetScope: 'XAUUSD',
      regimeScope: 'ALL',
      rules:
        '1. Align 1H and 15m market structure during London Killzone.\n2. Mark POIs (Order Block or FVG) and require liquidity sweep ($$) below swing low or above swing high.\n3. Wait for a confirmation candle or internal MS.\n4. Place SL beyond the candlestick that swept liquidity. Target 1:2.5.',
      enabled: true,
      priority: 88,
    };

    const inferred = inferPresetFromStrategy(strat);
    expect(inferred.config.symbol).toBe('XAUUSD');
    expect(inferred.config.requireKillzone).toBe(true);
    expect(inferred.config.requireHtfAlignment).toBe(true);
    expect(inferred.config.requireLiquiditySweep).toBe(true);
    expect(inferred.config.requireRejectionConfirm).toBe(true);
    expect(inferred.config.requireOrderBlock).toBe(true);
    expect(inferred.config.requireFvg).toBe(true);
    expect(inferred.config.poiMatchMode).toBe('OR');
    expect(inferred.config.maxRiskRewardCap).toBe(2.5);
    expect(inferred.matchedHintsEn.some((h) => h.includes('Sweep-Wick SL'))).toBe(true);
  });

  it('guarantees zero phantom fills on every executed trade', () => {
    const cfg: BacktestFilterConfig = {
      ...DEFAULT_BACKTEST_CONFIG,
      bars: 500,
      requireKillzone: false,
      excludeDeadZone: false,
      requireHtfAlignment: false,
      requireDisciplineGate: false,
      requireOrderBlock: false,
      requireFvg: false,
      requirePremiumDiscount: false,
      executionMode: 'REALISTIC_LIMIT',
      maxFillWaitBars: 6,
      minRiskReward: 1.0,
      slippageBps: 0,
    };
    const res = runStudioBacktest(candles, cfg, htfCandles);

    for (const t of res.trades) {
      const fillBar = candles[t.entryIndex];
      expect(fillBar).toBeDefined();
      expect(t.entryIndex).toBeGreaterThan(t.signalIndex);
      expect(t.entryPrice).toBeGreaterThanOrEqual(fillBar.low - 0.01);
      expect(t.entryPrice).toBeLessThanOrEqual(fillBar.high + 0.01);
      if (t.fillType === 'LIMIT' && t.outcome === 'TP2') {
        expect(t.exitIndex).toBeGreaterThan(t.entryIndex);
      }
    }
    expect(res.fillRatePct).toBeGreaterThanOrEqual(0);
    expect(res.fillRatePct).toBeLessThanOrEqual(100);
  });

  it('tracks unfilled limit orders when price never retraces to entry', () => {
    // Build a gentle base followed by a monotonic upward rocket with bullish FVGs that never pull back
    const base = buildSyntheticCandles(90, 1_760_000_000, 900);
    const runaway: Candle[] = [...base];
    let p = runaway[runaway.length - 1].close;
    let t = runaway[runaway.length - 1].time;
    for (let i = 0; i < 60; i++) {
      t += 900;
      const open = Number((p + 2.5).toFixed(2));
      const close = Number((open + 14.0).toFixed(2));
      const high = Number((close + 1.5).toFixed(2));
      const low = Number((open - 0.2).toFixed(2));
      runaway.push({ time: t, open, high, low, close, volume: 300 });
      p = close;
    }

    const res = runStudioBacktest(runaway, {
      ...DEFAULT_BACKTEST_CONFIG,
      bars: 300,
      requireKillzone: false,
      excludeDeadZone: false,
      requireHtfAlignment: false,
      requireDisciplineGate: false,
      requireOrderBlock: false,
      requireFvg: true,
      requirePremiumDiscount: false,
      executionMode: 'REALISTIC_LIMIT',
      maxFillWaitBars: 6,
      minRiskReward: 1.0,
      slippageBps: 0,
    });

    // Any executed trade must still strictly touch its fill candle
    for (const tr of res.trades) {
      const fb = runaway[tr.entryIndex];
      expect(tr.entryPrice).toBeGreaterThanOrEqual(fb.low - 0.01);
      expect(tr.entryPrice).toBeLessThanOrEqual(fb.high + 0.01);
    }
    expect(res.filteredOutCounts.unfilled).toBe(res.unfilledOrders);
  });

  it('wires compiled user strategy and uses 1d HTF on 4h timeframe', () => {
    const strat: StrategyModule = {
      id: 'custom-1',
      title: 'Test Sweep Strategy',
      titleAr: 'استراتيجية اختبار',
      sourceType: 'video',
      sourceRef: '',
      assetScope: 'XAUUSD',
      regimeScope: 'ALL',
      rules: 'Use OB or FVG with liquidity sweep and SL beyond swept wick. Target 1:2.5.',
      enabled: false, // Even disabled or scoped differently, Studio should compile a normalized clone
      priority: 90,
    };

    const dailyCandles = buildSyntheticCandles(120, 1_750_000_000, 86400);
    const h4Candles = buildSyntheticCandles(180, 1_760_000_000, 14400);
    const res = runStudioBacktest(
      h4Candles,
      {
        ...DEFAULT_BACKTEST_CONFIG,
        symbol: 'XAUUSD',
        timeframe: '4h',
        bars: 300,
        requireKillzone: false,
        excludeDeadZone: false,
        requireHtfAlignment: true,
        requireDisciplineGate: false,
        requireFvg: false,
      },
      dailyCandles,
      { strategy: strat, feedProvider: 'yahoo-comex', feedLabel: 'GOLD · COMEX GC=F LIVE' },
    );

    expect(res.htfTimeframeUsed).toBe('1d');
    expect(res.usedCompiledStrategy).toBe(true);
    expect(res.compiledStrategyTitle).toBe('استراتيجية اختبار');
    expect(res.feedLabel).toBe('GOLD · COMEX GC=F LIVE');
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
    expect(loose.requestedBars).toBe(500);
    expect(loose.equityCurveR[0]).toBe(0);
    expect(loose.drawdownCurveR[0]).toBe(0);
    expect(loose.equityCurveR.length).toBe(loose.totalTrades + 1);
    expect(loose.drawdownCurveR.length).toBe(loose.totalTrades + 1);
    expect(strict.totalTrades).toBeLessThanOrEqual(loose.totalTrades);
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

  it('attaches deterministic Random-Entry Placebo, Buy&Hold, 70/30 Holdout, and enforces n<30 verdict gate', () => {
    const cfg: BacktestFilterConfig = {
      ...DEFAULT_BACKTEST_CONFIG,
      bars: 500,
      requireKillzone: false,
      excludeDeadZone: false,
      requireHtfAlignment: false,
      requireDisciplineGate: false,
      requireOrderBlock: false,
      requireFvg: false,
      requirePremiumDiscount: false,
      costProfile: 'RAW_ECN',
      strategyEngine: 'SMC_REVERSAL',
      minRiskReward: 1.0,
      slippageBps: 0,
    };
    const r1 = runStudioBacktest(candles, cfg, htfCandles);
    const r2 = runStudioBacktest(candles, cfg, htfCandles);

    expect(r1.benchmarks.randomPlacebo.trials).toBe(200);
    expect(r1.benchmarks.randomPlacebo.meanExpectancyR).toBe(
      r2.benchmarks.randomPlacebo.meanExpectancyR,
    );
    expect(r1.benchmarks.buyAndHold).toHaveProperty('returnPct');
    expect(r1.holdoutAudit.splitRatio).toBe(0.7);
    expect(r1.holdoutAudit.inSample.trades + r1.holdoutAudit.holdout.trades).toBe(
      r1.totalTrades,
    );
    expect(r1.tp2Wins + r1.tp1BePartials + r1.slLosses + r1.timeoutExits).toBe(
      r1.totalTrades,
    );
    if (r1.totalTrades < 30) {
      expect(r1.verdict).toBe('INSUFFICIENT_SAMPLE');
    }
  });

  it('supports SWEEP_CONTINUATION and TSMOM_TREND research engines cleanly', () => {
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
      costProfile: 'FIXED_SPREAD',
      minRiskReward: 1.0,
      slippageBps: 1,
    };

    const sweepCont = runStudioBacktest(candles, {
      ...baseCfg,
      strategyEngine: 'SWEEP_CONTINUATION',
    });
    const tsmom = runStudioBacktest(candles, {
      ...baseCfg,
      strategyEngine: 'TSMOM_TREND',
    });

    expect(sweepCont.strategyEngineUsed).toBe('SWEEP_CONTINUATION');
    expect(sweepCont.costProfileUsed).toBe('FIXED_SPREAD');
    expect(tsmom.strategyEngineUsed).toBe('TSMOM_TREND');
    expect(tsmom.totalTrades).toBeGreaterThanOrEqual(0);
    expect(tsmom.benchmarks.randomPlacebo.trials).toBe(200);
  });
});
