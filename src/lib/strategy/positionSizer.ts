import type { SymbolId } from '@/lib/market/types';
import type { PositionSizePlan, VolatilityState } from './types';

/**
 * Ported from tradermonty/claude-trading-skills (`position-sizer`) &
 * HimanshuJ16/algo-trading-skills (`dynamic-position-sizing-based-on-realized-volatility`).
 * Scales risk down automatically during high volatility / shock regimes.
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
}): PositionSizePlan {
  const safeEquity = Math.max(Number(params.accountEquity) || 0, 0);
  const safeRiskPct = Math.max(Math.min(Number(params.riskPercent) || 0, 10), 0.1);
  const volState = params.volatilityState ?? 'NORMAL';

  const volatilityMultiplier =
    volState === 'CRITICAL_SHOCK'
      ? 0.25
      : volState === 'HIGH_VOLATILITY'
        ? 0.5
        : 1.0;

  const effectiveRiskPercent = Number(
    (safeRiskPct * volatilityMultiplier).toFixed(2),
  );
  const dollarRisk = Number(((safeEquity * effectiveRiskPercent) / 100).toFixed(2));
  const stopDistance = Math.max(Math.abs(params.entry - params.stopLoss), 0.0001);
  const rawUnits = dollarRisk / stopDistance;

  const units =
    params.symbol === 'XAUUSD'
      ? Number(rawUnits.toFixed(2))
      : Number(rawUnits.toFixed(4));

  // 1 standard Gold (XAUUSD) lot = 100 troy oz
  const goldLots =
    params.symbol === 'XAUUSD'
      ? Number(Math.max(0, rawUnits / 100).toFixed(2))
      : null;

  const tp1Dist = Math.abs(params.tp1 - params.entry);
  const tp2Dist = Math.abs(params.tp2 - params.entry);

  return {
    accountEquity: safeEquity,
    riskPercent: safeRiskPct,
    volatilityMultiplier,
    effectiveRiskPercent,
    dollarRisk,
    stopDistance: Number(stopDistance.toFixed(2)),
    units,
    unitLabel: params.symbol === 'XAUUSD' ? 'oz' : 'BTC',
    goldLots,
    tp1ProfitUsd: Number((rawUnits * tp1Dist).toFixed(2)),
    tp2ProfitUsd: Number((rawUnits * tp2Dist).toFixed(2)),
  };
}
