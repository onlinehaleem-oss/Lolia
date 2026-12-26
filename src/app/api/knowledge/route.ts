import { NextResponse } from 'next/server';
import { z } from 'zod';
import { BUILTIN_STRATEGIES } from '@/lib/knowledge/builtinStrategies';
import type { StrategyModule } from '@/lib/knowledge/types';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createServerSupabaseClient } from '@/lib/supabase/server';

const createSchema = z.object({
  title: z.string().min(2).max(160),
  titleAr: z.string().max(160).optional(),
  sourceType: z.enum(['skill', 'book', 'video', 'custom']).default('book'),
  sourceRef: z.string().max(240).optional(),
  assetScope: z.enum(['XAUUSD', 'BTCUSDT', 'ALL']).default('XAUUSD'),
  regimeScope: z
    .enum(['TRENDING', 'RANGING', 'VOLATILITY_SHOCK', 'ALL'])
    .default('ALL'),
  rules: z.string().min(10).max(4000),
  priority: z.number().int().min(1).max(100).default(80),
});

const patchSchema = z.object({
  id: z.union([z.string(), z.number()]),
  enabled: z.boolean().optional(),
  rules: z.string().min(10).max(4000).optional(),
  priority: z.number().int().min(1).max(100).optional(),
});

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    (error.message?.includes('strategy_knowledge') ?? false)
  );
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
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      dbReady: false,
      mode: 'local',
      builtin: BUILTIN_STRATEGIES,
      custom: [],
    });
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({
      dbReady: false,
      mode: 'local',
      builtin: BUILTIN_STRATEGIES,
      custom: [],
    });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data, error } = await supabase
    .from('strategy_knowledge')
    .select('*')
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
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    dbReady: true,
    mode: 'supabase',
    builtin: BUILTIN_STRATEGIES,
    custom: (data ?? []).map(mapRow),
  });
}

export async function POST(request: Request) {
  const json = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid strategy payload', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ dbReady: false, mode: 'local' });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data, error } = await supabase
    .from('strategy_knowledge')
    .insert({
      user_id: user.id,
      title: parsed.data.title,
      title_ar: parsed.data.titleAr ?? parsed.data.title,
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
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    dbReady: true,
    mode: 'supabase',
    item: mapRow(data),
  });
}

export async function PATCH(request: Request) {
  const json = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid update payload' }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ dbReady: false, mode: 'local' });
  }

  const updates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (parsed.data.enabled !== undefined) updates.enabled = parsed.data.enabled;
  if (parsed.data.rules !== undefined) updates.rules = parsed.data.rules;
  if (parsed.data.priority !== undefined) updates.priority = parsed.data.priority;

  const { data, error } = await supabase
    .from('strategy_knowledge')
    .update(updates)
    .eq('id', parsed.data.id)
    .select('*')
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json({ dbReady: false, mode: 'local' });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    dbReady: true,
    mode: 'supabase',
    item: mapRow(data),
  });
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ dbReady: false, mode: 'local' });
  }

  const { error } = await supabase
    .from('strategy_knowledge')
    .delete()
    .eq('id', id);

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json({ dbReady: false, mode: 'local' });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, dbReady: true });
}
