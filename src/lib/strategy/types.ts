export type MarketRegime =
  | 'TRENDING_BULL'
  | 'TRENDING_BEAR'
  | 'RANGING'
  | 'VOLATILITY_SHOCK';

export type VolatilityState = 'NORMAL' | 'HIGH_VOLATILITY' | 'CRITICAL_SHOCK';

export interface RegimeSnapshot {
  regime: MarketRegime;
  adx: number;
  plusDi: number;
  minusDi: number;
  atr: number;
  atrZScore: number;
  volatilityState: VolatilityState;
  barsConfirmed: number;
  recommendedStrategyEn: string;
  recommendedStrategyAr: string;
}

export type SessionName =
  | 'ASIA'
  | 'LONDON_KILLZONE'
  | 'NY_KILLZONE'
  | 'OVERLAP_KILLZONE'
  | 'DEAD_ZONE';

export type AsianSweepState =
  | 'NONE'
  | 'SWEPT_LOW_BULLISH'
  | 'SWEPT_HIGH_BEARISH';

export interface SessionSnapshot {
  activeSession: SessionName;
  isKillzone: boolean;
  cairoTime: string;
  londonTime: string;
  nyTime: string;
  labelAr: string;
  labelEn: string;
  asianHigh: number | null;
  asianLow: number | null;
  asianSweep: AsianSweepState;
  noteAr: string;
  noteEn: string;
}

export interface HtfBiasSnapshot {
  timeframe: '1h' | '4h' | '1d';
  bias: 'BULLISH' | 'BEARISH' | 'RANGING';
  ema20: number;
  ema50: number;
  lastClose: number;
}

export interface GateCheck {
  id: string;
  labelAr: string;
  labelEn: string;
  passed: boolean;
  detailAr: string;
  detailEn: string;
  critical?: boolean;
}

export interface DisciplineGateResult {
  approved: boolean;
  score: number;
  maxScore: number;
  checks: GateCheck[];
  blockedReasonAr: string | null;
  blockedReasonEn: string | null;
}

export interface PositionSizePlan {
  accountEquity: number;
  riskPercent: number;
  volatilityMultiplier: number;
  effectiveRiskPercent: number;
  budgetRiskUsd: number;
  dollarRisk: number;
  actualRiskPercent: number;
  minLotTooWide: boolean;
  estimatedCostPerUnit: number;
  costPctOf1R: number;
  stopDistance: number;
  units: number;
  unitLabel: string;
  goldLots: number | null;
  tp1ProfitUsd: number;
  tp2ProfitUsd: number;
}

export interface ExitGuidance {
  action: 'HOLD' | 'MOVE_BE' | 'TAKE_PARTIAL' | 'EXIT_PROFIT' | 'EXIT_INVALIDATED';
  trailingStopPrice: number | null;
  barsHeld: number;
  staleWarning: boolean;
  reasonAr: string;
  reasonEn: string;
}
