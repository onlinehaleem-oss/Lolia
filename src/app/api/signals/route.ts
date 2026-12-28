import { NextResponse } from 'next/server';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';
import {
  gradeSignalsAgainstCandles,
  type SignalSnapshotRow,
} from '@/lib/journal/signalGrader';
import { getMarketCandles } from '@/lib/market/providers';
import type { Candle, SymbolId, Timeframe } from '@/lib/market/types';

const VALID_TIMEFRAMES = new Set<Timeframe>(['1m', '5m', '15m', '1h', '4h']);

export async function GET(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawLimitParam = searchParams.get('limit');
  const limitParsed =
    rawLimitParam !== null && rawLimitParam.trim() !== ''
      ? Number(rawLimitParam)
      : 30;
  const shouldGrade = searchParams.get('grade') === '1';
  const limit = Number.isFinite(limitParsed)
    ? Math.min(Math.max(Math.round(limitParsed), 1), 250)
    : 30;

  const { data, error } = await auth.supabase
    .from('signal_snapshots')
    .select(
      'id, symbol, timeframe, verdict, confidence, entry_price, stop_loss, tp1, tp2, risk_reward, headline_ar, headline_en, payload, created_at',
    )
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    return NextResponse.json(
      { persisted: false, error: 'Failed to load signals', signals: [], scoreboard: null },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const rows = (data ?? []) as SignalSnapshotRow[];
  if (!shouldGrade) {
    return NextResponse.json(
      {
        persisted: true,
        signals: rows,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // Gather up to 10 unique (symbol, timeframe) pairs from actionable signals
  // Always pass preferSpot: false -> 0 Twelve Data credits spent!
  const uniquePairs: Array<{ symbol: SymbolId; timeframe: Timeframe; key: string }> = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.verdict !== 'ENTER_BUY' && r.verdict !== 'ENTER_SELL') continue;
    const sym: SymbolId = r.symbol === 'BTCUSDT' ? 'BTCUSDT' : 'XAUUSD';
    const tf: Timeframe = VALID_TIMEFRAMES.has(r.timeframe as Timeframe)
      ? (r.timeframe as Timeframe)
      : '15m';
    const key = `${sym}:${tf}`;
    if (seen.has(key)) continue;
    seen.add(key);
    uniquePairs.push({ symbol: sym, timeframe: tf, key });
    if (uniquePairs.length >= 10) break;
  }

  const candlesBySymbolTf = new Map<string, Candle[]>();
  const fetched = await Promise.allSettled(
    uniquePairs.map((p) =>
      getMarketCandles(p.symbol, p.timeframe, 500, { preferSpot: false }),
    ),
  );
  fetched.forEach((res, idx) => {
    if (res.status === 'fulfilled' && res.value.candles.length > 0) {
      candlesBySymbolTf.set(uniquePairs[idx].key, res.value.candles);
    }
  });

  const { signals: gradedSignals, scoreboard } = gradeSignalsAgainstCandles(
    rows,
    candlesBySymbolTf,
    { costProfile: 'RAW_ECN' },
  );

  return NextResponse.json(
    {
      persisted: true,
      signals: gradedSignals,
      scoreboard,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
