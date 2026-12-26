import { NextResponse } from 'next/server';
import { z } from 'zod';
import { runGeminiAnalyst } from '@/lib/ai/geminiAnalyst';
import { getMarketCandles } from '@/lib/market/providers';
import type { Candle } from '@/lib/market/types';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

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

const bodySchema = z.object({
  symbol: z.enum(['XAUUSD', 'BTCUSDT']).default('XAUUSD'),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']).default('5m'),
  candles: z.array(candleSchema).min(10).max(250).optional(),
  activePosition: activePositionSchema.nullable().optional(),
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
        90,
      );
      candles = feed.candles;
    }

    const smc = analyzeMarketSmc(candles, parsed.data.activePosition ?? null);
    const response = await runGeminiAnalyst({
      symbol: parsed.data.symbol,
      timeframe: parsed.data.timeframe,
      candles,
      smc,
      activePosition: parsed.data.activePosition ?? null,
      forceRefresh: parsed.data.forceRefresh,
    });

    // Optional fire-and-forget snapshot log to Supabase when admin key is configured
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
          actionTitleAr: response.analysis.actionTitleAr,
          instructionAr: response.analysis.instructionAr,
          completedChecks: response.analysis.completedChecks,
          missingChecks: response.analysis.missingChecks,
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
