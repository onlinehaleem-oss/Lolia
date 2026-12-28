import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';
import { getMacroIntel } from '@/lib/market/macroIntel';

const querySchema = z.object({
  symbol: z.enum(['XAUUSD', 'BTCUSDT']).default('XAUUSD'),
  paxgPrice: z.coerce.number().positive().optional(),
});

export async function GET(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    symbol: searchParams.get('symbol') ?? undefined,
    paxgPrice: searchParams.get('paxgPrice') ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid query parameters' },
      { status: 400 },
    );
  }

  try {
    const intel = await getMacroIntel(parsed.data.symbol, parsed.data.paxgPrice);
    return NextResponse.json(intel, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load macro intel' },
      { status: 502 },
    );
  }
}
