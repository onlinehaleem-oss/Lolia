import { describe, expect, it } from 'vitest';
import type { Candle } from '@/lib/market/types';
import { REPLAY_PRESET_CANDLES } from '@/lib/market/replayPreset';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';
import type { SmcStructure, TradeSetup } from '@/lib/smc/types';
import {
  compileUserStrategy,
  evaluateCustomStrategiesOnChart,
} from '../strategyCompiler';
import type { StrategyModule } from '../types';

const BRAD_GOH_STRATEGY: StrategyModule = {
  id: 'brad-goh-gold',
  title: 'Gold Liquidity Sweep & POI Scalping (1H/15m)',
  titleAr: 'استراتيجية سكالبينج الذهب بسحب السيولة ومناطق الاهتمام (1H/15m)',
  sourceType: 'video',
  sourceRef: 'https://www.youtube.com/watch?v=en8RMFRqSME',
  assetScope: 'XAUUSD',
  regimeScope: 'ALL',
  priority: 88,
  enabled: true,
  builtin: false,
  rules: [
    '1. Market Bias & Context: Use naked charts with zero indicators (pure price action). Align the 1H and 15m market structure in the same direction. Mark Points of Interest (POIs) — demand/supply zones, Order Blocks (OB), or FVGs. Focus on the London Killzone.',
    '2. Entry Setup & Trigger: Wait for price to mitigate a valid 15m POI and sweep nearby resting liquidity ($$) below a swing low (longs) or above a swing high (shorts).',
    '3. Confirmation Filter: Require dual-timeframe alignment (1H + 15m) and a confirmation candle or internal Market Shift (MS).',
    '4. Stop Loss & Invalidation: Place the stop loss strictly beyond the wick that swept liquidity.',
    '5. Take Profit: Target nearest opposing liquidity (~1:3 R:R).',
  ].join('\n'),
};

describe('Executable Custom Strategy Compiler (LOLIA v11)', () => {
  it('compiles Brad Goh saved rules into exact live executable profile', () => {
    const p = compileUserStrategy(BRAD_GOH_STRATEGY);
    expect(p.requireHtfAlignment).toBe(true);
    expect(p.requireLiquiditySweep).toBe(true);
    expect(p.requirePoi).toBe(true);
    expect(p.requireKillzone).toBe(true);
    expect(p.requireRejectionOrMs).toBe(true);
    expect(p.nakedChartHint).toBe(true);
    expect(p.slRule).toBe('SWEEP_WICK');
    expect(p.targetRr).toBe(3);
  });

  it('evaluates pending vs triggered state and places SL behind sweep wick with 1:3 R:R', () => {
    const candles: Candle[] = Array.from({ length: 20 }, (_, i) => ({
      time: 1_760_000_000 + i * 900,
      open: 3600,
      high: 3605,
      low: i === 18 ? 3588 : 3596,
      close: 3601,
      volume: 100,
    }));
    const baseStruct: SmcStructure = {
      atr: 8,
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
      liquiditySweep: null,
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
    const baseSetup: TradeSetup = {
      side: 'BUY',
      entry: 3600,
      stopLoss: 3590,
      tp1: 3612,
      tp2: 3620,
      riskReward: 2,
      entryRationaleEn: 'FVG',
      entryRationaleAr: 'FVG',
      stopRationaleEn: 'SL',
      stopRationaleAr: 'SL',
      tp1RationaleEn: '1:1.2',
      tp1RationaleAr: '1:1.2',
      tp2RationaleEn: 'HIGH',
      tp2RationaleAr: 'HIGH',
    };

    // Without sweep -> NOT triggered
    const missingSweep = evaluateCustomStrategiesOnChart({
      strategies: [BRAD_GOH_STRATEGY],
      symbol: 'XAUUSD',
      direction: 'BUY',
      closedCandles: candles,
      lastPrice: 3601,
      atr: 8,
      structure: baseStruct,
      session: baseSession,
      htfBias: { timeframe: '1h', bias: 'BULLISH', ema20: 3598, ema50: 3590, lastClose: 3601 },
      baseSetup,
      fvgNearOrRetested: true,
      obIsNearby: false,
      opposingSweepTrap: false,
      extremePdTrap: false,
    });
    expect(missingSweep[0].triggered).toBe(false);
    expect(missingSweep[0].matchedCount).toBe(4);
    expect(missingSweep[0].totalChecks).toBe(5);

    // With bullish SSL sweep on bar 18 (low=3588) -> TRIGGERED, SL behind wick, R:R = 3
    const triggered = evaluateCustomStrategiesOnChart({
      strategies: [BRAD_GOH_STRATEGY],
      symbol: 'XAUUSD',
      direction: 'BUY',
      closedCandles: candles,
      lastPrice: 3601,
      atr: 8,
      structure: {
        ...baseStruct,
        liquiditySweep: {
          type: 'BULLISH_SSL_SWEEP',
          index: 18,
          time: candles[18].time,
          sweptLevel: 3595,
          source: 'SWING',
        },
      },
      session: baseSession,
      htfBias: { timeframe: '1h', bias: 'BULLISH', ema20: 3598, ema50: 3590, lastClose: 3601 },
      baseSetup,
      fvgNearOrRetested: true,
      obIsNearby: false,
      opposingSweepTrap: false,
      extremePdTrap: false,
    });
    expect(triggered[0].triggered).toBe(true);
    expect(triggered[0].matchedCount).toBe(5);
    expect(triggered[0].customSetup?.stopLoss).toBeLessThan(3588);
    expect(triggered[0].customSetup?.riskReward).toBe(3);
    expect(triggered[0].customSetup?.stopRationaleEn).toBe('BEYOND SWEEP WICK');
  });

  it('attaches activeCustomStrategy inside analyzeMarketSmc', () => {
    const res = analyzeMarketSmc(REPLAY_PRESET_CANDLES.slice(0, 31), null, {
      symbol: 'XAUUSD',
      customStrategies: [BRAD_GOH_STRATEGY],
    });
    expect(res.activeCustomStrategy).not.toBeNull();
    expect(res.activeCustomStrategy?.strategyId).toBe('brad-goh-gold');
    expect(res.activeCustomStrategy?.totalChecks).toBe(5);
  });
});
