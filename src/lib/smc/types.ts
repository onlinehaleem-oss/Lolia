import type {
  DisciplineGateResult,
  ExitGuidance,
  HtfBiasSnapshot,
  RegimeSnapshot,
  SessionSnapshot,
} from '@/lib/strategy/types';
import type { EmaPoint } from '@/lib/strategy/goldPlaybook';

export interface SwingPoint {
  index: number;
  time: number;
  price: number;
  kind: 'HIGH' | 'LOW';
}

export interface StructureBreak {
  type: 'BOS' | 'CHoCH';
  direction: 'BULLISH' | 'BEARISH';
  price: number;
  fromIndex: number;
  breakIndex: number;
}

export interface DoublePattern {
  type: 'DOUBLE_BOTTOM' | 'DOUBLE_TOP';
  firstIndex: number;
  secondIndex: number;
  level: number;
  neckline: number;
}

export interface TrendlineEvent {
  startIndex: number;
  startPrice: number;
  endIndex: number;
  endPrice: number;
  breakIndex: number | null;
  direction: 'DOWN' | 'UP';
}

export interface FairValueGap {
  type: 'BULLISH' | 'BEARISH';
  startIndex: number;
  top: number;
  bottom: number;
  retestIndex: number | null;
  mitigated: boolean;
  hasDisplacement?: boolean;
}

export interface OrderBlock {
  type: 'BULLISH' | 'BEARISH';
  index: number;
  top: number;
  bottom: number;
  mitigated: boolean;
  hasDisplacement?: boolean;
}

export interface PremiumDiscountZone {
  high: number;
  low: number;
  equilibrium: number;
  zone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM';
  pct: number; // 0..100 inside range
}

export type SetupStatus =
  | 'ACTIVE'
  | 'PENDING_PULLBACK'
  | 'MISSED_RAN_AWAY'
  | 'INVALIDATED';

export interface TradeSetup {
  side: 'BUY' | 'SELL';
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  riskReward: number;
  entryRationaleEn: string;
  entryRationaleAr: string;
  stopRationaleEn: string;
  stopRationaleAr: string;
  tp1RationaleEn: string;
  tp1RationaleAr: string;
  tp2RationaleEn: string;
  tp2RationaleAr: string;
  status?: SetupStatus;
  anchorBarTime?: number;
  anchorSource?: 'FVG' | 'ORDER_BLOCK' | 'STRUCTURE_CLOSE';
}

export interface ActivePosition {
  id: string;
  symbol: 'XAUUSD' | 'BTCUSDT';
  timeframe: '1m' | '5m' | '15m' | '1h' | '4h';
  side: 'BUY' | 'SELL';
  entryPrice: number;
  stopLoss: number;
  initialStopLoss?: number;
  tp1: number;
  tp2: number;
  openedAt: number;
}

export type SignalVerdict =
  | 'ENTER_BUY'
  | 'ENTER_SELL'
  | 'WAIT'
  | 'HOLD_POSITION'
  | 'EXIT_PROFIT'
  | 'EXIT_INVALIDATED';

export interface PlaybookStep {
  stepNumber: number; // 1..6
  code: string; // "01".."06"
  eyebrowEn: string;
  eyebrowAr: string;
  titleEn: string;
  titleAr: string;
  bulletsEn: string[];
  bulletsAr: string[];
  completed: boolean;
}

export interface RecapItem {
  code: string;
  labelAr: string;
  labelEn: string;
}

export interface LiquiditySweepEvent {
  type: 'BULLISH_SSL_SWEEP' | 'BEARISH_BSL_SWEEP';
  index: number;
  time: number;
  sweptLevel: number;
  source: 'SWING' | 'EQ_POOL' | 'PDL_PDH' | 'ASIAN';
}

export type SignalGrade = 'A+' | 'A' | 'B' | 'WAIT';

export interface SignalQualitySummary {
  grade: SignalGrade;
  score: number;
  reasonsAr: string[];
  reasonsEn: string[];
  entryDistanceUsd: number | null;
  entryDistancePct: number | null;
  proximityState: 'AT_ZONE' | 'APPROACHING' | 'FAR' | 'EXTENDED' | 'NONE';
}

export interface SmcStructure {
  atr: number;
  bias: 'BULLISH' | 'BEARISH' | 'RANGING';
  swings: SwingPoint[];
  breaks: StructureBreak[];
  doublePattern: DoublePattern | null;
  trendline: TrendlineEvent | null;
  fvgs: FairValueGap[];
  activeFvg: FairValueGap | null;
  orderBlock: OrderBlock | null;
  premiumDiscount: PremiumDiscountZone | null;
  pdh: number | null;
  pdl: number | null;
  rejectionConfirmed?: boolean;
  liquiditySweep?: LiquiditySweepEvent | null;
  rvol?: number | null;
  vwap?: number | null;
}

export interface PositionMetrics {
  unrealizedPercent: number;
  tp1Hit: boolean;
  tp2Hit: boolean;
  slHit: boolean;
  breakevenRecommended: boolean;
  distanceToSlPercent: number;
  distanceToTp2Percent: number;
}

export interface AiThesisSummary {
  bullCaseAr: string;
  bullCaseEn: string;
  bearCaseAr: string;
  bearCaseEn: string;
  keyRiskAr: string;
  keyRiskEn: string;
  hallucinationGuarded?: boolean;
  failoverUsed?: string | null;
}

export interface CustomStrategyCheck {
  id: string;
  labelAr: string;
  labelEn: string;
  passed: boolean;
}

export interface CustomStrategyEvaluation {
  strategyId: string;
  title: string;
  titleAr: string;
  priority: number;
  side: 'BUY' | 'SELL';
  matchedCount: number;
  totalChecks: number;
  pct: number;
  triggered: boolean;
  nakedChartHint: boolean;
  targetRr: number;
  slRule: 'SWEEP_WICK' | 'STRUCTURE';
  checks: CustomStrategyCheck[];
  customSetup: TradeSetup | null;
}

export interface SmcAnalysisResult {
  lastPrice: number;
  lastCandleTime: number;
  structure: SmcStructure;
  verdict: SignalVerdict;
  confidence: number;
  setup: TradeSetup | null;
  positionMetrics: PositionMetrics | null;
  headlineAr: string;
  headlineHighlightAr: string;
  headlineEn: string;
  headlineHighlightEn: string;
  actionTitleAr: string;
  actionTitleEn: string;
  instructionAr: string;
  instructionEn: string;
  invalidationAr: string;
  invalidationEn: string;
  steps: PlaybookStep[];
  recap: RecapItem[];
  completedChecks: string[];
  missingChecks: string[];
  // Institutional v2 intelligence
  regime: RegimeSnapshot;
  session: SessionSnapshot;
  htfBias: HtfBiasSnapshot | null;
  disciplineGate: DisciplineGateResult;
  exitGuidance: ExitGuidance | null;
  ema20: EmaPoint[];
  ema50: EmaPoint[];
  activeStrategyAr: string;
  activeStrategyEn: string;
  citedStrategies: string[];
  playbookMode?: 'REVERSAL' | 'TREND_CONTINUATION';
  macroAlignment?: {
    scoreDelta: number;
    aligned: boolean;
    noteAr: string;
    noteEn: string;
  } | null;
  signalQuality?: SignalQualitySummary;
  vwapSeries?: EmaPoint[];
  aiThesis?: AiThesisSummary | null;
  customStrategyMatches?: CustomStrategyEvaluation[];
  activeCustomStrategy?: CustomStrategyEvaluation | null;
}
