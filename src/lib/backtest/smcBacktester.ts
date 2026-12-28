import { compileUserStrategy } from '@/lib/knowledge/strategyCompiler';
import type { StrategyModule } from '@/lib/knowledge/types';
import type { Candle, SymbolId, Timeframe } from '@/lib/market/types';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';
import { computeEmaSeries } from '@/lib/strategy/goldPlaybook';
import type { HtfBiasSnapshot, SessionName } from '@/lib/strategy/types';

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

export type ExecutionMode = 'REALISTIC_LIMIT' | 'NEXT_BAR_OPEN';
export type PoiMatchMode = 'AND' | 'OR';

export interface BacktestFilterConfig {
  symbol: SymbolId;
  timeframe: Timeframe;
  bars: 300 | 500 | 750 | 1000;
  requireKillzone: boolean;
  excludeDeadZone: boolean;
  requireHtfAlignment: boolean;
  requireDisciplineGate: boolean;
  minGateScore: number;
  requireOrderBlock: boolean;
  requireFvg: boolean;
  requirePremiumDiscount: boolean;
  requireLiquiditySweep?: boolean;
  requireRejectionConfirm?: boolean;
  poiMatchMode?: PoiMatchMode;
  requireActionableVerdict?: boolean;
  executionMode?: ExecutionMode;
  maxFillWaitBars?: number;
  minRiskReward: number;
  maxRiskRewardCap: number;
  breakevenAtTp1: boolean;
  slippageBps: number;
  maxHoldBars: number;
  directionFilter: 'BOTH' | 'BUY_ONLY' | 'SELL_ONLY';
  strategyId?: string;
  strategyTitle?: string;
}

export const DEFAULT_BACKTEST_CONFIG: BacktestFilterConfig = {
  symbol: 'XAUUSD',
  timeframe: '15m',
  bars: 500,
  requireKillzone: true,
  excludeDeadZone: true,
  requireHtfAlignment: true,
  requireDisciplineGate: true,
  minGateScore: 4,
  requireOrderBlock: false,
  requireFvg: true,
  requirePremiumDiscount: false,
  requireLiquiditySweep: false,
  requireRejectionConfirm: false,
  poiMatchMode: 'AND',
  requireActionableVerdict: false,
  executionMode: 'REALISTIC_LIMIT',
  maxFillWaitBars: 6,
  minRiskReward: 1.5,
  maxRiskRewardCap: 3.5,
  breakevenAtTp1: true,
  slippageBps: 2,
  maxHoldBars: 36,
  directionFilter: 'BOTH',
};

export interface StudioBacktestTrade extends Omit<BacktestTrade, 'outcome'> {
  signalIndex: number;
  fillType: 'LIMIT' | 'MARKET';
  waitBars: number;
  outcome: 'TP2' | 'TP1_BE' | 'SL' | 'TIMEOUT' | 'EOD';
  session: SessionName;
  gateScore: number;
  hadOrderBlock: boolean;
  hadFvg: boolean;
  htfAligned: boolean;
  barsHeld: number;
}

export interface SessionPerfBucket {
  session: SessionName;
  labelAr: string;
  labelEn: string;
  trades: number;
  wins: number;
  winRate: number;
  netR: number;
}

export interface FilteredOutCounts {
  killzone: number;
  deadZone: number;
  htf: number;
  verdict: number;
  gate: number;
  liquiditySweep: number;
  rejection: number;
  orderBlock: number;
  fvg: number;
  premiumDiscount: number;
  rr: number;
  direction: number;
  missedOrInvalid: number;
  unfilled: number;
}

export type BacktestVerdict =
  | 'READY'
  | 'NEEDS_TUNING'
  | 'UNPROFITABLE'
  | 'INSUFFICIENT_SAMPLE';

export interface BacktestStudioOptions {
  strategy?: StrategyModule | null;
  feedProvider?: string;
  feedLabel?: string;
}

export interface BacktestStudioResult {
  config: BacktestFilterConfig;
  barsScanned: number;
  requestedBars: number;
  feedProvider?: string;
  feedLabel?: string;
  htfTimeframeUsed: '1h' | '4h' | '1d';
  usedCompiledStrategy: boolean;
  compiledStrategyTitle?: string;
  unfilledOrders: number;
  fillRatePct: number;
  startTime: number;
  endTime: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  netR: number;
  expectancyR: number;
  profitFactor: number;
  avgWinR: number;
  avgLossR: number;
  maxDrawdownR: number;
  maxDrawdownPct: number;
  maxWinStreak: number;
  maxLossStreak: number;
  equityCurveR: number[];
  drawdownCurveR: number[];
  sessionBreakdown: SessionPerfBucket[];
  filteredOutCounts: FilteredOutCounts;
  verdict: BacktestVerdict;
  verdictAr: string;
  verdictEn: string;
  trades: StudioBacktestTrade[];
}

