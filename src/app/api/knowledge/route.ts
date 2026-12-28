import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';
import { BUILTIN_STRATEGIES } from '@/lib/knowledge/builtinStrategies';
import type { StrategyModule } from '@/lib/knowledge/types';

const createSchema = z.object({
  title: z.string().trim().min(2).max(160),
  titleAr: z.string().trim().max(160).optional(),
  sourceType: z.enum(['skill', 'book', 'video', 'custom']).default('book'),
  sourceRef: z.string().trim().max(600).optional(),
  assetScope: z.enum(['XAUUSD', 'BTCUSDT', 'ALL']).default('XAUUSD'),
  regimeScope: z
    .enum(['TRENDING', 'RANGING', 'VOLATILITY_SHOCK', 'ALL'])
    .default('ALL'),
  rules: z.string().trim().min(10).max(4000),
  priority: z.number().int().min(1).max(100).default(80),
});

const numericIdSchema = z.coerce.number().int().positive();

const patchSchema = z
  .object({
    id: numericIdSchema,
    enabled: z.boolean().optional(),
    rules: z.string().trim().min(10).max(4000).optional(),
    priority: z.number().int().min(1).max(100).optional(),
  })
  .refine(
    (v) => v.enabled !== undefined || v.rules !== undefined || v.priority !== undefined,
    { message: 'At least one field must be updated' },
  );

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '42P01' || error.code === 'PGRST205';
}

function mapRow(row: {
  id: number | string;
  title: string;
  title_ar: string | null;
  source_type: StrategyModule['sourceType'];
  source_ref: string | null;
  asset_scope: StrategyModule['assetScope'];
  regime_scope: StrategyModule['regimeScope'];
  rules: string;
  enabled: boolean;
  priority: number;
  created_at: string;
}): StrategyModule {
  return {
    id: String(row.id),
    title: row.title,
    titleAr: row.title_ar || row.title,
    sourceType: row.source_type,
    sourceRef: row.source_ref || 'Custom',
    assetScope: row.asset_scope,
    regimeScope: row.regime_scope,
    rules: row.rules,
    enabled: row.enabled,
    priority: row.priority,
    builtin: false,
    createdAt: row.created_at,
  };
}

export async function GET() {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from('strategy_knowledge')
    .select('*')
    .eq('user_id', auth.user.id)
    .order('priority', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json({
        dbReady: false,
        mode: 'local',
        builtin: BUILTIN_STRATEGIES,
        custom: [],
      });
    }
    return NextResponse.json({ error: 'Failed to load strategies' }, { status: 500 });
  }

  return NextResponse.json(
    {
      dbReady: true,
      mode: 'supabase',
      builtin: BUILTIN_STRATEGIES,
      custom: (data ?? []).map(mapRow),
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
      { error: 'Invalid strategy payload', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { data, error } = await auth.supabase
    .from('strategy_knowledge')
    .insert({
      user_id: auth.user.id,
      title: parsed.data.title,
      title_ar: parsed.data.titleAr || parsed.data.title,
      source_type: parsed.data.sourceType,
      source_ref: parsed.data.sourceRef ?? null,
      asset_scope: parsed.data.assetScope,
      regime_scope: parsed.data.regimeScope,
      rules: parsed.data.rules,
      priority: parsed.data.priority,
      enabled: true,
    })
    .select('*')
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json({ dbReady: false, mode: 'local' });
    }
    return NextResponse.json({ error: 'Failed to save strategy' }, { status: 500 });
  }

  return NextResponse.json({
    dbReady: true,
    mode: 'supabase',
    item: mapRow(data),
  });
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
    updated_at: new Date().toISOString(),
  };
  if (parsed.data.enabled !== undefined) updates.enabled = parsed.data.enabled;
  if (parsed.data.rules !== undefined) updates.rules = parsed.data.rules;
  if (parsed.data.priority !== undefined) updates.priority = parsed.data.priority;

  const { data, error } = await auth.supabase
    .from('strategy_knowledge')
    .update(updates)
    .eq('id', parsed.data.id)
    .eq('user_id', auth.user.id)
    .select('*')
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json({ dbReady: false, mode: 'local' });
    }
    return NextResponse.json({ error: 'Failed to update strategy' }, { status: 500 });
  }

  if (!data) {
    return NextResponse.json({ error: 'Strategy not found' }, { status: 404 });
  }

  return NextResponse.json({
    dbReady: true,
    mode: 'supabase',
    item: mapRow(data),
  });
}

export async function DELETE(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const idParsed = numericIdSchema.safeParse(searchParams.get('id'));
  if (!idParsed.success) {
    return NextResponse.json({ error: 'Invalid numeric id' }, { status: 400 });
  }

  const { data, error } = await auth.supabase
    .from('strategy_knowledge')
    .delete()
    .eq('id', idParsed.data)
    .eq('user_id', auth.user.id)
    .select('id');

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json({ dbReady: false, mode: 'local' });
    }
    return NextResponse.json({ error: 'Failed to delete strategy' }, { status: 500 });
  }

  if (!data || data.length === 0) {
    return NextResponse.json({ error: 'Strategy not found' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, dbReady: true });
}
