import type { Candle } from '@/lib/market/types';
import type { MarketRegime, RegimeSnapshot, VolatilityState } from './types';

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function classifyVolatilityState(zScore: number): VolatilityState {
  if (zScore >= 2.0) return 'CRITICAL_SHOCK';
  if (zScore >= 1.3) return 'HIGH_VOLATILITY';
  return 'NORMAL';
}

function strategyForRegime(regime: MarketRegime): { en: string; ar: string } {
  switch (regime) {
    case 'TRENDING_BULL':
      return {
        en: 'Trend Breakout + Bullish FVG Pullback',
        ar: 'اتجاه صاعد · انتظار ارتداد FVG للشراء',
      };
    case 'TRENDING_BEAR':
      return {
        en: 'Trend Continuation + Bearish FVG Retest',
        ar: 'اتجاه هابط · ارتداد FVG للبيع أو كسر انعكاسي',
      };
    case 'VOLATILITY_SHOCK':
      return {
        en: 'Capital Protection · Volatility Shock Pause',
        ar: 'حماية رأس المال · إيقاف مؤقت (صدمة تقلب)',
      };
    default:
      return {
        en: 'Liquidity Sweep + Double Bottom/Top Reversal',
        ar: 'نطاق عرضي · سحب سيولة وانعكاس قاع/قمة مزدوجة',
      };
  }
}

/**
 * Ported from HimanshuJ16/algo-trading-skills:
 * `regime-detection-for-strategy-switching` + `adaptive-execution-under-volatility-spikes`
 *
 * Uses CLOSED bars only when `excludeFormingBar` is true and history allows.
 * Fast volatility shock detector is un-hysteresed for capital protection.
 * Trend vs Range transitions apply true causal 3-bar hysteresis (ADX >= 25 enter / < 20 exit).
 */
