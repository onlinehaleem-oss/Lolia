import type { SymbolId } from '@/lib/market/types';
import {
  estimateRoundTripCostPerUnit,
  type BrokerCostProfileId,
} from '@/lib/quant/statsAndCosts';
import type { PositionSizePlan, VolatilityState } from './types';

/**
 * Ported from tradermonty/claude-trading-skills (`position-sizer`) &
 * HimanshuJ16/algo-trading-skills (`dynamic-position-sizing-based-on-realized-volatility`).
 * Strictly floors Gold lot size to 0.01 step so actual risk NEVER exceeds the cap.
 */
export function calculatePositionSize(params: {
  symbol: SymbolId;
  accountEquity: number;
  riskPercent: number;
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  volatilityState?: VolatilityState;
  costProfile?: BrokerCostProfileId;
}): PositionSizePlan {
  const safeEquity =
    Number.isFinite(params.accountEquity) && params.accountEquity > 0
      ? params.accountEquity
      : 0;
  const safeRiskPct = Math.max(
    Math.min(Number.isFinite(params.riskPercent) ? params.riskPercent : 0, 10),
    0.1,
  );
  const volState = params.volatilityState ?? 'NORMAL';

  const volatilityMultiplier =
    volState === 'CRITICAL_SHOCK'
      ? 0.25
      : volState === 'HIGH_VOLATILITY'
        ? 0.5
        : 1.0;

  const effectiveRiskPercent = Number(
    (Math.floor(safeRiskPct * volatilityMultiplier * 100) / 100).toFixed(2),
  );
  const budgetRiskUsd = Number(((safeEquity * effectiveRiskPercent) / 100).toFixed(2));

  const validLevels =
    Number.isFinite(params.entry) &&
    Number.isFinite(params.stopLoss) &&
    params.entry > 0 &&
    params.stopLoss > 0;
  const stopDistance = validLevels ? Math.abs(params.entry - params.stopLoss) : 0;

  if (!validLevels || stopDistance < params.entry * 0.0001 || safeEquity <= 0) {
    return {
      accountEquity: safeEquity,
      riskPercent: safeRiskPct,
      volatilityMultiplier,
      effectiveRiskPercent,
      budgetRiskUsd,
      dollarRisk: 0,
      actualRiskPercent: 0,
      minLotTooWide: false,
      estimatedCostPerUnit: 0,
      costPctOf1R: 0,
      stopDistance: Number(stopDistance.toFixed(2)),
      units: 0,
      unitLabel: params.symbol === 'XAUUSD' ? 'oz' : 'BTC',
      goldLots: params.symbol === 'XAUUSD' ? 0 : null,
      tp1ProfitUsd: 0,
      tp2ProfitUsd: 0,
    };
  }

  const rawUnits = budgetRiskUsd / stopDistance;
  const isBuy = params.entry > params.stopLoss;
  const signedTp1 = Number.isFinite(params.tp1)
    ? isBuy
      ? params.tp1 - params.entry
      : params.entry - params.tp1
    : 0;
  const signedTp2 = Number.isFinite(params.tp2)
    ? isBuy
      ? params.tp2 - params.entry
      : params.entry - params.tp2
    : 0;

  // Floor Gold lots strictly to 0.01 lot (= 1 troy oz) so risk never exceeds budget
  const goldLots =
    params.symbol === 'XAUUSD'
      ? Math.max(0, Math.floor(rawUnits) / 100)
      : null;

  const quantizedUnits =
    params.symbol === 'XAUUSD'
      ? (goldLots ?? 0) * 100
      : Math.floor(rawUnits * 10_000) / 10_000;

  const actualDollarRisk = Number((quantizedUnits * stopDistance).toFixed(2));
  const actualRiskPercent =
    safeEquity > 0 ? Number(((actualDollarRisk / safeEquity) * 100).toFixed(2)) : 0;
  const minLotTooWide =
    params.symbol === 'XAUUSD' &&
    (goldLots ?? 0) === 0 &&
    budgetRiskUsd > 0 &&
    stopDistance > 0;

  const cost = estimateRoundTripCostPerUnit({
    symbol: params.symbol,
    entryPrice: params.entry,
    stopDistance,
    costProfile: params.costProfile ?? 'RAW_ECN',
    slippageBps: 0,
    holdHours: 0,
  });

  return {
    accountEquity: safeEquity,
    riskPercent: safeRiskPct,
    volatilityMultiplier,
    effectiveRiskPercent,
    budgetRiskUsd,
    dollarRisk: actualDollarRisk,
    actualRiskPercent,
    minLotTooWide,
    estimatedCostPerUnit: cost.totalCostPerUnit,
    costPctOf1R: cost.costPctOf1R,
    stopDistance: Number(stopDistance.toFixed(2)),
    units:
      params.symbol === 'XAUUSD'
        ? Number(quantizedUnits.toFixed(2))
        : Number(quantizedUnits.toFixed(4)),
    unitLabel: params.symbol === 'XAUUSD' ? 'oz' : 'BTC',
    goldLots,
    tp1ProfitUsd: Number((quantizedUnits * Math.max(0, signedTp1)).toFixed(2)),
    tp2ProfitUsd: Number((quantizedUnits * Math.max(0, signedTp2)).toFixed(2)),
  };
}
