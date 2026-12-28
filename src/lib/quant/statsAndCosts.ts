import type { SymbolId } from '@/lib/market/types';

export type BrokerCostProfileId = 'RAW_ECN' | 'FIXED_SPREAD' | 'CFD_SWAP' | 'ZERO';

export interface BrokerCostProfileMeta {
  id: BrokerCostProfileId;
  labelAr: string;
  labelEn: string;
  noteAr: string;
  noteEn: string;
}

export const BROKER_COST_PROFILES: Record<BrokerCostProfileId, BrokerCostProfileMeta> = {
  RAW_ECN: {
    id: 'RAW_ECN',
    labelAr: 'Raw ECN (سبريد خام)',
    labelEn: 'Raw ECN',
    noteAr: 'ذهب $0.16/oz · BTC 6bps · سواب عند التبييت',
    noteEn: 'Gold $0.16/oz · BTC 6bps · overnight swap',
  },
  FIXED_SPREAD: {
    id: 'FIXED_SPREAD',
    labelAr: 'سبريد ثابت',
    labelEn: 'Fixed Spread',
    noteAr: 'ذهب $0.30/oz · BTC $35 · سواب عند التبييت',
    noteEn: 'Gold $0.30/oz · BTC $35 · overnight swap',
  },
  CFD_SWAP: {
    id: 'CFD_SWAP',
    labelAr: 'CFD + فائدة تبييت',
    labelEn: 'CFD + Swap',
    noteAr: 'ذهب $0.30/oz (6%/yr) · BTC $35 + 0.0411%/يوم',
    noteEn: 'Gold $0.30/oz (6%/yr) · BTC $35 + 0.0411%/day',
  },
  ZERO: {
    id: 'ZERO',
    labelAr: 'بدون تكاليف (نظري)',
    labelEn: 'Zero Cost (Gross)',
    noteAr: 'للمقارنة البحثية فقط — لا يعكس السوق الحقيقي',
    noteEn: 'Research baseline only — unrealistic live',
  },
};

export interface WilsonCi {
  lowerPct: number;
  upperPct: number;
}

export interface ExpectancyStats {
  count: number;
  meanR: number;
  stdR: number;
  tStat: number;
  pValue: number;
  impliedAnnualSharpe: number;
}

export interface TradeCostBreakdown {
  spreadCommissionPerUnit: number;
  slippagePerUnit: number;
  swapPerUnit: number;
  totalCostPerUnit: number;
  costPctOf1R: number;
}

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function round4(v: number): number {
  return Number(v.toFixed(4));
}

/**
 * Abramowitz & Stegun (7.1.26) complementary error function approximation
 * for two-sided normal p-value (accurate to ~1.5e-7).
 */
function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t *
                                  (1.48851587 +
                                    t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? r : 2 - r;
}

