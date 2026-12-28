import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { BUILTIN_STRATEGIES } from '@/lib/knowledge/builtinStrategies';
import {
  formatStrategiesForPrompt,
  selectActiveStrategies,
} from '@/lib/knowledge/retriever';
import type { StrategyModule } from '@/lib/knowledge/types';
import type { Candle, SymbolId, Timeframe } from '@/lib/market/types';
import type { MacroIntelResponse } from '@/lib/market/macroIntel';
import type { ActivePosition, SmcAnalysisResult } from '@/lib/smc/types';
import {
  AI_MODEL_CATALOG,
  callOpenAiCompatibleChat,
  extractJsonObject,
  getDefaultSelection,
  shouldDisableNvidiaThinking,
  type AiProviderId,
} from './providers';

export interface AiAnalysisResponse {
  source: string;
  provider: AiProviderId;
  model: string;
  latencyMs: number;
  cached: boolean;
  generatedAt: number;
  analysis: SmcAnalysisResult;
  modelNote?: string;
}

const aiStepSchema = z.object({
  stepNumber: z.number().int().min(1).max(6),
  titleAr: z.string(),
  titleEn: z.string(),
  bulletsAr: z.array(z.string()).min(1).max(6),
  bulletsEn: z.array(z.string()).min(1).max(6),
});

const aiRecapSchema = z.object({
  code: z.string(),
  labelAr: z.string(),
  labelEn: z.string(),
});

const aiPayloadSchema = z.object({
  verdict: z.enum([
    'ENTER_BUY',
    'ENTER_SELL',
    'WAIT',
    'HOLD_POSITION',
    'EXIT_PROFIT',
    'EXIT_INVALIDATED',
  ]),
  confidence: z.number().transform((n) => Math.max(0, Math.min(100, n))),
  headlineAr: z.string(),
  headlineHighlightAr: z.string(),
  headlineEn: z.string(),
  headlineHighlightEn: z.string(),
  actionTitleAr: z.string(),
  actionTitleEn: z.string(),
  instructionAr: z.string(),
  instructionEn: z.string(),
  invalidationAr: z.string(),
  invalidationEn: z.string(),
  citedStrategies: z.array(z.string()).optional(),
  bullCaseAr: z.string().optional(),
  bullCaseEn: z.string().optional(),
  bearCaseAr: z.string().optional(),
  bearCaseEn: z.string().optional(),
  keyRiskAr: z.string().optional(),
  keyRiskEn: z.string().optional(),
  steps: z.array(aiStepSchema).optional(),
  recap: z.array(aiRecapSchema).optional(),
});

export type ParsedAiPayload = z.infer<typeof aiPayloadSchema>;

const AI_JSON_SCHEMA = {
  type: 'object',
  properties: {
    verdict: {
      type: 'string',
      enum: [
        'ENTER_BUY',
        'ENTER_SELL',
        'WAIT',
        'HOLD_POSITION',
        'EXIT_PROFIT',
        'EXIT_INVALIDATED',
      ],
    },
    confidence: { type: 'number', minimum: 0, maximum: 100 },
    headlineAr: { type: 'string' },
    headlineHighlightAr: { type: 'string' },
    headlineEn: { type: 'string' },
    headlineHighlightEn: { type: 'string' },
    actionTitleAr: { type: 'string' },
    actionTitleEn: { type: 'string' },
    instructionAr: { type: 'string' },
    instructionEn: { type: 'string' },
    invalidationAr: { type: 'string' },
    invalidationEn: { type: 'string' },
    citedStrategies: { type: 'array', items: { type: 'string' }, maxItems: 8 },
    bullCaseAr: { type: 'string' },
    bullCaseEn: { type: 'string' },
    bearCaseAr: { type: 'string' },
    bearCaseEn: { type: 'string' },
    keyRiskAr: { type: 'string' },
    keyRiskEn: { type: 'string' },
    steps: {
      type: 'array',
      minItems: 6,
      maxItems: 6,
      items: {
        type: 'object',
        properties: {
          stepNumber: { type: 'number', minimum: 1, maximum: 6 },
          titleAr: { type: 'string' },
          titleEn: { type: 'string' },
          bulletsAr: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 3 },
          bulletsEn: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 3 },
        },
        required: ['stepNumber', 'titleAr', 'titleEn', 'bulletsAr', 'bulletsEn'],
      },
    },
    recap: {
      type: 'array',
      minItems: 4,
      maxItems: 4,
      items: {
        type: 'object',
        properties: {
          code: { type: 'string' },
          labelAr: { type: 'string' },
          labelEn: { type: 'string' },
        },
        required: ['code', 'labelAr', 'labelEn'],
      },
    },
  },
  required: [
    'verdict',
    'confidence',
    'headlineAr',
    'headlineHighlightAr',
    'headlineEn',
    'headlineHighlightEn',
    'actionTitleAr',
    'actionTitleEn',
    'instructionAr',
    'instructionEn',
    'invalidationAr',
    'invalidationEn',
  ],
};

