import type { MacroIntelResponse } from '@/lib/market/macroIntel';
import type { Candle, SymbolId } from '@/lib/market/types';
import type {
  CustomStrategyCheck,
  CustomStrategyEvaluation,
  SmcStructure,
  TradeSetup,
} from '@/lib/smc/types';
import type {
  HtfBiasSnapshot,
  MarketRegime,
  SessionSnapshot,
} from '@/lib/strategy/types';
import type { StrategyModule } from './types';

export interface CompiledStrategyProfile {
  requireHtfAlignment: boolean;
  requireLiquiditySweep: boolean;
  requirePoi: boolean;
  requireKillzone: boolean;
  requireRejectionOrMs: boolean;
  requireDiscountPremium: boolean;
  nakedChartHint: boolean;
  slRule: 'SWEEP_WICK' | 'STRUCTURE';
  targetRr: number;
  directionOnly: 'BOTH' | 'BUY_ONLY' | 'SELL_ONLY';
}

function roundPrice(value: number): number {
  if (value >= 10) return Number(value.toFixed(2));
  return Number(value.toFixed(4));
}

function extractTargetRr(haystack: string): number {
  // Prefer explicit R:R / target tokens and ignore clock times like 11:30 or 1:30 PM
  const explicitMatches: number[] = [];
  const re =
    /(?:r\s*:\s*r|rr|risk[\s/-]*reward|target|tp2?|هدف|عائد)[^0-9\n]{0,16}\b1\s*:\s*(\d+(?:\.\d+)?)\b(?!\s*(?:am|pm|utc|gmt|est|edt|cairo))/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(haystack)) !== null) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val >= 1.2 && val <= 6.0) {
      explicitMatches.push(val);
    }
  }
  if (explicitMatches.length > 0) {
    // Pick the max explicit ratio (prefers TP2 1:2.5 / 1:3 over TP1 1:1.2)
    return Math.max(1.5, Math.min(4.0, Number(Math.max(...explicitMatches).toFixed(1))));
  }

  // Fallback: standalone `1:X` strictly bounded (not part of HH:MM timestamps)
  const genericMatches: number[] = [];
  const genRe = /(?<![0-9:])1\s*:\s*(\d+(?:\.\d+)?)\b(?!\s*(?:am|pm|utc|gmt|est|edt|cairo))/gi;
  while ((m = genRe.exec(haystack)) !== null) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val >= 1.2 && val <= 6.0) {
      genericMatches.push(val);
    }
  }
  if (genericMatches.length > 0) {
    return Math.max(1.5, Math.min(4.0, Number(Math.max(...genericMatches).toFixed(1))));
  }

  return /(scalp|nearest|سكالب)/i.test(haystack) ? 2.5 : 2.0;
}

function matchesRegimeScope(
  scope: StrategyModule['regimeScope'],
  regime: MarketRegime | undefined,
): boolean {
  if (!regime || scope === 'ALL') return true;
  if (scope === 'TRENDING') {
    return regime === 'TRENDING_BULL' || regime === 'TRENDING_BEAR';
  }
  return scope === regime;
}

export function compileUserStrategy(
  strategy: StrategyModule,
): CompiledStrategyProfile {
  const haystack = `${strategy.title} ${strategy.titleAr} ${strategy.rules}`;

  const requireHtfAlignment =
    /(1h\s*(and|&|\/|\+)\s*15m|4h\s*(and|&|\/|\+)\s*1h|dual[- ]?timeframe|higher timeframe|\bhtf\b|\bmtf\b|توافق الفريم|فريمين|الفريم الأكبر|1ساعة|\bh1\b.*\bm15\b|\bh4\b.*\bh1\b)/i.test(
      haystack,
    );
  const requireLiquiditySweep =
    /(liquidity sweep|sweep liquidity|sweep nearby|resting liquidity|سحب سيولة|سحب السيولة|\$\$|stop[- ]?hunt)/i.test(
      haystack,
    );
  const requirePoi =
    /(\bpoi\b|point of interest|demand\/supply|supply\/demand|order block|fair value gap|\bfvg\b|\bob\b|مناطق الاهتمام|منطقة طلب|عرض\/طلب|أوردر بلوك|فجوة)/i.test(
      haystack,
    );
  const negatedKillzone = /(avoid|skip|outside|تجنب|خارج)\s+(?:the\s+)?(?:london|new york|ny|لندن|نيويورك)/i.test(
    haystack,
  );
  const requireKillzone =
    !negatedKillzone &&
    /(killzone|london|new york|ny open|لندن|نيويورك|ذروة السيولة)/i.test(
      haystack,
    );
  const requireRejectionOrMs =
    /(confirmation candle|rejection|market shift|\bms\b|choch|شمعة تأكيد|شمعة رفض|تغير سلوك)/i.test(
      haystack,
    );
  const requireDiscountPremium =
    /(discount|premium|خصم|علاوة|equilibrium)/i.test(haystack);
  const nakedChartHint =
    /(naked chart|zero indicator|no indicator|pure price action|شارت نظيف|بدون مؤشرات|صفر مؤشرات)/i.test(
      haystack,
    );
  const slRule: CompiledStrategyProfile['slRule'] =
    /(swept liquidity|sweep wick|swept|ذيل السحب|شمعة السحب|swept low|swept high)/i.test(
      haystack,
    )
      ? 'SWEEP_WICK'
      : 'STRUCTURE';

  const buyOnly = /(buy only|long only|شراء فقط)/i.test(haystack);
  const sellOnly = /(sell only|short only|بيع فقط)/i.test(haystack);
  const directionOnly: CompiledStrategyProfile['directionOnly'] =
    buyOnly && !sellOnly ? 'BUY_ONLY' : sellOnly && !buyOnly ? 'SELL_ONLY' : 'BOTH';

  const targetRr = extractTargetRr(haystack);

  const anyRule =
    requireHtfAlignment ||
    requireLiquiditySweep ||
    requirePoi ||
    requireKillzone ||
    requireRejectionOrMs ||
    requireDiscountPremium;

  return {
    requireHtfAlignment,
    requireLiquiditySweep,
    requirePoi: anyRule ? requirePoi : true,
    requireKillzone,
    requireRejectionOrMs: anyRule ? requireRejectionOrMs : true,
    requireDiscountPremium,
    nakedChartHint,
    slRule,
    targetRr,
    directionOnly,
  };
}

