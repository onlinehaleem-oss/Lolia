import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  runStudioBacktest,
  type BacktestFilterConfig,
  type BacktestStudioResult,
} from '@/lib/backtest/smcBacktester';
import { getMarketCandles } from '@/lib/market/providers';
import type { Timeframe } from '@/lib/market/types';

const configSchema = z.object({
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
  requireActionableVerdict: z.boolean().optional(),
  minRiskReward: z.number().min(1).max(4),
  maxRiskRewardCap: z.number().min(1.5).max(6),
  breakevenAtTp1: z.boolean(),
  slippageBps: z.number().min(0).max(25),
  maxHoldBars: z.number().int().min(4).max(200),
  directionFilter: z.enum(['BOTH', 'BUY_ONLY', 'SELL_ONLY']),
  strategyId: z.string().max(120).optional(),
  strategyTitle: z.string().max(200).optional(),
});

const requestSchema = z.object({
  config: configSchema,
  compareMode: z.enum(['none', 'baseline', 'assets', 'timeframes']).default('none'),
});

interface ComparisonItem {
  id: string;
  labelAr: string;
  labelEn: string;
  result: BacktestStudioResult;
}

async function fetchPair(cfg: BacktestFilterConfig) {
  const htfTf: '1h' | '4h' =
    cfg.timeframe === '1h' || cfg.timeframe === '4h' ? '4h' : '1h';
  const [mainFeed, htfFeed] = await Promise.all([
    getMarketCandles(cfg.symbol, cfg.timeframe, cfg.bars),
    getMarketCandles(cfg.symbol, htfTf, 400).catch(() => null),
  ]);
  return {
    candles: mainFeed.candles,
    htfCandles: htfFeed?.candles,
  };
}

export async function POST(request: Request) {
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

  try {
    const primaryData = await fetchPair(config);
    const primary = runStudioBacktest(
      primaryData.candles,
      config,
      primaryData.htfCandles,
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
        requireActionableVerdict: false,
      };
      const baselineResult = runStudioBacktest(
        primaryData.candles,
        baselineCfg,
        primaryData.htfCandles,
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
      const tfs: Timeframe[] = ['5m', '15m', '1h'];
      const results = await Promise.all(
        tfs.map(async (tf) => {
          if (tf === config.timeframe) {
            return { tf, result: primary };
          }
          const tfCfg: BacktestFilterConfig = { ...config, timeframe: tf };
          const tfData = await fetchPair(tfCfg);
          return {
            tf,
            result: runStudioBacktest(tfData.candles, tfCfg, tfData.htfCandles),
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