const OPENAI_SYSTEM_PROMPT = [
  'You are an institutional Gold (XAUUSD) & Bitcoin (BTCUSDT) Smart Money Concepts (SMC) analyst.',
  'Reply with ONLY a single valid JSON object (no markdown fences, no commentary).',
  'Exact required JSON keys:',
  '{',
  '  "verdict": "ENTER_BUY" | "ENTER_SELL" | "WAIT" | "HOLD_POSITION" | "EXIT_PROFIT" | "EXIT_INVALIDATED",',
  '  "confidence": number (0-100),',
  '  "headlineAr": string (crisp Egyptian/neutral trading Arabic),',
  '  "headlineHighlightAr": string (exact substring of headlineAr),',
  '  "headlineEn": string,',
  '  "headlineHighlightEn": string (exact substring of headlineEn),',
  '  "actionTitleAr": string,',
  '  "actionTitleEn": string,',
  '  "instructionAr": string (specific action using ONLY verified provided prices),',
  '  "instructionEn": string,',
  '  "invalidationAr": string,',
  '  "invalidationEn": string,',
  '  "bullCaseAr": string (1 crisp sentence bull thesis),',
  '  "bullCaseEn": string,',
  '  "bearCaseAr": string (1 crisp sentence bear thesis),',
  '  "bearCaseEn": string,',
  '  "keyRiskAr": string (1 crisp sentence main trap/risk),',
  '  "keyRiskEn": string,',
  '  "citedStrategies": string[] (strategy IDs applied)',
  '}',
  'Optionally include "steps" (exact length 6: stepNumber 1..6 with titleAr, titleEn, bulletsAr[1..2], bulletsEn[1..2]) and "recap" (length 4: code "01".."04", labelAr, labelEn).',
  'Honor all [USER LEARNED STRATEGY] modules in ACTIVE_STRATEGY_PLAYBOOK with top priority and cite their IDs in citedStrategies whenever relevant.',
  'Ground every claim in MARKET_DATA (signalQuality, liquiditySweep, rejectionConfirmed, vwap, rvol, playbookMode, macroAlignment).',
  'NEVER invent prices outside MARKET_DATA. If volatility is CRITICAL_SHOCK and activePosition is null, verdict MUST be WAIT.',
].join('\n');

interface CachedAi {
  response: AiAnalysisResponse;
  expiresAt: number;
}

const MAX_AI_CACHE_SIZE = 100;
const aiCache = new Map<string, CachedAi>();

function setAiCacheEntry(key: string, response: AiAnalysisResponse): void {
  const now = Date.now();
  for (const [k, v] of aiCache.entries()) {
    if (now >= v.expiresAt) aiCache.delete(k);
  }
  while (aiCache.size >= MAX_AI_CACHE_SIZE) {
    const oldestKey = aiCache.keys().next().value;
    if (oldestKey === undefined) break;
    aiCache.delete(oldestKey);
  }
  aiCache.set(key, { response, expiresAt: now + 30_000 });
}

function normalizeArabicDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٬/g, ',')
    .replace(/٫/g, '.');
}

function quickHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function buildUserPrompt(params: {
  symbol: SymbolId;
  timeframe: Timeframe;
  candles: Candle[];
  smc: SmcAnalysisResult;
  activePosition?: ActivePosition | null;
  macroIntel?: MacroIntelResponse | null;
  activeStrategies: StrategyModule[];
}): string {
  const recent = params.candles.slice(-16).map((c) => ({
    t: c.time,
    o: c.open,
    h: c.high,
    l: c.low,
    c: c.close,
  }));

  const context = {
    symbol: params.symbol,
    timeframe: params.timeframe,
    lastPrice: params.smc.lastPrice,
    deterministicVerdict: params.smc.verdict,
    confidence: params.smc.confidence,
    activeStrategy: params.smc.activeStrategyEn,
    playbookMode: params.smc.playbookMode ?? 'REVERSAL',
    signalQuality: params.smc.signalQuality ?? null,
    macroAlignment: params.smc.macroAlignment ?? null,
    liquiditySweep: params.smc.structure.liquiditySweep ?? null,
    rejectionConfirmed: Boolean(params.smc.structure.rejectionConfirmed),
    rvol: params.smc.structure.rvol ?? null,
    vwap: params.smc.structure.vwap ?? null,
    regime: params.smc.regime,
    session: params.smc.session,
    htfBias: params.smc.htfBias,
    disciplineGate: params.smc.disciplineGate,
    bias: params.smc.structure.bias,
    premiumDiscount: params.smc.structure.premiumDiscount,
    orderBlock: params.smc.structure.orderBlock,
    pdh: params.smc.structure.pdh,
    pdl: params.smc.structure.pdl,
    macroIntel: params.macroIntel
      ? {
          news: params.macroIntel.news,
          goldMacro: params.macroIntel.goldMacro,
          btcDerivatives: params.macroIntel.btcDerivatives,
          mtfMatrix: params.macroIntel.mtfMatrix,
        }
      : null,
    doublePattern: params.smc.structure.doublePattern,
    trendlineBroken: Boolean(
      params.smc.structure.trendline &&
        params.smc.structure.trendline.breakIndex !== null,
    ),
    recentBreaks: params.smc.structure.breaks.slice(-4),
    activeFvg: params.smc.structure.activeFvg,
    completedChecks: params.smc.completedChecks,
    missingChecks: params.smc.missingChecks,
    tradeSetup: params.smc.setup,
    formattedSetup: params.smc.setup
      ? {
          side: params.smc.setup.side,
          entry: params.smc.setup.entry.toFixed(2),
          stopLoss: params.smc.setup.stopLoss.toFixed(2),
          tp1: params.smc.setup.tp1.toFixed(2),
          tp2: params.smc.setup.tp2.toFixed(2),
          riskReward: `1:${params.smc.setup.riskReward}`,
        }
      : null,
    activePosition: params.activePosition ?? null,
    positionMetrics: params.smc.positionMetrics,
    exitGuidance: params.smc.exitGuidance,
    recentCandles: recent,
  };

  return [
    `ACTIVE_STRATEGY_PLAYBOOK:\n${formatStrategiesForPrompt(params.activeStrategies)}`,
    `MARKET_DATA:\n${JSON.stringify(context)}`,
  ].join('\n\n');
}

