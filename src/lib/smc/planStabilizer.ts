import type { SymbolId, Timeframe } from '@/lib/market/types';
import type {
  SetupStatus,
  SignalQualitySummary,
  SmcAnalysisResult,
  TradeSetup,
} from './types';

export interface LockedPlanState {
  symbol: SymbolId;
  timeframe: Timeframe;
  setup: TradeSetup;
  lockedAtBarTime: number;
  latestBreakKey: string;
  lastSeenClosedBarTime: number;
  barsElapsed: number;
}

export const PLAN_MAX_LOCK_BARS = 12;

const TF_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
};

function getLatestBreakKey(analysis: SmcAnalysisResult): string {
  const breaks = analysis.structure.breaks;
  if (breaks.length === 0) return 'NONE';
  const last = breaks[breaks.length - 1];
  return `${last.type}:${last.direction}:${last.price.toFixed(2)}`;
}

function evaluateLivePlanStatus(
  setup: TradeSetup,
  lastPrice: number,
  verdict: SmcAnalysisResult['verdict'],
): SetupStatus {
  const isBuy = setup.side === 'BUY';
  const invalidated = isBuy
    ? lastPrice <= setup.stopLoss
    : lastPrice >= setup.stopLoss;
  if (invalidated) return 'INVALIDATED';

  // Match signalEngine.ts threshold exactly: 0.85R from entry
  const riskDist = Math.abs(setup.entry - setup.stopLoss);
  const favorableMove = isBuy
    ? lastPrice - setup.entry
    : setup.entry - lastPrice;
  if (riskDist > 0 && favorableMove >= riskDist * 0.85) {
    return 'MISSED_RAN_AWAY';
  }

  return verdict === 'ENTER_BUY' || verdict === 'ENTER_SELL'
    ? 'ACTIVE'
    : 'PENDING_PULLBACK';
}

function recomputeQualityProximity(
  quality: SignalQualitySummary | undefined,
  setup: TradeSetup,
  lastPrice: number,
  atr: number,
): SignalQualitySummary | undefined {
  if (!quality) return undefined;
  const safeAtr = Math.max(atr, 0.0001);
  if (!Number.isFinite(lastPrice) || lastPrice <= 0) return quality;
  const entryDistanceUsd = Number(Math.abs(lastPrice - setup.entry).toFixed(2));
  const entryDistancePct = Number(
    ((entryDistanceUsd / Math.max(setup.entry, 1)) * 100).toFixed(2),
  );
  let proximityState: SignalQualitySummary['proximityState'] = 'FAR';
  if (setup.status === 'MISSED_RAN_AWAY') {
    proximityState = 'EXTENDED';
  } else if (entryDistanceUsd <= safeAtr * 0.35) {
    proximityState = 'AT_ZONE';
  } else if (entryDistanceUsd <= safeAtr * 1.25) {
    proximityState = 'APPROACHING';
  }
  return {
    ...quality,
    entryDistanceUsd,
    entryDistancePct,
    proximityState,
  };
}

export function stabilizeTradePlan(params: {
  prev: LockedPlanState | null;
  symbol: SymbolId;
  timeframe: Timeframe;
  analysis: SmcAnalysisResult;
  latestClosedBarTime: number;
  forceReset?: boolean;
}): {
  nextLock: LockedPlanState | null;
  stabilizedAnalysis: SmcAnalysisResult;
  isLocked: boolean;
} {
  const { prev, symbol, timeframe, analysis, latestClosedBarTime, forceReset } =
    params;
  const freshSetup = analysis.setup;
  const latestBreakKey = getLatestBreakKey(analysis);

  if (!freshSetup) {
    return {
      nextLock: null,
      stabilizedAnalysis: analysis,
      isLocked: false,
    };
  }

  if (
    !forceReset &&
    prev &&
    prev.symbol === symbol &&
    prev.timeframe === timeframe &&
    prev.setup.side === freshSetup.side
  ) {
    const liveStatus = evaluateLivePlanStatus(
      prev.setup,
      analysis.lastPrice,
      analysis.verdict,
    );
    const hasNewBreak = latestBreakKey !== prev.latestBreakKey;
    const tfSec = TF_SECONDS[timeframe];
    const nextBarsElapsed =
      latestClosedBarTime > prev.lastSeenClosedBarTime
        ? Math.max(
            prev.barsElapsed + 1,
            Math.floor((latestClosedBarTime - prev.lockedAtBarTime) / tfSec),
          )
        : prev.barsElapsed;

    if (
      liveStatus !== 'INVALIDATED' &&
      liveStatus !== 'MISSED_RAN_AWAY' &&
      !hasNewBreak &&
      nextBarsElapsed < PLAN_MAX_LOCK_BARS
    ) {
      const frozenSetup: TradeSetup = {
        ...prev.setup,
        status: liveStatus,
      };
      const updatedQuality = recomputeQualityProximity(
        analysis.signalQuality,
        frozenSetup,
        analysis.lastPrice,
        analysis.structure.atr || 1,
      );
      const isFar =
        updatedQuality?.proximityState === 'FAR' ||
        updatedQuality?.proximityState === 'EXTENDED';
      const safeVerdict =
        (analysis.verdict === 'ENTER_BUY' || analysis.verdict === 'ENTER_SELL') &&
        isFar
          ? 'WAIT'
          : analysis.verdict;

      return {
        nextLock: {
          ...prev,
          setup: frozenSetup,
          lastSeenClosedBarTime: Math.max(
            prev.lastSeenClosedBarTime,
            latestClosedBarTime,
          ),
          barsElapsed: nextBarsElapsed,
        },
        stabilizedAnalysis: {
          ...analysis,
          verdict: safeVerdict,
          setup: frozenSetup,
          signalQuality: updatedQuality,
          invalidationAr: `مراقبة مستوى وقف الخسارة المثبّت: ${frozenSetup.stopLoss.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          invalidationEn: `Monitoring locked invalidation level: ${frozenSetup.stopLoss.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        },
        isLocked: true,
      };
    }
  }

  if (
    freshSetup.status === 'ACTIVE' ||
    freshSetup.status === 'PENDING_PULLBACK'
  ) {
    const nextLock: LockedPlanState = {
      symbol,
      timeframe,
      setup: freshSetup,
      lockedAtBarTime: freshSetup.anchorBarTime ?? latestClosedBarTime,
      latestBreakKey,
      lastSeenClosedBarTime: latestClosedBarTime,
      barsElapsed: 0,
    };
    return {
      nextLock,
      stabilizedAnalysis: analysis,
      isLocked: true,
    };
  }

  return {
    nextLock: null,
    stabilizedAnalysis: analysis,
    isLocked: false,
  };
}
