import { describe, expect, it } from 'vitest';
import { BUILTIN_STRATEGIES } from '@/lib/knowledge/builtinStrategies';
import { selectActiveStrategies } from '@/lib/knowledge/retriever';
import type { Candle } from '@/lib/market/types';
import { evaluateDisciplineGate } from '../disciplineGate';
import { calculatePositionSize } from '../positionSizer';
import { detectMarketRegime } from '../regimeDetector';
import { analyzeTradingSession } from '../sessions';

function makeTrendingCandles(count: number): Candle[] {
  const start = Math.floor(new Date('2026-12-26T00:00:00Z').getTime() / 1000);
  const out: Candle[] = [];
  let price = 2600;
  for (let i = 0; i < count; i++) {
    const open = price;
    const close = price + 2.5;
    out.push({
      time: start + i * 300,
      open,
      high: close + 0.8,
      low: open - 0.5,
      close,
      volume: 100,
    });
    price = close;
  }
  return out;
}

describe('Institutional Strategy Engine', () => {
  it('detects TRENDING_BULL regime with Wilder ADX on closed trend bars', () => {
    const candles = makeTrendingCandles(60);
    const snap = detectMarketRegime(candles, true);
    expect(snap.regime).toBe('TRENDING_BULL');
    expect(snap.adx).toBeGreaterThanOrEqual(25);
    expect(snap.plusDi).toBeGreaterThan(snap.minusDi);
    expect(snap.volatilityState).toBe('NORMAL');
  });

  it('triggers immediate CRITICAL_SHOCK volatility circuit breaker on extreme spike', () => {
    const candles = makeTrendingCandles(50);
    // Append a massive closed shock bar before the forming bar
    const prev = candles[candles.length - 1];
    candles.push({
      time: prev.time + 300,
      open: prev.close,
      high: prev.close + 45,
      low: prev.close - 5,
      close: prev.close + 38,
      volume: 999,
    });
    // Forming bar (excluded from regime check)
    candles.push({
      time: prev.time + 600,
      open: prev.close + 38,
      high: prev.close + 39,
      low: prev.close + 37,
      close: prev.close + 38,
      volume: 50,
    });
    const snap = detectMarketRegime(candles, true);
    expect(snap.volatilityState).toBe('CRITICAL_SHOCK');
    expect(snap.regime).toBe('VOLATILITY_SHOCK');
  });

  it('identifies London Open Killzone via IANA timezone and detects Asian Low sweep', () => {
    const candles: Candle[] = [];
    // Asian window on a weekday (Mon 2026-12-28 00:00Z..05:00Z = Tokyo 09:00..14:00)
    const asiaStart = Math.floor(new Date('2026-12-28T00:00:00Z').getTime() / 1000);
    for (let i = 0; i < 6; i++) {
      candles.push({
        time: asiaStart + i * 3600,
        open: 3605,
        high: 3610,
        low: 3600,
        close: 3606,
        volume: 100,
      });
    }
    // London Open 08:00Z (08:00 Europe/London in winter) sweeps below 3600 and closes back inside!
    const londonOpen = Math.floor(new Date('2026-12-28T08:00:00Z').getTime() / 1000);
    candles.push({
      time: londonOpen,
      open: 3602,
      high: 3607,
      low: 3596, // swept Asian low (3600)
      close: 3604, // closed back above 3600
      volume: 220,
    });
    // Closed sweep bar + current live London bar so forming-bar exclusion still evaluates the sweep
    const londonNext = Math.floor(new Date('2026-12-28T09:00:00Z').getTime() / 1000);
    candles.push({
      time: londonNext,
      open: 3604,
      high: 3608,
      low: 3602,
      close: 3607,
      volume: 180,
    });
    candles.push({
      time: londonNext + 1800,
      open: 3607,
      high: 3609,
      low: 3605,
      close: 3608,
      volume: 140,
    });

    const sess = analyzeTradingSession(candles);
    expect(sess.activeSession).toBe('LONDON_KILLZONE');
    expect(sess.isKillzone).toBe(true);
    expect(sess.asianHigh).toBe(3610);
    expect(sess.asianLow).toBe(3600);
    expect(sess.asianSweep).toBe('SWEPT_LOW_BULLISH');
  });

  it('blocks Discipline Gate during CRITICAL_SHOCK or low R:R', () => {
    const regime = {
      regime: 'VOLATILITY_SHOCK' as const,
      adx: 32,
      plusDi: 30,
      minusDi: 12,
      atr: 8,
      atrZScore: 2.8,
      volatilityState: 'CRITICAL_SHOCK' as const,
      barsConfirmed: 1,
      recommendedStrategyEn: 'Pause',
      recommendedStrategyAr: 'إيقاف',
    };
    const session = analyzeTradingSession(makeTrendingCandles(10));
    const gate = evaluateDisciplineGate({
      symbol: 'XAUUSD',
      setup: {
        side: 'BUY',
        entry: 3600,
        stopLoss: 3590,
        tp1: 3610,
        tp2: 3612, // low R:R = 1.2
        riskReward: 1.2,
        entryRationaleAr: '',
        entryRationaleEn: '',
        stopRationaleAr: '',
        stopRationaleEn: '',
        tp1RationaleAr: '',
        tp1RationaleEn: '',
        tp2RationaleAr: '',
        tp2RationaleEn: '',
      },
      regime,
      session,
      htfBias: null,
      confluence: 75,
      hasDoublePattern: true,
    });
    expect(gate.approved).toBe(false);
    expect(gate.blockedReasonEn).toContain('shock');
  });

  it('computes Gold standard lots and scales risk down 50% in HIGH_VOLATILITY', () => {
    const normal = calculatePositionSize({
      symbol: 'XAUUSD',
      accountEquity: 10000,
      riskPercent: 1,
      entry: 3600,
      stopLoss: 3590, // $10 stop
      tp1: 3610,
      tp2: 3620,
      volatilityState: 'NORMAL',
    });
    expect(normal.dollarRisk).toBe(100);
    expect(normal.units).toBe(10); // 10 oz
    expect(normal.goldLots).toBe(0.1); // 0.10 standard lot (100 oz/lot)
    expect(normal.tp2ProfitUsd).toBe(200);

    const highVol = calculatePositionSize({
      symbol: 'XAUUSD',
      accountEquity: 10000,
      riskPercent: 1,
      entry: 3600,
      stopLoss: 3590,
      tp1: 3610,
      tp2: 3620,
      volatilityState: 'HIGH_VOLATILITY',
    });
    expect(highVol.volatilityMultiplier).toBe(0.5);
    expect(highVol.dollarRisk).toBe(50);
    expect(highVol.goldLots).toBe(0.05);
    expect(highVol.actualRiskPercent).toBe(0.5);
    expect(highVol.minLotTooWide).toBe(false);
    expect(highVol.costPctOf1R).toBeGreaterThan(0);

    // Small account with wide stop -> floors to 0 lot and flags minLotTooWide
    const tinyAcct = calculatePositionSize({
      symbol: 'XAUUSD',
      accountEquity: 1000,
      riskPercent: 0.5, // $5 budget
      entry: 3600,
      stopLoss: 3591, // $9 stop (0.01 lot would risk $9 > $5!)
      tp1: 3611,
      tp2: 3618,
      volatilityState: 'NORMAL',
    });
    expect(tinyAcct.goldLots).toBe(0);
    expect(tinyAcct.dollarRisk).toBe(0);
    expect(tinyAcct.budgetRiskUsd).toBe(5);
    expect(tinyAcct.minLotTooWide).toBe(true);
    expect(tinyAcct.costPctOf1R).toBeCloseTo(1.78, 1);
  });

  it('filters active strategy modules by asset, regime, and enabled flag', () => {
    const goldActive = selectActiveStrategies(BUILTIN_STRATEGIES, {
      symbol: 'XAUUSD',
      regime: 'RANGING',
      maxCount: 10,
    });
    expect(goldActive.some((s) => s.id === 'gold-asian-sweep')).toBe(true);
    expect(goldActive.some((s) => s.id === 'btc-crypto-regime')).toBe(false);

    const btcActive = selectActiveStrategies(BUILTIN_STRATEGIES, {
      symbol: 'BTCUSDT',
      regime: 'TRENDING_BULL',
      maxCount: 10,
    });
    expect(btcActive.some((s) => s.id === 'btc-crypto-regime')).toBe(true);
    expect(btcActive.some((s) => s.id === 'gold-asian-sweep')).toBe(false);
    expect(btcActive.some((s) => s.id === 'db-fvg-reversal')).toBe(false); // RANGING only
  });
});
