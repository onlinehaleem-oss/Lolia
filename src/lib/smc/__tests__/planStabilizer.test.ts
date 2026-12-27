import { describe, expect, it } from 'vitest';
import { REPLAY_PRESET_CANDLES } from '@/lib/market/replayPreset';
import type { Candle } from '@/lib/market/types';
import { PLAN_MAX_LOCK_BARS, stabilizeTradePlan } from '../planStabilizer';
import { analyzeMarketSmc } from '../signalEngine';

describe('Closed-Bar Structural Plans & Plan Stabilizer', () => {
  it('keeps PLAN E, SL, TP1, and TP2 byte-identical across 20 live forming-bar ticks', () => {
    const base = REPLAY_PRESET_CANDLES.slice(0, 31);
    const baseline = analyzeMarketSmc(base, null, { symbol: 'XAUUSD' });
    expect(baseline.setup).not.toBeNull();
    const expected = baseline.setup!;

    // Simulate 20 live ticks moving inside the forming candle within [SL+buffer, TP1-buffer]
    const lowSafe = expected.stopLoss + 1.5;
    const highSafe = expected.entry + (expected.tp1 - expected.entry) * 0.6;
    const forming = base[base.length - 1];

    for (let i = 0; i < 20; i++) {
      const t = i / 19;
      const tickPrice = Number((lowSafe + (highSafe - lowSafe) * t).toFixed(2));
      const mutated: Candle[] = [
        ...base.slice(0, -1),
        {
          ...forming,
          high: Math.max(forming.high, tickPrice),
          low: Math.min(forming.low, tickPrice),
          close: tickPrice,
        },
      ];
      const res = analyzeMarketSmc(mutated, null, { symbol: 'XAUUSD' });
      expect(res.setup).not.toBeNull();
      expect(res.setup!.entry).toBe(expected.entry);
      expect(res.setup!.stopLoss).toBe(expected.stopLoss);
      expect(res.setup!.tp1).toBe(expected.tp1);
      expect(res.setup!.tp2).toBe(expected.tp2);
    }
  });

  it('classifies runaway price past TP1 as MISSED_RAN_AWAY and forces WAIT', () => {
    // Invert replay preset up to bar 25 (breakout bar forming past SELL TP1 without volatility shock)
    const inverted = REPLAY_PRESET_CANDLES.slice(0, 26).map((c) => ({
      time: c.time,
      open: 9000 - c.open,
      high: 9000 - c.low,
      low: 9000 - c.high,
      close: 9000 - c.close,
      volume: c.volume,
    }));
    const res = analyzeMarketSmc(inverted, null, { symbol: 'BTCUSDT' });
    expect(res.setup?.status).toBe('MISSED_RAN_AWAY');
    expect(res.verdict).toBe('WAIT');
    expect(res.headlineAr).toContain('لا تطارد');
  });

  it('classifies breached stop loss as INVALIDATED and forces WAIT', () => {
    const base = REPLAY_PRESET_CANDLES.slice(0, 31);
    const initial = analyzeMarketSmc(base, null, { symbol: 'XAUUSD' });
    expect(initial.setup?.side).toBe('BUY');
    const sl = initial.setup!.stopLoss;
    const forming = base[base.length - 1];

    const broken: Candle[] = [
      ...base.slice(0, -1),
      {
        ...forming,
        low: sl - 10,
        close: sl - 5,
      },
    ];
    const res = analyzeMarketSmc(broken, null, { symbol: 'XAUUSD' });
    expect(res.setup?.status).toBe('INVALIDATED');
    expect(res.verdict).toBe('WAIT');
  });

  it('locks setup across subsequent closed bars until break change or timeout', () => {
    const base = REPLAY_PRESET_CANDLES.slice(0, 31);
    const a1 = analyzeMarketSmc(base, null, { symbol: 'XAUUSD' });
    const t1 = base[base.length - 2].time;

    const first = stabilizeTradePlan({
      prev: null,
      symbol: 'XAUUSD',
      timeframe: '5m',
      analysis: a1,
      latestClosedBarTime: t1,
    });
    expect(first.isLocked).toBe(true);
    expect(first.nextLock).not.toBeNull();
    const lockedEntry = first.nextLock!.setup.entry;

    // Next closed bar with slightly different fresh setup numbers & identical break
    const shiftedAnalysis = {
      ...a1,
      setup: {
        ...a1.setup!,
        entry: lockedEntry + 3.5,
        stopLoss: a1.setup!.stopLoss + 2.0,
      },
    };
    const kept = stabilizeTradePlan({
      prev: first.nextLock,
      symbol: 'XAUUSD',
      timeframe: '5m',
      analysis: shiftedAnalysis,
      latestClosedBarTime: t1 + 300,
    });
    expect(kept.isLocked).toBe(true);
    expect(kept.stabilizedAnalysis.setup!.entry).toBe(lockedEntry);

    // Timeout after PLAN_MAX_LOCK_BARS unlocks and accepts fresh setup
    let lock = kept.nextLock;
    for (let k = 2; k <= PLAN_MAX_LOCK_BARS + 1; k++) {
      const step = stabilizeTradePlan({
        prev: lock,
        symbol: 'XAUUSD',
        timeframe: '5m',
        analysis: shiftedAnalysis,
        latestClosedBarTime: t1 + k * 300,
      });
      lock = step.nextLock;
    }
    expect(lock?.setup.entry).toBe(lockedEntry + 3.5);
  });
});
