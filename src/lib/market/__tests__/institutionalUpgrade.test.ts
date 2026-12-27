import { describe, expect, it } from 'vitest';
import { runInstantSmcBacktest } from '@/lib/backtest/smcBacktester';
import {
  computeJournalStats,
  computeTradeRMultiple,
  type ClosedTradeRecord,
} from '@/lib/journal/analytics';
import { REPLAY_PRESET_CANDLES } from '@/lib/market/replayPreset';
import { detectSmcStructure } from '@/lib/smc/detector';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';
import { classifyBtcOrderFlow, evaluateNewsBlackout } from '../macroIntel';
import { pickBestOpportunity, type RadarCell } from '../radarScanner';

describe('Institutional Upgrade (Stages 1-3)', () => {
  it('evaluateNewsBlackout activates ±30m blackout and finds next upcoming event', () => {
    const now = Date.parse('2026-12-26T13:00:00Z');
    const activeSnap = evaluateNewsBlackout(
      [
        {
          title: 'US CPI m/m',
          country: 'USD',
          timeMs: now + 15 * 60_000,
          source: 'forex-factory',
        },
        {
          title: 'FOMC Rate Decision',
          country: 'USD',
          timeMs: now + 6 * 3600_000,
          source: 'forex-factory',
        },
      ],
      now,
      30,
    );
    expect(activeSnap.blackoutActive).toBe(true);
    expect(activeSnap.activeEvent?.title).toBe('US CPI m/m');
    expect(activeSnap.nextEvent?.title).toBe('FOMC Rate Decision');

    const calmSnap = evaluateNewsBlackout(
      [
        {
          title: 'NFP Payrolls',
          country: 'USD',
          timeMs: now + 180 * 60_000,
          source: 'forex-factory',
        },
      ],
      now,
      30,
    );
    expect(calmSnap.blackoutActive).toBe(false);
    expect(calmSnap.nextEvent?.title).toBe('NFP Payrolls');
  });

  it('classifyBtcOrderFlow identifies crowded positioning and aggressive taker pressure', () => {
    expect(
      classifyBtcOrderFlow({ fundingRatePercent: 0.08, takerBuySellRatio: 1.0 }).flowSignal,
    ).toBe('CROWDED_LONG');
    expect(
      classifyBtcOrderFlow({ fundingRatePercent: -0.05, takerBuySellRatio: 1.0 }).flowSignal,
    ).toBe('CROWDED_SHORT');
    expect(
      classifyBtcOrderFlow({ fundingRatePercent: 0.01, takerBuySellRatio: 1.32 }).flowSignal,
    ).toBe('BUYERS_DOMINANT');
    expect(
      classifyBtcOrderFlow({ fundingRatePercent: 0.01, takerBuySellRatio: 0.72 }).flowSignal,
    ).toBe('SELLERS_DOMINANT');
    expect(
      classifyBtcOrderFlow({ fundingRatePercent: 0.01, takerBuySellRatio: 1.0 }).flowSignal,
    ).toBe('NEUTRAL');
  });

  it('detectSmcStructure populates Premium/Discount and Order Block accurately', () => {
    const struct = detectSmcStructure(REPLAY_PRESET_CANDLES.slice(0, 31));
    expect(struct.premiumDiscount).not.toBeNull();
    expect(struct.premiumDiscount?.pct).toBeGreaterThanOrEqual(0);
    expect(struct.premiumDiscount?.pct).toBeLessThanOrEqual(100);
    expect(struct.orderBlock).not.toBeNull();
  });

  it('blocks Gold entries during USD news blackout and when daily -2R kill-switch is locked', () => {
    const retest = REPLAY_PRESET_CANDLES.slice(0, 31);
    const newsBlocked = analyzeMarketSmc(retest, null, {
      symbol: 'XAUUSD',
      newsBlackout: { active: true, title: 'US NFP', minutesUntil: 10 },
    });
    expect(newsBlocked.disciplineGate.approved).toBe(false);
    expect(newsBlocked.verdict).toBe('WAIT');

    const killBlocked = analyzeMarketSmc(retest, null, {
      symbol: 'XAUUSD',
      dailyLossLocked: true,
    });
    expect(killBlocked.disciplineGate.approved).toBe(false);
    expect(killBlocked.verdict).toBe('WAIT');
  });

  it('computeJournalStats calculates R-multiples, profit factor, and locks daily drawdown at -2R', () => {
    const now = Date.parse('2026-12-26T15:00:00Z');
    const calcWin = computeTradeRMultiple({
      side: 'BUY',
      entryPrice: 3600,
      stopLoss: 3590,
      exitPrice: 3620,
    });
    expect(calcWin.rMultiple).toBe(2);

    const trades: ClosedTradeRecord[] = [
      {
        id: '1',
        symbol: 'XAUUSD',
        timeframe: '5m',
        side: 'BUY',
        entryPrice: 3600,
        stopLoss: 3590,
        tp1: 3610,
        tp2: 3620,
        exitPrice: 3590,
        status: 'CLOSED_SL',
        openedAt: now - 3600_000,
        closedAt: now - 1800_000,
        rMultiple: -1,
        pnlPercent: -0.28,
      },
      {
        id: '2',
        symbol: 'BTCUSDT',
        timeframe: '5m',
        side: 'SELL',
        entryPrice: 50000,
        stopLoss: 50500,
        tp1: 49500,
        tp2: 49000,
        exitPrice: 50500,
        status: 'CLOSED_SL',
        openedAt: now - 1200_000,
        closedAt: now - 600_000,
        rMultiple: -1.1,
        pnlPercent: -1.0,
      },
    ];

    const stats = computeJournalStats(trades, { dailyLossLimitR: -2, nowMs: now });
    expect(stats.totalTrades).toBe(2);
    expect(stats.losses).toBe(2);
    expect(stats.todayR).toBe(-2.1);
    expect(stats.dailyLossLocked).toBe(true);
    expect(stats.equityCurveR).toEqual([0, -1, -2.1]);
  });

  it('runInstantSmcBacktest executes cleanly on historical candles', () => {
    const bt = runInstantSmcBacktest(REPLAY_PRESET_CANDLES, 'XAUUSD');
    expect(bt.barsScanned).toBe(REPLAY_PRESET_CANDLES.length);
    expect(bt.winRate).toBeGreaterThanOrEqual(0);
    expect(bt.winRate).toBeLessThanOrEqual(100);
    expect(bt.maxDrawdownR).toBeGreaterThanOrEqual(0);
  });

  it('pickBestOpportunity prioritizes actionable ENTER setups over WAIT cells', () => {
    const cells: RadarCell[] = [
      {
        symbol: 'XAUUSD',
        timeframe: '5m',
        lastPrice: 3615,
        verdict: 'WAIT',
        side: 'BUY',
        confidence: 60,
        grade: 'WAIT',
        gateScore: 3,
        gateMax: 6,
        gateApproved: false,
        riskReward: 2.1,
        headlineAr: '',
        headlineEn: '',
      },
      {
        symbol: 'BTCUSDT',
        timeframe: '15m',
        lastPrice: 49500,
        verdict: 'ENTER_BUY',
        side: 'BUY',
        confidence: 80,
        grade: 'A',
        gateScore: 5,
        gateMax: 6,
        gateApproved: true,
        riskReward: 2.4,
        headlineAr: '',
        headlineEn: '',
      },
    ];
    const best = pickBestOpportunity(cells);
    expect(best?.symbol).toBe('BTCUSDT');
    expect(best?.timeframe).toBe('15m');
  });
});
