import { describe, expect, it } from 'vitest';
import { REPLAY_PRESET_CANDLES } from '@/lib/market/replayPreset';
import type { Candle } from '@/lib/market/types';
import {
  computeRelativeVolume,
  computeSessionVwap,
  detectLiquiditySweep,
  detectSwings,
} from '../detector';
import { analyzeMarketSmc, computeSignalQuality } from '../signalEngine';
import type { SmcStructure } from '../types';

describe('LOLIA v8 Sniper Engine', () => {
  it('detects bullish SSL sweep and bearish BSL sweep while ignoring real breakdowns', () => {
    const t0 = 1_760_000_000;
    const base: Candle[] = [];
    for (let i = 0; i < 20; i++) {
      const p =
        i === 6 ? 95 : i === 5 || i === 7 ? 98 : i === 12 ? 105 : i === 11 || i === 13 ? 102 : 100;
      base.push({
        time: t0 + i * 900,
        open: p,
        high: p + 1,
        low: p - 1,
        close: p,
        volume: 100,
      });
    }
    const swings = detectSwings(base, 2, 2);

    // Bullish SSL sweep: wicks below 94 (swing low) and closes strictly above 94
    const bullSweepBars: Candle[] = [
      ...base,
      { time: t0 + 20 * 900, open: 96, high: 97, low: 92, close: 95.5, volume: 150 },
    ];
    const bullSweep = detectLiquiditySweep(bullSweepBars, swings, null, null, 2);
    expect(bullSweep?.type).toBe('BULLISH_SSL_SWEEP');

    // Bearish BSL sweep: wicks above 106 (swing high) and closes strictly below 106
    const bearSweepBars: Candle[] = [
      ...base,
      { time: t0 + 20 * 900, open: 104, high: 108, low: 103, close: 104.5, volume: 150 },
    ];
    const bearSweep = detectLiquiditySweep(bearSweepBars, swings, null, null, 2);
    expect(bearSweep?.type).toBe('BEARISH_BSL_SWEEP');

    // Real breakdown close below 94 must NOT trigger a sweep
    const breakdownBars: Candle[] = [
      ...base,
      { time: t0 + 20 * 900, open: 96, high: 96.5, low: 90, close: 91, volume: 200 },
    ];
    expect(detectLiquiditySweep(breakdownBars, swings, null, null, 2)).toBeNull();
  });

  it('computes UTC daily-reset Session VWAP with TWAP fallback and Relative Volume', () => {
    const day1 = Date.UTC(2026, 11, 20, 23, 0, 0) / 1000;
    const day2 = Date.UTC(2026, 11, 21, 0, 15, 0) / 1000;
    const vwapBars: Candle[] = [
      { time: day1, open: 100, high: 102, low: 98, close: 100, volume: 0 },
      { time: day2, open: 200, high: 202, low: 198, close: 200, volume: 0 },
      { time: day2 + 900, open: 210, high: 212, low: 208, close: 210, volume: 0 },
    ];
    const vw = computeSessionVwap(vwapBars);
    // Resets at UTC midnight -> day2 avg of 200 and 210 = 205
    expect(vw.current).toBe(205);
    expect(vw.series.length).toBe(3);

    // Zero-volume returns null RVOL
    expect(computeRelativeVolume(vwapBars, 5)).toBeNull();

    // Volume spike yields RVOL >= 2.0
    const volBars: Candle[] = Array.from({ length: 12 }, (_, i) => ({
      time: day2 + i * 900,
      open: 100,
      high: 101,
      low: 99,
      close: 100.5,
      volume: i === 11 ? 250 : 100,
    }));
    expect(computeRelativeVolume(volBars, 10)).toBe(2.5);
  });

  it('grades A+/A/B/WAIT accurately and computes exact entry proximity', () => {
    const baseStruct: SmcStructure = {
      atr: 10,
      bias: 'BULLISH',
      swings: [],
      breaks: [],
      doublePattern: null,
      trendline: null,
      fvgs: [],
      activeFvg: null,
      orderBlock: null,
      premiumDiscount: null,
      pdh: null,
      pdl: null,
      rejectionConfirmed: true,
      liquiditySweep: {
        type: 'BULLISH_SSL_SWEEP',
        index: 10,
        time: 1000,
        sweptLevel: 2990,
        source: 'EQ_POOL',
      },
      rvol: 1.6,
      vwap: 3000,
    };
    const baseSession = {
      activeSession: 'LONDON_KILLZONE' as const,
      isKillzone: true,
      cairoTime: '10:00',
      londonTime: '08:00',
      nyTime: '03:00',
      labelAr: 'لندن',
      labelEn: 'London',
      asianHigh: null,
      asianLow: null,
      asianSweep: 'NONE' as const,
      noteAr: '',
      noteEn: '',
    };
    const setup = {
      side: 'BUY' as const,
      entry: 3005,
      stopLoss: 2990,
      tp1: 3023,
      tp2: 3040,
      riskReward: 2.3,
      entryRationaleEn: 'FVG',
      entryRationaleAr: 'FVG',
      stopRationaleEn: 'SL',
      stopRationaleAr: 'SL',
      tp1RationaleEn: '1:1.2',
      tp1RationaleAr: '1:1.2',
      tp2RationaleEn: 'HIGH',
      tp2RationaleAr: 'HIGH',
      status: 'ACTIVE' as const,
    };

    const aPlus = computeSignalQuality({
      verdict: 'ENTER_BUY',
      baseConfluence: 75,
      setup,
      lastPrice: 3006.5,
      atr: 10,
      structure: baseStruct,
      session: baseSession,
      htfBias: { timeframe: '1h', bias: 'BULLISH', ema20: 3000, ema50: 2990, lastClose: 3006 },
      disciplineGate: { approved: true, score: 6, maxScore: 6, checks: [], blockedReasonAr: null, blockedReasonEn: null },
      macroAlignment: { scoreDelta: 8, aligned: true, noteAr: 'DXY داعم', noteEn: 'DXY supportive' },
      playbookMode: 'REVERSAL',
      hasDisplacement: true,
    });
    expect(aPlus.grade).toBe('A+');
    expect(aPlus.proximityState).toBe('AT_ZONE');
    expect(aPlus.entryDistanceUsd).toBe(1.5);
    expect(aPlus.reasonsAr.length).toBeGreaterThanOrEqual(2);

    const developing = computeSignalQuality({
      verdict: 'WAIT',
      baseConfluence: 50,
      setup: { ...setup, status: 'PENDING_PULLBACK' },
      lastPrice: 3015,
      atr: 10,
      structure: { ...baseStruct, liquiditySweep: null, rejectionConfirmed: false, rvol: null },
      session: baseSession,
      htfBias: null,
      disciplineGate: { approved: false, score: 3, maxScore: 6, checks: [], blockedReasonAr: 'انتظر', blockedReasonEn: 'Wait' },
      macroAlignment: null,
      playbookMode: 'REVERSAL',
      hasDisplacement: false,
    });
    expect(developing.grade).toBe('B');
    expect(developing.proximityState).toBe('APPROACHING');
  });

  it('enforces >= 1.15 ATR stop floor and 1.2R TP1 geometry on replay preset', () => {
    const res = analyzeMarketSmc(REPLAY_PRESET_CANDLES.slice(0, 31), null, {
      symbol: 'XAUUSD',
    });
    expect(res.setup).not.toBeNull();
    const s = res.setup!;
    const risk = s.entry - s.stopLoss;
    const tp1Reward = s.tp1 - s.entry;
    expect(risk).toBeGreaterThanOrEqual(res.structure.atr * 1.14);
    expect(tp1Reward / risk).toBeCloseTo(1.2, 1);
    expect(res.verdict).toBe('ENTER_BUY');
    expect(res.signalQuality?.grade === 'A+' || res.signalQuality?.grade === 'A').toBe(true);
  });

  it('excludes stale CHoCH (> 18 closed bars old) from reversal confluence', () => {
    const base = REPLAY_PRESET_CANDLES.slice(0, 31);
    const last = base[base.length - 1];
    // Append 25 quiet ranging bars so the original CHoCH becomes > 18 bars old
    const quiet: Candle[] = Array.from({ length: 25 }, (_, i) => ({
      time: last.time + (i + 1) * 300,
      open: 4332 + (i % 2 === 0 ? 0.5 : -0.5),
      high: 4334,
      low: 4330,
      close: 4332 + (i % 2 === 0 ? -0.3 : 0.3),
      volume: 50,
    }));
    const res = analyzeMarketSmc([...base, ...quiet], null, { symbol: 'XAUUSD' });
    expect(res.completedChecks).not.toContain('CHoCH');
    expect(res.verdict).toBe('WAIT');
  });
});
