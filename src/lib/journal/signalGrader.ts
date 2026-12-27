import type { Candle, SymbolId } from '@/lib/market/types';

export type GradedSignalStatus =
  | 'HIT_TP2'
  | 'HIT_TP1'
  | 'HIT_SL'
  | 'OPEN'
  | 'NON_ACTIONABLE';

export interface SignalSnapshotRow {
  id: number;
  symbol: string;
  timeframe: string;
  verdict: string;
  confidence: number | null;
  entry_price: number | string | null;
  stop_loss: number | string | null;
  tp1: number | string | null;
  tp2: number | string | null;
  risk_reward: number | string | null;
  headline_ar: string | null;
  headline_en: string | null;
  payload?: Record<string, unknown> | null;
  created_at: string;
}

export interface GradedSignalRow extends SignalSnapshotRow {
  gradeStatus: GradedSignalStatus;
  rMultiple: number | null;
  markPrice: number | null;
  exitPrice: number | null;
}

export interface SymbolAccuracyBucket {
  graded: number;
  wins: number;
  winRate: number;
  netR: number;
}

export interface AccuracyScoreboard {
  totalActionable: number;
  gradedCount: number;
  wins: number;
  losses: number;
  openCount: number;
  tp1HitRate: number;
  winRate: number;
  avgR: number;
  netR: number;
  bySymbol: Record<SymbolId, SymbolAccuracyBucket>;
}

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function toNum(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function gradeSignalsAgainstCandles(
  signals: SignalSnapshotRow[],
  candlesBySymbolTf: Map<string, Candle[]>,
): {
  signals: GradedSignalRow[];
  scoreboard: AccuracyScoreboard;
} {
  const gradedRows: GradedSignalRow[] = [];

  let totalActionable = 0;
  let gradedCount = 0;
  let wins = 0;
  let losses = 0;
  let openCount = 0;
  let tp1Hits = 0;
  let netR = 0;

  const bySymbol: Record<SymbolId, SymbolAccuracyBucket> = {
    XAUUSD: { graded: 0, wins: 0, winRate: 0, netR: 0 },
    BTCUSDT: { graded: 0, wins: 0, winRate: 0, netR: 0 },
  };

  for (const sig of signals) {
    const isBuy = sig.verdict === 'ENTER_BUY';
    const isSell = sig.verdict === 'ENTER_SELL';
    const entry = toNum(sig.entry_price);
    const stopLoss = toNum(sig.stop_loss);
    const tp2 = toNum(sig.tp2);
    const tp1Raw = toNum(sig.tp1);

    if (
      (!isBuy && !isSell) ||
      entry === null ||
      stopLoss === null ||
      tp2 === null ||
      entry <= 0
    ) {
      gradedRows.push({
        ...sig,
        gradeStatus: 'NON_ACTIONABLE',
        rMultiple: null,
        markPrice: null,
        exitPrice: null,
      });
      continue;
    }

    totalActionable++;
    const risk = Math.max(Math.abs(entry - stopLoss), entry * 0.0005);
    const tp1 = tp1Raw ?? (isBuy ? entry + risk : entry - risk);
    const key = `${sig.symbol}:${sig.timeframe}`;
    const pool = candlesBySymbolTf.get(key) ?? [];

    if (pool.length === 0) {
      openCount++;
      gradedRows.push({
        ...sig,
        gradeStatus: 'OPEN',
        rMultiple: null,
        markPrice: null,
        exitPrice: null,
      });
      continue;
    }

    const createdMs = Date.parse(sig.created_at);
    const lastBar = pool[pool.length - 1];
    const markPrice = round2(lastBar.close);

    // Filter bars at or after signal timestamp (allow 60s clock skew)
    const forward = Number.isFinite(createdMs)
      ? pool.filter((c) => c.time * 1000 >= createdMs - 60_000)
      : pool;

    let hitTp1 = false;
    let activeSl = stopLoss;
    let closedStatus: GradedSignalStatus | null = null;
    let exitPrice: number | null = null;
    let rMultiple = 0;

    // Conservative SL-first evaluation across forward bars
    for (const bar of forward) {
      const slHit = isBuy ? bar.low <= activeSl : bar.high >= activeSl;
      const tp2Hit = isBuy ? bar.high >= tp2 : bar.low <= tp2;
      const tp1HitNow =
        !hitTp1 && (isBuy ? bar.high >= tp1 : bar.low <= tp1);

      if (slHit) {
        closedStatus = hitTp1 ? 'HIT_TP1' : 'HIT_SL';
        exitPrice = round2(activeSl);
        rMultiple = hitTp1 ? 0.5 : -1.0;
        break;
      }
      if (tp2Hit) {
        closedStatus = 'HIT_TP2';
        exitPrice = round2(tp2);
        rMultiple = round2(0.5 * 1 + 0.5 * (Math.abs(tp2 - entry) / risk));
        break;
      }
      if (tp1HitNow) {
        hitTp1 = true;
        activeSl = entry;
      }
    }

    let finalStatus: GradedSignalStatus;
    if (closedStatus) {
      finalStatus = closedStatus;
    } else if (hitTp1) {
      const move = isBuy ? markPrice - entry : entry - markPrice;
      const markR = move / risk;
      rMultiple = round2(Math.max(0.5, 0.5 + 0.5 * markR));
      finalStatus = 'HIT_TP1';
    } else {
      const move = isBuy ? markPrice - entry : entry - markPrice;
      rMultiple = round2(move / risk);
      finalStatus = 'OPEN';
    }

    const symKey: SymbolId = sig.symbol === 'BTCUSDT' ? 'BTCUSDT' : 'XAUUSD';
    if (finalStatus === 'OPEN') {
      openCount++;
    } else {
      gradedCount++;
      netR = round2(netR + rMultiple);
      bySymbol[symKey].graded++;
      bySymbol[symKey].netR = round2(bySymbol[symKey].netR + rMultiple);
      if (finalStatus === 'HIT_TP2' || finalStatus === 'HIT_TP1') {
        wins++;
        tp1Hits++;
        bySymbol[symKey].wins++;
      } else {
        losses++;
      }
    }

    gradedRows.push({
      ...sig,
      gradeStatus: finalStatus,
      rMultiple,
      markPrice,
      exitPrice,
    });
  }

  for (const sym of ['XAUUSD', 'BTCUSDT'] as const) {
    const b = bySymbol[sym];
    b.winRate = b.graded > 0 ? Number(((b.wins / b.graded) * 100).toFixed(1)) : 0;
  }

  return {
    signals: gradedRows,
    scoreboard: {
      totalActionable,
      gradedCount,
      wins,
      losses,
      openCount,
      tp1HitRate:
        gradedCount > 0 ? Number(((tp1Hits / gradedCount) * 100).toFixed(1)) : 0,
      winRate:
        gradedCount > 0 ? Number(((wins / gradedCount) * 100).toFixed(1)) : 0,
      avgR: gradedCount > 0 ? round2(netR / gradedCount) : 0,
      netR,
      bySymbol,
    },
  };
}
