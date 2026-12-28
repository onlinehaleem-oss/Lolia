import { evaluateCustomStrategiesOnChart } from '@/lib/knowledge/strategyCompiler';
import type { StrategyModule } from '@/lib/knowledge/types';
import type { MacroIntelResponse } from '@/lib/market/macroIntel';
import type { Candle, SymbolId } from '@/lib/market/types';
import { evaluateDisciplineGate } from '@/lib/strategy/disciplineGate';
import { evaluateExitManager } from '@/lib/strategy/exitManager';
import {
  computeEmaSeries,
  selectActiveStrategyLabel,
} from '@/lib/strategy/goldPlaybook';
import { detectMarketRegime } from '@/lib/strategy/regimeDetector';
import { analyzeTradingSession } from '@/lib/strategy/sessions';
import type { HtfBiasSnapshot } from '@/lib/strategy/types';
import {
  detectSmcStructure,
  computeSessionVwap,
  detectRejectionConfirmation,
} from './detector';
import type {
  ActivePosition,
  PlaybookStep,
  PositionMetrics,
  RecapItem,
  SetupStatus,
  SignalGrade,
  SignalQualitySummary,
  SignalVerdict,
  SmcAnalysisResult,
  SmcStructure,
  TradeSetup,
} from './types';
import type { DisciplineGateResult, SessionSnapshot } from '@/lib/strategy/types';

function roundPrice(value: number): number {
  if (value >= 1000) return Number(value.toFixed(2));
  if (value >= 10) return Number(value.toFixed(2));
  return Number(value.toFixed(4));
}

