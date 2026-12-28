import type { SymbolId, Timeframe } from '@/lib/market/types';

export interface ClosedTradeRecord {
  id: string;
  symbol: SymbolId;
  timeframe: Timeframe;
  side: 'BUY' | 'SELL';
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  exitPrice: number;
  status: 'CLOSED_TP' | 'CLOSED_SL' | 'CLOSED_MANUAL';
  openedAt: number;
  closedAt: number;
  rMultiple: number;
  pnlPercent: number;
}

export interface JournalStats {
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  avgWinR: number;
  avgLossR: number;
  expectancyR: number;
  profitFactor: number;
  totalR: number;
  todayR: number;
  dailyLossLocked: boolean;
  equityCurveR: number[];
}

export function computeTradeRMultiple(params: {
  side: 'BUY' | 'SELL';
  entryPrice: number;
  stopLoss: number;
  exitPrice: number;
}): { rMultiple: number; pnlPercent: number } {
  if (
    !Number.isFinite(params.entryPrice) ||
    !Number.isFinite(params.stopLoss) ||
    !Number.isFinite(params.exitPrice) ||
    params.entryPrice <= 0
  ) {
    return { rMultiple: 0, pnlPercent: 0 };
  }
  const isBuy = params.side === 'BUY';
  const rawMove = isBuy
    ? params.exitPrice - params.entryPrice
    : params.entryPrice - params.exitPrice;
  const risk = Math.max(
    Math.abs(params.entryPrice - params.stopLoss),
    params.entryPrice * 0.0005,
  );
  const rMultiple = Number((rawMove / risk).toFixed(2));
  const pnlPercent = Number(((rawMove / params.entryPrice) * 100).toFixed(2));
  return { rMultiple, pnlPercent };
}

function isSameUtcDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

export function computeJournalStats(
  trades: ClosedTradeRecord[],
  options?: { dailyLossLimitR?: number; nowMs?: number },
): JournalStats {
  const dailyLossLimitR = options?.dailyLossLimitR ?? -2;
  const nowMs = options?.nowMs ?? Date.now();

  if (trades.length === 0) {
    return {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      avgWinR: 0,
      avgLossR: 0,
      expectancyR: 0,
      profitFactor: 0,
      totalR: 0,
      todayR: 0,
      dailyLossLocked: false,
      equityCurveR: [0],
    };
  }

  const chronological = [...trades].sort((a, b) => a.closedAt - b.closedAt);
  const winList = chronological.filter((t) => t.rMultiple > 0);
  const lossList = chronological.filter((t) => t.rMultiple < 0);

  const grossWinR = winList.reduce((acc, t) => acc + t.rMultiple, 0);
  const grossLossR = Math.abs(lossList.reduce((acc, t) => acc + t.rMultiple, 0));
  const totalR = Number(
    chronological.reduce((acc, t) => acc + t.rMultiple, 0).toFixed(2),
  );

  const todayR = Number(
    chronological
      .filter((t) => isSameUtcDay(t.closedAt, nowMs))
      .reduce((acc, t) => acc + t.rMultiple, 0)
      .toFixed(2),
  );

  const totalTrades = chronological.length;
  const wins = winList.length;
  const losses = lossList.length;
  const winRate = Number(((wins / totalTrades) * 100).toFixed(1));
  const avgWinR = wins > 0 ? Number((grossWinR / wins).toFixed(2)) : 0;
  const avgLossR = losses > 0 ? Number((grossLossR / losses).toFixed(2)) : 0;
  const expectancyR = Number((totalR / totalTrades).toFixed(2));
  const profitFactor =
    grossLossR > 0
      ? Number((grossWinR / grossLossR).toFixed(2))
      : grossWinR > 0
        ? 9.99
        : 0;

  let running = 0;
  const equityCurveR = [0];
  for (const t of chronological) {
    running = Number((running + t.rMultiple).toFixed(2));
    equityCurveR.push(running);
  }

  return {
    totalTrades,
    wins,
    losses,
    winRate,
    avgWinR,
    avgLossR,
    expectancyR,
    profitFactor,
    totalR,
    todayR,
    dailyLossLocked: todayR <= dailyLossLimitR,
    equityCurveR,
  };
}
