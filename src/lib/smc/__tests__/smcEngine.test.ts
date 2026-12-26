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

  it('enforces realistic R:R bounds and strict BUY price ordering invariant', () => {
    const retestSlice = REPLAY_PRESET_CANDLES.slice(0, 31);
    const result = analyzeMarketSmc(retestSlice);
    expect(result.setup).not.toBeNull();
    const s = result.setup!;
    expect(s.stopLoss).toBeLessThan(s.entry);
    expect(s.entry).toBeLessThan(s.tp1);
    expect(s.tp1).toBeLessThan(s.tp2);
    expect(s.riskReward).toBeGreaterThanOrEqual(1.5);
    expect(s.riskReward).toBeLessThanOrEqual(4.0);
  });

  it('prevents mid-candle repainting of CHoCH/BOS breaks from forming candle close', () => {
    const base = REPLAY_PRESET_CANDLES.slice(0, 23); // ends before breakout
    const withWildFormingBar = [
      ...base,
      {
        ...base[base.length - 1],
        time: base[base.length - 1].time + 300,
        open: 4311,
        high: 4390,
        low: 4310,
        close: 4388,
      },
    ];
    const stable = analyzeMarketSmc(base);
    const duringForming = analyzeMarketSmc(withWildFormingBar);
    expect(duringForming.structure.breaks.length).toBe(
      stable.structure.breaks.length,
    );
  });

  it('blocks ENTER verdict when volatility shock or unapproved gate triggers', () => {
    const base = REPLAY_PRESET_CANDLES.slice(0, 31);
    // Inject a massive CLOSED shock bar right before the forming bar
    const prev = base[base.length - 2];
    const shocked = [
      ...base.slice(0, -1),
      {
        ...prev,
        time: prev.time + 300,
        open: prev.close,
        high: prev.close + 80,
        low: prev.close - 5,
        close: prev.close + 75,
        volume: 999,
      },
      {
        ...base[base.length - 1],
        time: prev.time + 600,
      },
    ];
    const result = analyzeMarketSmc(shocked);
    expect(result.disciplineGate.approved).toBe(false);
    expect(result.verdict).toBe('WAIT');
  });

  it('renders accurate Arabic Double Top headline (never Double Bottom)', () => {
    // Invert replay preset around 4500 so Double Bottom (index 16 & 22) becomes Double Top.
    // Slice to 26 so index 22 has 2 closed confirmation bars (23, 24) while bar 25 (breakout) is still forming.
    const inverted = REPLAY_PRESET_CANDLES.slice(0, 26).map((c) => ({
      time: c.time,
      open: 9000 - c.open,
      high: 9000 - c.low,
      low: 9000 - c.high,
      close: 9000 - c.close,
      volume: c.volume,
    }));
    const result = analyzeMarketSmc(inverted);
    expect(result.structure.doublePattern?.type).toBe('DOUBLE_TOP');
    expect(result.verdict).toBe('WAIT');
    expect(result.headlineAr).toContain('قمة مزدوجة');
    expect(result.headlineAr).not.toContain('قاع مزدوج');
  });
});
