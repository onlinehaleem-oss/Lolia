import type {
  Candle,
  GoldFeedSource,
  MarketFeedResponse,
  SymbolId,
  Timeframe,
} from './types';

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

const YAHOO_RANGE_MAP: Record<Timeframe, { interval: string; range: string; stepSec: number }> = {
  '1m': { interval: '1m', range: '5d', stepSec: 60 },
  '5m': { interval: '5m', range: '5d', stepSec: 300 },
  '15m': { interval: '15m', range: '1mo', stepSec: 900 },
  '1h': { interval: '1h', range: '3mo', stepSec: 3600 },
  '4h': { interval: '1h', range: '6mo', stepSec: 14400 },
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

export function isGoldWeekendUtc(unixSecOrMs: number, isMs = false): boolean {
  const date = new Date(isMs ? unixSecOrMs : unixSecOrMs * 1000);
  const utcDay = date.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
  const utcHour = date.getUTCHours();
  if (utcDay === 6) return true;
  if (utcDay === 5 && utcHour >= 22) return true;
  if (utcDay === 0 && utcHour < 23) return true;
  return false;
}

export function isSyntheticBarcodeCandles(candles: Candle[]): boolean {
  const sample = candles.slice(-20);
  if (sample.length < 8) return false;

  const openCounts = new Map<string, number>();
  const uniqueHighs = new Set<string>();
  const uniqueLows = new Set<string>();

  for (const c of sample) {
    const oKey = c.open.toFixed(2);
    openCounts.set(oKey, (openCounts.get(oKey) ?? 0) + 1);
    uniqueHighs.add(c.high.toFixed(2));
    uniqueLows.add(c.low.toFixed(2));
  }

  const maxOpenCount = Math.max(...openCounts.values());
  const mostCommonOpenRatio = maxOpenCount / sample.length;

  return mostCommonOpenRatio >= 0.65 || (uniqueHighs.size <= 2 && uniqueLows.size <= 2);
}

export function isGoldMarketClosed(
  lastBarTimeSec: number,
  nowMs = Date.now(),
): boolean {
  if (isGoldWeekendUtc(nowMs, true)) return true;

  // Holiday / stale bar guard (> 90 minutes old)
  const ageSec = nowMs / 1000 - lastBarTimeSec;
  if (lastBarTimeSec > 0 && ageSec > 5400) return true;

  return false;
}

export function resampleCandlesTo4h(hourlyCandles: Candle[]): Candle[] {
  const sorted = [...hourlyCandles].sort((a, b) => a.time - b.time);
  const buckets = new Map<number, Candle>();

  for (const c of sorted) {
    const bucketTime = Math.floor(c.time / 14400) * 14400;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }

  return Array.from(buckets.values()).map((c) => ({
    time: c.time,
    open: Number(c.open.toFixed(2)),
    high: Number(c.high.toFixed(2)),
    low: Number(c.low.toFixed(2)),
    close: Number(c.close.toFixed(2)),
    volume: Number(c.volume.toFixed(2)),
  }));
}

export function parseYahooComexCandles(
  payload: unknown,
  timeframe: Timeframe,
  limit: number,
): { candles: Candle[]; regularMarketPrice: number | null } {
  const root = payload as {
    chart?: {
      result?: Array<{
        meta?: { regularMarketPrice?: number };
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            open?: Array<number | null>;
            high?: Array<number | null>;
            low?: Array<number | null>;
            close?: Array<number | null>;
            volume?: Array<number | null>;
          }>;
        };
      }>;
    };
  };

  const result = root?.chart?.result?.[0];
  const timestamps = result?.timestamp ?? [];
  const quote = result?.indicators?.quote?.[0];
  const regPrice =
    typeof result?.meta?.regularMarketPrice === 'number' &&
    Number.isFinite(result.meta.regularMarketPrice)
      ? Number(result.meta.regularMarketPrice.toFixed(2))
      : null;

  if (!quote || timestamps.length === 0) {
    return { candles: [], regularMarketPrice: regPrice };
  }

  const parsed: Candle[] = [];
  const seenTimes = new Set<number>();

  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i];
    const o = quote.open?.[i];
    const h = quote.high?.[i];
    const l = quote.low?.[i];
    const c = quote.close?.[i];
    const v = quote.volume?.[i] ?? 0;

    if (
      typeof t !== 'number' ||
      !Number.isFinite(t) ||
      typeof o !== 'number' ||
      typeof h !== 'number' ||
      typeof l !== 'number' ||
      typeof c !== 'number' ||
      !Number.isFinite(o) ||
      !Number.isFinite(h) ||
      !Number.isFinite(l) ||
      !Number.isFinite(c) ||
      o <= 0 ||
      h <= 0 ||
      l <= 0 ||
      c <= 0
    ) {
      continue;
    }

    if (seenTimes.has(t)) continue;
    seenTimes.add(t);

    const open = Number(o.toFixed(2));
    const close = Number(c.toFixed(2));
    const high = Number(Math.max(open, close, h).toFixed(2));
    const low = Number(Math.min(open, close, l).toFixed(2));
    const volume = typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;

    parsed.push({ time: t, open, high, low, close, volume });
  }

  parsed.sort((a, b) => a.time - b.time);

  // Strip Yahoo's unaligned trailing 0-volume flat settlement tick (e.g. 18:44:57 on 1h)
  const rawStepSec = timeframe === '4h' ? 3600 : YAHOO_RANGE_MAP[timeframe].stepSec;
  while (parsed.length > 1) {
    const last = parsed[parsed.length - 1];
    const isFlat = last.open === last.high && last.high === last.low && last.low === last.close;
    const unaligned = last.time % rawStepSec !== 0;
    if (isFlat && last.volume === 0 && unaligned) {
      parsed.pop();
    } else {
      break;
    }
  }

  const finalBars = timeframe === '4h' ? resampleCandlesTo4h(parsed) : parsed;
  return {
    candles: finalBars.slice(-limit),
    regularMarketPrice: regPrice,
  };
}

