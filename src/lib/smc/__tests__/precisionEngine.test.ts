import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BACKTEST_CONFIG,
  runStudioBacktest,
} from '@/lib/backtest/smcBacktester';
import {
  gradeSignalsAgainstCandles,
  type SignalSnapshotRow,
} from '@/lib/journal/signalGrader';
import type { MacroIntelResponse } from '@/lib/market/macroIntel';
import { REPLAY_PRESET_CANDLES } from '@/lib/market/replayPreset';
import type { Candle } from '@/lib/market/types';
import {
  detectRejectionConfirmation,
  detectSmcStructure,
} from '../detector';
import { analyzeMarketSmc, computeMacroAlignment } from '../signalEngine';

function makeMacroIntel(overrides: Partial<MacroIntelResponse>): MacroIntelResponse {
  return {
    symbol: 'XAUUSD',
    updatedAt: Date.now(),
    news: {
      blackoutActive: false,
      activeEvent: null,
      nextEvent: null,
      upcoming: [],
      statusAr: 'لا توجد أخبار',
      statusEn: 'No news',
    },
    goldMacro: null,
    btcDerivatives: null,
    mtfMatrix: [],
    ...overrides,
  };
}

describe('LOLIA v7 Precision Engine', () => {
  it('ignores stale double patterns older than 30 bars', () => {
    const base = REPLAY_PRESET_CANDLES.slice(0, 26);
    const last = base[base.length - 1];
    const trailingFlat: Candle[] = Array.from({ length: 40 }, (_, i) => ({
      time: last.time + (i + 1) * 300,
      open: 4330 + (i % 2 === 0 ? 0.5 : -0.5),
      high: 4332,
      low: 4328,
      close: 4330 + (i % 2 === 0 ? -0.3 : 0.3),
      volume: 100,
    }));
    const s = detectSmcStructure([...base, ...trailingFlat]);
    expect(s.doublePattern).toBeNull();
  });

  it('detects bullish pin-bar and engulfing confirmation vs rejecting flat doji', () => {
    const pinBar: Candle[] = [
      { time: 1, open: 100, high: 101, low: 99, close: 99.5, volume: 10 },
      { time: 2, open: 100, high: 100.8, low: 95, close: 100.6, volume: 20 },
    ];
    expect(detectRejectionConfirmation(pinBar, 'BUY')).toBe(true);
    expect(detectRejectionConfirmation(pinBar, 'SELL')).toBe(false);

    const bearishEngulf: Candle[] = [
      { time: 1, open: 99, high: 101, low: 98.5, close: 100.5, volume: 10 },
      { time: 2, open: 100.8, high: 101, low: 98, close: 98.2, volume: 25 },
    ];
    expect(detectRejectionConfirmation(bearishEngulf, 'SELL')).toBe(true);

    const flatDoji: Candle[] = [
      { time: 1, open: 100, high: 100, low: 100, close: 100, volume: 1 },
      { time: 2, open: 100, high: 100, low: 100, close: 100, volume: 1 },
    ];
    expect(detectRejectionConfirmation(flatDoji, 'BUY')).toBe(false);
    expect(detectRejectionConfirmation(flatDoji, 'SELL')).toBe(false);
  });

  it('selects TREND_CONTINUATION mode when trend confluence leads without double pattern', () => {
    // Build clean steady bullish uptrend with pullback and fresh BOS (no double bottom/top)
    const bars: Candle[] = [];
    let p = 2000;
    const t0 = 1_760_000_000;
    for (let i = 0; i < 65; i++) {
      const wave =
        i % 10 === 0
          ? -3
          : i % 10 === 1
            ? -2
            : i % 10 === 4
              ? 6
              : i % 10 === 5
                ? 5
                : 1.5;
      const open = p;
      const close = Number((p + wave).toFixed(2));
      const high = Number((Math.max(open, close) + (wave > 0 ? 1.2 : 0.8)).toFixed(2));
      const low = Number((Math.min(open, close) - (wave < 0 ? 2.5 : 0.7)).toFixed(2));
      bars.push({
        time: t0 + i * 900,
        open,
        high,
        low,
        close,
        volume: 100 + i,
      });
      p = close;
    }

    const res = analyzeMarketSmc(bars, null, {
      symbol: 'XAUUSD',
      htfBias: {
        timeframe: '1h',
        bias: 'BULLISH',
        ema20: p - 20,
        ema50: p - 40,
        lastClose: p,
      },
    });
    expect(res.structure.doublePattern).toBeNull();
    expect(res.playbookMode).toBe('TREND_CONTINUATION');
  });

  it('penalizes opposing Gold DXY and BTC crowded funding in macro alignment', () => {
    const goldOpposing = computeMacroAlignment({
      symbol: 'XAUUSD',
      side: 'BUY',
      macroIntel: makeMacroIntel({
        symbol: 'XAUUSD',
        goldMacro: {
          dxyPrice: 104.2,
          dxyChangePercent: 0.45,
          dxyBias: 'UP',
          comexGoldPrice: 2950,
          paxgSpreadPercent: 0.1,
        },
        mtfMatrix: [
          { timeframe: '5m', bias: 'BULLISH' },
          { timeframe: '15m', bias: 'BULLISH' },
          { timeframe: '1h', bias: 'RANGING' },
          { timeframe: '4h', bias: 'RANGING' },
        ],
      }),
    });
    expect(goldOpposing?.scoreDelta).toBe(-15);
    expect(goldOpposing?.aligned).toBe(false);

    const goldAligned = computeMacroAlignment({
      symbol: 'XAUUSD',
      side: 'BUY',
      macroIntel: makeMacroIntel({
        symbol: 'XAUUSD',
        goldMacro: {
          dxyPrice: 102.5,
          dxyChangePercent: -0.35,
          dxyBias: 'DOWN',
          comexGoldPrice: 2950,
          paxgSpreadPercent: 0.05,
        },
        mtfMatrix: [
          { timeframe: '5m', bias: 'BULLISH' },
          { timeframe: '15m', bias: 'BULLISH' },
          { timeframe: '1h', bias: 'BULLISH' },
          { timeframe: '4h', bias: 'RANGING' },
        ],
      }),
    });
    expect(goldAligned?.scoreDelta).toBe(15);
    expect(goldAligned?.aligned).toBe(true);

    const btcCrowded = computeMacroAlignment({
      symbol: 'BTCUSDT',
      side: 'BUY',
      macroIntel: makeMacroIntel({
        symbol: 'BTCUSDT',
        btcDerivatives: {
          fundingRatePercent: 0.08,
          nextFundingTime: null,
          openInterestBtc: 90000,
          takerBuySellRatio: 1.0,
          flowSignal: 'CROWDED_LONG',
          noteAr: 'تشبّع شراء',
          noteEn: 'Crowded longs',
        },
      }),
    });
    expect(btcCrowded?.scoreDelta).toBe(-15);
    expect(btcCrowded?.aligned).toBe(false);
  });

  it('grades signals conservatively with SL-first ordering', () => {
    const t0 = 1_760_000_000;
    const baseIso = new Date(t0 * 1000).toISOString();
    const signals: SignalSnapshotRow[] = [
      // Single bar hits BOTH SL (90) and TP2 (120) -> must grade HIT_SL (-1.0R)
      {
        id: 1,
        symbol: 'XAUUSD',
        timeframe: '15m',
        verdict: 'ENTER_BUY',
        confidence: 85,
        entry_price: 100,
        stop_loss: 90,
        tp1: 110,
        tp2: 120,
        risk_reward: 2,
        headline_ar: 'شراء',
        headline_en: 'Buy',
        created_at: baseIso,
      },
      // Bar 1 hits TP1 (110), Bar 2 hits TP2 (120) -> HIT_TP2 (+1.5R)
      {
        id: 2,
        symbol: 'BTCUSDT',
        timeframe: '15m',
        verdict: 'ENTER_BUY',
        confidence: 85,
        entry_price: 100,
        stop_loss: 90,
        tp1: 110,
        tp2: 120,
        risk_reward: 2,
        headline_ar: 'شراء',
        headline_en: 'Buy',
        created_at: baseIso,
      },
      // Bar 1 hits TP1 (110), Bar 2 pulls back to entry BE (100) -> HIT_TP1 (+0.5R)
      {
        id: 3,
        symbol: 'BTCUSDT',
        timeframe: '1h',
        verdict: 'ENTER_BUY',
        confidence: 80,
        entry_price: 100,
        stop_loss: 90,
        tp1: 110,
        tp2: 120,
        risk_reward: 2,
        headline_ar: 'شراء',
        headline_en: 'Buy',
        created_at: baseIso,
      },
    ];

    const map = new Map<string, Candle[]>();
    map.set('XAUUSD:15m', [
      { time: t0 + 900, open: 100, high: 125, low: 88, close: 115, volume: 10 },
    ]);
    map.set('BTCUSDT:15m', [
      { time: t0 + 900, open: 100, high: 112, low: 98, close: 111, volume: 10 },
      { time: t0 + 1800, open: 111, high: 122, low: 105, close: 121, volume: 10 },
    ]);
    map.set('BTCUSDT:1h', [
      // Bar 0 fills limit entry at 100 (no same-bar TP credit)
      { time: t0 + 3600, open: 101, high: 104, low: 99, close: 103, volume: 10 },
      // Bar 1 hits TP1 (110) -> SL moves to BE (100)
      { time: t0 + 7200, open: 103, high: 112, low: 102, close: 109, volume: 10 },
      // Bar 2 pulls back to entry BE (100) -> HIT_TP1 (+0.5R)
      { time: t0 + 10800, open: 109, high: 110, low: 99, close: 101, volume: 10 },
    ]);

    const { signals: graded, scoreboard } = gradeSignalsAgainstCandles(signals, map);
    expect(graded[0].gradeStatus).toBe('HIT_SL');
    expect(graded[0].rMultiple).toBe(-1);
    expect(graded[1].gradeStatus).toBe('HIT_TP2');
    expect(graded[1].rMultiple).toBe(1.5);
    expect(graded[2].gradeStatus).toBe('HIT_TP1');
    expect(graded[2].rMultiple).toBe(0.5);
    expect(scoreboard.gradedCount).toBe(3);
    expect(scoreboard.wins).toBe(2);
    expect(scoreboard.losses).toBe(1);
    expect(scoreboard.netR).toBe(1);
    expect(scoreboard.tp1HitRate).toBe(66.7);
  });

  it('exempts 24/7 BTCUSDT from forex killzone and dead-zone blocks in Studio backtest', () => {
    // Timestamp in dead zone (22:00 UTC)
    const deadStart = Date.UTC(2026, 11, 10, 22, 0, 0) / 1000;
    const bars: Candle[] = Array.from({ length: 80 }, (_, i) => ({
      time: deadStart + i * 900,
      open: 50000 + Math.sin(i / 3) * 200,
      high: 50250 + Math.sin(i / 3) * 200,
      low: 49800 + Math.sin(i / 3) * 200,
      close: 50050 + Math.sin(i / 3) * 200,
      volume: 100,
    }));

    const res = runStudioBacktest(bars, {
      ...DEFAULT_BACKTEST_CONFIG,
      symbol: 'BTCUSDT',
      timeframe: '15m',
      requireKillzone: true,
      excludeDeadZone: true,
    });
    expect(res.filteredOutCounts.killzone).toBe(0);
    expect(res.filteredOutCounts.deadZone).toBe(0);
  });
});
