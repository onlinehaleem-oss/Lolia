import type { Candle } from '@/lib/market/types';
import type { ActivePosition, StructureBreak } from '@/lib/smc/types';
import type { ExitGuidance, RegimeSnapshot } from './types';

function round2(v: number): number {
  return Number(v.toFixed(2));
}

/**
 * Ported from tradermonty/claude-trading-skills: `exit-manager`
 * Walks post-entry bars chronologically to maintain persistent TP1/BE/trailing state,
 * guards against pre-entry CHoCH false invalidation, and handles volatility shocks.
 */
export function evaluateExitManager(params: {
  candles: Candle[];
  activePosition: ActivePosition;
  atr: number;
  lastChoch?: StructureBreak;
  regime: RegimeSnapshot;
}): ExitGuidance {
  const { candles, activePosition, atr, lastChoch, regime } = params;
  const lastPrice = candles[candles.length - 1]?.close ?? activePosition.entryPrice;
  const isBuy = activePosition.side === 'BUY';
  const entry = activePosition.entryPrice > 0 ? activePosition.entryPrice : lastPrice || 1;
  const safeAtr = Math.max(atr, lastPrice * 0.001);

  const openedSec = Math.floor(activePosition.openedAt / 1000);
  const postEntryBars = candles.filter((c) => c.time >= openedSec);
  const barsHeld = postEntryBars.length;

  let tp1Hit = false;
  let tp2Hit = false;
  let slHit = false;
  let activeStop = activePosition.stopLoss;
  let peakTrail: number | null = null;

  for (const bar of postEntryBars) {
    if (isBuy) {
      if (bar.low <= activeStop) {
        slHit = true;
        break;
      }
      if (bar.high >= activePosition.tp2) {
        tp2Hit = true;
        tp1Hit = true;
        break;
      }
      if (!tp1Hit && bar.high >= activePosition.tp1) {
        tp1Hit = true;
        activeStop = Math.max(activeStop, activePosition.entryPrice);
      }
      if (tp1Hit) {
        const candidateTrail = round2(
          Math.max(activePosition.entryPrice, bar.high - safeAtr * 1.5),
        );
        peakTrail = peakTrail === null ? candidateTrail : Math.max(peakTrail, candidateTrail);
        activeStop = Math.max(activeStop, peakTrail);
      }
    } else {
      if (bar.high >= activeStop) {
        slHit = true;
        break;
      }
      if (bar.low <= activePosition.tp2) {
        tp2Hit = true;
        tp1Hit = true;
        break;
      }
      if (!tp1Hit && bar.low <= activePosition.tp1) {
        tp1Hit = true;
        activeStop = Math.min(activeStop, activePosition.entryPrice);
      }
      if (tp1Hit) {
        const candidateTrail = round2(
          Math.min(activePosition.entryPrice, bar.low + safeAtr * 1.5),
        );
        peakTrail = peakTrail === null ? candidateTrail : Math.min(peakTrail, candidateTrail);
        activeStop = Math.min(activeStop, peakTrail);
      }
    }
  }

  // Also check live lastPrice against initial levels when no post-entry bar is available yet
  if (postEntryBars.length === 0) {
    tp1Hit = isBuy
      ? lastPrice >= activePosition.tp1
      : lastPrice <= activePosition.tp1;
    tp2Hit = isBuy
      ? lastPrice >= activePosition.tp2
      : lastPrice <= activePosition.tp2;
    slHit = isBuy
      ? lastPrice <= activePosition.stopLoss
      : lastPrice >= activePosition.stopLoss;
    if (tp1Hit) {
      peakTrail = round2(
        isBuy
          ? Math.max(activePosition.entryPrice, lastPrice - safeAtr * 1.5)
          : Math.min(activePosition.entryPrice, lastPrice + safeAtr * 1.5),
      );
    }
  }

  const pnlPct = isBuy
    ? ((lastPrice - entry) / entry) * 100
    : ((entry - lastPrice) / entry) * 100;

  // Require opposing CHoCH break bar to have occurred strictly AFTER position entry
  const chochBarTime = lastChoch ? candles[lastChoch.breakIndex]?.time ?? 0 : 0;
  const opposingChoch = Boolean(
    lastChoch &&
      chochBarTime >= openedSec &&
      lastChoch.direction === (isBuy ? 'BEARISH' : 'BULLISH') &&
      lastChoch.breakIndex >= candles.length - 5,
  );

  const staleWarning = barsHeld >= 24 && Math.abs(pnlPct) < 0.15;
  const trailingStopPrice = tp1Hit ? peakTrail : null;

  if (tp2Hit || (tp1Hit && opposingChoch)) {
    return {
      action: 'EXIT_PROFIT',
      trailingStopPrice,
      barsHeld,
      staleWarning: false,
      reasonAr: tp2Hit
        ? `تم تحقيق TP2 (${activePosition.tp2}) — أغلق الصفقة بالكامل لحماية الربح.`
        : 'تم تحقيق TP1 مع ظهور CHoCH معاكس — اخرج بجني الأرباح الآن.',
      reasonEn: tp2Hit
        ? `TP2 (${activePosition.tp2}) reached — close full position to lock profit.`
        : 'TP1 hit alongside opposing CHoCH — exit now to secure gains.',
    };
  }

  if (slHit) {
    if (tp1Hit) {
      return {
        action: 'EXIT_PROFIT',
        trailingStopPrice,
        barsHeld,
        staleWarning: false,
        reasonAr: `تم لمس وقف الحماية/Trailing Stop عند ${round2(activeStop)} بعد تحقيق TP1 — أُغلقت الصفقة بأمان.`,
        reasonEn: `Trailing/breakeven stop (${round2(activeStop)}) hit after TP1 — secure remaining exit.`,
      };
    }
    return {
      action: 'EXIT_INVALIDATED',
      trailingStopPrice: null,
      barsHeld,
      staleWarning: false,
      reasonAr: `تم كسر وقف الخسارة (${activePosition.stopLoss}) — اخرج فوراً بدون تردد.`,
      reasonEn: `Stop loss (${activePosition.stopLoss}) breached — exit immediately.`,
    };
  }

  if (opposingChoch) {
    return {
      action: 'EXIT_INVALIDATED',
      trailingStopPrice: null,
      barsHeld,
      staleWarning: false,
      reasonAr: 'ظهر CHoCH معاكس بعد الدخول يلغي فكرة الصفقة — الخروج يقلل المخاطرة.',
      reasonEn: 'Post-entry opposing CHoCH invalidates the thesis — exit to cut risk.',
    };
  }

  if (regime.volatilityState === 'CRITICAL_SHOCK') {
    const inProfit = pnlPct > 0;
    return {
      action: 'TAKE_PARTIAL',
      trailingStopPrice: trailingStopPrice ?? activePosition.stopLoss,
      barsHeld,
      staleWarning: false,
      reasonAr: inProfit
        ? 'صدمة تقلب عالية (Z ≥ 2.0) — احجز جزء من الربح وقلّل المخاطرة فوراً.'
        : 'صدمة تقلب عالية (Z ≥ 2.0) — خفّف حجم الصفقة أو ضيّق الوقف لحماية رأس المال.',
      reasonEn: inProfit
        ? 'Critical volatility shock (Z >= 2.0) — secure partial profits and tighten stop.'
        : 'Critical volatility shock (Z >= 2.0) — reduce exposure and tighten stop to protect capital.',
    };
  }

  if (tp1Hit) {
    return {
      action: 'MOVE_BE',
      trailingStopPrice,
      barsHeld,
      staleWarning: false,
      reasonAr: `تحقق TP1 (${activePosition.tp1}) — انقل الستوب للدخول أو Trailing Stop عند ${trailingStopPrice}.`,
      reasonEn: `TP1 (${activePosition.tp1}) hit — move SL to BE or trail at ${trailingStopPrice}.`,
    };
  }

  return {
    action: 'HOLD',
    trailingStopPrice: null,
    barsHeld,
    staleWarning,
    reasonAr: staleWarning
      ? 'الصفقة متوقفة منذ أكثر من 24 شمعة — راقب احتمال فشل الزخم.'
      : 'الصفقة تسير ضمن الخطة — احتفظ مع احترام وقف الخسارة.',
    reasonEn: staleWarning
      ? 'Position stalled 24+ bars — monitor for timeout/momentum decay.'
      : 'Trade active within plan — hold while honoring stop loss.',
  };
}