const SESSION_META: Record<SessionName, { ar: string; en: string }> = {
  OVERLAP_KILLZONE: { ar: 'تداخل لندن×نيويورك', en: 'LDN×NY Overlap' },
  LONDON_KILLZONE: { ar: 'افتتاح لندن', en: 'London KZ' },
  NY_KILLZONE: { ar: 'افتتاح نيويورك', en: 'NY KZ' },
  ASIA: { ar: 'جلسة آسيا', en: 'Asia' },
  DEAD_ZONE: { ar: 'فترة الهدوء', en: 'Dead Zone' },
};

const HTF_TF_SECONDS: Record<'1h' | '4h' | '1d', number> = {
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function getHtfTimeframe(tf: Timeframe): '1h' | '4h' | '1d' {
  if (tf === '4h') return '1d';
  if (tf === '1h') return '4h';
  return '1h';
}

export function inferPresetFromStrategy(
  strategy: StrategyModule,
  base?: Partial<BacktestFilterConfig>,
): {
  config: BacktestFilterConfig;
  matchedHintsAr: string[];
  matchedHintsEn: string[];
} {
  const haystack = `${strategy.title} ${strategy.titleAr} ${strategy.rules}`.toLowerCase();
  const profile = compileUserStrategy(strategy);
  const hintsAr: string[] = [];
  const hintsEn: string[] = [];

  const config: BacktestFilterConfig = {
    ...DEFAULT_BACKTEST_CONFIG,
    ...base,
    executionMode: base?.executionMode ?? 'REALISTIC_LIMIT',
    maxFillWaitBars: base?.maxFillWaitBars ?? 6,
    strategyId: strategy.id,
    strategyTitle: strategy.titleAr || strategy.title,
  };

  if (strategy.assetScope === 'XAUUSD' || strategy.assetScope === 'BTCUSDT') {
    config.symbol = strategy.assetScope;
    hintsAr.push(strategy.assetScope === 'XAUUSD' ? 'الأصل: الذهب' : 'الأصل: بيتكوين');
    hintsEn.push(`Asset: ${strategy.assetScope}`);
  }

  config.requireKillzone = profile.requireKillzone;
  if (profile.requireKillzone) {
    config.excludeDeadZone = true;
    hintsAr.push('جلسات Killzone');
    hintsEn.push('Killzone Filter');
  }

  config.requireHtfAlignment = profile.requireHtfAlignment;
  if (profile.requireHtfAlignment) {
    hintsAr.push('توافق الفريم الأكبر HTF');
    hintsEn.push('HTF Alignment');
  }

  config.requireLiquiditySweep = profile.requireLiquiditySweep;
  if (profile.requireLiquiditySweep) {
    hintsAr.push('سحب السيولة ($$)');
    hintsEn.push('Liquidity Sweep');
  }

  config.requireRejectionConfirm = profile.requireRejectionOrMs;
  if (profile.requireRejectionOrMs) {
    hintsAr.push('شمعة تأكيد / MS');
    hintsEn.push('Confirmation / MS');
  }

  const mentionsOb = /(order block|أوردر بلوك|كتلة أوامر|\bob\b)/i.test(haystack);
  const mentionsFvg = /(fvg|fair value gap|فجوة|اختلال)/i.test(haystack);
  const mentionsPoiOr =
    /\bpoi\b|point of interest|مناطق الاهتمام|demand\/supply|supply\/demand|منطقة طلب|عرض\/طلب/i.test(
      haystack,
    ) ||
    (mentionsOb && mentionsFvg && /(or|أو|\/|either)/i.test(haystack));

  if (mentionsPoiOr || (profile.requirePoi && !mentionsOb && !mentionsFvg)) {
    config.requireOrderBlock = true;
    config.requireFvg = true;
    config.poiMatchMode = 'OR';
    hintsAr.push('منطقة POI (OB أو FVG)');
    hintsEn.push('POI (OB or FVG)');
  } else if (mentionsOb && mentionsFvg) {
    config.requireOrderBlock = true;
    config.requireFvg = true;
    config.poiMatchMode = 'AND';
    hintsAr.push('OB + FVG معاً');
    hintsEn.push('OB + FVG (AND)');
  } else if (mentionsOb) {
    config.requireOrderBlock = true;
    config.requireFvg = false;
    config.poiMatchMode = 'AND';
    hintsAr.push('Order Block إلزامي');
    hintsEn.push('Order Block');
  } else if (mentionsFvg) {
    config.requireOrderBlock = false;
    config.requireFvg = true;
    config.poiMatchMode = 'AND';
    hintsAr.push('فجوة FVG إلزامية');
    hintsEn.push('FVG Confluence');
  } else {
    config.requireOrderBlock = false;
    config.requireFvg = false;
    config.poiMatchMode = 'AND';
  }

  config.requirePremiumDiscount = profile.requireDiscountPremium;
  if (profile.requireDiscountPremium) {
    hintsAr.push('منطقة خصم/علاوة P/D');
    hintsEn.push('Premium/Discount');
  }

  if (/(discipline|gate|انضباط|بوابة|checklist|شروط صارمة)/i.test(haystack)) {
    config.requireDisciplineGate = true;
    config.minGateScore = Math.max(config.minGateScore, 4);
    hintsAr.push('بوابة الانضباط ≥ 4/6');
    hintsEn.push('Discipline Gate ≥ 4/6');
  }

  if (/(breakeven|break even|تأمين|tp1|نقل الوقف|حجز نصف)/i.test(haystack)) {
    config.breakevenAtTp1 = true;
    hintsAr.push('تأمين TP1 (BE)');
    hintsEn.push('TP1 Breakeven');
  }

  if (profile.slRule === 'SWEEP_WICK') {
    hintsAr.push('وقف خلف ذيل السحب');
    hintsEn.push('Sweep-Wick SL');
  }

  const clampedTargetRr = Math.max(
    2.0,
    Math.min(4.0, Math.max(config.minRiskReward + 0.5, Number(profile.targetRr.toFixed(1)))),
  );
  config.maxRiskRewardCap = clampedTargetRr;
  hintsAr.push(`هدف الاستراتيجية 1:${Number(profile.targetRr.toFixed(1))}`);
  hintsEn.push(`Target R:R 1:${Number(profile.targetRr.toFixed(1))}`);

  if (/(buy only|long only|شراء فقط)/i.test(haystack) && !/(sell only|short only|بيع فقط)/i.test(haystack)) {
    config.directionFilter = 'BUY_ONLY';
    hintsAr.push('اتجاه: شراء فقط');
    hintsEn.push('Buy Only');
  } else if (/(sell only|short only|بيع فقط)/i.test(haystack) && !/(buy only|long only|شراء فقط)/i.test(haystack)) {
    config.directionFilter = 'SELL_ONLY';
    hintsAr.push('اتجاه: بيع فقط');
    hintsEn.push('Sell Only');
  } else {
    config.directionFilter = 'BOTH';
  }

  if (hintsAr.length === 0) {
    hintsAr.push('تم تطبيق الإعدادات المؤسسية الافتراضية');
    hintsEn.push('Applied default institutional SMC preset');
  }

  return { config, matchedHintsAr: hintsAr, matchedHintsEn: hintsEn };
}

interface LimitFillOutcome {
  filled: boolean;
  fillIdx: number;
  fillPrice: number;
}

function tryFillLimitOrder(
  candles: Candle[],
  signalIdx: number,
  isBuy: boolean,
  limitPrice: number,
  stopLoss: number,
  tp1: number,
  maxWaitBars: number,
): LimitFillOutcome {
  const lastWaitIdx = Math.min(signalIdx + maxWaitBars, candles.length - 1);
  for (let w = signalIdx + 1; w <= lastWaitIdx; w++) {
    const bar = candles[w];
    if (isBuy) {
      // Gap-through below stop loss fills at bar.open (realizes true gap loss rather than erasing it)
      if (bar.open <= stopLoss) return { filled: true, fillIdx: w, fillPrice: bar.open };
      if (bar.open <= limitPrice) return { filled: true, fillIdx: w, fillPrice: bar.open };
      if (bar.low <= limitPrice) return { filled: true, fillIdx: w, fillPrice: limitPrice };
      if (bar.high >= tp1) return { filled: false, fillIdx: -1, fillPrice: 0 };
    } else {
      if (bar.open >= stopLoss) return { filled: true, fillIdx: w, fillPrice: bar.open };
      if (bar.open >= limitPrice) return { filled: true, fillIdx: w, fillPrice: bar.open };
      if (bar.high >= limitPrice) return { filled: true, fillIdx: w, fillPrice: limitPrice };
      if (bar.low <= tp1) return { filled: false, fillIdx: -1, fillPrice: 0 };
    }
  }
  return { filled: false, fillIdx: -1, fillPrice: 0 };
}

export function runStudioBacktest(
  candles: Candle[],
  config: BacktestFilterConfig,
  htfCandles?: Candle[],
  options?: BacktestStudioOptions,
): BacktestStudioResult {
  const startIdx = Math.min(60, Math.max(25, Math.floor(candles.length * 0.12)));
  const startTime = candles[0]?.time ?? 0;
  const endTime = candles[candles.length - 1]?.time ?? 0;
  const htfTf = getHtfTimeframe(config.timeframe);

  const normalizedStrat: StrategyModule | null =
    options?.strategy && !options.strategy.builtin
      ? {
          ...options.strategy,
          enabled: true,
          assetScope: 'ALL',
          builtin: false,
        }
      : null;

  const filteredOutCounts: FilteredOutCounts = {
    killzone: 0,
    deadZone: 0,
    htf: 0,
    verdict: 0,
    gate: 0,
    liquiditySweep: 0,
    rejection: 0,
    orderBlock: 0,
    fvg: 0,
    premiumDiscount: 0,
    rr: 0,
    direction: 0,
    missedOrInvalid: 0,
    unfilled: 0,
  };

  if (candles.length <= startIdx + 2) {
    return {
      config,
      barsScanned: candles.length,
      requestedBars: config.bars,
      feedProvider: options?.feedProvider,
      feedLabel: options?.feedLabel,
      htfTimeframeUsed: htfTf,
      usedCompiledStrategy: Boolean(normalizedStrat),
      compiledStrategyTitle: normalizedStrat
        ? normalizedStrat.titleAr || normalizedStrat.title
        : undefined,
      unfilledOrders: 0,
      fillRatePct: 0,
      startTime,
      endTime,
      totalTrades: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      netR: 0,
      expectancyR: 0,
      profitFactor: 0,
      avgWinR: 0,
      avgLossR: 0,
      maxDrawdownR: 0,
      maxDrawdownPct: 0,
      maxWinStreak: 0,
      maxLossStreak: 0,
      equityCurveR: [0],
      drawdownCurveR: [0],
      sessionBreakdown: [],
      filteredOutCounts,
      verdict: 'INSUFFICIENT_SAMPLE',
      verdictAr: 'بيانات تاريخية غير كافية لإجراء الاختبار.',
      verdictEn: 'Insufficient historical bars for simulation.',
      trades: [],
    };
  }

  // Precompute causal HTF EMA20/EMA50 once (strictly closed HTF bars only — zero look-ahead)
  const htfSec = HTF_TF_SECONDS[htfTf];
  const validHtf = htfCandles && htfCandles.length >= 10 ? htfCandles : null;
  const htfEma20 = validHtf ? computeEmaSeries(validHtf, 20) : [];
  const htfEma50 = validHtf ? computeEmaSeries(validHtf, 50) : [];
  let htfPtr = -1;

  const tradesChrono: StudioBacktestTrade[] = [];
  const maxHoldBars = Math.max(4, Math.min(config.maxHoldBars || 36, 200));
  const execMode: ExecutionMode = config.executionMode ?? 'REALISTIC_LIMIT';
  const maxFillWaitBars = Math.max(1, Math.min(config.maxFillWaitBars ?? 6, 24));
  const recentUnfilled = new Map<string, number>();
  let unfilledOrders = 0;

  let i = startIdx;
  while (i < candles.length - 1) {
    const barTime = candles[i].time;

    let causalHtfBias: HtfBiasSnapshot | null = null;
    if (validHtf) {
      while (
        htfPtr + 1 < validHtf.length &&
        validHtf[htfPtr + 1].time + htfSec <= barTime
      ) {
        htfPtr++;
      }
      if (htfPtr >= 9) {
        const lastClose = validHtf[htfPtr].close;
        const ema20 = htfEma20[htfPtr].value;
        const ema50 = htfEma50[htfPtr].value;
        const spreadPct = (Math.abs(ema20 - ema50) / Math.max(lastClose, 0.0001)) * 100;
        let bias: HtfBiasSnapshot['bias'] = 'RANGING';
        if (ema20 > ema50 && lastClose >= ema20 && spreadPct >= 0.05) {
          bias = 'BULLISH';
        } else if (ema20 < ema50 && lastClose <= ema20 && spreadPct >= 0.05) {
          bias = 'BEARISH';
        }
        causalHtfBias = {
          timeframe: htfTf,
          bias,
          ema20,
          ema50,
          lastClose: round2(lastClose),
        };
      }
    }

    // Match live chart window (180 bars); candles[i] is ALREADY closed in historical simulation!
    const slice = candles.slice(Math.max(0, i - 179), i + 1);
    const analysis = analyzeMarketSmc(slice, null, {
      symbol: config.symbol,
      htfBias: causalHtfBias,
      excludeFormingBar: false,
      ...(normalizedStrat ? { customStrategies: [normalizedStrat] } : {}),
    });

    const compiledMatch = normalizedStrat ? analysis.activeCustomStrategy : null;
    if (normalizedStrat && !compiledMatch?.triggered) {
      i++;
      continue;
    }
    const rawSetup = compiledMatch?.customSetup ?? analysis.setup;

    const isCandidate =
      rawSetup !== null &&
      analysis.regime.volatilityState !== 'CRITICAL_SHOCK' &&
      (analysis.confidence >= 45 ||
        analysis.structure.activeFvg !== null ||
        analysis.structure.orderBlock !== null ||
        analysis.structure.doublePattern !== null ||
        Boolean(compiledMatch?.triggered));

    if (!isCandidate || !rawSetup) {
      i++;
      continue;
    }

    const s = rawSetup;
    if (s.status === 'INVALIDATED' || s.status === 'MISSED_RAN_AWAY') {
      filteredOutCounts.missedOrInvalid++;
      i++;
      continue;
    }

    const isBuy = s.side === 'BUY';
    const targetDir = isBuy ? 'BULLISH' : 'BEARISH';

    const hadOrderBlock = Boolean(
      analysis.structure.orderBlock &&
        !analysis.structure.orderBlock.mitigated &&
        analysis.structure.orderBlock.type === targetDir,
    );
    const hadFvg = analysis.structure.fvgs.some(
      (f) => !f.mitigated && f.type === targetDir,
    );
    const htfAligned = causalHtfBias
      ? causalHtfBias.bias === targetDir
      : true;
    const pdPct = analysis.structure.premiumDiscount?.pct ?? 50;

    const sweepAligned = Boolean(
      (isBuy &&
        (analysis.structure.liquiditySweep?.type === 'BULLISH_SSL_SWEEP' ||
          analysis.session.asianSweep === 'SWEPT_LOW_BULLISH')) ||
        (!isBuy &&
          (analysis.structure.liquiditySweep?.type === 'BEARISH_BSL_SWEEP' ||
            analysis.session.asianSweep === 'SWEPT_HIGH_BEARISH')),
    );

    const closedSliceLen = slice.length >= 9 ? slice.length - 1 : slice.length;
    const freshBreakAligned = analysis.structure.breaks.some(
      (b) => b.direction === targetDir && closedSliceLen - 1 - b.breakIndex <= 18,
    );
    const rejectionOrMsOk = Boolean(
      analysis.structure.rejectionConfirmed || freshBreakAligned,
    );

    // Apply enabled filters independently with distinct diagnostic counters
    let blocked = false;
    if (
      (config.directionFilter === 'BUY_ONLY' && !isBuy) ||
      (config.directionFilter === 'SELL_ONLY' && isBuy)
    ) {
      filteredOutCounts.direction++;
      blocked = true;
    }
    if (
      config.symbol === 'XAUUSD' &&
      config.requireKillzone &&
      !analysis.session.isKillzone
    ) {
      filteredOutCounts.killzone++;
      blocked = true;
    }
    if (
      config.symbol === 'XAUUSD' &&
      config.excludeDeadZone &&
      analysis.session.activeSession === 'DEAD_ZONE'
    ) {
      filteredOutCounts.deadZone++;
      blocked = true;
    }
    if (config.requireHtfAlignment && (!causalHtfBias || causalHtfBias.bias !== targetDir)) {
      filteredOutCounts.htf++;
      blocked = true;
    }
    if (
      config.requireActionableVerdict &&
      analysis.verdict !== 'ENTER_BUY' &&
      analysis.verdict !== 'ENTER_SELL'
    ) {
      filteredOutCounts.verdict++;
      blocked = true;
    }
    if (
      config.requireDisciplineGate &&
      (!analysis.disciplineGate.approved ||
        analysis.disciplineGate.score < config.minGateScore)
    ) {
      filteredOutCounts.gate++;
      blocked = true;
    }
    if (config.requireLiquiditySweep && !sweepAligned) {
      filteredOutCounts.liquiditySweep++;
      blocked = true;
    }
    if (config.requireRejectionConfirm && !rejectionOrMsOk) {
      filteredOutCounts.rejection++;
      blocked = true;
    }

    const poiMode: PoiMatchMode = config.poiMatchMode ?? 'AND';
    if (poiMode === 'OR' && config.requireOrderBlock && config.requireFvg) {
      if (!hadOrderBlock && !hadFvg) {
        filteredOutCounts.orderBlock++;
        filteredOutCounts.fvg++;
        blocked = true;
      }
    } else {
      if (config.requireOrderBlock && !hadOrderBlock) {
        filteredOutCounts.orderBlock++;
        blocked = true;
      }
      if (config.requireFvg && !hadFvg) {
        filteredOutCounts.fvg++;
        blocked = true;
      }
    }

    if (config.requirePremiumDiscount) {
      const strongAlignedTrend =
        analysis.regime.adx >= 25 &&
        (isBuy
          ? analysis.regime.regime === 'TRENDING_BULL'
          : analysis.regime.regime === 'TRENDING_BEAR');
      const okPd = strongAlignedTrend
        ? isBuy
          ? pdPct <= 75
          : pdPct >= 25
        : isBuy
          ? pdPct <= 55
          : pdPct >= 45;
      if (!okPd) {
        filteredOutCounts.premiumDiscount++;
        blocked = true;
      }
    }

    const baseRisk = Math.max(Math.abs(s.entry - s.stopLoss), s.entry * 0.0005);
    const cappedTp2Base = isBuy
      ? Math.min(s.tp2, s.entry + baseRisk * config.maxRiskRewardCap)
      : Math.max(s.tp2, s.entry - baseRisk * config.maxRiskRewardCap);
    const baseEffectiveRr = Math.abs(cappedTp2Base - s.entry) / baseRisk;

    if (baseEffectiveRr < config.minRiskReward) {
      filteredOutCounts.rr++;
      blocked = true;
    }

    if (blocked) {
      i++;
      continue;
    }

    // Real-fill execution engine (ZERO phantom fills)
    const isMarketEntry =
      execMode === 'NEXT_BAR_OPEN' || s.anchorSource === 'STRUCTURE_CLOSE';
    let fillIdx = -1;
    let fillPrice = 0;
    let fillType: 'LIMIT' | 'MARKET' = isMarketEntry ? 'MARKET' : 'LIMIT';

    if (isMarketEntry) {
      fillIdx = i + 1;
      fillPrice = candles[fillIdx].open;
      fillType = 'MARKET';
      const invalidGap = isBuy
        ? fillPrice <= s.stopLoss || fillPrice >= cappedTp2Base
        : fillPrice >= s.stopLoss || fillPrice <= cappedTp2Base;
      if (invalidGap) {
        filteredOutCounts.missedOrInvalid++;
        i++;
        continue;
      }
    } else {
      const limitPrice = s.entry;
      const limitKey = `${s.side}:${round2(limitPrice)}`;
      const prevUnfilledIdx = recentUnfilled.get(limitKey);
      if (prevUnfilledIdx !== undefined && i - prevUnfilledIdx <= maxFillWaitBars) {
        i++;
        continue;
      }

      const outcomeFill = tryFillLimitOrder(
        candles,
        i,
        isBuy,
        limitPrice,
        s.stopLoss,
        s.tp1,
        maxFillWaitBars,
      );
      if (!outcomeFill.filled) {
        unfilledOrders++;
        filteredOutCounts.unfilled++;
        recentUnfilled.set(limitKey, i);
        i++;
        continue;
      }
      fillIdx = outcomeFill.fillIdx;
      fillPrice = outcomeFill.fillPrice;
      fillType = 'LIMIT';
    }

    const realRisk = Math.abs(fillPrice - s.stopLoss);
    if (realRisk < fillPrice * 0.0003) {
      filteredOutCounts.missedOrInvalid++;
      i++;
      continue;
    }

    const realTp2 = isBuy
      ? Math.min(cappedTp2Base, fillPrice + realRisk * config.maxRiskRewardCap)
      : Math.max(cappedTp2Base, fillPrice - realRisk * config.maxRiskRewardCap);
    const realRr = Math.abs(realTp2 - fillPrice) / realRisk;
    if (realRr < config.minRiskReward) {
      filteredOutCounts.rr++;
      i++;
      continue;
    }

    const realTp1 = round2(
      isBuy
        ? fillPrice + realRisk * Math.min(1.2, realRr * 0.6)
        : fillPrice - realRisk * Math.min(1.2, realRr * 0.6),
    );

    // Forward SL/TP simulation with conservative SL-first ordering
    let activeSl = s.stopLoss;
    let hitTp1 = false;
    let exitIdx = Math.min(
      fillType === 'MARKET' ? fillIdx + maxHoldBars - 1 : fillIdx + maxHoldBars,
      candles.length - 1,
    );
    let exitPrice = candles[exitIdx].close;
    let outcome: StudioBacktestTrade['outcome'] =
      (fillType === 'MARKET' ? fillIdx + maxHoldBars - 1 : fillIdx + maxHoldBars) < candles.length
        ? 'TIMEOUT'
        : 'EOD';

    let startCheckIdx = fillType === 'MARKET' ? fillIdx : fillIdx + 1;
    let stoppedOnFillBar = false;

    // Conservative fill-bar check for Limit entries: SL can stop us out on fill bar,
    // but we NEVER credit TP1/TP2 on the same candle a Limit order fills.
    if (fillType === 'LIMIT') {
      const fillBar = candles[fillIdx];
      const slGap = isBuy ? fillBar.open <= activeSl : fillBar.open >= activeSl;
      const slOnFillBar = isBuy
        ? fillBar.low <= activeSl
        : fillBar.high >= activeSl;
      if (slGap || slOnFillBar) {
        exitIdx = fillIdx;
        exitPrice = slGap ? fillBar.open : activeSl;
        outcome = 'SL';
        stoppedOnFillBar = true;
      }
    }

    if (!stoppedOnFillBar) {
      const lastCheck = Math.min(
        fillType === 'MARKET' ? fillIdx + maxHoldBars - 1 : fillIdx + maxHoldBars,
        candles.length - 1,
      );
      for (let j = startCheckIdx; j <= lastCheck; j++) {
        const bar = candles[j];
        const slHit = isBuy ? bar.low <= activeSl : bar.high >= activeSl;
        const tp2Hit = isBuy ? bar.high >= realTp2 : bar.low <= realTp2;
        const tp1Hit =
          config.breakevenAtTp1 &&
          !hitTp1 &&
          (isBuy ? bar.high >= realTp1 : bar.low <= realTp1);

        if (slHit) {
          exitIdx = j;
          exitPrice = activeSl;
          outcome = hitTp1 ? 'TP1_BE' : 'SL';
          break;
        }
        if (tp2Hit) {
          exitIdx = j;
          exitPrice = realTp2;
          outcome = 'TP2';
          break;
        }
        if (tp1Hit) {
          hitTp1 = true;
          activeSl = fillPrice;
        }
      }
    }

    const tp1R = Math.abs(realTp1 - fillPrice) / realRisk;
    let rawR = 0;
    if (outcome === 'TP2') {
      rawR = config.breakevenAtTp1
        ? 0.5 * tp1R + 0.5 * (Math.abs(realTp2 - fillPrice) / realRisk)
        : Math.abs(realTp2 - fillPrice) / realRisk;
    } else if (outcome === 'TP1_BE') {
      rawR = 0.5 * tp1R;
    } else if (outcome === 'SL') {
      rawR = -1.0;
    } else {
      const move = isBuy ? exitPrice - fillPrice : fillPrice - exitPrice;
      const markR = move / realRisk;
      rawR = hitTp1 && config.breakevenAtTp1 ? 0.5 * tp1R + 0.5 * markR : markR;
    }

    const roundTripFrictionR =
      config.slippageBps > 0
        ? ((config.slippageBps / 10_000) * fillPrice * 2) / realRisk
        : 0;
    const netTradeR = round2(rawR - roundTripFrictionR);

    tradesChrono.push({
      signalIndex: i,
      entryIndex: fillIdx,
      exitIndex: exitIdx,
      fillType,
      waitBars: fillIdx - i,
      side: s.side,
      entryPrice: round2(fillPrice),
      stopLoss: s.stopLoss,
      tp1: realTp1,
      tp2: round2(realTp2),
      exitPrice: round2(exitPrice),
      outcome,
      rMultiple: netTradeR,
      time: candles[fillIdx].time,
      session: analysis.session.activeSession,
      gateScore: analysis.disciplineGate.score,
      hadOrderBlock,
      hadFvg,
      htfAligned,
      barsHeld: Math.max(1, exitIdx - fillIdx),
    });

    i = exitIdx + 1;
  }

  const totalTrades = tradesChrono.length;
  const fillDenom = totalTrades + unfilledOrders;
  const fillRatePct =
    fillDenom > 0 ? Number(((totalTrades / fillDenom) * 100).toFixed(1)) : 0;

  const winTrades = tradesChrono.filter((t) => t.rMultiple > 0);
  const lossTrades = tradesChrono.filter((t) => t.rMultiple < 0);
  const wins = winTrades.length;
  const losses = lossTrades.length;
  const grossWin = winTrades.reduce((a, t) => a + t.rMultiple, 0);
  const grossLoss = Math.abs(lossTrades.reduce((a, t) => a + t.rMultiple, 0));
  const netR = round2(tradesChrono.reduce((a, t) => a + t.rMultiple, 0));
  const winRate = totalTrades > 0 ? Number(((wins / totalTrades) * 100).toFixed(1)) : 0;
  const expectancyR = totalTrades > 0 ? round2(netR / totalTrades) : 0;
  const profitFactor =
    grossLoss > 0
      ? round2(grossWin / grossLoss)
      : grossWin > 0
        ? 9.99
        : 0;
  const avgWinR = wins > 0 ? round2(grossWin / wins) : 0;
  const avgLossR = losses > 0 ? round2(-grossLoss / losses) : 0;

  const equityCurveR: number[] = [0];
  const drawdownCurveR: number[] = [0];
  let eq = 0;
  let peak = 0;
  let maxDrawdownR = 0;
  let curWinStreak = 0;
  let curLossStreak = 0;
  let maxWinStreak = 0;
  let maxLossStreak = 0;

  for (const t of tradesChrono) {
    eq = round2(eq + t.rMultiple);
    if (eq > peak) peak = eq;
    const dd = round2(eq - peak); // <= 0
    equityCurveR.push(eq);
    drawdownCurveR.push(dd);
    if (-dd > maxDrawdownR) maxDrawdownR = -dd;

    if (t.rMultiple > 0) {
      curWinStreak++;
      curLossStreak = 0;
      if (curWinStreak > maxWinStreak) maxWinStreak = curWinStreak;
    } else if (t.rMultiple < 0) {
      curLossStreak++;
      curWinStreak = 0;
      if (curLossStreak > maxLossStreak) maxLossStreak = curLossStreak;
    }
  }

  maxDrawdownR = round2(maxDrawdownR);
  const maxDrawdownPct = round2(maxDrawdownR * 1); // Assumes 1% risk per trade

  const bucketMap = new Map<SessionName, { trades: number; wins: number; netR: number }>();
  for (const t of tradesChrono) {
    const cur = bucketMap.get(t.session) ?? { trades: 0, wins: 0, netR: 0 };
    cur.trades++;
    if (t.rMultiple > 0) cur.wins++;
    cur.netR = round2(cur.netR + t.rMultiple);
    bucketMap.set(t.session, cur);
  }

  const sessionBreakdown: SessionPerfBucket[] = Array.from(bucketMap.entries())
    .map(([session, data]) => ({
      session,
      labelAr: SESSION_META[session].ar,
      labelEn: SESSION_META[session].en,
      trades: data.trades,
      wins: data.wins,
      winRate: Number(((data.wins / data.trades) * 100).toFixed(1)),
      netR: data.netR,
    }))
    .sort((a, b) => b.netR - a.netR);

  let verdict: BacktestVerdict;
  let verdictAr: string;
  let verdictEn: string;
  if (totalTrades < 5) {
    verdict = 'INSUFFICIENT_SAMPLE';
    verdictAr = 'عيّنة صغيرة (< 5 صفقات) — زِد عدد الشموع أو خفّف أحد الفلاتر.';
    verdictEn = 'Small sample (< 5 trades) — increase bars or relax one filter.';
  } else if (
    profitFactor >= 1.4 &&
    expectancyR > 0.1 &&
    winRate >= 45 &&
    maxDrawdownR <= 6
  ) {
    verdict = 'READY';
    verdictAr = 'الاستراتيجية متوازنة وجاهزة للتداول التجريبي/الفعلي بإدارة مخاطر 1%.';
    verdictEn = 'Edge looks robust and ready for forward testing at 1% risk.';
  } else if (netR > 0) {
    verdict = 'NEEDS_TUNING';
    verdictAr = 'مربحة مبدئياً لكنها تحتاج ضبط الفلاتر لتحسين معامل الربح أو تقليل التراجع.';
    verdictEn = 'Modestly profitable — tune filters to lift PF or trim drawdown.';
  } else {
    verdict = 'UNPROFITABLE';
    verdictAr = 'غير مربحة في هذه الفترة — لا يُنصح بتداولها قبل تعديل الشروط.';
    verdictEn = 'Unprofitable in this window — do not trade live without revision.';
  }

  return {
    config,
    barsScanned: candles.length,
    requestedBars: config.bars,
    feedProvider: options?.feedProvider,
    feedLabel: options?.feedLabel,
    htfTimeframeUsed: htfTf,
    usedCompiledStrategy: Boolean(normalizedStrat),
    compiledStrategyTitle: normalizedStrat
      ? normalizedStrat.titleAr || normalizedStrat.title
      : undefined,
    unfilledOrders,
    fillRatePct,
    startTime,
    endTime,
    totalTrades,
    wins,
    losses,
    winRate,
    netR,
    expectancyR,
    profitFactor,
    avgWinR,
    avgLossR,
    maxDrawdownR,
    maxDrawdownPct,
    maxWinStreak,
    maxLossStreak,
    equityCurveR,
    drawdownCurveR,
    sessionBreakdown,
    filteredOutCounts,
    verdict,
    verdictAr,
    verdictEn,
    trades: [...tradesChrono].reverse(),
  };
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

  const maxWaitBars = 6;
  let i = startIdx;
  while (i < candles.length - 1) {
    const slice = candles.slice(Math.max(0, i - 179), i + 1);
    const analysis = analyzeMarketSmc(slice, null, {
      symbol,
      excludeFormingBar: false,
    });

    if (
      (analysis.verdict === 'ENTER_BUY' || analysis.verdict === 'ENTER_SELL') &&
      analysis.setup &&
      analysis.setup.status !== 'INVALIDATED' &&
      analysis.setup.status !== 'MISSED_RAN_AWAY'
    ) {
      const s = analysis.setup;
      const isBuy = s.side === 'BUY';
      const isMarketEntry = s.anchorSource === 'STRUCTURE_CLOSE';

      let fillIdx = -1;
      let fillPrice = 0;

      if (isMarketEntry) {
        fillIdx = i + 1;
        fillPrice = candles[fillIdx].open;
        const invalidGap = isBuy
          ? fillPrice <= s.stopLoss || fillPrice >= s.tp2
          : fillPrice >= s.stopLoss || fillPrice <= s.tp2;
        if (invalidGap) {
          i++;
          continue;
        }
      } else {
        const fill = tryFillLimitOrder(
          candles,
          i,
          isBuy,
          s.entry,
          s.stopLoss,
          s.tp1,
          maxWaitBars,
        );
        if (!fill.filled) {
          i++;
          continue;
        }
        fillIdx = fill.fillIdx;
        fillPrice = fill.fillPrice;
      }

      const risk = Math.abs(fillPrice - s.stopLoss);
      if (risk < fillPrice * 0.0003) {
        i++;
        continue;
      }

      let activeSl = s.stopLoss;
      let hitTp1 = false;
      let exitIdx = candles.length - 1;
      let exitPrice = candles[candles.length - 1].close;
      let outcome: BacktestTrade['outcome'] = 'EOD';

      let stoppedOnFillBar = false;
      if (!isMarketEntry) {
        const fillBar = candles[fillIdx];
        const slOnFillBar = isBuy
          ? fillBar.low <= activeSl
          : fillBar.high >= activeSl;
        if (slOnFillBar) {
          exitIdx = fillIdx;
          exitPrice = activeSl;
          outcome = 'SL';
          stoppedOnFillBar = true;
        }
      }

      if (!stoppedOnFillBar) {
        const startCheck = isMarketEntry ? fillIdx : fillIdx + 1;
        for (let j = startCheck; j < candles.length; j++) {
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
            activeSl = fillPrice;
          }
        }
      }

      const tp1R = Math.abs(s.tp1 - fillPrice) / risk;
      let rMultiple = 0;
      if (outcome === 'TP2') {
        rMultiple = Number(
          (0.5 * tp1R + 0.5 * (Math.abs(s.tp2 - fillPrice) / risk)).toFixed(2),
        );
      } else if (outcome === 'TP1_BE') {
        rMultiple = Number((0.5 * tp1R).toFixed(2));
      } else if (outcome === 'SL') {
        rMultiple = -1.0;
      } else {
        const move = isBuy ? exitPrice - fillPrice : fillPrice - exitPrice;
        const markR = move / risk;
        rMultiple = Number(
          (hitTp1 ? 0.5 * tp1R + 0.5 * markR : markR).toFixed(2),
        );
      }

      trades.push({
        entryIndex: fillIdx,
        exitIndex: exitIdx,
        side: s.side,
        entryPrice: round2(fillPrice),
        stopLoss: s.stopLoss,
        tp1: s.tp1,
        tp2: s.tp2,
        exitPrice: round2(exitPrice),
        outcome,
        rMultiple,
        time: candles[fillIdx].time,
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
