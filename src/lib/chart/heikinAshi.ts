import type { Candle, Timeframe } from '@/lib/market/types';

export function timeframeToSeconds(tf: Timeframe): number {
  switch (tf) {
    case '1m':
      return 60;
    case '5m':
      return 300;
    case '15m':
      return 900;
    case '1h':
      return 3600;
    case '4h':
      return 14400;
  }
}

export function formatCandleCountdown(tf: Timeframe, nowMs = Date.now()): string {
  const periodSec = timeframeToSeconds(tf);
  const nowSec = Math.floor(nowMs / 1000);
  const rem = periodSec - (nowSec % periodSec);
  const h = Math.floor(rem / 3600);
  const m = Math.floor((rem % 3600) / 60);
  const s = rem % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

export function toNextHeikinAshi(prevHa: Candle | null, raw: Candle): Candle {
  const haClose = (raw.open + raw.high + raw.low + raw.close) / 4;
  const haOpen = prevHa
    ? (prevHa.open + prevHa.close) / 2
    : (raw.open + raw.close) / 2;
  const haHigh = Math.max(raw.high, haOpen, haClose);
  const haLow = Math.min(raw.low, haOpen, haClose);

  return {
    time: raw.time,
    open: haOpen,
    high: haHigh,
    low: haLow,
    close: haClose,
    volume: raw.volume,
  };
}

export function toHeikinAshi(candles: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < candles.length; i++) {
    const prev = i > 0 ? out[i - 1] : null;
    out.push(toNextHeikinAshi(prev, candles[i]));
  }
  return out;
}
