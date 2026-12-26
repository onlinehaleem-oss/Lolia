import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createServerSupabaseClient } from '@/lib/supabase/server';

const createSchema = z.object({
  symbol: z.enum(['XAUUSD', 'BTCUSDT']),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']),
  side: z.enum(['BUY', 'SELL']),
  entryPrice: z.number().positive(),
  stopLoss: z.number().positive(),
  tp1: z.number().positive(),
  tp2: z.number().positive(),
  notes: z.string().max(500).optional(),
});

const patchSchema = z.object({
  id: z.union([z.number(), z.string()]),
  status: z.enum(['OPEN', 'CLOSED_TP', 'CLOSED_SL', 'CLOSED_MANUAL']),
  exitPrice: z.number().positive().optional(),
});

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const includeClosed = searchParams.get('includeClosed') === '1';

  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      persisted: false,
      mode: 'local',
      positions: [],
      closedPositions: [],
    });
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({
      persisted: false,
      mode: 'local',
      positions: [],
      closedPositions: [],
    });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({
      persisted: false,
      mode: 'local',
      reason: 'unauthenticated',
      positions: [],
      closedPositions: [],
    });
  }

  const { data, error } = await supabase
    .from('tracked_positions')
    .select('*')
    .eq('status', 'OPEN')
    .order('opened_at', { ascending: false })
    .limit(10);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  let closedPositions: unknown[] = [];
  if (includeClosed) {
    const { data: closedData } = await supabase
      .from('tracked_positions')
      .select('*')
      .neq('status', 'OPEN')
      .order('closed_at', { ascending: false })
      .limit(50);
    closedPositions = closedData ?? [];
  }

  return NextResponse.json({
    persisted: true,
    mode: 'supabase',
    positions: data ?? [],
    closedPositions,
  });
}

export async function POST(request: Request) {
  const json = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid position payload', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ persisted: false, mode: 'local' });
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ persisted: false, mode: 'local' });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ persisted: false, mode: 'local' });
  }

  const { data, error } = await supabase
    .from('tracked_positions')
    .insert({
      user_id: user.id,
      symbol: parsed.data.symbol,
      timeframe: parsed.data.timeframe,
      side: parsed.data.side,
      entry_price: parsed.data.entryPrice,
      stop_loss: parsed.data.stopLoss,
      tp1: parsed.data.tp1,
      tp2: parsed.data.tp2,
      notes: parsed.data.notes ?? null,
    })
    .select('*')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ persisted: true, mode: 'supabase', position: data });
}

export async function PATCH(request: Request) {
  const json = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid update payload', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({ persisted: false, mode: 'local' });
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ persisted: false, mode: 'local' });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ persisted: false, mode: 'local' });
  }

  const { data, error } = await supabase
    .from('tracked_positions')
    .update({
      status: parsed.data.status,
      exit_price: parsed.data.exitPrice ?? null,
      closed_at: parsed.data.status === 'OPEN' ? null : new Date().toISOString(),
    })
    .eq('id', parsed.data.id)
    .select('*')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ persisted: true, mode: 'supabase', position: data });
}