function containsHallucinatedPrice(
  text: string,
  base: SmcAnalysisResult,
): boolean {
  if (!text || !Number.isFinite(base.lastPrice) || base.lastPrice <= 0) return false;
  const normalized = normalizeArabicDigits(text);

  const refs = [
    base.lastPrice,
    base.setup?.entry,
    base.setup?.stopLoss,
    base.setup?.tp1,
    base.setup?.tp2,
    base.structure.pdh,
    base.structure.pdl,
    base.structure.vwap,
    base.structure.liquiditySweep?.sweptLevel,
    base.structure.activeFvg?.top,
    base.structure.activeFvg?.bottom,
    base.structure.orderBlock?.top,
    base.structure.orderBlock?.bottom,
    base.structure.doublePattern?.level,
    base.session.asianHigh,
    base.session.asianLow,
    base.htfBias?.ema20,
    base.htfBias?.ema50,
    base.htfBias?.lastClose,
  ].filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (refs.length === 0) return false;

  const atrBuffer = Math.max((base.regime.atr || 0) * 6, 0);
  const minRef = Math.min(...refs) * 0.94 - atrBuffer;
  const maxRef = Math.max(...refs) * 1.06 + atrBuffer;
  const minCandidate = base.lastPrice * 0.25;

  const priceRe =
    /(?:(?:\$|@|entry|sl|tp\d?|وقف|دخول|هدف)\s*[:=]?\s*)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{3,6}(?:\.\d+)?)/gi;
  let match: RegExpExecArray | null;
  while ((match = priceRe.exec(normalized)) !== null) {
    const rawNum = match[1];
    const val = Number(rawNum.replace(/,/g, ''));
    if (!Number.isFinite(val)) continue;

    const fullPrefix = match[0].slice(0, match[0].length - rawNum.length);
    const hasPriceLabel = /\$|@|entry|sl|tp\d?|وقف|دخول|هدف/i.test(fullPrefix);
    const startIdx = match.index + fullPrefix.length;
    const before = normalized.slice(Math.max(0, startIdx - 12), startIdx);
    const after = normalized.slice(startIdx + rawNum.length, startIdx + rawNum.length + 10);

    // Exempt calendar years & UTC/CAIRO clock times when NOT explicitly labeled as a price
    if (!hasPriceLabel) {
      if (val >= 2020 && val <= 2035 && !rawNum.includes('.') && !rawNum.includes(',')) {
        continue;
      }
      if (/^\s*(?:utc|gmt|est|edt|cairo|القاهرة|am|pm)\b/i.test(after)) {
        continue;
      }
      // Exempt plain account equity/dollar risk mentions like "$1,000 account" or "1000 دولار"
      if (/(?:account|equity|balance|رأس\s*المال|حساب)/i.test(`${before} ${after}`)) {
        continue;
      }
      if (val < minCandidate) continue;
    } else if (val < base.lastPrice * 0.05) {
      // Tiny labeled numbers (e.g. "$10 risk", "$50 profit") are not price levels
      continue;
    }

    if (val < minRef || val > maxRef) {
      return true;
    }
  }
  return false;
}

