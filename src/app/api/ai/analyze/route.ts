import { NextResponse } from 'next/server';
import { z } from 'zod';
import { runGeminiAnalyst } from '@/lib/ai/geminiAnalyst';
import { findModelOption } from '@/lib/ai/providers';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';
import { logVerifiedSignalSnapshot } from '@/lib/journal/signalLogger';
import type { StrategyModule } from '@/lib/knowledge/types';
import type { MacroIntelResponse } from '@/lib/market/macroIntel';
import { fetchDailyCandles, getMarketCandles } from '@/lib/market/providers';
import type { Candle } from '@/lib/market/types';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';
import { computeHtfBias } from '@/lib/strategy/goldPlaybook';

const candleSchema = z
  .object({
    time: z.number().finite().positive(),
    open: z.number().finite().positive(),
    high: z.number().finite().positive(),
    low: z.number().finite().positive(),
    close: z.number().finite().positive(),
    volume: z.number().finite().min(0).default(0),
  })
  .refine((c) => c.low <= c.high, { message: 'low must be <= high' });

const activePositionSchema = z.object({
  id: z.string().max(120),
  symbol: z.enum(['XAUUSD', 'BTCUSDT']),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']),
  side: z.enum(['BUY', 'SELL']),
  entryPrice: z.number().finite().positive(),
  stopLoss: z.number().finite().positive(),
  initialStopLoss: z.number().finite().positive().optional(),
  tp1: z.number().finite().positive(),
  tp2: z.number().finite().positive(),
  openedAt: z.number().finite().positive(),
});

const htfBiasSchema = z.object({
  timeframe: z.enum(['1h', '4h', '1d']),
  bias: z.enum(['BULLISH', 'BEARISH', 'RANGING']),
  ema20: z.number().finite(),
  ema50: z.number().finite(),
  lastClose: z.number().finite(),
});

const customStrategySchema = z.object({
  id: z.string().max(120),
  title: z.string().max(200),
  titleAr: z.string().max(200),
  sourceType: z.enum(['skill', 'book', 'video', 'custom']),
  sourceRef: z.string().max(600),
  assetScope: z.enum(['XAUUSD', 'BTCUSDT', 'ALL']),
  regimeScope: z.enum(['TRENDING', 'RANGING', 'VOLATILITY_SHOCK', 'ALL']),
  rules: z.string().max(4000),
  enabled: z.boolean(),
  priority: z.number().min(1).max(100),
});

const macroIntelSchema = z
  .object({
    symbol: z.enum(['XAUUSD', 'BTCUSDT']).optional(),
    news: z
      .object({
        blackoutActive: z.boolean().optional(),
        activeEvent: z
          .object({
            title: z.string().max(200).optional(),
            minutesUntil: z.number().finite().optional(),
          })
          .nullable()
          .optional(),
      })
      .optional(),
    goldMacro: z
      .object({
        dxyChangePercent: z.number().finite().nullable().optional(),
      })
      .nullable()
      .optional(),
    btcDerivatives: z
      .object({
        flowSignal: z.string().max(60).optional(),
        noteAr: z.string().max(300).optional(),
        noteEn: z.string().max(300).optional(),
      })
      .nullable()
      .optional(),
    mtfMatrix: z
      .array(
        z.object({
          timeframe: z.string().max(10),
          bias: z.enum(['BULLISH', 'BEARISH', 'RANGING']),
        }),
      )
      .max(6)
      .optional(),
  })
  .passthrough()
  .nullable()
  .optional();

const bodySchema = z.object({
  symbol: z.enum(['XAUUSD', 'BTCUSDT']).default('XAUUSD'),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']).default('5m'),
  candles: z.array(candleSchema).min(10).max(250).optional(),
  activePosition: activePositionSchema.nullable().optional(),
  htfBias: htfBiasSchema.nullable().optional(),
  macroIntel: macroIntelSchema,
  dailyLossLocked: z.boolean().optional(),
  customStrategies: z.array(customStrategySchema).max(40).optional(),
  disabledBuiltinIds: z.array(z.string().max(120)).max(30).optional(),
  frozenConfigId: z.string().max(64).optional(),
  configHash: z.string().max(32).optional(),
  forceRefresh: z.boolean().optional(),
  provider: z
    .enum(['groq', 'nvidia', 'opencode', 'gemini', 'custom', 'deterministic'])
    .optional(),
  model: z.string().max(120).optional(),
});

