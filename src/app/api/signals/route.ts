import { NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const limitRaw = Number(searchParams.get('limit') ?? 30);
  const limit = Number.isFinite(limitRaw)
    ? Math.min(Math.max(Math.round(limitRaw), 1), 60)
    : 30;

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ persisted: false, signals: [] });
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ persisted: false, signals: [] });
  }

  const { data, error } = await supabase
    .from('signal_snapshots')
    .select(
      'id, symbol, timeframe, verdict, confidence, entry_price, stop_loss, tp1, tp2, risk_reward, headline_ar, headline_en, payload, created_at',
    )
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    return NextResponse.json(
      { persisted: false, error: error.message, signals: [] },
      { status: 200 },
    );
  }

  return NextResponse.json({
    persisted: true,
    signals: data ?? [],
  });
}