export function validateAndClampAiOutput(
  base: SmcAnalysisResult,
  aiData: ParsedAiPayload,
): {
  safeVerdict: SmcAnalysisResult['verdict'];
  verdictClamped: boolean;
  safeConfidence: number;
  headlineAr: string;
  headlineEn: string;
  actionTitleAr: string;
  actionTitleEn: string;
  instructionAr: string;
  instructionEn: string;
  invalidationAr: string;
  invalidationEn: string;
  bullCaseAr: string;
  bullCaseEn: string;
  bearCaseAr: string;
  bearCaseEn: string;
  keyRiskAr: string;
  keyRiskEn: string;
  hallucinationGuarded: boolean;
} {
  // Risk-first guardrail:
  // - When managing an open position, only position-management verdicts are permitted.
  // - When flat, position-only verdicts are rejected, and ENTER_BUY/ENTER_SELL are allowed
  //   ONLY when they match the engine's exact direction (AI can downgrade ENTER -> WAIT, never flip!).
  let safeVerdict = aiData.verdict;
  if (base.positionMetrics !== null) {
    if (
      safeVerdict !== 'HOLD_POSITION' &&
      safeVerdict !== 'EXIT_PROFIT' &&
      safeVerdict !== 'EXIT_INVALIDATED'
    ) {
      safeVerdict = base.verdict;
    }
  } else {
    if (
      safeVerdict === 'HOLD_POSITION' ||
      safeVerdict === 'EXIT_PROFIT' ||
      safeVerdict === 'EXIT_INVALIDATED'
    ) {
      safeVerdict = base.verdict;
    } else if (
      (safeVerdict === 'ENTER_BUY' || safeVerdict === 'ENTER_SELL') &&
      (!base.disciplineGate.approved ||
        base.regime.volatilityState === 'CRITICAL_SHOCK' ||
        safeVerdict !== base.verdict)
    ) {
      safeVerdict = 'WAIT';
    }
  }

  const verdictClamped = safeVerdict !== aiData.verdict;

  // Clamp AI confidence within ±12 of quantitative quality score, and <= 65% on WAIT
  const refScore = base.signalQuality?.score ?? base.confidence;
  const lo = Math.max(15, refScore - 12);
  const hi = Math.min(95, refScore + 12);
  let safeConfidence = Math.round(Math.max(lo, Math.min(hi, aiData.confidence)));
  if (safeVerdict === 'WAIT' && base.positionMetrics === null) {
    safeConfidence = Math.min(safeConfidence, 65);
  }

  let hallucinationGuarded = false;
  const guardField = (value: string, fallback: string): string => {
    if (!value) return fallback;
    if (containsHallucinatedPrice(value, base)) {
      hallucinationGuarded = true;
      return fallback;
    }
    return value;
  };

  // Whenever verdict was clamped/flipped, revert headline/action/instruction/invalidation to base
  // so a WAIT badge NEVER displays "ENTER BUY NOW" prose!
  const headlineAr = verdictClamped
    ? base.headlineAr
    : guardField(aiData.headlineAr, base.headlineAr);
  const headlineEn = verdictClamped
    ? base.headlineEn
    : guardField(aiData.headlineEn, base.headlineEn);
  const actionTitleAr = verdictClamped
    ? base.actionTitleAr
    : guardField(aiData.actionTitleAr, base.actionTitleAr);
  const actionTitleEn = verdictClamped
    ? base.actionTitleEn
    : guardField(aiData.actionTitleEn, base.actionTitleEn);
  const instructionAr = verdictClamped
    ? base.instructionAr
    : guardField(aiData.instructionAr, base.instructionAr);
  const instructionEn = verdictClamped
    ? base.instructionEn
    : guardField(aiData.instructionEn, base.instructionEn);
  const invalidationAr = verdictClamped
    ? base.invalidationAr
    : guardField(aiData.invalidationAr, base.invalidationAr);
  const invalidationEn = verdictClamped
    ? base.invalidationEn
    : guardField(aiData.invalidationEn, base.invalidationEn);

  const bullCaseAr = guardField(aiData.bullCaseAr ?? '', '');
  const bullCaseEn = guardField(aiData.bullCaseEn ?? '', '');
  const bearCaseAr = guardField(aiData.bearCaseAr ?? '', '');
  const bearCaseEn = guardField(aiData.bearCaseEn ?? '', '');
  const keyRiskAr = guardField(aiData.keyRiskAr ?? '', '');
  const keyRiskEn = guardField(aiData.keyRiskEn ?? '', '');

  return {
    safeVerdict,
    verdictClamped,
    safeConfidence,
    headlineAr,
    headlineEn,
    actionTitleAr,
    actionTitleEn,
    instructionAr,
    instructionEn,
    invalidationAr,
    invalidationEn,
    bullCaseAr,
    bullCaseEn,
    bearCaseAr,
    bearCaseEn,
    keyRiskAr,
    keyRiskEn,
    hallucinationGuarded,
  };
}

