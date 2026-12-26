import type { HtfBiasSnapshot } from '@/lib/strategy/types';

export type SymbolId = 'XAUUSD' | 'BTCUSDT';
export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h';

export interface Candle {
  time: number; // Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketFeedResponse {
  symbol: SymbolId;
  timeframe: Timeframe;
  provider: 'binance-vision' | 'twelve-data';
  feedLabel: string;
  wsUrl: string | null;
  candles: Candle[];
  htfBias?: HtfBiasSnapshot | null;
  lastPrice: number;
  changePercent: number;
  updatedAt: number;
}
