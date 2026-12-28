import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';
import {
  runStudioBacktest,
  type BacktestFilterConfig,
  type BacktestStudioResult,
} from '@/lib/backtest/smcBacktester';
import type { StrategyModule } from '@/lib/knowledge/types';
import { fetchDailyCandles, getMarketCandles } from '@/lib/market/providers';
import type { Candle, Timeframe } from '@/lib/market/types';

const configSchema = z
  .object({
    symbol: z.enum(['XAUUSD', 'BTCUSDT']),
    timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']),
    bars: z.union([z.literal(300), z.literal(500), z.literal(750), z.literal(1000)]),
    requireKillzone: z.boolean(),
    excludeDeadZone: z.boolean(),
    requireHtfAlignment: z.boolean(),
    requireDisciplineGate: z.boolean(),
    minGateScore: z.number().int().min(3).max(6),
    requireOrderBlock: z.boolean(),
    requireFvg: z.boolean(),
    requirePremiumDiscount: z.boolean(),
    requireLiquiditySweep: z.boolean().optional(),
    requireRejectionConfirm: z.boolean().optional(),
    poiMatchMode: z.enum(['AND', 'OR']).optional(),
    requireActionableVerdict: z.boolean().optional(),
    executionMode: z.enum(['REALISTIC_LIMIT', 'NEXT_BAR_OPEN']).optional(),
    maxFillWaitBars: z.number().int().min(1).max(24).optional(),
    minRiskReward: z.number().min(1).max(4),
    maxRiskRewardCap: z.number().min(1.5).max(6),
    breakevenAtTp1: z.boolean(),
    slippageBps: z.number().min(0).max(25),
    costProfile: z.enum(['RAW_ECN', 'FIXED_SPREAD', 'CFD_SWAP', 'ZERO']).optional(),
    strategyEngine: z
      .enum(['SMC_REVERSAL', 'SWEEP_CONTINUATION', 'TSMOM_TREND'])
      .optional(),
    maxHoldBars: z.number().int().min(4).max(200),
    directionFilter: z.enum(['BOTH', 'BUY_ONLY', 'SELL_ONLY']),
    strategyId: z.string().max(120).optional(),
    strategyTitle: z.string().max(200).optional(),
  })
  .refine((c) => c.minRiskReward <= c.maxRiskRewardCap, {
    message: 'minRiskReward must be less than or equal to maxRiskRewardCap',
  });

const strategySchema = z.object({
  id: z.string().min(1).max(120),
  title: z.string().max(300),
  titleAr: z.string().max(300).default(''),
  sourceType: z.enum(['skill', 'book', 'video', 'custom']),
  sourceRef: z.string().max(1000).default(''),
  assetScope: z.enum(['XAUUSD', 'BTCUSDT', 'ALL']),
  regimeScope: z.enum(['TRENDING', 'RANGING', 'VOLATILITY_SHOCK', 'ALL']),
  rules: z.string().max(20_000),
  enabled: z.boolean(),
  priority: z.number().min(1).max(100),
  builtin: z.boolean().optional(),
});

const requestSchema = z.object({
  config: configSchema,
  compareMode: z
    .enum(['none', 'baseline', 'assets', 'timeframes', 'strategies'])
    .default('none'),
  strategy: strategySchema.optional(),
});

interface ComparisonItem {
  id: string;
  labelAr: string;
  labelEn: string;
  result: BacktestStudioResult;
}

async function fetchPair(cfg: BacktestFilterConfig): Promise<{
  candles: Candle[];
  htfCandles?: Candle[];
  feedProvider: string;
  feedLabel: string;
}> {
  const mainPromise = getMarketCandles(cfg.symbol, cfg.timeframe, cfg.bars);
  const htfPromise =
    cfg.timeframe === '4h'
      ? fetchDailyCandles(cfg.symbol, Math.min(500, Math.ceil(cfg.bars / 6) + 80))
          .then((d) => d.candles)
          .catch(() => undefined)
      : cfg.timeframe === '1h'
        ? getMarketCandles(
            cfg.symbol,
            '4h',
            Math.min(1000, Math.ceil(cfg.bars / 4) + 80),
          )
            .then((f) => f.candles)
            .catch(() => undefined)
        : getMarketCandles(
            cfg.symbol,
            '1h',
            Math.min(
              1000,
              Math.ceil(
                cfg.bars /
                  (cfg.timeframe === '1m' ? 60 : cfg.timeframe === '5m' ? 12 : 4),
              ) + 80,
            ),
          )
            .then((f) => f.candles)
            .catch(() => undefined);

  const [mainFeed, htfCandles] = await Promise.all([mainPromise, htfPromise]);
  return {
    candles: mainFeed.candles,
    htfCandles,
    feedProvider: mainFeed.provider,
    feedLabel: mainFeed.feedLabel,
  };
}

