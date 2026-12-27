import type { SymbolId } from '@/lib/market/types';
import type { TradeSetup } from '@/lib/smc/types';
import type {
  DisciplineGateResult,
  GateCheck,
  HtfBiasSnapshot,
  RegimeSnapshot,
  SessionSnapshot,
} from './types';

/**
 * Ported from tradermonty/claude-trading-skills: `pre-trade-discipline-gate`
 * Blocks reckless, shock-period, low-R:R, or unconfirmed entries before execution.
 */
export function evaluateDisciplineGate(params: {
  symbol: SymbolId;
  setup: TradeSetup | null;
  regime: RegimeSnapshot;
  session: SessionSnapshot;
  htfBias: HtfBiasSnapshot | null;
  confluence: number;
  hasDoublePattern: boolean;
  newsBlackout?: { active: boolean; title?: string; minutesUntil?: number } | null;
  dailyLossLocked?: boolean;
  macroAlignment?: {
    scoreDelta: number;
    aligned: boolean;
    noteAr: string;
    noteEn: string;
  } | null;
}): DisciplineGateResult {
  const {
    symbol,
    setup,
    regime,
    session,
    htfBias,
    confluence,
    hasDoublePattern,
    newsBlackout,
    dailyLossLocked,
    macroAlignment,
  } = params;

  const volSafe = regime.volatilityState !== 'CRITICAL_SHOCK';
  const smcStrong =
    confluence >= 75 ||
    (symbol === 'XAUUSD' && session.asianSweep !== 'NONE' && confluence >= 50);
  const rrValid = Boolean(setup && setup.riskReward >= 1.5);

  const regimeFit =
    !setup ||
    regime.regime === 'RANGING' && (hasDoublePattern || session.asianSweep !== 'NONE') ||
    (regime.regime === 'TRENDING_BULL' && setup.side === 'BUY') ||
    (regime.regime === 'TRENDING_BEAR' && setup.side === 'SELL') ||
    (hasDoublePattern && confluence >= 75);

  const sessionOk =
    symbol === 'BTCUSDT'
      ? true
      : session.isKillzone || session.asianSweep !== 'NONE';

  const htfAligned =
    !htfBias ||
    !setup ||
    htfBias.bias === 'RANGING' ||
    (htfBias.bias === 'BULLISH' && setup.side === 'BUY') ||
    (htfBias.bias === 'BEARISH' && setup.side === 'SELL');

  const checks: GateCheck[] = [
    {
      id: 'VOLATILITY_SAFE',
      labelAr: 'أمان التقلبات (Volatility)',
      labelEn: 'Volatility Safe',
      passed: volSafe,
      critical: true,
      detailAr: volSafe
        ? `مؤشر Z-Score مستقر (${regime.atrZScore})`
        : `صدمة تقلب حرجة (${regime.atrZScore}) — ممنوع الدخول`,
      detailEn: volSafe
        ? `ATR Z-Score normal (${regime.atrZScore})`
        : `Critical shock (Z=${regime.atrZScore}) — entry blocked`,
    },
    {
      id: 'SMC_CONFLUENCE',
      labelAr: 'تأكيد هيكل SMC',
      labelEn: 'SMC Confluence',
      passed: smcStrong,
      critical: true,
      detailAr: smcStrong
        ? `قوة التأكيد ${confluence}%`
        : `نحتاج 75% على الأقل (الحالي ${confluence}%)`,
      detailEn: smcStrong
        ? `Confluence strong (${confluence}%)`
        : `Need >= 75% confluence (current ${confluence}%)`,
    },
    {
      id: 'MIN_RR',
      labelAr: 'العائد للمخاطرة (R:R ≥ 1.5)',
      labelEn: 'Min Risk/Reward (≥ 1.5)',
      passed: rrValid,
      critical: true,
      detailAr: setup
        ? `العائد الحالي 1 : ${setup.riskReward}`
        : 'لا يوجد هدف/ستوب محدد بعد',
      detailEn: setup
        ? `Current R:R 1 : ${setup.riskReward}`
        : 'No setup levels calculated yet',
    },
    {
      id: 'REGIME_FIT',
      labelAr: 'توافق نظام السوق (ADX)',
      labelEn: 'Regime Alignment (ADX)',
      passed: Boolean(regimeFit),
      detailAr: regimeFit
        ? `الاستراتيجية متوافقة مع ${regime.adx} ADX`
        : `الصفقة تعاكس زخم الاتجاه (ADX ${regime.adx})`,
      detailEn: regimeFit
        ? `Strategy fits current regime (ADX ${regime.adx})`
        : `Setup fights active ADX trend (${regime.adx})`,
    },
    {
      id: 'SESSION_LIQUIDITY',
      labelAr: symbol === 'XAUUSD' ? 'جلسة سيولة الذهب (Killzone)' : 'سيولة السوق (24/7)',
      labelEn: symbol === 'XAUUSD' ? 'Gold Session Killzone' : '24/7 Crypto Liquidity',
      passed: sessionOk,
      detailAr: sessionOk
        ? session.labelAr
        : `خارج أوقات ذروة الذهب (${session.labelAr})`,
      detailEn: sessionOk
        ? session.labelEn
        : `Outside primary Gold killzone (${session.labelEn})`,
    },
    {
      id: 'HTF_ALIGNMENT',
      labelAr: 'توافق الفريم الأكبر (H1)',
      labelEn: 'HTF Bias Alignment',
      passed: htfAligned,
      detailAr: !htfBias
        ? 'تم التحقق على الفريم الحالي'
        : htfAligned
          ? `متوافق مع اتجاه ${htfBias.timeframe.toUpperCase()} (${htfBias.bias})`
          : `يعاكس اتجاه ${htfBias.timeframe.toUpperCase()} (${htfBias.bias})`,
      detailEn: !htfBias
        ? 'Using active timeframe context'
        : htfAligned
          ? `Aligned with ${htfBias.timeframe.toUpperCase()} (${htfBias.bias})`
          : `Counter to ${htfBias.timeframe.toUpperCase()} (${htfBias.bias})`,
    },
  ];

  if (dailyLossLocked) {
    checks.unshift({
      id: 'DAILY_LOSS_LIMIT',
      labelAr: 'حد الخسارة اليومية (-2R)',
      labelEn: 'Daily Loss Kill-Switch (-2R)',
      passed: false,
      critical: true,
      detailAr: 'تم الوصول للحد اليومي (-2R) — توقف لحماية رأس المال',
      detailEn: 'Daily loss limit reached (-2R) — trading locked today',
    });
  }

  if (symbol === 'XAUUSD' && newsBlackout?.active) {
    checks.unshift({
      id: 'NEWS_SAFE',
      labelAr: 'فلتر أخبار USD الحرجة',
      labelEn: 'USD News Blackout Filter',
      passed: false,
      critical: true,
      detailAr: `حظر دخول وقت خبر: ${newsBlackout.title ?? 'USD High Impact'}`,
      detailEn: `Entry blocked near news: ${newsBlackout.title ?? 'USD High Impact'}`,
    });
  }

  if (macroAlignment) {
    const macroOk = macroAlignment.scoreDelta > -15;
    checks.push({
      id: 'MACRO_FLOW',
      labelAr: symbol === 'XAUUSD' ? 'توافق الماكرو والدولار (DXY)' : 'تدفق العقود والماكرو (BTC Flow)',
      labelEn: symbol === 'XAUUSD' ? 'Macro & DXY Alignment' : 'Derivatives & Macro Flow',
      passed: macroOk,
      detailAr: macroAlignment.noteAr,
      detailEn: macroAlignment.noteEn,
    });
  }

  const score = checks.filter((c) => c.passed).length;
  const criticalFail = checks.find((c) => c.critical && !c.passed);
  const approved = !criticalFail && score >= Math.min(4, checks.length);

  return {
    approved,
    score,
    maxScore: checks.length,
    checks,
    blockedReasonAr: approved
      ? null
      : criticalFail?.detailAr ?? `عدد الشروط المكتملة ${score}/6 (يلزم 4+)`,
    blockedReasonEn: approved
      ? null
      : criticalFail?.detailEn ?? `Passed ${score}/6 checks (need 4+)`,
  };
}