export async function POST(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const json = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid analysis request', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { provider, model } = parsed.data;
  if (
    provider &&
    model &&
    provider !== 'deterministic' &&
    provider !== 'custom' &&
    !findModelOption(provider, model)
  ) {
    return NextResponse.json(
      { error: 'Selected AI model is not allowed' },
      { status: 400 },
    );
  }

  const usedClientCandles = Boolean(parsed.data.candles?.length);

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
      try {
        if (parsed.data.timeframe === '4h') {
          const daily = await fetchDailyCandles(parsed.data.symbol, 120);
          htfBias = computeHtfBias(daily.candles, '1d');
        } else {
          const htfTf: '1h' | '4h' =
            parsed.data.timeframe === '1h' ? '4h' : '1h';
          const htfFeed = await getMarketCandles(parsed.data.symbol, htfTf, 150);
          htfBias = computeHtfBias(htfFeed.candles, htfTf);
        }
      } catch {
        htfBias = null;
      }
    }

    const macroIntel = (parsed.data.macroIntel ?? null) as MacroIntelResponse | null;
    const macroNews = macroIntel?.news?.blackoutActive
      ? {
          active: true,
          title: String(macroIntel.news.activeEvent?.title ?? 'USD High Impact'),
          minutesUntil: Number(macroIntel.news.activeEvent?.minutesUntil ?? 0),
        }
      : null;

    const smc = analyzeMarketSmc(candles, parsed.data.activePosition ?? null, {
      symbol: parsed.data.symbol,
      htfBias,
      newsBlackout: macroNews,
      dailyLossLocked: Boolean(parsed.data.dailyLossLocked),
      macroIntel,
      customStrategies: parsed.data.customStrategies as StrategyModule[] | undefined,
    });

    const response = await runGeminiAnalyst({
      symbol: parsed.data.symbol,
      timeframe: parsed.data.timeframe,
      candles,
      smc,
      activePosition: parsed.data.activePosition ?? null,
      macroIntel,
      customStrategies: parsed.data.customStrategies as StrategyModule[] | undefined,
      disabledBuiltinIds: parsed.data.disabledBuiltinIds,
      provider,
      model,
      forceRefresh: parsed.data.forceRefresh,
      signal: request.signal,
    });

    // Persist deduped before-the-fact signal snapshots.
    // When client candles are supplied, cross-verify lastPrice against server feed (0 Twelve Data credits).
    if (!response.cached && response.analysis.lastCandleTime > 0) {
      let verifiedForLog = !usedClientCandles;
      let sourceFeed = usedClientCandles ? 'client-verified' : 'server-live';
      if (usedClientCandles) {
        try {
          const checkFeed = await getMarketCandles(
            parsed.data.symbol,
            parsed.data.timeframe,
            5,
            { preferSpot: false },
          );
          const serverPrice = checkFeed.lastPrice;
          const clientPrice = response.analysis.lastPrice;
          if (
            Number.isFinite(serverPrice) &&
            serverPrice > 0 &&
            Number.isFinite(clientPrice) &&
            clientPrice > 0 &&
            Math.abs(clientPrice - serverPrice) / serverPrice <= 0.025
          ) {
            verifiedForLog = true;
            sourceFeed = `client-verified:${checkFeed.provider}`;
          }
        } catch {
          verifiedForLog = false;
        }
      }

      if (verifiedForLog) {
        await logVerifiedSignalSnapshot({
          symbol: parsed.data.symbol,
          timeframe: parsed.data.timeframe,
          analysis: response.analysis,
          source: response.source,
          provider: response.provider,
          model: response.model,
          latencyMs: response.latencyMs,
          sourceFeed,
          frozenConfigId: parsed.data.frozenConfigId ?? null,
          configHash: parsed.data.configHash ?? null,
        });
      }
    }

    return NextResponse.json(response, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to run market analysis';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