export function evaluateCustomStrategiesOnChart(params: {
  strategies: StrategyModule[];
  symbol: SymbolId;
  direction: 'BUY' | 'SELL';
  closedCandles: Candle[];
  lastPrice: number;
  atr: number;
  structure: SmcStructure;
  session: SessionSnapshot;
  htfBias: HtfBiasSnapshot | null;
  regime?: MarketRegime;
  macroIntel?: MacroIntelResponse | null;
  baseSetup: TradeSetup | null;
  fvgNearOrRetested: boolean;
  obIsNearby: boolean;
  opposingSweepTrap: boolean;
  extremePdTrap: boolean;
}): CustomStrategyEvaluation[] {
  const {
    strategies,
    symbol,
    direction,
    closedCandles,
    atr,
    structure,
    session,
    htfBias,
    regime,
    macroIntel,
    baseSetup,
    fvgNearOrRetested,
    obIsNearby,
    opposingSweepTrap,
    extremePdTrap,
  } = params;

  const activeUser = strategies.filter(
    (s) =>
      !s.builtin &&
      s.enabled &&
      (s.assetScope === 'ALL' || s.assetScope === symbol) &&
      matchesRegimeScope(s.regimeScope, regime),
  );

  if (activeUser.length === 0) return [];

  const isBuy = direction === 'BUY';
  const targetBias = isBuy ? 'BULLISH' : 'BEARISH';
  const safeAtr = Math.max(atr, 0.0001);
  const closedLen = closedCandles.length;
  const pdPct = structure.premiumDiscount?.pct ?? 50;

  const mtfAligned3Plus = Boolean(
    macroIntel?.mtfMatrix &&
      macroIntel.mtfMatrix.filter((m) => m.bias === targetBias).length >= 3,
  );
  const htfOk = Boolean(
    (htfBias && htfBias.bias === targetBias) || mtfAligned3Plus,
  );
  const poiOk = Boolean(fvgNearOrRetested || obIsNearby);
  const dirSweepMatch =
    structure.liquiditySweep &&
    ((isBuy && structure.liquiditySweep.type === 'BULLISH_SSL_SWEEP') ||
      (!isBuy && structure.liquiditySweep.type === 'BEARISH_BSL_SWEEP'));
  const liqSweepOk = Boolean(
    dirSweepMatch ||
      (isBuy && session.asianSweep === 'SWEPT_LOW_BULLISH') ||
      (!isBuy && session.asianSweep === 'SWEPT_HIGH_BEARISH'),
  );
  const killzoneOk = symbol === 'BTCUSDT' ? true : session.isKillzone;
  const freshStructureBreak = structure.breaks.some(
    (b) => b.direction === targetBias && closedLen - 1 - b.breakIndex <= 18,
  );
  const confirmOk = Boolean(
    structure.rejectionConfirmed || freshStructureBreak,
  );
  const pdOk = isBuy ? pdPct <= 50 : pdPct >= 50;

  const results: CustomStrategyEvaluation[] = activeUser.map((strat) => {
    const profile = compileUserStrategy(strat);
    const checks: CustomStrategyCheck[] = [];

    const dirMismatch =
      (profile.directionOnly === 'BUY_ONLY' && !isBuy) ||
      (profile.directionOnly === 'SELL_ONLY' && isBuy);

    if (profile.directionOnly !== 'BOTH') {
      checks.push({
        id: 'DIR_SCOPE',
        labelAr:
          profile.directionOnly === 'BUY_ONLY'
            ? 'اتجاه الاستراتيجية: شراء فقط'
            : 'اتجاه الاستراتيجية: بيع فقط',
        labelEn:
          profile.directionOnly === 'BUY_ONLY'
            ? 'Direction Scope: BUY only'
            : 'Direction Scope: SELL only',
        passed: !dirMismatch,
      });
    }

    if (profile.requireHtfAlignment) {
      checks.push({
        id: 'HTF_ALIGN',
        labelAr: 'توافق الفريمين (1H/15m)',
        labelEn: 'Dual-TF Alignment (HTF)',
        passed: htfOk,
      });
    }
    if (profile.requirePoi) {
      checks.push({
        id: 'POI_ZONE',
        labelAr: 'ملامسة منطقة اهتمام (POI)',
        labelEn: 'POI Zone (OB / FVG)',
        passed: poiOk,
      });
    }
    if (profile.requireLiquiditySweep) {
      checks.push({
        id: 'LIQ_SWEEP',
        labelAr: 'سحب سيولة (Liquidity Sweep)',
        labelEn: 'Liquidity Sweep ($$)',
        passed: liqSweepOk,
      });
    }
    if (profile.requireKillzone) {
      checks.push({
        id: 'KILLZONE',
        labelAr: symbol === 'BTCUSDT' ? 'سيولة 24/7' : 'جلسة سيولة (Killzone)',
        labelEn: symbol === 'BTCUSDT' ? '24/7 Liquidity' : 'London/NY Killzone',
        passed: killzoneOk,
      });
    }
    if (profile.requireRejectionOrMs) {
      checks.push({
        id: 'CONFIRM_TRIGGER',
        labelAr: 'شمعة تأكيد أو تحوّل MS',
        labelEn: 'Confirmation / MS',
        passed: confirmOk,
      });
    }
    if (profile.requireDiscountPremium) {
      checks.push({
        id: 'PD_ZONE',
        labelAr: isBuy ? 'منطقة خصم (Discount)' : 'منطقة علاوة (Premium)',
        labelEn: isBuy ? 'Discount Zone' : 'Premium Zone',
        passed: pdOk,
      });
    }

    const totalChecks = checks.length;
    const matchedCount = checks.filter((c) => c.passed).length;
    const pct = totalChecks > 0 ? Math.round((matchedCount / totalChecks) * 100) : 0;
    const triggered =
      totalChecks > 0 &&
      matchedCount === totalChecks &&
      !opposingSweepTrap &&
      !extremePdTrap;

    let customSetup: TradeSetup | null = null;
    if (baseSetup) {
      const entry = baseSetup.entry;
      let stopLoss = baseSetup.stopLoss;
      let usedSweepSl = false;

      if (profile.slRule === 'SWEEP_WICK' && dirSweepMatch && structure.liquiditySweep) {
        const sweepBar = closedCandles[structure.liquiditySweep.index];
        if (sweepBar) {
          const rawSl = isBuy
            ? sweepBar.low - safeAtr * 0.15
            : sweepBar.high + safeAtr * 0.15;
          const onProtectiveSide = isBuy ? rawSl < entry : rawSl > entry;
          if (onProtectiveSide) {
            const rawDist = Math.abs(entry - rawSl);
            const clampedRisk = Math.max(
              safeAtr * 1.0,
              Math.min(rawDist, safeAtr * 3.5),
            );
            stopLoss = roundPrice(isBuy ? entry - clampedRisk : entry + clampedRisk);
            usedSweepSl = true;
          }
        }
      }

      const risk = Math.max(Math.abs(entry - stopLoss), safeAtr * 0.8);
      const tp1 = roundPrice(isBuy ? entry + risk * 1.2 : entry - risk * 1.2);
      const clampedRr = Math.max(1.5, Math.min(4.0, profile.targetRr));
      const tp2 = roundPrice(
        isBuy ? entry + risk * clampedRr : entry - risk * clampedRr,
      );
      const riskReward = Number((Math.abs(tp2 - entry) / risk).toFixed(1));

      customSetup = {
        ...baseSetup,
        entry,
        stopLoss,
        tp1,
        tp2,
        riskReward,
        stopRationaleAr: usedSweepSl
          ? 'خلف ذيل سحب السيولة'
          : baseSetup.stopRationaleAr,
        stopRationaleEn: usedSweepSl
          ? 'BEYOND SWEEP WICK'
          : baseSetup.stopRationaleEn,
        tp2RationaleAr: `هدف الاستراتيجية 1:${riskReward}`,
        tp2RationaleEn: `STRATEGY TARGET 1:${riskReward}`,
      };
    }

    return {
      strategyId: strat.id,
      title: strat.title,
      titleAr: strat.titleAr || strat.title,
      priority: strat.priority,
      side: direction,
      matchedCount,
      totalChecks,
      pct,
      triggered,
      nakedChartHint: profile.nakedChartHint,
      targetRr: profile.targetRr,
      slRule: profile.slRule,
      checks,
      customSetup,
    };
  });

  // Sort ALL evaluated strategies first, then slice top 4
  return results
    .sort((a, b) => {
      if (a.triggered !== b.triggered) return a.triggered ? -1 : 1;
      if (b.pct !== a.pct) return b.pct - a.pct;
      return b.priority - a.priority;
    })
    .slice(0, 4);
}
