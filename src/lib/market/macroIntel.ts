import type { SymbolId } from './types';
import { getMarketCandles } from './providers';
import { computeHtfBias } from '@/lib/strategy/goldPlaybook';

export interface NewsEventItem {
  title: string;
  country: string;
  timeIso: string;
  minutesUntil: number;
  impact: 'HIGH';
  forecast?: string;
  previous?: string;
  source: 'forex-factory' | 'fxtrusts';
}

export interface NewsFilterSnapshot {
  blackoutActive: boolean;
  activeEvent: NewsEventItem | null;
  nextEvent: NewsEventItem | null;
  upcoming: NewsEventItem[];
  statusAr: string;
  statusEn: string;
}

export interface GoldMacroSnapshot {
  dxyPrice: number | null;
  dxyChangePercent: number | null;
  dxyBias: 'UP' | 'DOWN' | 'FLAT';
  comexGoldPrice: number | null;
  paxgSpreadPercent: number | null;
}

export type BtcFlowSignal =
  | 'BUYERS_DOMINANT'
  | 'SELLERS_DOMINANT'
  | 'CROWDED_LONG'
  | 'CROWDED_SHORT'
  | 'NEUTRAL';

export interface BtcDerivativesSnapshot {
  fundingRatePercent: number | null;
  nextFundingTime: number | null;
  openInterestBtc: number | null;
  takerBuySellRatio: number | null;
  flowSignal: BtcFlowSignal;
  noteAr: string;
  noteEn: string;
}

export interface MtfBiasItem {
  timeframe: '5m' | '15m' | '1h' | '4h';
  bias: 'BULLISH' | 'BEARISH' | 'RANGING';
}

export interface MacroIntelResponse {
  symbol: SymbolId;
  updatedAt: number;
  news: NewsFilterSnapshot;
  goldMacro: GoldMacroSnapshot | null;
  btcDerivatives: BtcDerivativesSnapshot | null;
  mtfMatrix: MtfBiasItem[];
}

interface RawEvent {
  title: string;
  country: string;
  timeMs: number;
  forecast?: string;
  previous?: string;
  source: 'forex-factory' | 'fxtrusts';
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const rawNewsCache: { entry: CacheEntry<RawEvent[]> | null } = { entry: null };
const goldMacroCache: { entry: CacheEntry<GoldMacroSnapshot> | null } = { entry: null };
const btcDerivCache: { entry: CacheEntry<BtcDerivativesSnapshot> | null } = { entry: null };
const mtfCache = new Map<string, CacheEntry<MtfBiasItem[]>>();

function resolveNy0830UtcMs(dateStr: string): number {
  // DST-safe: 08:30 America/New_York is 12:30 UTC in EDT (-4) and 13:30 UTC in EST (-5)
  const probe = new Date(`${dateStr}T12:30:00Z`);
  const nyParts = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/New_York',
  }).formatToParts(probe);
  const nyHour = Number(nyParts.find((p) => p.type === 'hour')?.value ?? 8) % 24;
  return nyHour === 8
    ? Date.parse(`${dateStr}T12:30:00Z`)
    : Date.parse(`${dateStr}T13:30:00Z`);
}

