import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';

const createSchema = z
  .object({
    symbol: z.enum(['XAUUSD', 'BTCUSDT']),
    timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']),
    side: z.enum(['BUY', 'SELL']),
    entryPrice: z.number().finite().positive(),
    stopLoss: z.number().finite().positive(),
    initialStopLoss: z.number().finite().positive().optional(),
    tp1: z.number().finite().positive(),
    tp2: z.number().finite().positive(),
    notes: z.string().max(500).optional(),
  })
  .refine(
    (p) =>
      p.side === 'BUY'
        ? p.stopLoss < p.entryPrice && p.tp1 > p.entryPrice && p.tp2 >= p.tp1
        : p.stopLoss > p.entryPrice && p.tp1 < p.entryPrice && p.tp2 <= p.tp1,
    { message: 'Invalid SL/TP price geometry for trade direction' },
  );

const patchSchema = z.object({
  id: z.coerce.number().int().positive(),
  status: z.enum(['OPEN', 'CLOSED_TP', 'CLOSED_SL', 'CLOSED_MANUAL']),
  exitPrice: z.number().finite().positive().optional(),
  stopLoss: z.number().finite().positive().optional(),
});

function isMissingInitialSlColumn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    (error.code === '42703' || error.code === 'PGRST204') &&
    (error.message?.includes('initial_stop_loss') ?? false)
  );
}

export async function GET(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const includeClosed = searchParams.get('includeClosed') === '1';

  const { data, error } = await auth.supabase
    .from('tracked_positions')
    .select('*')
    .eq('user_id', auth.user.id)
    .eq('status', 'OPEN')
    .order('opened_at', { ascending: false })
    .limit(10);

  if (error) {
    return NextResponse.json({ error: 'Failed to load positions' }, { status: 500 });
  }

  let closedPositions: unknown[] = [];
  if (includeClosed) {
    const { data: closedData, error: closedError } = await auth.supabase
      .from('tracked_positions')
      .select('*')
      .eq('user_id', auth.user.id)
      .neq('status', 'OPEN')
      .order('closed_at', { ascending: false })
      .limit(50);
    if (closedError) {
      return NextResponse.json({ error: 'Failed to load closed positions' }, { status: 500 });
    }
    closedPositions = closedData ?? [];
  }

  return NextResponse.json(
    {
      persisted: true,
      mode: 'supabase',
      positions: data ?? [],
      closedPositions,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const json = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid position payload', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const baseInsert = {
    user_id: auth.user.id,
    symbol: parsed.data.symbol,
    timeframe: parsed.data.timeframe,
    side: parsed.data.side,
    entry_price: parsed.data.entryPrice,
    stop_loss: parsed.data.stopLoss,
    tp1: parsed.data.tp1,
    tp2: parsed.data.tp2,
    notes: parsed.data.notes ?? null,
  };

  let { data, error } = await auth.supabase
    .from('tracked_positions')
    .insert({
      ...baseInsert,
      initial_stop_loss: parsed.data.initialStopLoss ?? parsed.data.stopLoss,
    })
    .select('*')
    .single();

  if (error && isMissingInitialSlColumn(error)) {
    const retry = await auth.supabase
      .from('tracked_positions')
      .insert(baseInsert)
      .select('*')
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    return NextResponse.json({ error: 'Failed to create position' }, { status: 500 });
  }

  return NextResponse.json({ persisted: true, mode: 'supabase', position: data });
}

export async function PATCH(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const json = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid update payload', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const updates: Record<string, unknown> = {
    status: parsed.data.status,
    exit_price: parsed.data.status === 'OPEN' ? null : (parsed.data.exitPrice ?? null),
    closed_at: parsed.data.status === 'OPEN' ? null : new Date().toISOString(),
  };
  if (parsed.data.stopLoss !== undefined) {
    updates.stop_loss = parsed.data.stopLoss;
  }

  const { data, error } = await auth.supabase
    .from('tracked_positions')
    .update(updates)
    .eq('id', parsed.data.id)
    .eq('user_id', auth.user.id)
    .select('*')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: 'Failed to update position' }, { status: 500 });
  }

  if (!data) {
    return NextResponse.json({ error: 'Position not found' }, { status: 404 });
  }

  return NextResponse.json({ persisted: true, mode: 'supabase', position: data });
}
