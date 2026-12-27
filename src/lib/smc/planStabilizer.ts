import type { SymbolId, Timeframe } from '@/lib/market/types';
import type { SetupStatus, SmcAnalysisResult, TradeSetup } from './types';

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

  const tp1Dist = Math.abs(setup.tp1 - setup.entry);
  const favorableMove = isBuy
    ? lastPrice - setup.entry
    : setup.entry - lastPrice;
  if (tp1Dist > 0 && favorableMove >= tp1Dist * 0.85) {
    return 'MISSED_RAN_AWAY';
  }

  return verdict === 'ENTER_BUY' || verdict === 'ENTER_SELL'
    ? 'ACTIVE'
    : 'PENDING_PULLBACK';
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

  // Never keep a stale lock if user reset or no setup exists
  if (!freshSetup) {
    return {
      nextLock: null,
      stabilizedAnalysis: analysis,
      isLocked: false,
    };
  }

  // Try to preserve previous locked setup across ticks and calm candle closes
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
    const isNewClosedBar = latestClosedBarTime > prev.lastSeenClosedBarTime;
    const nextBarsElapsed = isNewClosedBar
      ? prev.barsElapsed + 1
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
          setup: frozenSetup,
        },
        isLocked: true,
      };
    }
  }

  // Otherwise, lock the fresh setup ONLY if it is still valid (not missed/invalidated)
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

  // Fresh setup is MISSED_RAN_AWAY or INVALIDATED -> clear lock
  return {
    nextLock: null,
    stabilizedAnalysis: analysis,
    isLocked: false,
  };
}