export function evaluateNewsBlackout(
  events: RawEvent[],
  nowMs = Date.now(),
  windowMinutes = 30,
): NewsFilterSnapshot {
  const usdHigh = events
    .filter((e) => e.country.toUpperCase() === 'USD' && Number.isFinite(e.timeMs))
    .map<NewsEventItem>((e) => ({
      title: e.title,
      country: 'USD',
      timeIso: new Date(e.timeMs).toISOString(),
      minutesUntil: Math.round((e.timeMs - nowMs) / 60_000),
      impact: 'HIGH',
      forecast: e.forecast,
      previous: e.previous,
      source: e.source,
    }))
    .sort((a, b) => a.minutesUntil - b.minutesUntil);

  const activeEvent =
    usdHigh.find(
      (e) =>
        e.minutesUntil >= -windowMinutes && e.minutesUntil <= windowMinutes,
    ) ?? null;

  const upcoming = usdHigh
    .filter((e) => e.minutesUntil > -windowMinutes && e.minutesUntil <= 72 * 60)
    .slice(0, 5);

  const nextEvent =
    upcoming.find((e) => e.minutesUntil > windowMinutes) ??
    upcoming.find((e) => e.minutesUntil > 0) ??
    null;

  if (activeEvent) {
    const absMin = Math.abs(activeEvent.minutesUntil);
    const whenAr =
      activeEvent.minutesUntil >= 0
        ? `بعد ${absMin} د`
        : `منذ ${absMin} د`;
    const whenEn =
      activeEvent.minutesUntil >= 0
        ? `in ${absMin}m`
        : `${absMin}m ago`;
    return {
      blackoutActive: true,
      activeEvent,
      nextEvent,
      upcoming,
      statusAr: `حظر أخبار USD: ${activeEvent.title} (${whenAr})`,
      statusEn: `USD news blackout: ${activeEvent.title} (${whenEn})`,
    };
  }

  if (nextEvent) {
    const hrs = Math.floor(nextEvent.minutesUntil / 60);
    const mins = nextEvent.minutesUntil % 60;
    const span = hrs > 0 ? `${hrs}س ${mins}د` : `${mins}د`;
    const spanEn = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
    return {
      blackoutActive: false,
      activeEvent: null,
      nextEvent,
      upcoming,
      statusAr: `خبر USD القادم: ${nextEvent.title} بعد ${span}`,
      statusEn: `Next USD news: ${nextEvent.title} in ${spanEn}`,
    };
  }

  return {
    blackoutActive: false,
    activeEvent: null,
    nextEvent: null,
    upcoming: [],
    statusAr: 'لا توجد أخبار USD حرجة خلال 72 ساعة',
    statusEn: 'No high-impact USD news in next 72h',
  };
}

export function classifyBtcOrderFlow(params: {
  fundingRatePercent: number | null;
  takerBuySellRatio: number | null;
}): { flowSignal: BtcFlowSignal; noteAr: string; noteEn: string } {
  const { fundingRatePercent: funding, takerBuySellRatio: taker } = params;

  if (funding !== null && funding >= 0.05) {
    return {
      flowSignal: 'CROWDED_LONG',
      noteAr: 'تشبّع شراء في العقود — خطر تصفية لونج',
      noteEn: 'Crowded longs — long-flush risk elevated',
    };
  }
  if (funding !== null && funding <= -0.03) {
    return {
      flowSignal: 'CROWDED_SHORT',
      noteAr: 'تشبّع بيع في العقود — احتمال ضغط شورت',
      noteEn: 'Crowded shorts — short-squeeze potential',
    };
  }
  if (taker !== null && taker >= 1.15) {
    return {
      flowSignal: 'BUYERS_DOMINANT',
      noteAr: 'ضغط شراء عدواني (Order Flow إيجابي)',
      noteEn: 'Aggressive taker buying (bullish order flow)',
    };
  }
  if (taker !== null && taker <= 0.85) {
    return {
      flowSignal: 'SELLERS_DOMINANT',
      noteAr: 'ضغط بيع عدواني (Order Flow سلبي)',
      noteEn: 'Aggressive taker selling (bearish order flow)',
    };
  }
  return {
    flowSignal: 'NEUTRAL',
    noteAr: 'توازن طبيعي في العقود الآجلة',
    noteEn: 'Balanced futures positioning & flow',
  };
}

