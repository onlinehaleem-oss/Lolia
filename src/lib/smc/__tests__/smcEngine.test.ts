import { describe, expect, it } from 'vitest';
import { REPLAY_PRESET_CANDLES } from '@/lib/market/replayPreset';
import { analyzeMarketSmc } from '../signalEngine';
import type { ActivePosition } from '../types';

describe('SMC Signal Engine', () => {
  it('detects DB × FVG confluence and BUY setup on video preset candles at retest', () => {
    // At candle 31 (index 30), price has completed: Double Bottom -> Trendline Break -> CHoCH -> FVG retest
    const retestSlice = REPLAY_PRESET_CANDLES.slice(0, 31);
    const result = analyzeMarketSmc(retestSlice);

    expect(result.structure.doublePattern?.type).toBe('DOUBLE_BOTTOM');
    expect(result.structure.trendline?.breakIndex).not.toBeNull();
    expect(
      result.structure.breaks.some(
        (b) => b.type === 'CHoCH' && b.direction === 'BULLISH',
      ),
    ).toBe(true);
    expect(result.structure.fvgs.some((f) => f.type === 'BULLISH')).toBe(true);
    expect(result.setup?.side).toBe('BUY');
    expect(result.setup?.riskReward).toBeGreaterThanOrEqual(1.5);
    expect(result.verdict).toBe('ENTER_BUY');
  });

  it('returns WAIT when double bottom forms without CHoCH/trendline break yet', () => {
    // Slice ends right at BOTTOM 2 before breakout & CHoCH
    const earlySlice = REPLAY_PRESET_CANDLES.slice(0, 23);
    const result = analyzeMarketSmc(earlySlice);

    expect(result.verdict).toBe('WAIT');
    expect(result.missingChecks.length).toBeGreaterThan(0);
  });

  it('returns EXIT_INVALIDATED when open BUY position breaches stop loss', () => {
    const base = REPLAY_PRESET_CANDLES.slice(0, 31);
    const last = base[base.length - 1];
    const breached = [
      ...base,
      {
        ...last,
        time: last.time + 300,
        open: 4325,
        high: 4326,
        low: 4298,
        close: 4300,
      },
    ];

    const pos: ActivePosition = {
      id: 'test-sl',
      symbol: 'XAUUSD',
      timeframe: '5m',
      side: 'BUY',
      entryPrice: 4329,
      stopLoss: 4305,
      tp1: 4353,
      tp2: 4372,
      openedAt: Date.now(),
    };

    const result = analyzeMarketSmc(breached, pos);
    expect(result.verdict).toBe('EXIT_INVALIDATED');
    expect(result.positionMetrics?.slHit).toBe(true);
  });

  it('returns EXIT_PROFIT when open BUY position hits TP2', () => {
    const full = REPLAY_PRESET_CANDLES; // ends at 4373 above TP2 4372
    const pos: ActivePosition = {
      id: 'test-tp',
      symbol: 'XAUUSD',
      timeframe: '5m',
      side: 'BUY',
      entryPrice: 4329,
      stopLoss: 4305,
      tp1: 4353,
      tp2: 4372,
      openedAt: Date.now(),
    };

    const result = analyzeMarketSmc(full, pos);
    expect(result.verdict).toBe('EXIT_PROFIT');
    expect(result.positionMetrics?.tp2Hit).toBe(true);
  });
});
