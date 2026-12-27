import type { Candle, MarketFeedResponse, SymbolId, Timeframe } from './types';

interface CacheEntry {
  data: MarketFeedResponse;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

const TWELVE_DATA_INTERVAL_MAP: Record<Timeframe, string> = {
  '1m': '1min',
  '5m': '5min',
  '15m': '15min',
  '1h': '1h',
  '4h': '4h',
};

function computeChangePercent(candles: Candle[]): number {
  if (candles.length < 2) return 0;
  const first = candles[0].open;
  const last = candles[candles.length - 1].close;
  if (first === 0) return 0;
  return Number((((last - first) / first) * 100).toFixed(2));
}

function getCached(key: string): MarketFeedResponse | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

function setCached(key: string, data: MarketFeedResponse, ttlMs: number): void {
  cache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

export async function fetchBinanceVisionCandles(
  pair: 'BTCUSDT' | 'PAXGUSDT',
  symbol: SymbolId,
  timeframe: Timeframe,
  limit = 100,
  feedLabelOverride?: string,
): Promise<MarketFeedResponse> {
  const url = `https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=${timeframe}&limit=${limit}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`Binance Vision HTTP ${res.status} for ${pair}`);
  }

  const raw = (await res.json()) as Array<[
    number,
    string,
    string,
    string,
    string,
    string,
    ...unknown[],
  ]>;

  const candles: Candle[] = raw.map((row) => ({
    time: Math.floor(row[0] / 1000),
    open: Number(row[1]),
    high: Number(row[2]),
    low: Number(row[3]),
    close: Number(row[4]),
    volume: Number(row[5]),
  }));

  if (candles.length === 0) {
    throw new Error(`No candles returned from Binance Vision for ${pair}`);
  }

  const lastPrice = candles[candles.length - 1].close;
  const streamPair = pair.toLowerCase();
  const wsUrl = `wss://data-stream.binance.vision/stream?streams=${streamPair}@aggTrade/${streamPair}@kline_${timeframe}`;

  return {
    symbol,
    timeframe,
    provider: 'binance-vision',
    feedLabel:
      feedLabelOverride ??
      (symbol === 'BTCUSDT'
        ? 'BTC/USDT · BINANCE LIVE'
        : 'XAUUSD · PAXG LIVE 24/7'),
    wsUrl,
    candles,
    lastPrice,
    changePercent: computeChangePercent(candles),
    updatedAt: Date.now(),
  };
}

export async function fetchTwelveDataGoldCandles(
  timeframe: Timeframe,
  limit = 100,
): Promise<MarketFeedResponse> {
  const apiKey = process.env.TWELVE_DATA_API_KEY;
  if (!apiKey) {
    throw new Error('TWELVE_DATA_API_KEY is not configured');
  }

  const interval = TWELVE_DATA_INTERVAL_MAP[timeframe];
  const url = `https://api.twelvedata.com/time_series?symbol=XAU/USD&interval=${interval}&outputsize=${limit}&timezone=UTC&apikey=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`Twelve Data HTTP ${res.status}`);
  }

  const body = (await res.json()) as {
    status?: string;
    message?: string;
    values?: Array<{
      datetime: string;
      open: string;
      high: string;
      low: string;
      close: string;
      volume?: string;
    }>;
  };

  if (body.status === 'error' || !body.values || body.values.length === 0) {
    throw new Error(body.message || 'Twelve Data returned no values');
  }

  // Twelve Data returns newest first; reverse into chronological order
  const candles: Candle[] = [...body.values].reverse().map((v) => {
    const iso = v.datetime.includes('T') ? v.datetime : `${v.datetime.replace(' ', 'T')}Z`;
    return {
      time: Math.floor(new Date(iso).getTime() / 1000),
      open: Number(v.open),
      high: Number(v.high),
      low: Number(v.low),
      close: Number(v.close),
      volume: Number(v.volume ?? 0),
    };
  });

  const lastPrice = candles[candles.length - 1].close;

  return {
    symbol: 'XAUUSD',
    timeframe,
    provider: 'twelve-data',
    feedLabel: 'XAU/USD · SPOT LIVE',
    wsUrl: null,
    candles,
    lastPrice,
    changePercent: computeChangePercent(candles),
    updatedAt: Date.now(),
  };
}

export async function getMarketCandles(
  symbol: SymbolId,
  timeframe: Timeframe,
  limit = 180,
): Promise<MarketFeedResponse> {
  const safeLimit = Math.min(Math.max(limit, 30), 1000);
  const cacheKey = `${symbol}:${timeframe}:${safeLimit}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;
  const binanceTtl = safeLimit > 250 ? 60_000 : 5_000;

  if (symbol === 'BTCUSDT') {
    const data = await fetchBinanceVisionCandles(
      'BTCUSDT',
      'BTCUSDT',
      timeframe,
      safeLimit,
    );
    setCached(cacheKey, data, binanceTtl);
    return data;
  }

  // XAUUSD: prefer Twelve Data Spot when key is present; gracefully fall back to PAXGUSDT 24/7
  if (process.env.TWELVE_DATA_API_KEY) {
    try {
      const spot = await fetchTwelveDataGoldCandles(timeframe, safeLimit);
      setCached(cacheKey, spot, safeLimit > 250 ? 60_000 : 30_000);
      return spot;
    } catch {
      const fallback = await fetchBinanceVisionCandles(
        'PAXGUSDT',
        'XAUUSD',
        timeframe,
        safeLimit,
        'XAUUSD · PAXG LIVE 24/7 (Fallback)',
      );
      setCached(cacheKey, fallback, binanceTtl);
      return fallback;
    }
  }

  const gold = await fetchBinanceVisionCandles(
    'PAXGUSDT',
    'XAUUSD',
    timeframe,
    safeLimit,
  );
  setCached(cacheKey, gold, binanceTtl);
  return gold;
}