async function fetchNewsSnapshot(): Promise<NewsFilterSnapshot> {
  if (rawNewsCache.entry && Date.now() < rawNewsCache.entry.expiresAt) {
    // Re-evaluate blackout window fresh against Date.now() on every call!
    return evaluateNewsBlackout(rawNewsCache.entry.value, Date.now());
  }

  const events: RawEvent[] = [];
  let fetchedAny = false;

  // Primary: Forex Factory weekly JSON
  try {
    const res = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6_000),
      cache: 'no-store',
    });
    if (res.ok) {
      fetchedAny = true;
      const list = (await res.json()) as Array<{
        title?: string;
        country?: string;
        date?: string;
        impact?: string;
        forecast?: string;
        previous?: string;
      }>;
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item.country === 'USD' && item.impact === 'High' && item.date && item.title) {
            const ms = Date.parse(item.date);
            if (Number.isFinite(ms)) {
              events.push({
                title: item.title,
                country: 'USD',
                timeMs: ms,
                forecast: item.forecast || undefined,
                previous: item.previous || undefined,
                source: 'forex-factory',
              });
            }
          }
        }
      }
    }
  } catch {
    // Fallback below
  }

  // Fallback: FxTrusts keyless economic calendar API
  if (events.length === 0) {
    try {
      const res = await fetch(
        'https://fxtrusts.com/api/v1/economic-calendar?impact=high&currency=USD',
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(6_000),
          cache: 'no-store',
        },
      );
      if (res.ok) {
        fetchedAny = true;
        const body = (await res.json()) as {
          events?: Array<{
            title?: string;
            currency?: string;
            date?: string;
            impact?: string;
          }>;
        };
        for (const item of body.events ?? []) {
          if (
            item.currency?.toUpperCase() === 'USD' &&
            item.impact?.toLowerCase() === 'high' &&
            item.date &&
            item.title
          ) {
            const ms = item.date.includes('T')
              ? Date.parse(item.date)
              : resolveNy0830UtcMs(item.date);
            if (Number.isFinite(ms)) {
              events.push({
                title: item.title,
                country: 'USD',
                timeMs: ms,
                source: 'fxtrusts',
              });
            }
          }
        }
      }
    } catch {
      // Short retry TTL below when both feeds fail
    }
  }

  rawNewsCache.entry = {
    value: events,
    expiresAt: Date.now() + (fetchedAny ? 5 * 60_000 : 60_000),
  };
  return evaluateNewsBlackout(events, Date.now());
}

