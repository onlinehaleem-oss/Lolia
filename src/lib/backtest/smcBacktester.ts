import type { Candle, SymbolId } from '@/lib/market/types';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';

export interface BacktestTrade {
  entryIndex: number;
  exitIndex: number;
  side: 'BUY' | 'SELL';
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  exitPrice: number;
  outcome: 'TP2' | 'TP1_BE' | 'SL' | 'EOD';
  rMultiple: number;
  time: number;
}

export interface BacktestSummary {
  barsScanned: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  netR: number;
  profitFactor: number;
  maxDrawdownR: number;
  trades: BacktestTrade[];
}

export function runInstantSmcBacktest(
  candles: Candle[],
  symbol: SymbolId,
): BacktestSummary {
  const startIdx = Math.min(30, Math.max(12, Math.floor(candles.length * 0.25)));
  const trades: BacktestTrade[] = [];

  if (candles.length <= startIdx + 2) {
    return {
      barsScanned: candles.length,
      totalTrades: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      netR: 0,
      profitFactor: 0,
      maxDrawdownR: 0,
      trades: [],
    };
  }

  let i = startIdx;
  while (i < candles.length - 1) {
    const slice = candles.slice(Math.max(0, i - 110), i + 1);
    const analysis = analyzeMarketSmc(slice, null, { symbol });

    if (
      (analysis.verdict === 'ENTER_BUY' || analysis.verdict === 'ENTER_SELL') &&
      analysis.setup
    ) {
      const s = analysis.setup;
      const isBuy = s.side === 'BUY';
      const risk = Math.max(Math.abs(s.entry - s.stopLoss), s.entry * 0.0005);
      let activeSl = s.stopLoss;
      let hitTp1 = false;
      let exitIdx = candles.length - 1;
      let exitPrice = candles[candles.length - 1].close;
      let outcome: BacktestTrade['outcome'] = 'EOD';

      for (let j = i + 1; j < candles.length; j++) {
        const bar = candles[j];
        const slHit = isBuy ? bar.low <= activeSl : bar.high >= activeSl;
        const tp2Hit = isBuy ? bar.high >= s.tp2 : bar.low <= s.tp2;
        const tp1Hit = !hitTp1 && (isBuy ? bar.high >= s.tp1 : bar.low <= s.tp1);

        if (slHit) {
          exitIdx = j;
          exitPrice = activeSl;
          outcome = hitTp1 ? 'TP1_BE' : 'SL';
          break;
        }
        if (tp2Hit) {
          exitIdx = j;
          exitPrice = s.tp2;
          outcome = 'TP2';
          break;
        }
        if (tp1Hit) {
          hitTp1 = true;
          activeSl = s.entry; // Move SL to breakeven
        }
      }

      let rMultiple = 0;
      if (outcome === 'TP2') {
        rMultiple = Number(
          (0.5 * 1 + 0.5 * (Math.abs(s.tp2 - s.entry) / risk)).toFixed(2),
        );
      } else if (outcome === 'TP1_BE') {
        rMultiple = 0.5;
      } else if (outcome === 'SL') {
        rMultiple = -1.0;
      } else {
        const move = isBuy ? exitPrice - s.entry : s.entry - exitPrice;
        rMultiple = Number((move / risk).toFixed(2));
      }

      trades.push({
        entryIndex: i,
        exitIndex: exitIdx,
        side: s.side,
        entryPrice: s.entry,
        stopLoss: s.stopLoss,
        tp1: s.tp1,
        tp2: s.tp2,
        exitPrice,
        outcome,
        rMultiple,
        time: candles[i].time,
      });

      i = exitIdx + 1;
      continue;
    }

    i++;
  }

  const wins = trades.filter((t) => t.rMultiple > 0).length;
  const losses = trades.filter((t) => t.rMultiple < 0).length;
  const grossWin = trades
    .filter((t) => t.rMultiple > 0)
    .reduce((a, t) => a + t.rMultiple, 0);
  const grossLoss = Math.abs(
    trades.filter((t) => t.rMultiple < 0).reduce((a, t) => a + t.rMultiple, 0),
  );
  const netR = Number(trades.reduce((a, t) => a + t.rMultiple, 0).toFixed(2));
  const winRate =
    trades.length > 0 ? Number(((wins / trades.length) * 100).toFixed(1)) : 0;
  const profitFactor =
    grossLoss > 0
      ? Number((grossWin / grossLoss).toFixed(2))
      : grossWin > 0
        ? 9.99
        : 0;

  let eq = 0;
  let peak = 0;
  let maxDD = 0;
  for (const t of trades) {
    eq += t.rMultiple;
    if (eq > peak) peak = eq;
    const dd = peak - eq;
    if (dd > maxDD) maxDD = dd;
  }

  return {
    barsScanned: candles.length,
    totalTrades: trades.length,
    wins,
    losses,
    winRate,
    netR,
    profitFactor,
    maxDrawdownR: Number(maxDD.toFixed(2)),
    trades: trades.reverse(),
  };
}
