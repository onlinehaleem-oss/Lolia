import { NextResponse } from 'next/server';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';
import { scanMarketOpportunities } from '@/lib/market/radarScanner';

export async function GET() {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;
  try {
    const result = await scanMarketOpportunities();
    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Radar scan failed' },
      { status: 502 },
    );
  }
}
