import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';
import { fetchDailyCandles, getMarketCandles } from '@/lib/market/providers';
import { computeHtfBias } from '@/lib/strategy/goldPlaybook';

const querySchema = z.object({
  symbol: z.enum(['XAUUSD', 'BTCUSDT']).default('XAUUSD'),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']).default('5m'),
  limit: z.coerce.number().int().min(30).max(1000).default(180),
  includeHtf: z.enum(['0', '1']).optional(),
  goldSource: z.enum(['comex', 'paxg']).optional(),
});

export async function GET(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    symbol: searchParams.get('symbol') ?? undefined,
    timeframe: searchParams.get('timeframe') ?? undefined,
    limit: searchParams.get('limit') ?? undefined,
    includeHtf: searchParams.get('includeHtf') ?? undefined,
    goldSource: searchParams.get('goldSource') ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid query parameters', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const primaryOpts = {
      ...(parsed.data.goldSource ? { goldSource: parsed.data.goldSource } : {}),
      preferSpot: parsed.data.symbol === 'XAUUSD' && parsed.data.goldSource !== 'paxg',
    };
    const htfOpts = {
      ...(parsed.data.goldSource ? { goldSource: parsed.data.goldSource } : {}),
      preferSpot: false, // Keep HTF bias on unlimited COMEX to protect Twelve Data credits
    };
    const rawData = await getMarketCandles(
      parsed.data.symbol,
      parsed.data.timeframe,
      parsed.data.limit,
      primaryOpts,
    );
    const responsePayload = { ...rawData };

    if (parsed.data.includeHtf === '1') {
      try {
        if (parsed.data.timeframe === '4h') {
          const daily = await fetchDailyCandles(parsed.data.symbol, 120);
          responsePayload.htfBias = computeHtfBias(daily.candles, '1d');
        } else {
          const htfTf: '1h' | '4h' =
            parsed.data.timeframe === '1h' ? '4h' : '1h';
          const htfFeed = await getMarketCandles(
            parsed.data.symbol,
            htfTf,
            150,
            htfOpts,
          );
          responsePayload.htfBias = computeHtfBias(htfFeed.candles, htfTf);
        }
      } catch {
        responsePayload.htfBias = null;
      }
    }

    return NextResponse.json(responsePayload, {
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to fetch market candles';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