export async function fetchYahooComexGoldCandles(
  timeframe: Timeframe,
  limit = 180,
): Promise<MarketFeedResponse> {
  const cfg = YAHOO_RANGE_MAP[timeframe];
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=${cfg.interval}&range=${cfg.range}`;

  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0',
    },
    signal: AbortSignal.timeout(8_000),
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`Yahoo COMEX GC=F HTTP ${res.status}`);
  }

  const payload = (await res.json()) as unknown;
  const { candles } = parseYahooComexCandles(payload, timeframe, limit);

  if (candles.length === 0) {
    throw new Error('No valid candles returned from COMEX GC=F');
  }

  const lastBar = candles[candles.length - 1];
  const marketClosed = isGoldMarketClosed(lastBar.time);

  return {
    symbol: 'XAUUSD',
    timeframe,
    provider: 'yahoo-comex',
    feedLabel: marketClosed
      ? 'GOLD · COMEX GC=F (CLOSED)'
      : 'GOLD · COMEX GC=F LIVE',
    wsUrl: null,
    candles,
    lastPrice: lastBar.close,
    changePercent: computeChangePercent(candles),
    updatedAt: Date.now(),
    marketClosed,
    goldSource: 'comex',
  };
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
    signal: AbortSignal.timeout(8_000),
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
        : 'XAUUSD · PAXG 24/7'),
    wsUrl,
    candles,
    lastPrice,
    changePercent: computeChangePercent(candles),
    updatedAt: Date.now(),
    marketClosed: false,
    ...(symbol === 'XAUUSD' ? { goldSource: 'paxg' as const } : {}),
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
    signal: AbortSignal.timeout(8_000),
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

  const candles: Candle[] = [...body.values]
    .reverse()
    .map((v) => {
      const iso = v.datetime.includes('T')
        ? v.datetime
        : `${v.datetime.replace(' ', 'T')}Z`;
      const o = Number(Number(v.open).toFixed(2));
      const c = Number(Number(v.close).toFixed(2));
      const hRaw = Number(Number(v.high).toFixed(2));
      const lRaw = Number(Number(v.low).toFixed(2));
      return {
        time: Math.floor(new Date(iso).getTime() / 1000),
        open: o,
        high: Math.max(o, c, hRaw),
        low: Math.min(o, c, lRaw),
        close: c,
        volume: Number(v.volume ?? 0),
      };
    })
    .filter((c) => !isGoldWeekendUtc(c.time, false));

  if (candles.length < 10 || isSyntheticBarcodeCandles(candles)) {
    throw new Error('Twelve Data returned synthetic closed-market barcode bars');
  }

  const lastBar = candles[candles.length - 1];
  const marketClosed = isGoldMarketClosed(lastBar.time);

  return {
    symbol: 'XAUUSD',
    timeframe,
    provider: 'twelve-data',
    feedLabel: marketClosed ? 'XAU/USD · SPOT (CLOSED)' : 'XAU/USD · SPOT LIVE',
    wsUrl: null,
    candles,
    lastPrice: lastBar.close,
    changePercent: computeChangePercent(candles),
    updatedAt: Date.now(),
    marketClosed,
    goldSource: 'comex',
  };
}

export async function getMarketCandles(
  symbol: SymbolId,
  timeframe: Timeframe,
  limit = 180,
  options?: { goldSource?: GoldFeedSource; preferSpot?: boolean },
): Promise<MarketFeedResponse> {
  const safeLimit = Math.min(Math.max(limit, 30), 1000);
  const requestedGoldSource: GoldFeedSource = options?.goldSource ?? 'comex';
  const useSpot =
    symbol === 'XAUUSD' &&
    requestedGoldSource !== 'paxg' &&
    options?.preferSpot === true &&
    safeLimit <= 250 &&
    !isGoldWeekendUtc(Date.now(), true) &&
    Boolean(process.env.TWELVE_DATA_API_KEY);
  const cacheKey =
    symbol === 'XAUUSD'
      ? `${symbol}:${timeframe}:${safeLimit}:${requestedGoldSource}:${useSpot ? 'spot' : 'comex'}`
      : `${symbol}:${timeframe}:${safeLimit}`;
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

  // Explicit PAXG 24/7 crypto proxy mode
  if (requestedGoldSource === 'paxg') {
    const paxg = await fetchBinanceVisionCandles(
      'PAXGUSDT',
      'XAUUSD',
      timeframe,
      safeLimit,
      'XAUUSD · PAXG 24/7',
    );
    setCached(cacheKey, paxg, binanceTtl);
    return paxg;
  }

  // Credit-safe Twelve Data Spot XAU/USD (ONLY when preferSpot=true, 60s cache -> <= 1 credit/min)
  if (useSpot) {
    try {
      const spot = await fetchTwelveDataGoldCandles(timeframe, safeLimit);
      setCached(cacheKey, spot, 60_000);
      return spot;
    } catch {
      // Fall through cleanly to unlimited COMEX GC=F on rate limit or outage
    }
  }

  try {
    const comex = await fetchYahooComexGoldCandles(timeframe, safeLimit);
    const comexTtl =
      safeLimit > 250 ? 60_000 : comex.marketClosed ? 30_000 : 5_000;
    setCached(cacheKey, comex, comexTtl);
    return comex;
  } catch {
    const fallback = await fetchBinanceVisionCandles(
      'PAXGUSDT',
      'XAUUSD',
      timeframe,
      safeLimit,
      'XAUUSD · PAXG 24/7 (Fallback)',
    );
    setCached(cacheKey, fallback, binanceTtl);
    return fallback;
  }
}
