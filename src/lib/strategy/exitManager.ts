import type { Candle } from '@/lib/market/types';
import type { ActivePosition, StructureBreak } from '@/lib/smc/types';
import type { ExitGuidance, RegimeSnapshot } from './types';

function round2(v: number): number {
  return Number(v.toFixed(2));
}

/**
 * Ported from tradermonty/claude-trading-skills: `exit-manager`
 * Evaluates Stop Loss, Take Profit 1/2, Breakeven shift, ATR trailing stop,
 * opposing CHoCH invalidation, volatility shock warning, and stale timeout.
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

  const pnlPct = isBuy
    ? ((lastPrice - activePosition.entryPrice) / activePosition.entryPrice) * 100
    : ((activePosition.entryPrice - lastPrice) / activePosition.entryPrice) * 100;

  const tp1Hit = isBuy
    ? lastPrice >= activePosition.tp1
    : lastPrice <= activePosition.tp1;
  const tp2Hit = isBuy
    ? lastPrice >= activePosition.tp2
    : lastPrice <= activePosition.tp2;
  const slHit = isBuy
    ? lastPrice <= activePosition.stopLoss
    : lastPrice >= activePosition.stopLoss;

  const opposingChoch = Boolean(
    lastChoch &&
      lastChoch.direction === (isBuy ? 'BEARISH' : 'BULLISH') &&
      lastChoch.breakIndex >= candles.length - 5,
  );

  const openedSec = Math.floor(activePosition.openedAt / 1000);
  const barsHeld = candles.filter((c) => c.time >= openedSec).length;
  const staleWarning = barsHeld >= 24 && Math.abs(pnlPct) < 0.15;

  const safeAtr = Math.max(atr, lastPrice * 0.001);
  const rawTrail = isBuy
    ? lastPrice - safeAtr * 1.5
    : lastPrice + safeAtr * 1.5;
  const trailingStopPrice = tp1Hit
    ? round2(
        isBuy
          ? Math.max(activePosition.entryPrice, rawTrail)
          : Math.min(activePosition.entryPrice, rawTrail),
      )
    : null;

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

  if (slHit || opposingChoch) {
    return {
      action: 'EXIT_INVALIDATED',
      trailingStopPrice: null,
      barsHeld,
      staleWarning: false,
      reasonAr: slHit
        ? `تم كسر وقف الخسارة (${activePosition.stopLoss}) — اخرج فوراً بدون تردد.`
        : 'ظهر CHoCH معاكس يلغي فكرة الصفقة — الخروج يقلل المخاطرة.',
      reasonEn: slHit
        ? `Stop loss (${activePosition.stopLoss}) breached — exit immediately.`
        : 'Opposing CHoCH invalidates the thesis — exit to cut risk.',
    };
  }

  if (regime.volatilityState === 'CRITICAL_SHOCK') {
    return {
      action: 'TAKE_PARTIAL',
      trailingStopPrice: trailingStopPrice ?? activePosition.stopLoss,
      barsHeld,
      staleWarning: false,
      reasonAr: 'صدمة تقلب عالية (Z ≥ 2.0) — احجز جزء من الصفقة وقلّل المخاطرة فوراً.',
      reasonEn: 'Critical volatility shock (Z >= 2.0) — take partials and tighten stop.',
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