function fmt(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function computeMacroAlignment(params: {
  symbol: SymbolId;
  side: 'BUY' | 'SELL';
  macroIntel?: MacroIntelResponse | null;
}): {
  scoreDelta: number;
  aligned: boolean;
  noteAr: string;
  noteEn: string;
} | null {
  const { symbol, side, macroIntel } = params;
  if (!macroIntel) return null;

  let scoreDelta = 0;
  const notesAr: string[] = [];
  const notesEn: string[] = [];
  const isBuy = side === 'BUY';

  if (symbol === 'XAUUSD' && macroIntel.goldMacro?.dxyChangePercent !== null && macroIntel.goldMacro?.dxyChangePercent !== undefined) {
    const dxyPct = macroIntel.goldMacro.dxyChangePercent;
    if ((isBuy && dxyPct >= 0.35) || (!isBuy && dxyPct <= -0.35)) {
      scoreDelta -= 15;
      notesAr.push(`DXY معاكس (${dxyPct >= 0 ? '+' : ''}${dxyPct}%)`);
      notesEn.push(`DXY opposing (${dxyPct >= 0 ? '+' : ''}${dxyPct}%)`);
    } else if ((isBuy && dxyPct <= -0.25) || (!isBuy && dxyPct >= 0.25)) {
      scoreDelta += 8;
      notesAr.push(`DXY داعم (${dxyPct >= 0 ? '+' : ''}${dxyPct}%)`);
      notesEn.push(`DXY supportive (${dxyPct >= 0 ? '+' : ''}${dxyPct}%)`);
    }
  }

  if (symbol === 'BTCUSDT' && macroIntel.btcDerivatives) {
    const flow = macroIntel.btcDerivatives.flowSignal;
    const opposing =
      (isBuy && (flow === 'CROWDED_LONG' || flow === 'SELLERS_DOMINANT')) ||
      (!isBuy && (flow === 'CROWDED_SHORT' || flow === 'BUYERS_DOMINANT'));
    const supportive =
      (isBuy && (flow === 'CROWDED_SHORT' || flow === 'BUYERS_DOMINANT')) ||
      (!isBuy && (flow === 'CROWDED_LONG' || flow === 'SELLERS_DOMINANT'));

    if (opposing) {
      scoreDelta -= 15;
      notesAr.push(macroIntel.btcDerivatives.noteAr);
      notesEn.push(macroIntel.btcDerivatives.noteEn);
    } else if (supportive) {
      scoreDelta += 8;
      notesAr.push(macroIntel.btcDerivatives.noteAr);
      notesEn.push(macroIntel.btcDerivatives.noteEn);
    }
  }

  const mtf = macroIntel.mtfMatrix ?? [];
  if (mtf.length >= 3) {
    const targetBias = isBuy ? 'BULLISH' : 'BEARISH';
    const oppBias = isBuy ? 'BEARISH' : 'BULLISH';
    const alignedCount = mtf.filter((m) => m.bias === targetBias).length;
    const oppCount = mtf.filter((m) => m.bias === oppBias).length;
    if (alignedCount >= 3) {
      scoreDelta += 7;
      notesAr.push(`توافق فريمات ${alignedCount}/${mtf.length}`);
      notesEn.push(`MTF aligned ${alignedCount}/${mtf.length}`);
    } else if (oppCount >= 3) {
      scoreDelta -= 12;
      notesAr.push(`تعارض فريمات ${oppCount}/${mtf.length}`);
      notesEn.push(`MTF opposing ${oppCount}/${mtf.length}`);
    }
  }

  const aligned = scoreDelta > -15;
  return {
    scoreDelta,
    aligned,
    noteAr:
      notesAr.length > 0
        ? notesAr.join(' · ')
        : 'الماكرو والفريمات في حالة حياد',
    noteEn:
      notesEn.length > 0
        ? notesEn.join(' · ')
        : 'Macro & MTF matrix neutral',
  };
}

export function computeSignalQuality(params: {
  verdict: SignalVerdict;
  baseConfluence: number;
  setup: TradeSetup | null;
  lastPrice: number;
  atr: number;
  structure: SmcStructure;
  session: SessionSnapshot;
  htfBias: HtfBiasSnapshot | null;
  disciplineGate: DisciplineGateResult;
  macroAlignment: {
    scoreDelta: number;
    aligned: boolean;
    noteAr: string;
    noteEn: string;
  } | null;
  playbookMode: 'REVERSAL' | 'TREND_CONTINUATION';
  hasDisplacement?: boolean;
  opposingSweepTrap?: boolean;
  extremePdTrap?: boolean;
}): SignalQualitySummary {
  const {
    verdict,
    baseConfluence,
    setup,
    lastPrice,
    atr,
    structure,
    session,
    htfBias,
    disciplineGate,
    macroAlignment,
    hasDisplacement = false,
    opposingSweepTrap = false,
    extremePdTrap = false,
  } = params;

  const safeAtr = Math.max(atr, 0.0001);
  const side = setup?.side ?? (verdict === 'ENTER_SELL' ? 'SELL' : 'BUY');
  const isBuy = side === 'BUY';
  const targetDir = isBuy ? 'BULLISH' : 'BEARISH';

  const sweepAligned = Boolean(
    structure.liquiditySweep &&
      ((isBuy && structure.liquiditySweep.type === 'BULLISH_SSL_SWEEP') ||
        (!isBuy && structure.liquiditySweep.type === 'BEARISH_BSL_SWEEP')),
  );
  const asianSweepAligned = Boolean(
    (isBuy && session.asianSweep === 'SWEPT_LOW_BULLISH') ||
      (!isBuy && session.asianSweep === 'SWEPT_HIGH_BEARISH'),
  );
  const vwapAligned = Boolean(
    structure.vwap !== null &&
      structure.vwap !== undefined &&
      (isBuy ? lastPrice >= structure.vwap : lastPrice <= structure.vwap),
  );
  const htfAligned = Boolean(htfBias && htfBias.bias === targetDir);
  const rvolStrong = Boolean(structure.rvol !== null && structure.rvol !== undefined && structure.rvol >= 1.3);

  const rawScore =
    baseConfluence +
    (sweepAligned || asianSweepAligned ? 10 : 0) +
    (hasDisplacement ? 6 : 0) +
    (structure.rejectionConfirmed ? 8 : 0) +
    (rvolStrong ? 5 : 0) +
    (vwapAligned ? 4 : 0) +
    (htfAligned ? 6 : 0) +
    (macroAlignment?.scoreDelta ?? 0) -
    (opposingSweepTrap ? 20 : 0) -
    (extremePdTrap ? 12 : 0);
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  const isEnter = verdict === 'ENTER_BUY' || verdict === 'ENTER_SELL';
  let grade: SignalGrade = 'WAIT';
  const eliteSniperConfirm =
    (sweepAligned || asianSweepAligned) &&
    (Boolean(structure.rejectionConfirmed) || hasDisplacement) &&
    macroAlignment?.aligned !== false;
  const fullReversalConfirm =
    baseConfluence >= 100 &&
    Boolean(hasDisplacement) &&
    (Boolean(structure.rejectionConfirmed) || sweepAligned || asianSweepAligned || htfAligned) &&
    macroAlignment?.aligned !== false;

  if (
    isEnter &&
    disciplineGate.approved &&
    score >= 94 &&
    (eliteSniperConfirm || fullReversalConfirm)
  ) {
    grade = 'A+';
  } else if (isEnter && disciplineGate.approved && score >= 75) {
    grade = 'A';
  } else if (
    !isEnter &&
    setup &&
    setup.status === 'PENDING_PULLBACK' &&
    baseConfluence >= 50
  ) {
    grade = 'B';
  }

  const reasonsAr: string[] = [];
  const reasonsEn: string[] = [];

  if (sweepAligned && structure.liquiditySweep) {
    reasonsAr.push(`سحب سيولة ${structure.liquiditySweep.source === 'EQ_POOL' ? 'EQH/EQL' : structure.liquiditySweep.source === 'PDL_PDH' ? 'PDH/PDL' : 'قمة/قاع'} عند ${fmt(structure.liquiditySweep.sweptLevel)}`);
    reasonsEn.push(`${structure.liquiditySweep.source} liquidity swept at ${fmt(structure.liquiditySweep.sweptLevel)}`);
  } else if (asianSweepAligned) {
    reasonsAr.push('سحب سيولة جلسة آسيا وإغلاق داخل النطاق');
    reasonsEn.push('Asian session liquidity sweep confirmed');
  }
  if (hasDisplacement) {
    reasonsAr.push('فجوة FVG اندفاعية بزخم مؤسسي (Displacement)');
    reasonsEn.push('Institutional displacement FVG active');
  }
  if (structure.rejectionConfirmed) {
    reasonsAr.push('شمعة رفض / ابتلاعية مغلقة تؤكد الاتجاه');
    reasonsEn.push('Closed-bar rejection/engulfing trigger confirmed');
  }
  if (htfAligned && htfBias) {
    reasonsAr.push(`توافق مع الفريم الأكبر ${htfBias.timeframe.toUpperCase()} (${htfBias.bias})`);
    reasonsEn.push(`Aligned with HTF ${htfBias.timeframe.toUpperCase()} (${htfBias.bias})`);
  }
  if (rvolStrong && structure.rvol) {
    reasonsAr.push(`حجم تداول نسبي مرتفع (RVOL ${structure.rvol}x)`);
    reasonsEn.push(`Strong relative volume (RVOL ${structure.rvol}x)`);
  }
  if (vwapAligned && structure.vwap) {
    reasonsAr.push(`السعر متوافق مع VWAP اليومي (${fmt(structure.vwap)})`);
    reasonsEn.push(`Price aligned with Session VWAP (${fmt(structure.vwap)})`);
  }
  if (macroAlignment && macroAlignment.scoreDelta !== 0) {
    reasonsAr.push(macroAlignment.noteAr);
    reasonsEn.push(macroAlignment.noteEn);
  }
  if (extremePdTrap) {
    const pdVal = structure.premiumDiscount?.pct ?? 50;
    reasonsAr.unshift(`السعر عند طرف النطاق (${pdVal}%) — تجنب الشراء من القمة أو البيع من القاع`);
    reasonsEn.unshift(`Extreme range zone (${pdVal}%) — avoid buying tops or selling bottoms`);
  }
  if (opposingSweepTrap) {
    reasonsAr.unshift('فخ سيولة معاكس خلال آخر 5 شموع — حظر الدخول');
    reasonsEn.unshift('Opposing liquidity sweep within last 5 bars — trap guard active');
  }
  if (!isEnter && !disciplineGate.approved && disciplineGate.blockedReasonAr) {
    reasonsAr.unshift(disciplineGate.blockedReasonAr);
    if (disciplineGate.blockedReasonEn) reasonsEn.unshift(disciplineGate.blockedReasonEn);
  }
  if (reasonsAr.length === 0) {
    reasonsAr.push(
      isEnter
        ? `توافق هيكل SMC بنسبة ${baseConfluence}% واجتياز بوابة الانضباط`
        : 'بانتظار سحب سيولة أو كسر هيكل طازج (≤ 18 شمعة)',
    );
    reasonsEn.push(
      isEnter
        ? `${baseConfluence}% SMC confluence & Discipline Gate approved`
        : 'Awaiting liquidity sweep or fresh break (<= 18 bars)',
    );
  }

  let entryDistanceUsd: number | null = null;
  let entryDistancePct: number | null = null;
  let proximityState: SignalQualitySummary['proximityState'] = 'NONE';
  if (setup && Number.isFinite(lastPrice) && lastPrice > 0) {
    entryDistanceUsd = roundPrice(Math.abs(lastPrice - setup.entry));
    entryDistancePct = Number(
      ((entryDistanceUsd / Math.max(setup.entry, 1)) * 100).toFixed(2),
    );
    if (setup.status === 'MISSED_RAN_AWAY') {
      proximityState = 'EXTENDED';
    } else if (entryDistanceUsd <= safeAtr * 0.35) {
      proximityState = 'AT_ZONE';
    } else if (entryDistanceUsd <= safeAtr * 1.25) {
      proximityState = 'APPROACHING';
    } else {
      proximityState = 'FAR';
    }
  }

  return {
    grade,
    score,
    reasonsAr: reasonsAr.slice(0, 4),
    reasonsEn: reasonsEn.slice(0, 4),
    entryDistanceUsd,
    entryDistancePct,
    proximityState,
  };
}

export function analyzeMarketSmc(
  candles: Candle[],
  activePosition?: ActivePosition | null,
  options?: {
    symbol?: SymbolId;
    htfBias?: HtfBiasSnapshot | null;
    newsBlackout?: { active: boolean; title?: string; minutesUntil?: number } | null;
    dailyLossLocked?: boolean;
    macroIntel?: MacroIntelResponse | null;
    customStrategies?: StrategyModule[];
    excludeFormingBar?: boolean;
  },
): SmcAnalysisResult {
  const symbol: SymbolId = options?.symbol ?? activePosition?.symbol ?? 'XAUUSD';
  const htfBias = options?.htfBias ?? null;
  const excludeForming = options?.excludeFormingBar !== false;

  const structure = detectSmcStructure(candles, {
    excludeFormingBar: excludeForming && candles.length >= 9,
  });
  const regime = detectMarketRegime(candles, excludeForming);
  const session = analyzeTradingSession(candles, { excludeFormingBar: excludeForming });
  const ema20 = computeEmaSeries(candles, 20);
  const ema50 = computeEmaSeries(candles, 50);
  const vwapData = computeSessionVwap(candles);

  const lastCandle = candles[candles.length - 1];
  const lastPrice = lastCandle ? lastCandle.close : 0;
  const lastCandleTime = lastCandle ? lastCandle.time : 0;
  const atr = structure.atr || 1;

  const closedCandles =
    excludeForming && candles.length >= 9 ? candles.slice(0, -1) : candles;
  const closedLen = closedCandles.length;
  const lastClosedBar = closedCandles[closedCandles.length - 1];
  const refPrice = lastClosedBar ? lastClosedBar.close : lastPrice;
  const anchorBarTime = lastClosedBar ? lastClosedBar.time : lastCandleTime;

  const lastChoch = [...structure.breaks]
    .reverse()
    .find((b) => b.type === 'CHoCH');
  const hasDoubleBottom = structure.doublePattern?.type === 'DOUBLE_BOTTOM';
  const hasDoubleTop = structure.doublePattern?.type === 'DOUBLE_TOP';
  const trendBroken =
    structure.trendline?.breakIndex !== null &&
    structure.trendline?.breakIndex !== undefined;

  const freshChoch = Boolean(
    lastChoch && closedLen - 1 - lastChoch.breakIndex <= 18,
  );
  const freshTrendBroken = Boolean(
    trendBroken &&
      structure.trendline?.breakIndex !== null &&
      structure.trendline?.breakIndex !== undefined &&
      closedLen - 1 - structure.trendline.breakIndex <= 18,
  );

  const activeStrategy = selectActiveStrategyLabel({
    symbol,
    regime,
    session,
    hasDoublePattern: Boolean(structure.doublePattern),
    hasFvg: Boolean(structure.activeFvg),
  });

  // Determine preferred direction from double pattern, liquidity sweep, Asian sweep, fresh CHoCH, or bias
  const sweepDir: 'BUY' | 'SELL' | null =
    structure.liquiditySweep?.type === 'BULLISH_SSL_SWEEP'
      ? 'BUY'
      : structure.liquiditySweep?.type === 'BEARISH_BSL_SWEEP'
        ? 'SELL'
        : null;

  const direction: 'BUY' | 'SELL' =
    hasDoubleBottom && lastChoch?.direction !== 'BEARISH'
      ? 'BUY'
      : hasDoubleTop && lastChoch?.direction !== 'BULLISH'
        ? 'SELL'
        : sweepDir
          ? sweepDir
          : session.asianSweep === 'SWEPT_LOW_BULLISH'
            ? 'BUY'
            : session.asianSweep === 'SWEPT_HIGH_BEARISH'
              ? 'SELL'
              : lastChoch?.direction === 'BEARISH'
                ? 'SELL'
                : lastChoch?.direction === 'BULLISH'
                  ? 'BUY'
                  : structure.bias === 'BEARISH'
                    ? 'SELL'
                    : 'BUY';

  // Compute directional rejection strictly for the FINAL trade direction so a bullish pin-bar
  // NEVER confirms a SELL trade (and vice versa).
  const directionalRejection = detectRejectionConfirmation(closedCandles, direction);
  const dirStructure: SmcStructure = {
    ...structure,
    rejectionConfirmed: directionalRejection,
  };

  // Opposing Liquidity Sweep Trap Guard: block entries fighting a fresh stop-hunt sweep (<= 5 bars)
  const opposingSweepTrap = Boolean(
    dirStructure.liquiditySweep &&
      closedLen - 1 - dirStructure.liquiditySweep.index <= 5 &&
      ((direction === 'SELL' &&
        dirStructure.liquiditySweep.type === 'BULLISH_SSL_SWEEP') ||
        (direction === 'BUY' &&
          dirStructure.liquiditySweep.type === 'BEARISH_BSL_SWEEP')),
  );

  // Extreme Range Premium/Discount Trap Guard: avoid chasing tops (>= 85%) or bottoms (<= 15%)
  const pdPctNow = dirStructure.premiumDiscount?.pct ?? 50;
  const extremePdTrap =
    (direction === 'BUY' && pdPctNow >= 85) ||
    (direction === 'SELL' && pdPctNow <= 15);

  const dirFvgs = [...dirStructure.fvgs]
    .reverse()
    .filter(
      (f) =>
        !f.mitigated &&
        f.type === (direction === 'BUY' ? 'BULLISH' : 'BEARISH'),
    );
  const matchingFvg =
    dirFvgs.find((f) => Boolean(f.hasDisplacement)) ?? dirFvgs[0] ?? null;

  const fvgMid = matchingFvg
    ? (matchingFvg.top + matchingFvg.bottom) / 2
    : null;
  const fvgIsNearby = Boolean(
    matchingFvg && fvgMid !== null && Math.abs(refPrice - fvgMid) <= atr * 3.0,
  );

  const matchingOb =
    structure.orderBlock &&
    !structure.orderBlock.mitigated &&
    structure.orderBlock.type === (direction === 'BUY' ? 'BULLISH' : 'BEARISH')
      ? structure.orderBlock
      : null;
  const obMid = matchingOb ? (matchingOb.top + matchingOb.bottom) / 2 : null;
  const obIsNearby = Boolean(
    matchingOb && obMid !== null && Math.abs(refPrice - obMid) <= atr * 3.0,
  );

  const fvgNearOrRetested = Boolean(
    matchingFvg &&
      ((matchingFvg.retestIndex !== null &&
        candles.length - 1 - matchingFvg.retestIndex <= 8) ||
        (lastPrice >= matchingFvg.bottom - atr * 0.45 &&
          lastPrice <= matchingFvg.top + atr * 0.65)),
  );

  // Build candidate trade setup STRICTLY from closed candles & fixed structure
  // (zero dependence on live ticking lastPrice or forming candle wicks)
  let setup: TradeSetup | null = null;
  if (closedCandles.length >= 9) {
    if (direction === 'BUY') {
      const anchorSource: TradeSetup['anchorSource'] =
        fvgIsNearby && matchingFvg
          ? 'FVG'
          : obIsNearby && matchingOb
            ? 'ORDER_BLOCK'
            : 'STRUCTURE_CLOSE';
      const entry = roundPrice(
        anchorSource === 'FVG' && matchingFvg
          ? matchingFvg.top
          : anchorSource === 'ORDER_BLOCK' && matchingOb
            ? matchingOb.top
            : refPrice,
      );
      const recentLow = Math.min(...closedCandles.slice(-20).map((c) => c.low));
      const patternLow =
        structure.doublePattern?.type === 'DOUBLE_BOTTOM' &&
        Math.abs(entry - structure.doublePattern.level) <= atr * 4
          ? structure.doublePattern.level
          : recentLow;
      const rawSl = Math.min(patternLow - atr * 0.3, entry - atr * 1.15);
      const risk = Math.max(atr * 1.15, Math.min(entry - rawSl, atr * 3.5));
      const stopLoss = roundPrice(entry - risk);
      const tp1 = roundPrice(entry + risk * 1.2);
      const recentHigh = Math.max(...closedCandles.slice(-45).map((c) => c.high));
      const tp2 = roundPrice(
        Math.min(entry + risk * 4.0, Math.max(recentHigh, entry + risk * 2.0)),
      );
      const riskReward = Number(((tp2 - entry) / risk).toFixed(1));

      setup = {
        side: 'BUY',
        entry,
        stopLoss,
        tp1,
        tp2,
        riskReward,
        entryRationaleEn:
          anchorSource === 'FVG'
            ? 'FVG RETEST'
            : anchorSource === 'ORDER_BLOCK'
              ? 'ORDER BLOCK RETEST'
              : 'STRUCTURE CLOSE',
        entryRationaleAr:
          anchorSource === 'FVG'
            ? 'إعادة اختبار الفجوة FVG'
            : anchorSource === 'ORDER_BLOCK'
              ? 'إعادة اختبار أوردر بلوك'
              : 'إغلاق هيكل السوق',
        stopRationaleEn: hasDoubleBottom ? 'BELOW BOTTOMS' : 'BELOW SWING LOW',
        stopRationaleAr: hasDoubleBottom ? 'تحت القاع المزدوج' : 'تحت آخر قاع',
        tp1RationaleEn: '1 : 1.2',
        tp1RationaleAr: '1 : 1.2 تأمين جزئي',
        tp2RationaleEn: 'RECENT HIGH',
        tp2RationaleAr: 'القمة الهيكلية القريبة',
        anchorBarTime,
        anchorSource,
      };
    } else {
      const anchorSource: TradeSetup['anchorSource'] =
        fvgIsNearby && matchingFvg
          ? 'FVG'
          : obIsNearby && matchingOb
            ? 'ORDER_BLOCK'
            : 'STRUCTURE_CLOSE';
      const entry = roundPrice(
        anchorSource === 'FVG' && matchingFvg
          ? matchingFvg.bottom
          : anchorSource === 'ORDER_BLOCK' && matchingOb
            ? matchingOb.bottom
            : refPrice,
      );
      const recentHigh = Math.max(...closedCandles.slice(-20).map((c) => c.high));
      const patternHigh =
        structure.doublePattern?.type === 'DOUBLE_TOP' &&
        Math.abs(structure.doublePattern.level - entry) <= atr * 4
          ? structure.doublePattern.level
          : recentHigh;
      const rawSl = Math.max(patternHigh + atr * 0.3, entry + atr * 1.15);
      const risk = Math.max(atr * 1.15, Math.min(rawSl - entry, atr * 3.5));
      const stopLoss = roundPrice(entry + risk);
      const tp1 = roundPrice(entry - risk * 1.2);
      const recentLow = Math.min(...closedCandles.slice(-45).map((c) => c.low));
      const tp2 = roundPrice(
        Math.max(entry - risk * 4.0, Math.min(recentLow, entry - risk * 2.0)),
      );
      const riskReward = Number(((entry - tp2) / risk).toFixed(1));

      setup = {
        side: 'SELL',
        entry,
        stopLoss,
        tp1,
        tp2,
        riskReward,
        entryRationaleEn:
          anchorSource === 'FVG'
            ? 'FVG RETEST'
            : anchorSource === 'ORDER_BLOCK'
              ? 'ORDER BLOCK RETEST'
              : 'STRUCTURE CLOSE',
        entryRationaleAr:
          anchorSource === 'FVG'
            ? 'إعادة اختبار الفجوة FVG'
            : anchorSource === 'ORDER_BLOCK'
              ? 'إعادة اختبار أوردر بلوك'
              : 'إغلاق هيكل السوق',
        stopRationaleEn: hasDoubleTop ? 'ABOVE TOPS' : 'ABOVE SWING HIGH',
        stopRationaleAr: hasDoubleTop ? 'فوق القمة المزدوجة' : 'فوق آخر قمة',
        tp1RationaleEn: '1 : 1.2',
        tp1RationaleAr: '1 : 1.2 تأمين جزئي',
        tp2RationaleEn: 'RECENT LOW',
        tp2RationaleAr: 'القاع الهيكلي القريب',
        anchorBarTime,
        anchorSource,
      };
    }
  }

  // Evaluate live price position against FIXED setup levels (never mutates them)
  let setupIsInvalidated = false;
  let setupIsMissed = false;
  if (setup && !activePosition) {
    const isBuy = setup.side === 'BUY';
    setupIsInvalidated = isBuy
      ? lastPrice <= setup.stopLoss
      : lastPrice >= setup.stopLoss;
    const riskDist = Math.abs(setup.entry - setup.stopLoss);
    const favorableMove = isBuy
      ? lastPrice - setup.entry
      : setup.entry - lastPrice;
    setupIsMissed =
      !setupIsInvalidated && riskDist > 0 && favorableMove >= riskDist * 0.85;
    setup = {
      ...setup,
      status: setupIsInvalidated
        ? 'INVALIDATED'
        : setupIsMissed
          ? 'MISSED_RAN_AWAY'
          : 'PENDING_PULLBACK',
    };
  }

  // Dual Playbook Confluence: REVERSAL vs TREND_CONTINUATION
  const targetBias = direction === 'BUY' ? 'BULLISH' : 'BEARISH';
  const lastClosedEma20 =
    ema20.length >= 2 && candles.length >= 9
      ? ema20[ema20.length - 2].value
      : ema20[ema20.length - 1]?.value ?? refPrice;

  // 1) Reversal playbook score
  const revCompleted: string[] = [];
  const revMissing: string[] = [];
  let reversalConfluence = 0;

  if (structure.doublePattern) {
    reversalConfluence += 25;
    revCompleted.push(
      structure.doublePattern.type === 'DOUBLE_BOTTOM'
        ? 'DOUBLE_BOTTOM'
        : 'DOUBLE_TOP',
    );
  } else {
    revMissing.push(direction === 'BUY' ? 'DOUBLE_BOTTOM' : 'DOUBLE_TOP');
  }

  const trendBreakMatchesDir = Boolean(
    freshTrendBroken &&
      structure.trendline?.direction === (direction === 'BUY' ? 'DOWN' : 'UP'),
  );
  if (trendBreakMatchesDir) {
    reversalConfluence += 25;
    revCompleted.push('TREND_BREAK');
  } else {
    revMissing.push('TREND_BREAK');
  }

  if (freshChoch && lastChoch && lastChoch.direction === targetBias) {
    reversalConfluence += 25;
    revCompleted.push('CHoCH');
  } else {
    revMissing.push('CHoCH');
  }

  if (matchingFvg && fvgNearOrRetested) {
    reversalConfluence += 25;
    revCompleted.push('FVG_RETEST');
  } else if (matchingFvg) {
    reversalConfluence += 10;
    revMissing.push('FVG_RETEST');
  } else {
    revMissing.push('FVG');
  }

  // 2) Trend Continuation playbook score (HTF + fresh BOS + FVG/OB pullback + ADX/rejection or EMA20 side)
  const trendCompleted: string[] = [];
  const trendMissing: string[] = [];
  let trendConfluence = 0;

  const mtfAligned3Plus = Boolean(
    options?.macroIntel?.mtfMatrix &&
      options.macroIntel.mtfMatrix.filter((m) => m.bias === targetBias).length >= 3,
  );
  const htfMatches = Boolean(
    (htfBias && htfBias.bias === targetBias) || mtfAligned3Plus,
  );
  if (htfMatches) {
    trendConfluence += 25;
    trendCompleted.push('HTF_BIAS');
  } else {
    trendMissing.push('HTF_BIAS');
  }

  const freshBos = [...structure.breaks]
    .reverse()
    .find(
      (b) =>
        b.type === 'BOS' &&
        b.direction === targetBias &&
        b.breakIndex >= closedCandles.length - 25,
    );
  if (freshBos) {
    trendConfluence += 25;
    trendCompleted.push('BOS_TREND');
  } else {
    trendMissing.push('BOS_TREND');
  }

  const zoneRetested = Boolean(
    (matchingFvg && fvgNearOrRetested) || (matchingOb && obIsNearby),
  );
  if (zoneRetested) {
    trendConfluence += 25;
    trendCompleted.push(matchingFvg && fvgNearOrRetested ? 'FVG_RETEST' : 'OB_RETEST');
  } else if (matchingFvg || matchingOb) {
    trendConfluence += 10;
    trendMissing.push('ZONE_RETEST');
  } else {
    trendMissing.push('FVG_OR_OB');
  }

  const onEmaSide =
    direction === 'BUY' ? refPrice >= lastClosedEma20 : refPrice <= lastClosedEma20;
  const momentumOk =
    regime.adx >= 22 && (Boolean(dirStructure.rejectionConfirmed) || onEmaSide);
  if (momentumOk) {
    trendConfluence += 25;
    trendCompleted.push(
      dirStructure.rejectionConfirmed ? 'REJECTION_CONFIRMED' : 'EMA20_MOMENTUM',
    );
  } else if (regime.adx >= 20) {
    trendConfluence += 10;
    trendMissing.push('REJECTION_TRIGGER');
  } else {
    trendMissing.push('ADX_TREND');
  }

  const playbookMode: 'REVERSAL' | 'TREND_CONTINUATION' =
    (trendConfluence >= 75 && trendConfluence > reversalConfluence) ||
    (trendConfluence > reversalConfluence && !hasDoubleBottom && !hasDoubleTop)
      ? 'TREND_CONTINUATION'
      : 'REVERSAL';

  const baseConfluence =
    playbookMode === 'TREND_CONTINUATION' ? trendConfluence : reversalConfluence;
  const completedChecks =
    playbookMode === 'TREND_CONTINUATION' ? trendCompleted : revCompleted;
  const missingChecks =
    playbookMode === 'TREND_CONTINUATION' ? trendMissing : revMissing;

  const macroAlignment = computeMacroAlignment({
    symbol,
    side: direction,
    macroIntel: options?.macroIntel ?? null,
  });
  const confluence = Math.max(
    15,
    Math.min(95, baseConfluence + (macroAlignment?.scoreDelta ?? 0)),
  );

  const disciplineGate = evaluateDisciplineGate({
    symbol,
    setup,
    regime,
    session,
    htfBias,
    confluence: baseConfluence,
    hasDoublePattern: Boolean(structure.doublePattern),
    newsBlackout: options?.newsBlackout ?? null,
    dailyLossLocked: Boolean(options?.dailyLossLocked),
    macroAlignment,
  });

  const bosCount = structure.breaks.filter((b) => b.type === 'BOS').length;

  const steps: PlaybookStep[] = [
    {
      stepNumber: 1,
      code: '01',
      eyebrowEn: 'STEP 01 · CONTEXT · REGIME & BOS',
      eyebrowAr: 'الخطوة 01 · السياق · نظام السوق و BOS',
      titleEn: `Bias: ${structure.bias} · ADX ${regime.adx}`,
      titleAr:
        structure.bias === 'BEARISH'
          ? 'الاتجاه العام هابط مع كسر هياكل BOS'
          : structure.bias === 'BULLISH'
            ? 'الاتجاه العام تحوّل إلى صاعد'
            : 'السوق في منطقة تجميع عرضية',
      bulletsEn: [
        `Detected ${bosCount} BOS break(s) · ${regime.recommendedStrategyEn}.`,
        `Session: ${session.labelEn} (Cairo ${session.cairoTime}).`,
      ],
      bulletsAr: [
        `تم رصد ${bosCount} كسر هيكل استمراري (BOS) · ADX ${regime.adx}.`,
        `الجلسة الحالية: ${session.labelAr} (${session.cairoTime} القاهرة).`,
      ],
      completed: structure.breaks.length > 0,
    },
    {
      stepNumber: 2,
      code: '02',
      eyebrowEn: 'STEP 02 · ZONE · LIQUIDITY / FLOOR',
      eyebrowAr: 'الخطوة 02 · المنطقة · السيولة / القاع المزدوج',
      titleEn: structure.doublePattern
        ? structure.doublePattern.type === 'DOUBLE_BOTTOM'
          ? `Double Bottom near ${fmt(structure.doublePattern.level)}`
          : `Double Top near ${fmt(structure.doublePattern.level)}`
        : session.asianSweep !== 'NONE'
          ? `Asian Liquidity Sweep (${session.asianSweep})`
          : 'Scanning for Double Bottom / Top zone',
      titleAr: structure.doublePattern
        ? structure.doublePattern.type === 'DOUBLE_BOTTOM'
          ? `قاع مزدوج عند ${fmt(structure.doublePattern.level)}`
          : `قمة مزدوجة عند ${fmt(structure.doublePattern.level)}`
        : session.asianSweep !== 'NONE'
          ? 'تم سحب سيولة جلسة آسيا'
          : 'انتظار تكوّن قاع أو قمة مزدوجة واضحة',
      bulletsEn: structure.doublePattern
        ? [
            'Two defended swings show liquidity absorption.',
            'Double pattern alone is NOT an entry signal yet.',
          ]
        : [
            'No confirmed double pattern inside current ATR tolerance.',
            'Wait patiently for sellers or buyers to exhaust.',
          ],
      bulletsAr: structure.doublePattern
        ? [
            'ردّة فعل مرتين عند نفس المستوى تعني دفاع عن السيولة.',
            'القاع المزدوج وحده مش كفاية للدخول — لسه بدري.',
          ]
        : [
            'لم يتكون نموذج مزدوج مكتمل حتى الآن.',
            'انتظر اختبار نفس المنطقة مرتين أو سحب سيولة آسيا.',
          ],
      completed: Boolean(structure.doublePattern || session.asianSweep !== 'NONE'),
    },
    {
      stepNumber: 3,
      code: '03',
      eyebrowEn: 'STEP 03 · SIGNAL 01 · TRENDLINE',
      eyebrowAr: 'الخطوة 03 · الإشارة الأولى · كسر الترند',
      titleEn: trendBroken
        ? 'Trendline broken with candle close'
        : 'Waiting for trendline breakout',
      titleAr: trendBroken
        ? 'أول إشارة: تم كسر خط الترند'
        : 'بانتظار كسر خط الترند بإغلاق واضح',
      bulletsEn: trendBroken
        ? [
            'Momentum shifted past the opposing trendline.',
            'Still require CHoCH confirmation.',
          ]
        : [
            'Price remains inside the active trendline.',
            'Do not pre-emptively enter.',
          ],
      bulletsAr: trendBroken
        ? [
            'تم إغلاق شمعة خارج خط الترند بنجاح.',
            'ننتظر تأكيد CHoCH للإشارة الثانية.',
          ]
        : [
            'السعر ما زال أسفل/داخل خط الترند.',
            'ممنوع الدخول المبكر قبل الكسر.',
          ],
      completed: trendBroken,
    },
    {
      stepNumber: 4,
      code: '04',
      eyebrowEn: 'STEP 04 · SIGNAL 02 · CHoCH',
      eyebrowAr: 'الخطوة 04 · الإشارة الثانية · CHoCH',
      titleEn: lastChoch
        ? `CHoCH confirmed at ${fmt(lastChoch.price)}`
        : 'Waiting for Change of Character (CHoCH)',
      titleAr: lastChoch
        ? `تأكيد تغير السلوك CHoCH عند ${fmt(lastChoch.price)}`
        : 'بانتظار إغلاق CHoCH لتأكيد الانعكاس',
      bulletsEn: lastChoch
        ? [
            'Internal structure flipped direction.',
            'Watch for Fair Value Gap imbalance left behind.',
          ]
        : [
            'No opposing swing close yet.',
            'Stay sidelined until structure shifts.',
          ],
      bulletsAr: lastChoch
        ? [
            'الهيكل الداخلي تغير فعلياً لصالح الاتجاه الجديد.',
            'راقب فجوة القيمة العادلة FVG الناتجة عن الحركة.',
          ]
        : [
            'لم يحدث إغلاق فوق آخر قمة / تحت آخر قاع.',
            'الالتزام بالانتظار يحميك من الفخاخ.',
          ],
      completed: Boolean(lastChoch),
    },
    {
      stepNumber: 5,
      code: '05',
      eyebrowEn: 'STEP 05 · SIGNAL 03 · FVG RETEST',
      eyebrowAr: 'الخطوة 05 · الإشارة الثالثة · إعادة اختبار FVG',
      titleEn: matchingFvg
        ? `FVG zone: ${fmt(matchingFvg.bottom)} – ${fmt(matchingFvg.top)}`
        : 'No unmitigated FVG zone yet',
      titleAr: matchingFvg
        ? `فجوة FVG نشطة: ${fmt(matchingFvg.bottom)} – ${fmt(matchingFvg.top)}`
        : 'لا توجد فجوة قيمة عادلة FVG نشطة حالياً',
      bulletsEn: matchingFvg
        ? [
            fvgNearOrRetested
              ? 'Price is actively retesting/rejecting inside the FVG.'
              : 'Wait for a controlled pullback into the FVG zone.',
            'Rejection wick confirms institutional entry.',
          ]
        : ['Wait for an impulsive candle to create a 3-candle FVG.'],
      bulletsAr: matchingFvg
        ? [
            fvgNearOrRetested
              ? 'السعر يعيد اختبار الفجوة مع رفض سعري واضح.'
              : 'انتظر رجوع السعر بهدوء لمنطقة الفجوة قبل الدخول.',
            'ذيل الرفض يؤكد دخول السيولة الذكية.',
          ]
        : ['انتظر شمعة اندفاعية تصنع فجوة FVG من 3 شموع.'],
      completed: Boolean(matchingFvg && fvgNearOrRetested),
    },
    {
      stepNumber: 6,
      code: '06',
      eyebrowEn: 'STEP 06 · RISK & GATE · THE TRADE',
      eyebrowAr: 'الخطوة 06 · المخاطر والبوابة · الصفقة',
      titleEn: setup
        ? `${setup.side} @ ${fmt(setup.entry)} · R:R 1 : ${setup.riskReward} (${disciplineGate.score}/${disciplineGate.maxScore})`
        : 'Risk plan pending confirmed setup',
      titleAr: setup
        ? `الستوب ${setup.side === 'BUY' ? 'تحت القاع' : 'فوق القمة'} · R:R 1 : ${setup.riskReward}`
        : 'خطة المخاطر جاهزة فور اكتمال التأكيدات',
      bulletsEn: setup
        ? [
            `Entry ${fmt(setup.entry)} · Stop ${fmt(setup.stopLoss)}`,
            `Gate Score: ${disciplineGate.score}/${disciplineGate.maxScore} · TP2 ${fmt(setup.tp2)}`,
          ]
        : ['Risk max 1% per trade.'],
      bulletsAr: setup
        ? [
            `دخول ${fmt(setup.entry)} · وقف خسارة ${fmt(setup.stopLoss)}`,
            `بوابة الانضباط: ${disciplineGate.score}/${disciplineGate.maxScore} · هدف ثاني ${fmt(setup.tp2)}`,
          ]
        : ['لا تخاطر بأكثر من 1% في الصفقة الواحدة.'],
      completed: disciplineGate.approved && confluence >= 75,
    },
  ];

  const recap: RecapItem[] = [
    {
      code: '01',
      labelAr: 'القاع المزدوج / آسيا = المنطقة',
      labelEn: 'Double Zone / Asian Range = The Zone',
    },
    {
      code: '02',
      labelAr: 'كسر خط الترند = الإشارة الأولى',
      labelEn: 'Trendline Break = Signal 01',
    },
    {
      code: '03',
      labelAr: 'CHoCH = الإشارة الثانية',
      labelEn: 'CHoCH = Signal 02',
    },
    {
      code: '04',
      labelAr: 'اختبار الفجوة FVG + البوابة = الدخول',
      labelEn: 'FVG Retest + Discipline Gate = Entry',
    },
  ];

  const citedStrategies = [
    symbol === 'XAUUSD' && session.asianSweep !== 'NONE'
      ? 'gold-asian-sweep'
      : 'db-fvg-reversal',
    'wilder-regime-switch',
    'pre-trade-discipline',
  ];

  const makeQuality = (
    v: SignalVerdict,
    s: TradeSetup | null,
  ): SignalQualitySummary =>
    computeSignalQuality({
      verdict: v,
      baseConfluence,
      setup: s,
      lastPrice,
      atr,
      structure: dirStructure,
      session,
      htfBias,
      disciplineGate,
      macroAlignment,
      playbookMode,
      hasDisplacement: Boolean(matchingFvg?.hasDisplacement || matchingOb?.hasDisplacement),
      opposingSweepTrap,
      extremePdTrap,
    });

  const customStrategyMatches = evaluateCustomStrategiesOnChart({
    strategies: options?.customStrategies ?? [],
    symbol,
    direction,
    closedCandles,
    lastPrice,
    atr,
    structure: dirStructure,
    session,
    htfBias,
    regime: regime.regime,
    macroIntel: options?.macroIntel ?? null,
    baseSetup: setup,
    fvgNearOrRetested,
    obIsNearby,
    opposingSweepTrap,
    extremePdTrap,
  });
  const activeCustomStrategy = customStrategyMatches[0] ?? null;

  const baseIntel = {
    regime,
    session,
    htfBias,
    disciplineGate,
    ema20,
    ema50,
    vwapSeries: vwapData.series,
    activeStrategyAr: activeStrategy.ar,
    activeStrategyEn: activeStrategy.en,
    citedStrategies,
    playbookMode,
    macroAlignment,
    signalQuality: makeQuality('WAIT', setup),
    customStrategyMatches,
    activeCustomStrategy,
  };

  // Active Position Monitoring -> EXIT / HOLD decisions take priority!
  const isBuyPos = activePosition ? activePosition.side === 'BUY' : true;
  if (activePosition) {
    const isBuy = isBuyPos;
    const safeEntry = activePosition.entryPrice > 0 ? activePosition.entryPrice : 1;
    const rawPnlPct = isBuy
      ? ((lastPrice - safeEntry) / safeEntry) * 100
      : ((safeEntry - lastPrice) / safeEntry) * 100;
    const tp1Hit = isBuy
      ? lastPrice >= activePosition.tp1
      : lastPrice <= activePosition.tp1;
    const tp2Hit = isBuy
      ? lastPrice >= activePosition.tp2
      : lastPrice <= activePosition.tp2;
    const slHit = isBuy
      ? lastPrice <= activePosition.stopLoss
      : lastPrice >= activePosition.stopLoss;

    const exitGuidance = evaluateExitManager({
      candles,
      activePosition,
      atr,
      lastChoch,
      regime,
    });

    const distanceToSlPercent = Number(
      ((Math.abs(lastPrice - activePosition.stopLoss) / Math.max(lastPrice, 1)) * 100).toFixed(2),
    );
    const distanceToTp2Percent = Number(
      ((Math.abs(activePosition.tp2 - lastPrice) / Math.max(lastPrice, 1)) * 100).toFixed(2),
    );

    const positionMetrics: PositionMetrics = {
      unrealizedPercent: Number(rawPnlPct.toFixed(2)),
      tp1Hit,
      tp2Hit,
      slHit,
      breakevenRecommended: tp1Hit && !tp2Hit && !slHit,
      distanceToSlPercent,
      distanceToTp2Percent,
    };

    if (exitGuidance.action === 'EXIT_PROFIT') {
      return {
        lastPrice,
        lastCandleTime,
        structure,
        verdict: 'EXIT_PROFIT',
        confidence: 92,
        setup,
        positionMetrics,
        exitGuidance,
        headlineAr: 'الهدف تحقق — اخرج بجني الأرباح',
        headlineHighlightAr: 'اخرج بجني الأرباح',
        headlineEn: 'Target hit — Exit and lock profit',
        headlineHighlightEn: 'Exit and lock profit',
        actionTitleAr: 'خروج · جني أرباح (EXIT)',
        actionTitleEn: 'EXIT · TAKE PROFIT',
        instructionAr: exitGuidance.reasonAr,
        instructionEn: exitGuidance.reasonEn,
        invalidationAr: `سعر الدخول كان ${fmt(activePosition.entryPrice)} · صافي الحركة ${rawPnlPct.toFixed(2)}%`,
        invalidationEn: `Entry was ${fmt(activePosition.entryPrice)} · Move ${rawPnlPct.toFixed(2)}%`,
        steps,
        recap,
        completedChecks,
        missingChecks,
        ...baseIntel,
        citedStrategies: [...citedStrategies, 'institutional-exit-manager'],
      };
    }

    if (exitGuidance.action === 'EXIT_INVALIDATED') {
      return {
        lastPrice,
        lastCandleTime,
        structure,
        verdict: 'EXIT_INVALIDATED',
        confidence: 90,
        setup,
        positionMetrics,
        exitGuidance,
        headlineAr: 'تم كسر الاستراتيجية — اخرج فوراً',
        headlineHighlightAr: 'اخرج فوراً',
        headlineEn: 'Setup invalidated — Exit immediately',
        headlineHighlightEn: 'Exit immediately',
        actionTitleAr: 'خروج فوري · كسر وقف الخسارة',
        actionTitleEn: 'EXIT · INVALIDATED',
        instructionAr: exitGuidance.reasonAr,
        instructionEn: exitGuidance.reasonEn,
        invalidationAr: `الالتزام بوقف الخسارة ${fmt(activePosition.stopLoss)} أهم من أي صفقة.`,
        invalidationEn: `Honoring stop loss ${fmt(activePosition.stopLoss)} protects your account.`,
        steps,
        recap,
        completedChecks,
        missingChecks,
        ...baseIntel,
        citedStrategies: [...citedStrategies, 'institutional-exit-manager'],
      };
    }

    return {
      lastPrice,
      lastCandleTime,
      structure,
      verdict: 'HOLD_POSITION',
      confidence: tp1Hit ? 78 : 68,
      setup,
      positionMetrics,
      exitGuidance,
      headlineAr:
        exitGuidance.action === 'TAKE_PARTIAL'
          ? (rawPnlPct > 0 ? 'صدمة تقلب — احجز جزء من الربح' : 'صدمة تقلب — خفّف المخاطرة فوراً')
          : tp1Hit
            ? 'الهدف الأول تحقق — انقل الستوب للدخول'
            : 'صفقتك مفتوحة — احتفظ والتزم بالخطة',
      headlineHighlightAr:
        exitGuidance.action === 'TAKE_PARTIAL'
          ? (rawPnlPct > 0 ? 'احجز جزء من الربح' : 'خفّف المخاطرة فوراً')
          : tp1Hit
            ? 'انقل الستوب للدخول'
            : 'احتفظ والتزم بالخطة',
      headlineEn:
        exitGuidance.action === 'TAKE_PARTIAL'
          ? (rawPnlPct > 0 ? 'Volatility spike — Secure partial profits' : 'Volatility spike — Trim risk exposure')
          : tp1Hit
            ? 'TP1 hit — Move SL to breakeven'
            : 'Position active — Hold with plan',
      headlineHighlightEn: tp1Hit ? 'Move SL to breakeven' : 'Hold with plan',
      actionTitleAr:
        exitGuidance.action === 'TAKE_PARTIAL'
          ? 'حماية · احجز جزءاً من الصفقة'
          : tp1Hit
            ? 'احتفاظ · أمّن الصفقة (BE)'
            : 'احتفاظ · راقب الأهداف',
      actionTitleEn:
        exitGuidance.action === 'TAKE_PARTIAL'
          ? 'PROTECT · TAKE PARTIAL'
          : tp1Hit
            ? 'HOLD · MOVE SL TO BE'
            : 'HOLD POSITION',
      instructionAr: exitGuidance.reasonAr,
      instructionEn: exitGuidance.reasonEn,
      invalidationAr: `اخرج فوراً إذا أغلق السعر عند ${fmt(activePosition.stopLoss)}`,
      invalidationEn: `Exit immediately if price breaks ${fmt(activePosition.stopLoss)}`,
      steps,
      recap,
      completedChecks,
      missingChecks,
      ...baseIntel,
      citedStrategies: [...citedStrategies, 'institutional-exit-manager'],
    };
  }

  // No open position -> Volatility shock circuit breaker blocks fresh entries immediately
  if (regime.volatilityState === 'CRITICAL_SHOCK') {
    return {
      lastPrice,
      lastCandleTime,
      structure,
      verdict: 'WAIT',
      confidence: 88,
      setup,
      positionMetrics: null,
      exitGuidance: null,
      headlineAr: 'صدمة تقلب حادة — ممنوع الدخول الآن',
      headlineHighlightAr: 'ممنوع الدخول الآن',
      headlineEn: 'Critical volatility shock — Stand aside',
      headlineHighlightEn: 'Stand aside',
      actionTitleAr: 'توقف · صدمة تقلب (WAIT)',
      actionTitleEn: 'WAIT · VOLATILITY SHOCK',
      instructionAr: `مؤشر تقلبات ATR Z-Score وصل إلى ${regime.atrZScore}. انتظر هدوء الشموع وإعادة تشكل الهيكل قبل أي دخول.`,
      instructionEn: `ATR Z-Score hit ${regime.atrZScore}. Wait for volatility to normalize before entering.`,
      invalidationAr: 'بوابة الانضباط تحمي رأس المال وقت الأخبار العنيفة.',
      invalidationEn: 'Discipline gate pauses new risk during spike regimes.',
      steps,
      recap,
      completedChecks,
      missingChecks,
      ...baseIntel,
    };
  }

  // Normal entry evaluation: MUST pass Discipline Gate + SMC Confluence + R:R >= 1.5 + Zone Retest + Not Missed/Invalidated
  // Classic 100% 4/4 Reversal fires immediately on FVG retest. Partial 75% Reversal requires an institutional
  // trigger (Liquidity Sweep, Asian Sweep, or Displacement FVG + Closed Rejection) to eliminate stale noise.
  // Trend-continuation entries additionally require confirmed HTF/MTF alignment and closed-bar rejection/engulfing.
  const sweepAlignedNow = Boolean(
    setup &&
      structure.liquiditySweep &&
      ((setup.side === 'BUY' && structure.liquiditySweep.type === 'BULLISH_SSL_SWEEP') ||
        (setup.side === 'SELL' && structure.liquiditySweep.type === 'BEARISH_BSL_SWEEP')),
  );
  const asianSweepAlignedNow = Boolean(
    setup &&
      ((setup.side === 'BUY' && session.asianSweep === 'SWEPT_LOW_BULLISH') ||
        (setup.side === 'SELL' && session.asianSweep === 'SWEPT_HIGH_BEARISH')),
  );
  const institutionalTrigger =
    sweepAlignedNow ||
    asianSweepAlignedNow ||
    (Boolean(matchingFvg?.hasDisplacement) && Boolean(dirStructure.rejectionConfirmed));

  let verdict: SignalVerdict = 'WAIT';
  const entryZoneConfirmed =
    playbookMode === 'TREND_CONTINUATION'
      ? (fvgNearOrRetested || obIsNearby) &&
        htfMatches &&
        Boolean(dirStructure.rejectionConfirmed)
      : baseConfluence >= 100
        ? fvgNearOrRetested
        : fvgNearOrRetested && institutionalTrigger;
  const blockedByTrap =
    opposingSweepTrap || (extremePdTrap && baseConfluence < 100);
  if (
    setup &&
    !setupIsInvalidated &&
    !setupIsMissed &&
    !blockedByTrap &&
    disciplineGate.approved &&
    baseConfluence >= 75 &&
    setup.riskReward >= 1.5 &&
    entryZoneConfirmed
  ) {
    verdict = setup.side === 'BUY' ? 'ENTER_BUY' : 'ENTER_SELL';
  }

  // Executable User-Learned Strategy Override: validate invalidation, missed run-away,
  // and R:R against activeCustomStrategy.customSetup itself (never baseSetup!).
  let matchedUserStrategyTriggered = false;
  if (
    activeCustomStrategy?.triggered &&
    activeCustomStrategy.customSetup &&
    !opposingSweepTrap &&
    !options?.dailyLossLocked &&
    !(symbol === 'XAUUSD' && options?.newsBlackout?.active)
  ) {
    const cs = activeCustomStrategy.customSetup;
    const csIsBuy = cs.side === 'BUY';
    const csInvalidated = csIsBuy
      ? lastPrice <= cs.stopLoss
      : lastPrice >= cs.stopLoss;
    const csRisk = Math.abs(cs.entry - cs.stopLoss);
    const csFav = csIsBuy ? lastPrice - cs.entry : cs.entry - lastPrice;
    const csMissed =
      !csInvalidated && csRisk > 0 && csFav >= csRisk * 0.85;
    const csGateOk =
      cs.riskReward >= 1.5 &&
      evaluateDisciplineGate({
        symbol,
        setup: cs,
        regime,
        session,
        htfBias,
        confluence: 100,
        hasDoublePattern: Boolean(structure.doublePattern),
        newsBlackout: options?.newsBlackout ?? null,
        dailyLossLocked: Boolean(options?.dailyLossLocked),
        macroAlignment,
      }).approved;

    if (!csInvalidated && !csMissed && csGateOk) {
      setup = { ...cs, status: 'ACTIVE' };
      verdict = setup.side === 'BUY' ? 'ENTER_BUY' : 'ENTER_SELL';
      matchedUserStrategyTriggered = true;
      if (!citedStrategies.includes(activeCustomStrategy.strategyId)) {
        citedStrategies.unshift(activeCustomStrategy.strategyId);
      }
      baseIntel.activeStrategyAr = activeCustomStrategy.titleAr;
      baseIntel.activeStrategyEn = activeCustomStrategy.title;
    }
  }

  if (setup) {
    const status: SetupStatus = setupIsInvalidated
      ? 'INVALIDATED'
      : setupIsMissed
        ? 'MISSED_RAN_AWAY'
        : verdict === 'ENTER_BUY' || verdict === 'ENTER_SELL'
          ? 'ACTIVE'
          : 'PENDING_PULLBACK';
    setup = { ...setup, status };
  }

  const finalQuality = makeQuality(verdict, setup);
  if (matchedUserStrategyTriggered && activeCustomStrategy) {
    const boostedScore = Math.max(finalQuality.score, 85);
    finalQuality.score = boostedScore;
    finalQuality.grade = boostedScore >= 90 ? 'A+' : 'A';
    finalQuality.reasonsAr.unshift(
      `✓ تطابق كامل مع استراتيجيتك: ${activeCustomStrategy.titleAr}`,
    );
    finalQuality.reasonsEn.unshift(
      `✓ Matched your strategy: ${activeCustomStrategy.title}`,
    );
    finalQuality.reasonsAr = finalQuality.reasonsAr.slice(0, 4);
    finalQuality.reasonsEn = finalQuality.reasonsEn.slice(0, 4);
  }
  baseIntel.signalQuality = finalQuality;

  if (setup?.status === 'MISSED_RAN_AWAY') {
    const patternPrefixAr = hasDoubleTop
      ? 'قمة مزدوجة: '
      : hasDoubleBottom
        ? 'قاع مزدوج: '
        : '';
    const patternPrefixEn = hasDoubleTop
      ? 'Double Top: '
      : hasDoubleBottom
        ? 'Double Bottom: '
        : '';
    return {
      lastPrice,
      lastCandleTime,
      structure: dirStructure,
      verdict: 'WAIT',
      confidence: Math.max(30, confluence),
      setup,
      positionMetrics: null,
      exitGuidance: null,
      headlineAr: `${patternPrefixAr}السعر انطلق وتجاوز منطقة الدخول — لا تطارد`,
      headlineHighlightAr: 'لا تطارد',
      headlineEn: `${patternPrefixEn}Price already ran past entry zone — Do not chase`,
      headlineHighlightEn: 'Do not chase',
      actionTitleAr: 'انتظار · فاتت نقطة الدخول (WAIT)',
      actionTitleEn: 'WAIT · MISSED ENTRY',
      instructionAr:
        'السعر اقترب من أو تجاوز TP1 بدون دخولك. تم إخفاء الخطة القديمة — انتظر تراجعاً أو تشكل بنية SMC جديدة.',
      instructionEn:
        'Price already reached/passed TP1 without entry. Stale plan hidden — wait for a fresh SMC structure.',
      invalidationAr: `الخطة السابقة عند ${fmt(setup.entry)} أصبحت غير صالحة للمطاردة.`,
      invalidationEn: `Previous plan at ${fmt(setup.entry)} is stale — do not chase.`,
      steps,
      recap,
      completedChecks,
      missingChecks,
      ...baseIntel,
    };
  }

  if (setup?.status === 'INVALIDATED') {
    return {
      lastPrice,
      lastCandleTime,
      structure: dirStructure,
      verdict: 'WAIT',
      confidence: Math.max(25, Math.min(confluence, 45)),
      setup,
      positionMetrics: null,
      exitGuidance: null,
      headlineAr: 'تم إبطال خطة المراقبة — انتظر بنية جديدة',
      headlineHighlightAr: 'تم إبطال خطة المراقبة',
      headlineEn: 'Watchlist plan invalidated — Awaiting new structure',
      headlineHighlightEn: 'plan invalidated',
      actionTitleAr: 'انتظار · خطة مبطلة (WAIT)',
      actionTitleEn: 'WAIT · PLAN INVALIDATED',
      instructionAr:
        'تجاوز السعر مستوى وقف الخسارة المقترح. تم إخفاء المستويات القديمة لحين تشكل هيكل SMC جديد.',
      instructionEn:
        'Price breached the watchlist stop loss. Old levels hidden until fresh SMC structure forms.',
      invalidationAr: `تم كسر مستوى الإبطال السابق: ${fmt(setup.stopLoss)}.`,
      invalidationEn: `Previous invalidation breached: ${fmt(setup.stopLoss)}.`,
      steps,
      recap,
      completedChecks,
      missingChecks,
      ...baseIntel,
    };
  }

  if (verdict === 'ENTER_BUY' && setup) {
    const isTrend = playbookMode === 'TREND_CONTINUATION';
    return {
      lastPrice,
      lastCandleTime,
      structure: dirStructure,
      verdict,
      confidence: Math.max(15, Math.min(95, confluence)),
      setup,
      positionMetrics: null,
      exitGuidance: null,
      headlineAr: isTrend
        ? 'استمرار اتجاه صاعد — فرصة شراء مؤكدة'
        : 'التأكيدات مكتملة — فرصة شراء على FVG',
      headlineHighlightAr: isTrend ? 'فرصة شراء مؤكدة' : 'فرصة شراء على FVG',
      headlineEn: isTrend
        ? 'Trend continuation aligned — Confirmed Buy'
        : 'Confluence aligned — Buy on FVG retest',
      headlineHighlightEn: isTrend ? 'Confirmed Buy' : 'Buy on FVG retest',
      actionTitleAr: 'ادخل شراء الآن (ENTER BUY)',
      actionTitleEn: 'ENTER BUY',
      instructionAr: `اكتملت التأكيدات (${isTrend ? 'استمرار اتجاه' : 'انعكاس SMC'}): دخول عند ${fmt(setup.entry)}، وقف الخسارة عند ${fmt(setup.stopLoss)}، هدف أول ${fmt(setup.tp1)} (1:1.2)، هدف ثاني ${fmt(setup.tp2)} (R:R 1:${setup.riskReward}).`,
      instructionEn: `All SMC signals aligned (${isTrend ? 'Trend Continuation' : 'Reversal'}): Enter BUY at ${fmt(setup.entry)}, SL ${fmt(setup.stopLoss)}, TP1 ${fmt(setup.tp1)} (1:1.2), TP2 ${fmt(setup.tp2)} (R:R 1:${setup.riskReward}).`,
      invalidationAr: `تُلغى الفكرة فوراً بإغلاق شمعة أسفل ${fmt(setup.stopLoss)}.`,
      invalidationEn: `Setup invalidated on candle close below ${fmt(setup.stopLoss)}.`,
      steps,
      recap,
      completedChecks,
      missingChecks,
      ...baseIntel,
    };
  }

  if (verdict === 'ENTER_SELL' && setup) {
    const isTrend = playbookMode === 'TREND_CONTINUATION';
    return {
      lastPrice,
      lastCandleTime,
      structure: dirStructure,
      verdict,
      confidence: Math.max(15, Math.min(95, confluence)),
      setup,
      positionMetrics: null,
      exitGuidance: null,
      headlineAr: isTrend
        ? 'استمرار اتجاه هابط — فرصة بيع مؤكدة'
        : 'التأكيدات مكتملة — فرصة بيع على FVG',
      headlineHighlightAr: isTrend ? 'فرصة بيع مؤكدة' : 'فرصة بيع على FVG',
      headlineEn: isTrend
        ? 'Trend continuation aligned — Confirmed Sell'
        : 'Confluence aligned — Sell on FVG retest',
      headlineHighlightEn: isTrend ? 'Confirmed Sell' : 'Sell on FVG retest',
      actionTitleAr: 'ادخل بيع الآن (ENTER SELL)',
      actionTitleEn: 'ENTER SELL',
      instructionAr: `اكتملت التأكيدات (${isTrend ? 'استمرار اتجاه' : 'انعكاس SMC'}): دخول بيع عند ${fmt(setup.entry)}، وقف الخسارة عند ${fmt(setup.stopLoss)}، هدف أول ${fmt(setup.tp1)} (1:1.2)، هدف ثاني ${fmt(setup.tp2)} (R:R 1:${setup.riskReward}).`,
      instructionEn: `All SMC signals aligned (${isTrend ? 'Trend Continuation' : 'Reversal'}): Enter SELL at ${fmt(setup.entry)}, SL ${fmt(setup.stopLoss)}, TP1 ${fmt(setup.tp1)} (1:1.2), TP2 ${fmt(setup.tp2)} (R:R 1:${setup.riskReward}).`,
      invalidationAr: `تُلغى الفكرة فوراً بإغلاق شمعة أعلى ${fmt(setup.stopLoss)}.`,
      invalidationEn: `Setup invalidated on candle close above ${fmt(setup.stopLoss)}.`,
      steps,
      recap,
      completedChecks,
      missingChecks,
      ...baseIntel,
    };
  }

  const missingAr = missingChecks
    .map((m) =>
      m === 'DOUBLE_BOTTOM'
        ? 'قاع مزدوج'
        : m === 'DOUBLE_TOP'
          ? 'قمة مزدوجة'
          : m === 'TREND_BREAK'
            ? 'كسر الترند'
            : m === 'CHoCH'
              ? 'CHoCH'
              : m === 'HTF_BIAS'
                ? 'توافق الفريم الأكبر'
                : m === 'BOS_TREND'
                  ? 'كسر هيكل BOS'
                  : m === 'ZONE_RETEST' || m === 'FVG_OR_OB'
                    ? 'إعادة اختبار FVG/OB'
                    : m === 'REJECTION_TRIGGER'
                      ? 'شمعة رفض'
                      : m === 'ADX_TREND'
                        ? 'زخم ADX'
                        : 'إعادة اختبار FVG',
    )
    .join(' + ');

  const blockedByGate =
    baseConfluence >= 75 && entryZoneConfirmed && !disciplineGate.approved;

  const waitHeadlineAr = opposingSweepTrap
    ? 'فخ سيولة معاكس — تجنّب الدخول الآن'
    : hasDoubleTop
      ? 'قمة مزدوجة؟ انتظر تأكيد الكسر'
      : hasDoubleBottom
        ? 'قاع مزدوج؟ انتظر تأكيد الاختراق'
        : blockedByGate
          ? 'انتظر: بوابة الانضباط لم تعتمد الدخول'
          : 'انتظر اكتمال التأكيدات قبل الدخول';

  const waitHighlightAr = opposingSweepTrap
    ? 'فخ سيولة معاكس'
    : hasDoubleTop
      ? 'انتظر تأكيد الكسر'
      : hasDoubleBottom
        ? 'انتظر تأكيد الاختراق'
        : blockedByGate
          ? 'بوابة الانضباط لم تعتمد الدخول'
          : 'قبل الدخول';

  const waitHeadlineEn = opposingSweepTrap
    ? 'Opposing liquidity sweep trap — Stand aside'
    : hasDoubleTop
      ? 'Double top forming? Wait for breakdown'
      : hasDoubleBottom
        ? 'Double bottom forming? Wait for confirmation'
        : blockedByGate
          ? 'Wait: Discipline Gate blocked entry'
          : 'Wait for SMC confirmation before entry';

  const waitHighlightEn = opposingSweepTrap
    ? 'Stand aside'
    : hasDoubleTop
      ? 'Wait for breakdown'
      : hasDoubleBottom
        ? 'Wait for confirmation'
        : blockedByGate
          ? 'Discipline Gate blocked entry'
          : 'before entry';

  return {
    lastPrice,
    lastCandleTime,
    structure: dirStructure,
    verdict: 'WAIT',
    confidence: Math.max(25, confluence),
    setup,
    positionMetrics: null,
    exitGuidance: null,
    headlineAr: waitHeadlineAr,
    headlineHighlightAr: waitHighlightAr,
    headlineEn: waitHeadlineEn,
    headlineHighlightEn: waitHighlightEn,
    actionTitleAr: opposingSweepTrap
      ? 'انتظار · فخ سيولة (WAIT)'
      : 'انتظر · لا تدخل الآن (WAIT)',
    actionTitleEn: opposingSweepTrap
      ? 'WAIT · SWEEP TRAP'
      : 'WAIT · NO ENTRY YET',
    instructionAr: opposingSweepTrap
      ? 'تم رصد سحب سيولة معاكس خلال آخر 5 شموع — تجنّب الدخول في فخ السيولة الآن.'
      : blockedByGate && disciplineGate.blockedReasonAr
        ? `تم حجب الدخول لحماية الحساب: ${disciplineGate.blockedReasonAr}.`
        : missingAr
          ? `لا تتسرع في الدخول. بانتظار اكتمال: ${missingAr}.`
          : `العائد للمخاطرة أو موقع السعر الحالي غير مناسب للدخول. انتظر إعادة اختبار FVG.`,
    instructionEn: opposingSweepTrap
      ? 'Fresh opposing liquidity sweep detected within last 5 bars — stand aside to avoid a stop-hunt trap.'
      : blockedByGate && disciplineGate.blockedReasonEn
        ? `Entry blocked to protect capital: ${disciplineGate.blockedReasonEn}.`
        : missingChecks.length > 0
          ? `Stay patient. Waiting for: ${missingChecks.join(' + ')}.`
          : `Price location or R:R is not optimal yet. Wait for clean FVG retest.`,
    invalidationAr: setup
      ? `مراقبة مستوى وقف الخسارة المقترح: ${fmt(setup.stopLoss)}`
      : 'لا توجد صفقة نشطة حالياً — رأس مالك في أمان.',
    invalidationEn: setup
      ? `Monitoring proposed invalidation level: ${fmt(setup.stopLoss)}`
      : 'No active trade yet — capital stays protected.',
    steps,
    recap,
    completedChecks,
    missingChecks,
    ...baseIntel,
  };
}
