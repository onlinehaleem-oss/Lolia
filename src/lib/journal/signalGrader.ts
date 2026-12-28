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

const TF_SECONDS: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
};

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

    const validGeometry =
      entry !== null &&
      stopLoss !== null &&
      tp2 !== null &&
      entry > 0 &&
      (isBuy ? stopLoss < entry && tp2 > entry : stopLoss > entry && tp2 < entry);

    if ((!isBuy && !isSell) || !validGeometry) {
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
    const tp1 =
      tp1Raw !== null && (isBuy ? tp1Raw > entry : tp1Raw < entry)
        ? tp1Raw
        : isBuy
          ? entry + risk * 1.2
          : entry - risk * 1.2;
    const tp1R = Math.abs(tp1 - entry) / risk;
    const key = `${sig.symbol}:${sig.timeframe}`;
    const pool = candlesBySymbolTf.get(key) ?? [];
    const createdMs = Date.parse(sig.created_at);
    const tfSec = TF_SECONDS[sig.timeframe] ?? 900;
    const tfMs = tfSec * 1000;

    // Require valid timestamp and contiguous history covering signal creation
    if (
      pool.length === 0 ||
      !Number.isFinite(createdMs) ||
      pool[0].time * 1000 > createdMs + tfMs
    ) {
      openCount++;
      gradedRows.push({
        ...sig,
        gradeStatus: 'OPEN',
        rMultiple: null,
        markPrice: pool.length > 0 ? round2(pool[pool.length - 1].close) : null,
        exitPrice: null,
      });
      continue;
    }

    const lastBar = pool[pool.length - 1];
    const markPrice = round2(lastBar.close);

    // Include bars whose close is strictly after signal creation
    const forward = pool.filter((c) => (c.time + tfSec) * 1000 > createdMs);

    // Step 1: Verify real entry fill BEFORE grading SL/TP (zero phantom wins!)
    let fillIdx = -1;
    for (let idx = 0; idx < forward.length; idx++) {
      const bar = forward[idx];
      const touchedEntry = bar.low <= entry && bar.high >= entry;
      if (touchedEntry) {
        fillIdx = idx;
        break;
      }
      // If price hit SL or TP1 before touching entry, setup expired/invalidated unfilled
      const hitInvalidOrRan = isBuy
        ? bar.low <= stopLoss || bar.high >= tp1
        : bar.high >= stopLoss || bar.low <= tp1;
      if (hitInvalidOrRan) {
        fillIdx = -2; // Explicitly expired/unfilled
        break;
      }
    }

    if (fillIdx < 0) {
      gradedRows.push({
        ...sig,
        gradeStatus: fillIdx === -2 ? 'NON_ACTIONABLE' : 'OPEN',
        rMultiple: null,
        markPrice,
        exitPrice: null,
      });
      if (fillIdx === -1) openCount++;
      continue;
    }

    // Step 2: Conservative SL-first evaluation after fill bar (no same-bar TP credit)
    let hitTp1 = false;
    let activeSl = stopLoss;
    let closedStatus: GradedSignalStatus | null = null;
    let exitPrice: number | null = null;
    let rMultiple = 0;

    const fillBar = forward[fillIdx];
    const slOnFillBar = isBuy ? fillBar.low <= activeSl : fillBar.high >= activeSl;
    if (slOnFillBar) {
      closedStatus = 'HIT_SL';
      exitPrice = round2(activeSl);
      rMultiple = -1.0;
    } else {
      for (let idx = fillIdx + 1; idx < forward.length; idx++) {
        const bar = forward[idx];
        const slHit = isBuy ? bar.low <= activeSl : bar.high >= activeSl;
        const tp2Hit = isBuy ? bar.high >= tp2 : bar.low <= tp2;
        const tp1HitNow =
          !hitTp1 && (isBuy ? bar.high >= tp1 : bar.low <= tp1);

        if (slHit) {
          closedStatus = hitTp1 ? 'HIT_TP1' : 'HIT_SL';
          exitPrice = round2(activeSl);
          rMultiple = hitTp1 ? round2(0.5 * tp1R) : -1.0;
          break;
        }
        if (tp2Hit) {
          closedStatus = 'HIT_TP2';
          exitPrice = round2(tp2);
          rMultiple = round2(0.5 * tp1R + 0.5 * (Math.abs(tp2 - entry) / risk));
          break;
        }
        if (tp1HitNow) {
          hitTp1 = true;
          activeSl = entry;
        }
      }
    }

    let finalStatus: GradedSignalStatus;
    if (closedStatus) {
      finalStatus = closedStatus;
    } else {
      // Unclosed trades (even post-TP1) stay OPEN until finalized by BE-SL or TP2
      const move = isBuy ? markPrice - entry : entry - markPrice;
      const markR = move / risk;
      rMultiple = hitTp1
        ? round2(0.5 * tp1R + 0.5 * markR)
        : round2(markR);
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