export function estimateRoundTripCostPerUnit(params: {
  symbol: SymbolId;
  entryPrice: number;
  stopDistance: number;
  costProfile: BrokerCostProfileId;
  slippageBps?: number;
  holdHours?: number;
}): TradeCostBreakdown {
  const entry = Number.isFinite(params.entryPrice) && params.entryPrice > 0 ? params.entryPrice : 0;
  const stopDist =
    Number.isFinite(params.stopDistance) && params.stopDistance > 0 ? params.stopDistance : 0;
  const slipBps =
    Number.isFinite(params.slippageBps) && (params.slippageBps ?? 0) > 0
      ? (params.slippageBps as number)
      : 0;
  const holdHours =
    Number.isFinite(params.holdHours) && (params.holdHours ?? 0) > 0
      ? (params.holdHours as number)
      : 0;

  let spreadCommissionPerUnit = 0;
  let swapPerUnit = 0;

  if (params.costProfile !== 'ZERO' && entry > 0) {
    if (params.symbol === 'XAUUSD') {
      const goldRolloverDays = holdHours >= 24 ? Math.floor(holdHours / 24) : 0;
      if (params.costProfile === 'RAW_ECN') {
        spreadCommissionPerUnit = 0.16;
        swapPerUnit = entry * (0.045 / 365) * goldRolloverDays;
      } else if (params.costProfile === 'FIXED_SPREAD') {
        spreadCommissionPerUnit = 0.30;
        swapPerUnit = entry * (0.055 / 365) * goldRolloverDays;
      } else if (params.costProfile === 'CFD_SWAP') {
        spreadCommissionPerUnit = 0.30;
        swapPerUnit = entry * (0.06 / 365) * goldRolloverDays;
      }
    } else {
      // BTCUSDT
      if (params.costProfile === 'RAW_ECN') {
        spreadCommissionPerUnit = entry * 0.0006; // 6 bps round-trip
        swapPerUnit = 0;
      } else if (params.costProfile === 'FIXED_SPREAD') {
        spreadCommissionPerUnit = 35;
        swapPerUnit = 0;
      } else if (params.costProfile === 'CFD_SWAP') {
        spreadCommissionPerUnit = 35;
        const btcRolloverDays =
          holdHours >= 12 ? Math.max(0, Math.floor((holdHours + 12) / 24)) : 0;
        swapPerUnit = entry * 0.000411 * btcRolloverDays; // 0.0411%/day (~15%/yr)
      }
    }
  }

  const slippagePerUnit = slipBps > 0 && entry > 0 ? (slipBps / 10_000) * entry * 2 : 0;
  const totalCostPerUnit = spreadCommissionPerUnit + slippagePerUnit + swapPerUnit;
  const costPctOf1R = stopDist > 0 ? round2((totalCostPerUnit / stopDist) * 100) : 0;

  return {
    spreadCommissionPerUnit: round4(spreadCommissionPerUnit),
    slippagePerUnit: round4(slippagePerUnit),
    swapPerUnit: round4(swapPerUnit),
    totalCostPerUnit: round4(totalCostPerUnit),
    costPctOf1R,
  };
}

/**
 * Exact Wilson score confidence interval for a binomial proportion.
 */
export function wilsonConfidenceInterval(
  wins: number,
  total: number,
  z = 1.96,
): WilsonCi {
  if (!Number.isFinite(total) || total <= 0) {
    return { lowerPct: 0, upperPct: 0 };
  }
  const safeWins = Math.max(0, Math.min(wins, total));
  const p = safeWins / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const halfWidth =
    (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;

  return {
    lowerPct: Number((Math.max(0, center - halfWidth) * 100).toFixed(1)),
    upperPct: Number((Math.min(1, center + halfWidth) * 100).toFixed(1)),
  };
}

/**
 * Sample expectancy stats: mean, unbiased sample std, t-stat, two-sided p-value,
 * and implied annual Sharpe assuming 250 trades/year.
 */
export function computeExpectancyStats(
  rMultiples: readonly number[],
): ExpectancyStats {
  const clean = rMultiples.filter((v) => Number.isFinite(v));
  const n = clean.length;
  if (n === 0) {
    return {
      count: 0,
      meanR: 0,
      stdR: 0,
      tStat: 0,
      pValue: 1,
      impliedAnnualSharpe: 0,
    };
  }

  const mean = clean.reduce((acc, v) => acc + v, 0) / n;
  if (n < 2) {
    return {
      count: n,
      meanR: round2(mean),
      stdR: 0,
      tStat: 0,
      pValue: 1,
      impliedAnnualSharpe: 0,
    };
  }

  const variance =
    clean.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / (n - 1);
  const std = Math.sqrt(Math.max(0, variance));
  const se = std / Math.sqrt(n);
  const tStat = se > 0 ? mean / se : 0;
  const pValue = se > 0 ? Math.min(1, Math.max(0, erfc(Math.abs(tStat) / Math.SQRT2))) : 1;
  const impliedAnnualSharpe = std > 0 ? (mean / std) * Math.sqrt(250) : 0;

  return {
    count: n,
    meanR: round2(mean),
    stdR: round2(std),
    tStat: round2(tStat),
    pValue: Number(pValue.toFixed(4)),
    impliedAnnualSharpe: round2(impliedAnnualSharpe),
  };
}

/**
 * Deterministic 8-char uppercase FNV-1a hex hash for freezing forward-test configs.
 */
export function hashFrozenConfig(obj: unknown): string {
  const str = JSON.stringify(obj, (_key, value: unknown) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(value as Record<string, unknown>).sort()) {
        sorted[k] = (value as Record<string, unknown>)[k];
      }
      return sorted;
    }
    return value;
  });

  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').toUpperCase();
}
