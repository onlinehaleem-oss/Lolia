import { NextResponse } from 'next/server';
import { z } from 'zod';
import { runGeminiAnalyst } from '@/lib/ai/geminiAnalyst';
import { getMarketCandles } from '@/lib/market/providers';
import type { Candle } from '@/lib/market/types';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';
import { computeHtfBias } from '@/lib/strategy/goldPlaybook';
import type { StrategyModule } from '@/lib/knowledge/types';
import {
  createAdminSupabaseClient,
  createServerSupabaseClient,
} from '@/lib/supabase/server';

const candleSchema = z.object({
  time: z.number(),
  open: z.number(),
  high: z.number(),
  low: z.number(),
  close: z.number(),
  volume: z.number().default(0),
});

const activePositionSchema = z.object({
  id: z.string(),
  symbol: z.enum(['XAUUSD', 'BTCUSDT']),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']),
  side: z.enum(['BUY', 'SELL']),
  entryPrice: z.number().positive(),
  stopLoss: z.number().positive(),
  tp1: z.number().positive(),
  tp2: z.number().positive(),
  openedAt: z.number(),
});

const htfBiasSchema = z.object({
  timeframe: z.enum(['1h', '4h']),
  bias: z.enum(['BULLISH', 'BEARISH', 'RANGING']),
  ema20: z.number(),
  ema50: z.number(),
  lastClose: z.number(),
});

const customStrategySchema = z.object({
  id: z.string(),
  title: z.string(),
  titleAr: z.string(),
  sourceType: z.enum(['skill', 'book', 'video', 'custom']),
  sourceRef: z.string(),
  assetScope: z.enum(['XAUUSD', 'BTCUSDT', 'ALL']),
  regimeScope: z.enum(['TRENDING', 'RANGING', 'VOLATILITY_SHOCK', 'ALL']),
  rules: z.string(),
  enabled: z.boolean(),
  priority: z.number().min(1).max(100),
});

const bodySchema = z.object({
  symbol: z.enum(['XAUUSD', 'BTCUSDT']).default('XAUUSD'),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']).default('5m'),
  candles: z.array(candleSchema).min(10).max(250).optional(),
  activePosition: activePositionSchema.nullable().optional(),
  htfBias: htfBiasSchema.nullable().optional(),
  macroIntel: z.any().optional(),
  customStrategies: z.array(customStrategySchema).max(40).optional(),
  provider: z
    .enum(['groq', 'nvidia', 'opencode', 'gemini', 'custom', 'deterministic'])
    .optional(),
  model: z.string().max(120).optional(),
  forceRefresh: z.boolean().optional(),
});

export async function POST(request: Request) {
  const raw = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(raw);

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid request body', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    let candles: Candle[];
    if (parsed.data.candles && parsed.data.candles.length >= 10) {
      candles = parsed.data.candles;
    } else {
      const feed = await getMarketCandles(
        parsed.data.symbol,
        parsed.data.timeframe,
        180,
      );
      candles = feed.candles;
    }

    let htfBias = parsed.data.htfBias ?? null;
    if (!htfBias) {
      const htfTf: '1h' | '4h' =
        parsed.data.timeframe === '1h' || parsed.data.timeframe === '4h'
          ? '4h'
          : '1h';
      try {
        const htfFeed = await getMarketCandles(parsed.data.symbol, htfTf, 80);
        htfBias = computeHtfBias(htfFeed.candles, htfTf);
      } catch {
        htfBias = null;
      }
    }

    const macroNews =
      parsed.data.macroIntel?.news?.blackoutActive
        ? {
            active: true,
            title: String(parsed.data.macroIntel.news.activeEvent?.title ?? 'USD High Impact'),
            minutesUntil: Number(parsed.data.macroIntel.news.activeEvent?.minutesUntil ?? 0),
          }
        : null;

    let customStrategies: StrategyModule[] =
      parsed.data.customStrategies ?? [];

    if (customStrategies.length === 0) {
      try {
        const supabase = await createServerSupabaseClient();
        if (supabase) {
          const {
            data: { user },
          } = await supabase.auth.getUser();
          if (user) {
            const { data: rows } = await supabase
              .from('strategy_knowledge')
              .select('*')
              .eq('enabled', true)
              .order('priority', { ascending: false })
              .limit(20);
            if (rows && rows.length > 0) {
              customStrategies = rows.map((row) => ({
                id: String(row.id),
                title: String(row.title),
                titleAr: String(row.title_ar || row.title),
                sourceType: row.source_type as StrategyModule['sourceType'],
                sourceRef: String(row.source_ref || 'Custom'),
                assetScope: row.asset_scope as StrategyModule['assetScope'],
                regimeScope: row.regime_scope as StrategyModule['regimeScope'],
                rules: String(row.rules),
                enabled: Boolean(row.enabled),
                priority: Number(row.priority),
                builtin: false,
                createdAt: String(row.created_at),
              }));
            }
          }
        }
      } catch {
        // Ignore missing table / unauthenticated gracefully
      }
    }

    const smc = analyzeMarketSmc(candles, parsed.data.activePosition ?? null, {
      symbol: parsed.data.symbol,
      htfBias,
      newsBlackout: macroNews,
      macroIntel: parsed.data.macroIntel ?? null,
      customStrategies,
    });

    const response = await runGeminiAnalyst({
      symbol: parsed.data.symbol,
      timeframe: parsed.data.timeframe,
      candles,
      smc,
      activePosition: parsed.data.activePosition ?? null,
      macroIntel: parsed.data.macroIntel ?? null,
      customStrategies,
      provider: parsed.data.provider,
      model: parsed.data.model,
      forceRefresh: parsed.data.forceRefresh,
    });

    const admin = createAdminSupabaseClient();
    if (admin) {
      void admin.from('signal_snapshots').insert({
        symbol: parsed.data.symbol,
        timeframe: parsed.data.timeframe,
        verdict: response.analysis.verdict,
        confidence: response.analysis.confidence,
        entry_price: response.analysis.setup?.entry ?? null,
        stop_loss: response.analysis.setup?.stopLoss ?? null,
        tp1: response.analysis.setup?.tp1 ?? null,
        tp2: response.analysis.setup?.tp2 ?? null,
        risk_reward: response.analysis.setup?.riskReward ?? null,
        headline_ar: response.analysis.headlineAr,
        headline_en: response.analysis.headlineEn,
        payload: {
          source: response.source,
          regime: response.analysis.regime.regime,
          adx: response.analysis.regime.adx,
          session: response.analysis.session.activeSession,
          gateScore: response.analysis.disciplineGate.score,
          playbookMode: response.analysis.playbookMode ?? 'REVERSAL',
          macroDelta: response.analysis.macroAlignment?.scoreDelta ?? 0,
          citedStrategies: response.analysis.citedStrategies,
        },
      });
    }

    return NextResponse.json(response, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to analyze market structure';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
