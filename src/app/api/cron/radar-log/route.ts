import { NextResponse, type NextRequest } from 'next/server';
import { verifyCronAuthorization } from '@/lib/auth/cronAuth';
import { scanMarketOpportunities } from '@/lib/market/radarScanner';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = verifyCronAuthorization(
    request.headers.get('authorization'),
    process.env.CRON_SECRET,
  );
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  try {
    const result = await scanMarketOpportunities({
      forceFresh: true,
      awaitLog: true,
      logSource: 'cron-radar-smc',
    });

    const actionable = result.cells.filter(
      (c) => c.verdict === 'ENTER_BUY' || c.verdict === 'ENTER_SELL',
    );

    return NextResponse.json(
      {
        ok: true,
        scanned: result.cells.length,
        actionable: actionable.length,
        logged: result.loggedCount ?? 0,
        signals: actionable.map((c) => ({
          symbol: c.symbol,
          timeframe: c.timeframe,
          verdict: c.verdict,
          grade: c.grade,
          confidence: c.confidence,
          gateScore: c.gateScore,
          lastPrice: c.lastPrice,
        })),
        updatedAt: result.updatedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Cron radar scan failed',
      },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
