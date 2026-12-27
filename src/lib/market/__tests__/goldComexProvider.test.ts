import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getMarketCandles,
  isGoldMarketClosed,
  isSyntheticBarcodeCandles,
  parseYahooComexCandles,
  resampleCandlesTo4h,
} from '../providers';
import type { Candle } from '../types';

describe('COMEX GC=F Gold Provider', () => {
  it('filters null rows and strips unaligned trailing zero-volume settlement dot', () => {
    const payload = {
      chart: {
        result: [
          {
            meta: { regularMarketPrice: 3651.5 },
            timestamp: [1798128000, 1798131600, 1798135200, 1798137897],
            indicators: {
              quote: [
                {
                  open: [3640.1, null, 3645.2, 3651.5],
                  high: [3646.5, null, 3652.1, 3651.5],
                  low: [3639.0, null, 3644.8, 3651.5],
                  close: [3645.0, null, 3646.7, 3651.5],
                  volume: [120, null, 240, 0],
                },
              ],
            },
          },
        ],
      },
    };

    const out = parseYahooComexCandles(payload, '1h', 100);
    expect(out.candles.length).toBe(2);
    expect(out.candles[0].close).toBe(3645);
    expect(out.candles[1].high).toBe(3652.1);
    expect(out.candles.some((c) => c.time === 1798137897)).toBe(false);
    expect(out.regularMarketPrice).toBe(3651.5);
  });

  it('resamples 4 consecutive hourly bars into a single 4h OHLCV bar', () => {
    const base = 1798070400; // aligned to 14400s
    const hourly: Candle[] = [
      { time: base, open: 3640, high: 3645, low: 3638, close: 3642, volume: 10 },
      { time: base + 3600, open: 3642, high: 3650, low: 3641, close: 3648, volume: 15 },
      { time: base + 7200, open: 3648, high: 3649, low: 3635, close: 3637, volume: 20 },
      { time: base + 10800, open: 3637, high: 3644, low: 3636, close: 3643, volume: 12 },
    ];
    const h4 = resampleCandlesTo4h(hourly);
    expect(h4).toHaveLength(1);
    expect(h4[0]).toEqual({
      time: base,
      open: 3640,
      high: 3650,
      low: 3635,
      close: 3643,
      volume: 57,
    });
  });

  it('detects weekend and stale holiday closures accurately', () => {
    // Saturday UTC -> closed
    const sat = Date.UTC(2026, 11, 26, 12, 0, 0);
    expect(isGoldMarketClosed(sat / 1000 - 300, sat)).toBe(true);

    // Sunday 09:00 UTC -> closed (< 23:00 UTC)
    const sunMorning = Date.UTC(2026, 11, 27, 9, 0, 0);
    expect(isGoldMarketClosed(sunMorning / 1000 - 300, sunMorning)).toBe(true);

    // Friday 22:30 UTC -> closed
    const friLate = Date.UTC(2026, 11, 25, 22, 30, 0);
    expect(isGoldMarketClosed(friLate / 1000 - 300, friLate)).toBe(true);

    // Monday 10:00 UTC with fresh bar -> open
    const monFresh = Date.UTC(2026, 11, 28, 10, 0, 0);
    expect(isGoldMarketClosed(monFresh / 1000 - 300, monFresh)).toBe(false);

    // Monday 10:00 UTC with stale holiday bar (> 90m) -> closed
    expect(isGoldMarketClosed(monFresh / 1000 - 7200, monFresh)).toBe(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete process.env.TWELVE_DATA_API_KEY;
  });

  it('detects Twelve Data synthetic weekend barcode candles accurately', () => {
    const barcode: Candle[] = Array.from({ length: 15 }, (_, i) => ({
      time: 1798360000 + i * 900,
      open: 3639.72,
      high: 3639.88,
      low: 3639.66,
      close: i % 2 === 0 ? 3639.79 : 3639.69,
      volume: 0,
    }));
    expect(isSyntheticBarcodeCandles(barcode)).toBe(true);

    const realBars: Candle[] = Array.from({ length: 15 }, (_, i) => ({
      time: 1798440000 + i * 900,
      open: 3640 + i * 1.2,
      high: 3642 + i * 1.5,
      low: 3638 + i * 1.0,
      close: 3641 + i * 1.3,
      volume: 100 + i * 10,
    }));
    expect(isSyntheticBarcodeCandles(realBars)).toBe(false);
  });

  it('routes Twelve Data Spot ONLY on weekdays when preferSpot=true and falls back on barcode/weekend', async () => {
    process.env.TWELVE_DATA_API_KEY = 'test-key';
    const calledUrls: string[] = [];

    // Monday 12:00 UTC (weekday open market)
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 28, 12, 0, 0)));

    const buildRealTdValues = (count: number) =>
      Array.from({ length: count }, (_, i) => {
        const dt = new Date(Date.UTC(2026, 11, 28, 12, 0, 0) - i * 900_000)
          .toISOString()
          .slice(0, 19)
          .replace('T', ' ');
        return {
          datetime: dt,
          open: String((3630 + i * 0.6).toFixed(4)),
          high: String((3632 + i * 0.7).toFixed(4)),
          low: String((3629 + i * 0.5).toFixed(4)),
          close: String((3631 + i * 0.65).toFixed(4)),
        };
      });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('twelvedata.com')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            values: buildRealTdValues(12),
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          chart: {
            result: [
              {
                meta: { regularMarketPrice: 3651.5 },
                timestamp: [Math.floor(Date.now() / 1000) - 300],
                indicators: {
                  quote: [
                    {
                      open: [3650],
                      high: [3652],
                      low: [3649],
                      close: [3651.5],
                      volume: [100],
                    },
                  ],
                },
              },
            ],
          },
        }),
        { status: 200 },
      );
    });

    // Without preferSpot -> COMEX only (0 Twelve Data credits used!)
    const comexFeed = await getMarketCandles('XAUUSD', '15m', 42, { preferSpot: false });
    expect(comexFeed.provider).toBe('yahoo-comex');
    expect(calledUrls.some((u) => u.includes('twelvedata.com'))).toBe(false);

    // With preferSpot=true on Monday -> Twelve Data Spot
    const spotFeed = await getMarketCandles('XAUUSD', '15m', 42, { preferSpot: true });
    expect(spotFeed.provider).toBe('twelve-data');
    expect(spotFeed.marketClosed).toBe(false);
    expect(calledUrls.some((u) => u.includes('twelvedata.com'))).toBe(true);

    // Sunday 12:00 UTC (weekend closed) -> skips Twelve Data completely (0 credits spent!)
    calledUrls.length = 0;
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 27, 12, 0, 0)));
    const weekendFeed = await getMarketCandles('XAUUSD', '15m', 43, { preferSpot: true });
    expect(weekendFeed.provider).toBe('yahoo-comex');
    expect(calledUrls.some((u) => u.includes('twelvedata.com'))).toBe(false);
  });
});
