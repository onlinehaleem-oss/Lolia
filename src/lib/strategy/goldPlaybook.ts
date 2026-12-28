import type { Candle, SymbolId } from '@/lib/market/types';
import type { HtfBiasSnapshot, RegimeSnapshot, SessionSnapshot } from './types';

export interface EmaPoint {
  time: number;
  value: number;
}

export function computeEmaSeries(candles: Candle[], period: number): EmaPoint[] {
  if (candles.length === 0) return [];
  const k = 2 / (period + 1);
  const out: EmaPoint[] = [];
  let ema = candles[0].close;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (i < period && i === period - 1) {
      // Seed EMA with exact SMA once `period` bars are available
      ema = candles.slice(0, period).reduce((acc, b) => acc + b.close, 0) / period;
    } else {
      ema = i === 0 ? c.close : c.close * k + ema * (1 - k);
    }
    out.push({
      time: c.time,
      value: Number(ema.toFixed(c.close >= 10 ? 2 : 4)),
    });
  }
  return out;
}

export function computeHtfBias(
  htfCandles: Candle[],
  timeframe: '1h' | '4h' | '1d' = '1h',
): HtfBiasSnapshot {
  const closed = htfCandles.length >= 12 ? htfCandles.slice(0, -1) : htfCandles;
  if (closed.length < 10) {
    const last = closed[closed.length - 1]?.close ?? 0;
    return {
      timeframe,
      bias: 'RANGING',
      ema20: last,
      ema50: last,
      lastClose: last,
    };
  }

  const ema20Arr = computeEmaSeries(closed, 20);
  const ema50Arr = computeEmaSeries(closed, 50);
  const lastClose = closed[closed.length - 1].close;
  const ema20 = ema20Arr[ema20Arr.length - 1].value;
  const ema50 = ema50Arr[ema50Arr.length - 1].value;

  let bias: 'BULLISH' | 'BEARISH' | 'RANGING' = 'RANGING';
  const spreadPct = Math.abs(ema20 - ema50) / Math.max(lastClose, 0.0001) * 100;

  if (ema20 > ema50 && lastClose >= ema20 && spreadPct >= 0.05) {
    bias = 'BULLISH';
  } else if (ema20 < ema50 && lastClose <= ema20 && spreadPct >= 0.05) {
    bias = 'BEARISH';
  }

  return {
    timeframe,
    bias,
    ema20,
    ema50,
    lastClose: Number(lastClose.toFixed(2)),
  };
}

export function selectActiveStrategyLabel(params: {
  symbol: SymbolId;
  regime: RegimeSnapshot;
  session: SessionSnapshot;
  hasDoublePattern: boolean;
  hasFvg: boolean;
}): { ar: string; en: string } {
  const { symbol, regime, session, hasDoublePattern, hasFvg } = params;

  if (regime.volatilityState === 'CRITICAL_SHOCK') {
    return {
      ar: 'حماية رأس المال · صدمة تقلب',
      en: 'Volatility Shock · Protection Mode',
    };
  }

  if (symbol === 'XAUUSD' && session.asianSweep !== 'NONE') {
    return {
      ar: 'سحب سيولة آسيا × CHoCH (استراتيجية الذهب)',
      en: 'Gold Asian Liquidity Sweep × CHoCH',
    };
  }

  if (hasDoublePattern && hasFvg) {
    return {
      ar: 'القاع/القمة المزدوجة × FVG',
      en: 'Double Zone × FVG Reversal',
    };
  }

  if (
    regime.regime === 'TRENDING_BULL' ||
    regime.regime === 'TRENDING_BEAR'
  ) {
    return {
      ar: symbol === 'BTCUSDT' ? 'استمرار اتجاه بيتكوين × FVG' : 'استمرار اتجاه SMC × FVG',
      en: symbol === 'BTCUSDT' ? 'BTC Trend Continuation × FVG' : 'SMC Trend Continuation × FVG',
    };
  }

  return {
    ar: 'رادار الهيكل والسيولة · انتظار التأكيد',
    en: 'SMC Liquidity Radar · Awaiting Trigger',
  };
}
