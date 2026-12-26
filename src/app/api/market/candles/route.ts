import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getMarketCandles } from '@/lib/market/providers';

const querySchema = z.object({
  symbol: z.enum(['XAUUSD', 'BTCUSDT']).default('XAUUSD'),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']).default('5m'),
  limit: z.coerce.number().int().min(30).max(200).default(90),
});

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    symbol: searchParams.get('symbol') ?? undefined,
    timeframe: searchParams.get('timeframe') ?? undefined,
    limit: searchParams.get('limit') ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid query parameters', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const data = await getMarketCandles(
      parsed.data.symbol,
      parsed.data.timeframe,
      parsed.data.limit,
    );
    return NextResponse.json(data, {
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