export function detectMarketRegime(
  candles: Candle[],
  excludeFormingBar = true,
  period = 14,
  hysteresisBars = 3,
): RegimeSnapshot {
  const closed =
    excludeFormingBar && candles.length >= 9
      ? candles.slice(0, -1)
      : candles;

  if (closed.length < 2) {
    const strat = strategyForRegime('RANGING');
    return {
      regime: 'RANGING',
      adx: 0,
      plusDi: 0,
      minusDi: 0,
      atr: 0,
      atrZScore: 0,
      volatilityState: 'NORMAL',
      barsConfirmed: 0,
      recommendedStrategyEn: strat.en,
      recommendedStrategyAr: strat.ar,
    };
  }

  const trs: number[] = [];
  const plusDms: number[] = [];
  const minusDms: number[] = [];

  for (let i = 1; i < closed.length; i++) {
    const cur = closed[i];
    const prev = closed[i - 1];
    const upMove = cur.high - prev.high;
    const downMove = prev.low - cur.low;
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close),
    );
    trs.push(tr);
    plusDms.push(upMove > downMove && upMove > 0 ? upMove : 0);
    minusDms.push(downMove > upMove && downMove > 0 ? downMove : 0);
  }

  if (trs.length < period) {
    const simpleAtr = trs.reduce((a, b) => a + b, 0) / Math.max(trs.length, 1);
    const strat = strategyForRegime('RANGING');
    return {
      regime: 'RANGING',
      adx: 16,
      plusDi: 20,
      minusDi: 20,
      atr: round2(simpleAtr),
      atrZScore: 0,
      volatilityState: 'NORMAL',
      barsConfirmed: 1,
      recommendedStrategyEn: strat.en,
      recommendedStrategyAr: strat.ar,
    };
  }

  // Wilder smoothing — include initial period-bar DX (fixes off-by-one)
  let smoothTr = trs.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothPlusDm = plusDms.slice(0, period).reduce((a, b) => a + b, 0);
  let smoothMinusDm = minusDms.slice(0, period).reduce((a, b) => a + b, 0);

  let lastAtr = smoothTr / period;
  let lastPlusDi = smoothTr > 0 ? (smoothPlusDm / smoothTr) * 100 : 0;
  let lastMinusDi = smoothTr > 0 ? (smoothMinusDm / smoothTr) * 100 : 0;
  const initSum = lastPlusDi + lastMinusDi;
  const dxSeries: number[] = [
    initSum > 0 ? (Math.abs(lastPlusDi - lastMinusDi) / initSum) * 100 : 0,
  ];

  for (let i = period; i < trs.length; i++) {
    smoothTr = smoothTr - smoothTr / period + trs[i];
    smoothPlusDm = smoothPlusDm - smoothPlusDm / period + plusDms[i];
    smoothMinusDm = smoothMinusDm - smoothMinusDm / period + minusDms[i];

    lastAtr = smoothTr / period;
    lastPlusDi = smoothTr > 0 ? (smoothPlusDm / smoothTr) * 100 : 0;
    lastMinusDi = smoothTr > 0 ? (smoothMinusDm / smoothTr) * 100 : 0;
    const diSum = lastPlusDi + lastMinusDi;
    dxSeries.push(diSum > 0 ? (Math.abs(lastPlusDi - lastMinusDi) / diSum) * 100 : 0);
  }

  // Smooth DX into ADX series
  let adxSeries: number[] = [];
  if (dxSeries.length >= period) {
    let adx = dxSeries.slice(0, period).reduce((a, b) => a + b, 0) / period;
    adxSeries.push(adx);
    for (let i = period; i < dxSeries.length; i++) {
      adx = (adx * (period - 1) + dxSeries[i]) / period;
      adxSeries.push(adx);
    }
  } else {
    adxSeries = [dxSeries.reduce((a, b) => a + b, 0) / Math.max(dxSeries.length, 1)];
  }

  const lastAdx = adxSeries[adxSeries.length - 1] ?? 0;

  // ATR volatility z-score using prior 20 bars vs latest closed bar TR
  const lookback = trs.slice(-Math.min(21, trs.length), -1);
  let atrZScore = 0;
  if (lookback.length >= 10) {
    const mean = lookback.reduce((a, b) => a + b, 0) / lookback.length;
    const variance =
      lookback.reduce((a, b) => a + (b - mean) ** 2, 0) / lookback.length;
    const std = Math.sqrt(variance);
    const lastTr = trs[trs.length - 1];
    const effectiveStd = std > mean * 0.01 ? std : Math.max(mean * 0.15, 0.000001);
    atrZScore = Math.max(-5, Math.min(8, (lastTr - mean) / effectiveStd));
  }

  const volatilityState = classifyVolatilityState(atrZScore);

  let confirmedRegime: MarketRegime = 'RANGING';
  let barsConfirmed = 1;

  if (volatilityState === 'CRITICAL_SHOCK') {
    confirmedRegime = 'VOLATILITY_SHOCK';
    barsConfirmed = 1;
  } else {
    // True causal hysteresis walk:
    // - RANGING -> TRENDING requires `hysteresisBars` consecutive bars >= 25
    // - TRENDING -> RANGING requires `hysteresisBars` consecutive bars < 20
    // - Deadband [20, 25) preserves the prior confirmed state
    let isTrending = false;
    let streak = 0;
    let trendBars = 0;
    let rangeBars = 0;

    for (let k = 0; k < adxSeries.length; k++) {
      const v = adxSeries[k];
      if (!isTrending) {
        if (v >= 25) {
          trendBars++;
          if (trendBars >= hysteresisBars) {
            isTrending = true;
            streak = trendBars;
            rangeBars = 0;
          } else {
            streak++;
          }
        } else {
          trendBars = 0;
          streak++;
        }
      } else {
        if (v < 20) {
          rangeBars++;
          if (rangeBars >= hysteresisBars) {
            isTrending = false;
            streak = rangeBars;
            trendBars = 0;
          } else {
            streak++;
          }
        } else {
          rangeBars = 0;
          streak++;
        }
      }
    }

    if (isTrending) {
      confirmedRegime = lastPlusDi >= lastMinusDi ? 'TRENDING_BULL' : 'TRENDING_BEAR';
    } else {
      confirmedRegime = 'RANGING';
    }
    barsConfirmed = Math.max(1, streak);
  }

  const strat = strategyForRegime(confirmedRegime);

  return {
    regime: confirmedRegime,
    adx: round2(lastAdx),
    plusDi: round2(lastPlusDi),
    minusDi: round2(lastMinusDi),
    atr: round2(lastAtr),
    atrZScore: round2(atrZScore),
    volatilityState,
    barsConfirmed,
    recommendedStrategyEn: strat.en,
    recommendedStrategyAr: strat.ar,
  };
}