function mergeAiOutput(
  base: SmcAnalysisResult,
  rawText: string,
  activeStrategies: StrategyModule[],
  failoverUsed?: string | null,
): SmcAnalysisResult {
  const cleaned = extractJsonObject(rawText);
  const parsed = aiPayloadSchema.safeParse(JSON.parse(cleaned));
  if (!parsed.success) {
    throw new Error('AI JSON failed schema validation');
  }

  const aiData = parsed.data;
  const guarded = validateAndClampAiOutput(base, aiData);

  const safeHighlightAr = guarded.verdictClamped
    ? base.headlineHighlightAr
    : guarded.headlineAr.includes(aiData.headlineHighlightAr)
      ? aiData.headlineHighlightAr
      : '';
  const safeHighlightEn = guarded.verdictClamped
    ? base.headlineHighlightEn
    : guarded.headlineEn.includes(aiData.headlineHighlightEn)
      ? aiData.headlineHighlightEn
      : '';

  const mergedSteps =
    aiData.steps && aiData.steps.length === 6
      ? base.steps.map((s) => {
          const override = aiData.steps?.find((o) => o.stepNumber === s.stepNumber);
          if (!override) return s;
          return {
            ...s,
            titleAr: override.titleAr,
            titleEn: override.titleEn,
            bulletsAr: override.bulletsAr.slice(0, 3),
            bulletsEn: override.bulletsEn.slice(0, 3),
          };
        })
      : base.steps;

  const hasThesis = Boolean(
    guarded.bullCaseAr ||
      guarded.bullCaseEn ||
      guarded.bearCaseAr ||
      guarded.bearCaseEn ||
      guarded.keyRiskAr ||
      guarded.keyRiskEn ||
      guarded.hallucinationGuarded ||
      failoverUsed,
  );

  return {
    ...base,
    verdict: guarded.safeVerdict,
    confidence: guarded.safeConfidence,
    headlineAr: guarded.headlineAr,
    headlineHighlightAr: safeHighlightAr,
    headlineEn: guarded.headlineEn,
    headlineHighlightEn: safeHighlightEn,
    actionTitleAr: guarded.actionTitleAr,
    actionTitleEn: guarded.actionTitleEn,
    instructionAr: guarded.instructionAr,
    instructionEn: guarded.instructionEn,
    invalidationAr: guarded.invalidationAr,
    invalidationEn: guarded.invalidationEn,
    citedStrategies:
      aiData.citedStrategies && aiData.citedStrategies.length > 0
        ? aiData.citedStrategies.slice(0, 8)
        : activeStrategies.map((s) => s.id),
    steps: mergedSteps,
    recap:
      aiData.recap && aiData.recap.length === 4 ? aiData.recap : base.recap,
    aiThesis: hasThesis
      ? {
          bullCaseAr: guarded.bullCaseAr,
          bullCaseEn: guarded.bullCaseEn,
          bearCaseAr: guarded.bearCaseAr,
          bearCaseEn: guarded.bearCaseEn,
          keyRiskAr: guarded.keyRiskAr,
          keyRiskEn: guarded.keyRiskEn,
          hallucinationGuarded: guarded.hallucinationGuarded,
          failoverUsed: failoverUsed ?? null,
        }
      : null,
  };
}