export async function POST(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const startedAt = Date.now();
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid backtest parameters', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { config, compareMode } = parsed.data;
  const strategy: StrategyModule | null = parsed.data.strategy ?? null;

  try {
    const primaryData = await fetchPair(config);
    const primary = runStudioBacktest(
      primaryData.candles,
      config,
      primaryData.htfCandles,
      {
        strategy,
        feedProvider: primaryData.feedProvider,
        feedLabel: primaryData.feedLabel,
      },
    );

    const comparisons: ComparisonItem[] = [];

    if (compareMode === 'baseline') {
      const baselineCfg: BacktestFilterConfig = {
        ...config,
        requireKillzone: false,
        excludeDeadZone: false,
        requireHtfAlignment: false,
        requireDisciplineGate: false,
        requireOrderBlock: false,
        requireFvg: false,
        requirePremiumDiscount: false,
        requireLiquiditySweep: false,
        requireRejectionConfirm: false,
        requireActionableVerdict: false,
        poiMatchMode: 'AND',
      };
      const baselineResult = runStudioBacktest(
        primaryData.candles,
        baselineCfg,
        primaryData.htfCandles,
        {
          strategy: null,
          feedProvider: primaryData.feedProvider,
          feedLabel: primaryData.feedLabel,
        },
      );
      comparisons.push(
        {
          id: 'filtered',
          labelAr: 'مع الفلاتر الحالية',
          labelEn: 'Filtered (Active)',
          result: primary,
        },
        {
          id: 'baseline',
          labelAr: 'بدون فلاتر (الأساس)',
          labelEn: 'Baseline (Unfiltered)',
          result: baselineResult,
        },
      );
    } else if (compareMode === 'assets') {
      const otherSymbol = config.symbol === 'XAUUSD' ? 'BTCUSDT' : 'XAUUSD';
      const otherCfg: BacktestFilterConfig = { ...config, symbol: otherSymbol };
      const otherData = await fetchPair(otherCfg);
      const otherResult = runStudioBacktest(
        otherData.candles,
        otherCfg,
        otherData.htfCandles,
        {
          strategy,
          feedProvider: otherData.feedProvider,
          feedLabel: otherData.feedLabel,
        },
      );
      comparisons.push(
        {
          id: config.symbol,
          labelAr: config.symbol === 'XAUUSD' ? 'الذهب (GOLD)' : 'بيتكوين (BTC)',
          labelEn: config.symbol === 'XAUUSD' ? 'GOLD (XAUUSD)' : 'BTC (BTCUSDT)',
          result: primary,
        },
        {
          id: otherSymbol,
          labelAr: otherSymbol === 'XAUUSD' ? 'الذهب (GOLD)' : 'بيتكوين (BTC)',
          labelEn: otherSymbol === 'XAUUSD' ? 'GOLD (XAUUSD)' : 'BTC (BTCUSDT)',
          result: otherResult,
        },
      );
    } else if (compareMode === 'timeframes') {
      const baseTfs: Timeframe[] = ['5m', '15m', '1h'];
      const tfs: Timeframe[] = baseTfs.includes(config.timeframe)
        ? baseTfs
        : [...baseTfs, config.timeframe];
      const results = await Promise.all(
        tfs.map(async (tf) => {
          if (tf === config.timeframe) {
            return { tf, result: primary };
          }
          const tfCfg: BacktestFilterConfig = { ...config, timeframe: tf };
          const tfData = await fetchPair(tfCfg);
          return {
            tf,
            result: runStudioBacktest(tfData.candles, tfCfg, tfData.htfCandles, {
              strategy,
              feedProvider: tfData.feedProvider,
              feedLabel: tfData.feedLabel,
            }),
          };
        }),
      );
      for (const item of results) {
        comparisons.push({
          id: item.tf,
          labelAr: `فريم ${item.tf.toUpperCase()}`,
          labelEn: `TF ${item.tf.toUpperCase()}`,
          result: item.result,
        });
      }
    } else if (compareMode === 'strategies') {
      const engines: Array<{
        id: 'SMC_REVERSAL' | 'SWEEP_CONTINUATION' | 'TSMOM_TREND';
        ar: string;
        en: string;
      }> = [
        { id: 'SMC_REVERSAL', ar: 'انعكاس SMC (الحالي)', en: 'SMC Reversal' },
        {
          id: 'SWEEP_CONTINUATION',
          ar: 'استمرار السيولة (Mahadzva)',
          en: 'Sweep Continuation',
        },
        {
          id: 'TSMOM_TREND',
          ar: 'زخم زمني TSMOM (Trend)',
          en: 'TSMOM Trend Following',
        },
      ];
      for (const eng of engines) {
        const engCfg: BacktestFilterConfig = { ...config, strategyEngine: eng.id };
        const res =
          eng.id === (config.strategyEngine ?? 'SMC_REVERSAL')
            ? primary
            : runStudioBacktest(primaryData.candles, engCfg, primaryData.htfCandles, {
                strategy: eng.id === 'SMC_REVERSAL' ? strategy : null,
                feedProvider: primaryData.feedProvider,
                feedLabel: primaryData.feedLabel,
              });
        comparisons.push({
          id: eng.id,
          labelAr: eng.ar,
          labelEn: eng.en,
          result: res,
        });
      }
    }

    return NextResponse.json({
      ok: true,
      primary,
      comparisons,
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Backtest simulation failed';
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
