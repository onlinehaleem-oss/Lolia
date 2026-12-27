import { NextResponse } from 'next/server';
import { scanMarketOpportunities } from '@/lib/market/radarScanner';

export async function GET() {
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