export async function runGeminiAnalyst(params: {
  symbol: SymbolId;
  timeframe: Timeframe;
  candles: Candle[];
  smc: SmcAnalysisResult;
  activePosition?: ActivePosition | null;
  macroIntel?: MacroIntelResponse | null;
  customStrategies?: StrategyModule[];
  disabledBuiltinIds?: string[];
  provider?: AiProviderId;
  model?: string;
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<AiAnalysisResponse> {
  const disabledSet = new Set(params.disabledBuiltinIds ?? []);
  const allModules = [
    ...BUILTIN_STRATEGIES.filter((s) => !disabledSet.has(s.id)),
    ...(params.customStrategies ?? []),
  ];
  const activeStrategies = selectActiveStrategies(allModules, {
    symbol: params.symbol,
    regime: params.smc.regime.regime,
    maxCount: 10,
  });

  const def = getDefaultSelection();
  const provider: AiProviderId = params.provider ?? def.provider;
  const providerDefaultModel =
    AI_MODEL_CATALOG.find((m) => m.provider === provider)?.model ??
    (provider === 'custom' ? process.env.AI_CUSTOM_MODEL || 'custom-model' : def.model);
  const model = params.model ?? providerDefaultModel;

  const deterministicFallback = (note?: string): AiAnalysisResponse => ({
    source: 'deterministic-smc',
    provider: 'deterministic',
    model: 'smc-v2',
    latencyMs: 0,
    cached: false,
    generatedAt: Date.now(),
    analysis: {
      ...params.smc,
      citedStrategies: activeStrategies.map((s) => s.id),
    },
    modelNote: note,
  });

  if (provider === 'deterministic') {
    return deterministicFallback();
  }

  const posSig = params.activePosition
    ? `${params.activePosition.side}:${params.activePosition.entryPrice}:${params.activePosition.stopLoss}`
    : 'none';
  const stratSig = quickHash(
    activeStrategies.map((s) => `${s.id}:${s.priority}:${s.rules}`).join('|'),
  );
  const macroSig = params.macroIntel
    ? `${params.macroIntel.news.blackoutActive ? 1 : 0}:${params.macroIntel.goldMacro?.dxyChangePercent ?? ''}:${params.macroIntel.btcDerivatives?.flowSignal ?? ''}`
    : 'none';
  const cacheKey = `${provider}:${model}:${params.symbol}:${params.timeframe}:${params.smc.lastCandleTime}:${params.smc.verdict}:${posSig}:${stratSig}:${macroSig}`;

  if (!params.forceRefresh) {
    const hit = aiCache.get(cacheKey);
    if (hit && Date.now() < hit.expiresAt) {
      return { ...hit.response, cached: true };
    }
  }

  const userPrompt = buildUserPrompt({ ...params, activeStrategies });

  // Ordered failover queue: requested provider/model -> Groq 120B -> NVIDIA 120B -> Groq Qwen 27B
  const attempts: Array<{ provider: AiProviderId; model: string }> = [];
  const pushAttempt = (p: AiProviderId, m: string) => {
    if (attempts.some((a) => a.provider === p && a.model === m)) return;
    if (p === 'groq' && !process.env.GROQ_API_KEY) return;
    if (p === 'nvidia' && !process.env.NVIDIA_API_KEY) return;
    if (p === 'opencode' && !process.env.OPENCODE_API_KEY) return;
    if (p === 'gemini' && !process.env.GEMINI_API_KEY) return;
    if (p === 'custom' && (!process.env.AI_CUSTOM_BASE_URL || !process.env.AI_CUSTOM_API_KEY)) return;
    attempts.push({ provider: p, model: m });
  };
  pushAttempt(provider, model);
  pushAttempt('groq', 'openai/gpt-oss-120b');
  pushAttempt('nvidia', 'nvidia/nemotron-3.5-super-vl-120b-a12b');
  pushAttempt('groq', 'qwen/qwen3.8-27b');

  if (attempts.length === 0) {
    return deterministicFallback('No configured AI provider keys available');
  }

  const overallDeadline = Date.now() + 32_000;
  let lastErr = '';

  for (let idx = 0; idx < attempts.length; idx++) {
    if (params.signal?.aborted) {
      return deterministicFallback('Request aborted');
    }
    const remainingMs = overallDeadline - Date.now();
    if (remainingMs <= 1500) {
      lastErr = lastErr || 'AI failover budget exhausted';
      break;
    }

    const attempt = attempts[idx];
    const perAttemptTimeout = Math.min(remainingMs, attempt.provider === 'nvidia' ? 22_000 : 18_000);
    const isFailover = idx > 0;
    const failoverLabel = isFailover
      ? `${provider}/${model} -> ${attempt.provider}/${attempt.model}`
      : null;

    try {
      let rawText: string | null = null;
      let latencyMs = 0;

      if (attempt.provider === 'groq') {
        const res = await callOpenAiCompatibleChat({
          baseUrl: 'https://api.groq.com/openai/v1',
          apiKey: process.env.GROQ_API_KEY!,
          model: attempt.model,
          systemPrompt: OPENAI_SYSTEM_PROMPT,
          userPrompt,
          maxCompletionTokens: 2400,
          expectJson: attempt.model !== 'allam-2-7b',
          useMaxCompletionTokensField: true,
          timeoutMs: perAttemptTimeout,
          signal: params.signal,
        });
        latencyMs = res.latencyMs;
        if (!res.ok || !res.text) {
          lastErr = `Groq (${attempt.model}): ${res.errorMessage}`;
          continue;
        }
        rawText = res.text;
      } else if (attempt.provider === 'nvidia') {
        const res = await callOpenAiCompatibleChat({
          baseUrl: 'https://integrate.api.nvidia.com/v1',
          apiKey: process.env.NVIDIA_API_KEY!,
          model: attempt.model,
          systemPrompt: OPENAI_SYSTEM_PROMPT,
          userPrompt,
          maxCompletionTokens: 2400,
          expectJson: false,
          useMaxCompletionTokensField: false,
          extraBody: shouldDisableNvidiaThinking(attempt.model)
            ? { chat_template_kwargs: { enable_thinking: false } }
            : undefined,
          timeoutMs: perAttemptTimeout,
          signal: params.signal,
        });
        latencyMs = res.latencyMs;
        if (!res.ok || !res.text) {
          lastErr = `NVIDIA (${attempt.model}): ${res.errorMessage}`;
          continue;
        }
        rawText = res.text;
      } else if (attempt.provider === 'opencode') {
        const res = await callOpenAiCompatibleChat({
          baseUrl: 'https://opencode.ai/inference/openai/v1',
          apiKey: process.env.OPENCODE_API_KEY!,
          model: attempt.model,
          systemPrompt: OPENAI_SYSTEM_PROMPT,
          userPrompt,
          maxCompletionTokens: 2000,
          expectJson: false,
          useMaxCompletionTokensField: false,
          timeoutMs: perAttemptTimeout,
          signal: params.signal,
        });
        latencyMs = res.latencyMs;
        if (!res.ok || !res.text) {
          lastErr =
            res.statusCode === 429
              ? 'OpenCode free-tier gated to app'
              : `OpenCode: ${res.errorMessage}`;
          continue;
        }
        rawText = res.text;
      } else if (attempt.provider === 'custom') {
        const res = await callOpenAiCompatibleChat({
          baseUrl: process.env.AI_CUSTOM_BASE_URL!,
          apiKey: process.env.AI_CUSTOM_API_KEY!,
          model: attempt.model,
          systemPrompt: OPENAI_SYSTEM_PROMPT,
          userPrompt,
          maxCompletionTokens: 2200,
          expectJson: true,
          useMaxCompletionTokensField: false,
          timeoutMs: perAttemptTimeout,
          signal: params.signal,
        });
        latencyMs = res.latencyMs;
        if (!res.ok || !res.text) {
          lastErr = `Custom AI: ${res.errorMessage}`;
          continue;
        }
        rawText = res.text;
      } else if (attempt.provider === 'gemini') {
        const apiKey = process.env.GEMINI_API_KEY!;
        const start = Date.now();
        const useVertexExpress =
          process.env.GOOGLE_GENAI_USE_VERTEXAI === 'true';
        const fullPrompt = `${OPENAI_SYSTEM_PROMPT}\n\n${userPrompt}`;
        const gemPromise = useVertexExpress
          ? new GoogleGenAI({
              vertexai: true,
              apiKey,
              httpOptions: { timeout: perAttemptTimeout },
            })
              .models.generateContent({
                model: attempt.model,
                contents: fullPrompt,
                config: {
                  responseMimeType: 'application/json',
                  responseJsonSchema: AI_JSON_SCHEMA,
                  ...(params.signal ? { abortSignal: params.signal } : {}),
                },
              })
              .then((r) => r.text ?? null)
          : new GoogleGenAI({
              apiKey,
              httpOptions: { timeout: perAttemptTimeout },
            })
              .interactions.create({
                model: attempt.model,
                input: fullPrompt,
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                  schema: AI_JSON_SCHEMA,
                },
              })
              .then((r) => r.output_text ?? null);

        rawText = await Promise.race([
          gemPromise,
          new Promise<never>((_, reject) => {
            const t = setTimeout(
              () => reject(new Error('Gemini timeout')),
              perAttemptTimeout,
            );
            params.signal?.addEventListener(
              'abort',
              () => {
                clearTimeout(t);
                reject(new Error('Aborted'));
              },
              { once: true },
            );
          }),
        ]);
        latencyMs = Date.now() - start;
        if (!rawText) {
          lastErr = 'Gemini returned empty content';
          continue;
        }
      }

      if (!rawText) continue;

      const merged = mergeAiOutput(params.smc, rawText, activeStrategies, failoverLabel);
      const out: AiAnalysisResponse = {
        source: `${attempt.provider}:${attempt.model}`,
        provider: attempt.provider,
        model: attempt.model,
        latencyMs,
        cached: false,
        generatedAt: Date.now(),
        analysis: merged,
        modelNote: failoverLabel
          ? `Auto-failover: ${failoverLabel}`
          : undefined,
      };
      setAiCacheEntry(cacheKey, out);
      return out;
    } catch (err) {
      lastErr = `${attempt.provider}/${attempt.model}: ${err instanceof Error ? err.message : 'failed'}`;
    }
  }

  return deterministicFallback(`All AI providers failed — ${lastErr}`);
}