async function fetchYahooQuote(symbol: string): Promise<{
  price: number | null;
  changePercent: number | null;
}> {
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=15m`,
      {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0',
        },
        signal: AbortSignal.timeout(6_000),
        cache: 'no-store',
      },
    );
    if (!res.ok) return { price: null, changePercent: null };
    const j = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            chartPreviousClose?: number;
          };
          indicators?: {
            quote?: Array<{ close?: Array<number | null> }>;
          };
        }>;
      };
    };
    const result = j.chart?.result?.[0];
    const meta = result?.meta;
    const price =
      typeof meta?.regularMarketPrice === 'number' &&
      Number.isFinite(meta.regularMarketPrice)
        ? meta.regularMarketPrice
        : null;
    if (price === null) return { price: null, changePercent: null };

    let base =
      typeof meta?.chartPreviousClose === 'number' &&
      meta.chartPreviousClose > 0
        ? meta.chartPreviousClose
        : null;
    if (base === null) {
      const closes = (result?.indicators?.quote?.[0]?.close ?? []).filter(
        (v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0,
      );
      if (closes.length >= 2) base = closes[0];
    }
    const changePercent =
      base && base > 0 ? Number((((price - base) / base) * 100).toFixed(2)) : 0;

    return { price: Number(price.toFixed(2)), changePercent };
  } catch {
    return { price: null, changePercent: null };
  }
}

async function fetchGoldMacro(paxgPrice?: number | null): Promise<GoldMacroSnapshot> {
  let baseSnap: GoldMacroSnapshot;
  if (goldMacroCache.entry && Date.now() < goldMacroCache.entry.expiresAt) {
    baseSnap = goldMacroCache.entry.value;
  } else {
    const [dxy, gc] = await Promise.all([
      fetchYahooQuote('DX-Y.NYB'),
      fetchYahooQuote('GC=F'),
    ]);

    const dxyBias: GoldMacroSnapshot['dxyBias'] =
      dxy.changePercent === null
        ? 'FLAT'
        : dxy.changePercent >= 0.08
          ? 'UP'
          : dxy.changePercent <= -0.08
            ? 'DOWN'
            : 'FLAT';

    baseSnap = {
      dxyPrice: dxy.price,
      dxyChangePercent: dxy.changePercent,
      dxyBias,
      comexGoldPrice: gc.price,
      paxgSpreadPercent: null, // Never store caller-supplied spread in shared cache
    };
    goldMacroCache.entry = { value: baseSnap, expiresAt: Date.now() + 60_000 };
  }

  const paxgSpreadPercent =
    paxgPrice && baseSnap.comexGoldPrice && baseSnap.comexGoldPrice > 0
      ? Number(
          (((paxgPrice - baseSnap.comexGoldPrice) / baseSnap.comexGoldPrice) * 100).toFixed(2),
        )
      : null;

  return {
    ...baseSnap,
    paxgSpreadPercent,
  };
}

async function fetchBtcDerivatives(): Promise<BtcDerivativesSnapshot> {
  if (btcDerivCache.entry && Date.now() < btcDerivCache.entry.expiresAt) {
    return btcDerivCache.entry.value;
  }

  const [premRes, oiRes, takerRes] = await Promise.allSettled([
    fetch('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT', {
      signal: AbortSignal.timeout(6_000),
      cache: 'no-store',
    }),
    fetch('https://fapi.binance.com/fapi/v1/openInterest?symbol=BTCUSDT', {
      signal: AbortSignal.timeout(6_000),
      cache: 'no-store',
    }),
    fetch(
      'https://fapi.binance.com/futures/data/takerlongshortRatio?symbol=BTCUSDT&period=5m&limit=2',
      { signal: AbortSignal.timeout(6_000), cache: 'no-store' },
    ),
  ]);

  let fundingRatePercent: number | null = null;
  let nextFundingTime: number | null = null;
  let openInterestBtc: number | null = null;
  let takerBuySellRatio: number | null = null;

  if (premRes.status === 'fulfilled' && premRes.value.ok) {
    try {
      const p = (await premRes.value.json()) as {
        lastFundingRate?: string;
        nextFundingTime?: number;
      };
      const rate = Number(p.lastFundingRate);
      if (Number.isFinite(rate)) fundingRatePercent = Number((rate * 100).toFixed(4));
      if (typeof p.nextFundingTime === 'number') nextFundingTime = p.nextFundingTime;
    } catch {
      // Ignore
    }
  }

  if (oiRes.status === 'fulfilled' && oiRes.value.ok) {
    try {
      const o = (await oiRes.value.json()) as { openInterest?: string };
      const oi = Number(o.openInterest);
      if (Number.isFinite(oi)) openInterestBtc = Math.round(oi);
    } catch {
      // Ignore
    }
  }

  if (takerRes.status === 'fulfilled' && takerRes.value.ok) {
    try {
      const arr = (await takerRes.value.json()) as Array<{
        buySellRatio?: string;
      }>;
      const latest = arr[arr.length - 1];
      const ratio = Number(latest?.buySellRatio);
      if (Number.isFinite(ratio)) takerBuySellRatio = Number(ratio.toFixed(2));
    } catch {
      // Ignore
    }
  }

  const flow = classifyBtcOrderFlow({ fundingRatePercent, takerBuySellRatio });
  const snap: BtcDerivativesSnapshot = {
    fundingRatePercent,
    nextFundingTime,
    openInterestBtc,
    takerBuySellRatio,
    ...flow,
  };
  btcDerivCache.entry = { value: snap, expiresAt: Date.now() + 45_000 };
  return snap;
}

async function fetchMtfMatrix(symbol: SymbolId): Promise<MtfBiasItem[]> {
  const cached = mtfCache.get(symbol);
  if (cached && Date.now() < cached.expiresAt) return cached.value;

  const tfs: Array<'5m' | '15m' | '1h' | '4h'> = ['5m', '15m', '1h', '4h'];
  const results = await Promise.allSettled(
    tfs.map((tf) => getMarketCandles(symbol, tf, 150)),
  );

  const matrix: MtfBiasItem[] = tfs.map((tf, i) => {
    const r = results[i];
    if (r.status !== 'fulfilled' || r.value.candles.length < 20) {
      return { timeframe: tf, bias: 'RANGING' };
    }
    const biasSnap = computeHtfBias(
      r.value.candles,
      tf === '4h' ? '4h' : '1h',
    );
    return { timeframe: tf, bias: biasSnap.bias };
  });

  mtfCache.set(symbol, { value: matrix, expiresAt: Date.now() + 30_000 });
  return matrix;
}

export async function getMacroIntel(
  symbol: SymbolId,
  paxgPrice?: number | null,
): Promise<MacroIntelResponse> {
  const [news, mtfMatrix, assetMacro] = await Promise.all([
    fetchNewsSnapshot(),
    fetchMtfMatrix(symbol),
    symbol === 'XAUUSD' ? fetchGoldMacro(paxgPrice) : fetchBtcDerivatives(),
  ]);

  return {
    symbol,
    updatedAt: Date.now(),
    news,
    goldMacro: symbol === 'XAUUSD' ? (assetMacro as GoldMacroSnapshot) : null,
    btcDerivatives:
      symbol === 'BTCUSDT' ? (assetMacro as BtcDerivativesSnapshot) : null,
    mtfMatrix,
  };
}
