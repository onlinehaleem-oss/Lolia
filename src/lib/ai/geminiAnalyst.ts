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
  callOpenAiCompatibleChat,
  extractJsonObject,
  getDefaultSelection,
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
  bulletsAr: z.array(z.string()).min(1).max(3),
  bulletsEn: z.array(z.string()).min(1).max(3),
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
  confidence: z.number().min(0).max(100),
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
  citedStrategies: z.array(z.string()).max(8).optional(),
  bullCaseAr: z.string().optional(),
  bullCaseEn: z.string().optional(),
  bearCaseAr: z.string().optional(),
  bearCaseEn: z.string().optional(),
  keyRiskAr: z.string().optional(),
  keyRiskEn: z.string().optional(),
  steps: z.array(aiStepSchema).length(6).optional(),
  recap: z.array(aiRecapSchema).length(4).optional(),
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
    confidence: { type: 'number' },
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
    citedStrategies: { type: 'array', items: { type: 'string' } },
    bullCaseAr: { type: 'string' },
    bullCaseEn: { type: 'string' },
    bearCaseAr: { type: 'string' },
    bearCaseEn: { type: 'string' },
    keyRiskAr: { type: 'string' },
    keyRiskEn: { type: 'string' },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          stepNumber: { type: 'number' },
          titleAr: { type: 'string' },
          titleEn: { type: 'string' },
          bulletsAr: { type: 'array', items: { type: 'string' } },
          bulletsEn: { type: 'array', items: { type: 'string' } },
        },
        required: ['stepNumber', 'titleAr', 'titleEn', 'bulletsAr', 'bulletsEn'],
      },
    },
    recap: {
      type: 'array',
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

const aiCache = new Map<string, CachedAi>();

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
    base.session.asianHigh,
    base.session.asianLow,
  ].filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (refs.length === 0) return false;

  const minRef = Math.min(...refs) * 0.85;
  const maxRef = Math.max(...refs) * 1.15;
  const minCandidate = base.lastPrice * 0.25;

  const matches = text.match(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b\d{3,6}(?:\.\d+)?\b/g);
  if (!matches) return false;

  for (const m of matches) {
    const val = Number(m.replace(/,/g, ''));
    if (!Number.isFinite(val)) continue;
    // Skip small integers (percentages, periods, years like 2026 on BTC)
    if (val < minCandidate) continue;
    if (val >= 2020 && val <= 2035 && base.lastPrice > 10_000) continue;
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
  safeConfidence: number;
  instructionAr: string;
  instructionEn: string;
  invalidationAr: string;
  invalidationEn: string;
  hallucinationGuarded: boolean;
} {
  // Risk-first guardrail: AI may NEVER override a blocked gate or volatility shock into an entry,
  // and may cautiously downgrade a deterministic entry to WAIT.
  let safeVerdict = aiData.verdict;
  if (base.positionMetrics !== null) {
    if (
      safeVerdict !== 'HOLD_POSITION' &&
      safeVerdict !== 'EXIT_PROFIT' &&
      safeVerdict !== 'EXIT_INVALIDATED'
    ) {
      safeVerdict = base.verdict;
    }
  } else if (
    (safeVerdict === 'ENTER_BUY' || safeVerdict === 'ENTER_SELL') &&
    (!base.disciplineGate.approved ||
      base.regime.volatilityState === 'CRITICAL_SHOCK' ||
      base.verdict === 'WAIT')
  ) {
    safeVerdict = 'WAIT';
  }

  // Clamp AI confidence within ±12 of quantitative quality score, and <= 65% on WAIT
  const refScore = base.signalQuality?.score ?? base.confidence;
  const lo = Math.max(15, refScore - 12);
  const hi = Math.min(95, refScore + 12);
  let safeConfidence = Math.round(Math.max(lo, Math.min(hi, aiData.confidence)));
  if (safeVerdict === 'WAIT' && base.positionMetrics === null) {
    safeConfidence = Math.min(safeConfidence, 65);
  }

  let hallucinationGuarded = false;
  let instructionAr = aiData.instructionAr;
  let instructionEn = aiData.instructionEn;
  let invalidationAr = aiData.invalidationAr;
  let invalidationEn = aiData.invalidationEn;

  if (containsHallucinatedPrice(instructionAr, base)) {
    instructionAr = base.instructionAr;
    hallucinationGuarded = true;
  }
  if (containsHallucinatedPrice(instructionEn, base)) {
    instructionEn = base.instructionEn;
    hallucinationGuarded = true;
  }
  if (containsHallucinatedPrice(invalidationAr, base)) {
    invalidationAr = base.invalidationAr;
    hallucinationGuarded = true;
  }
  if (containsHallucinatedPrice(invalidationEn, base)) {
    invalidationEn = base.invalidationEn;
    hallucinationGuarded = true;
  }

  return {
    safeVerdict,
    safeConfidence,
    instructionAr,
    instructionEn,
    invalidationAr,
    invalidationEn,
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

  const safeHighlightAr = aiData.headlineAr.includes(aiData.headlineHighlightAr)
    ? aiData.headlineHighlightAr
    : '';
  const safeHighlightEn = aiData.headlineEn.includes(aiData.headlineHighlightEn)
    ? aiData.headlineHighlightEn
    : '';

  const mergedSteps = aiData.steps
    ? base.steps.map((s) => {
        const override = aiData.steps?.find((o) => o.stepNumber === s.stepNumber);
        if (!override) return s;
        return {
          ...s,
          titleAr: override.titleAr,
          titleEn: override.titleEn,
          bulletsAr: override.bulletsAr,
          bulletsEn: override.bulletsEn,
        };
      })
    : base.steps;

  const hasThesis = Boolean(
    aiData.bullCaseAr ||
      aiData.bearCaseAr ||
      aiData.keyRiskAr ||
      guarded.hallucinationGuarded ||
      failoverUsed,
  );

  return {
    ...base,
    verdict: guarded.safeVerdict,
    confidence: guarded.safeConfidence,
    headlineAr: aiData.headlineAr,
    headlineHighlightAr: safeHighlightAr,
    headlineEn: aiData.headlineEn,
    headlineHighlightEn: safeHighlightEn,
    actionTitleAr: aiData.actionTitleAr,
    actionTitleEn: aiData.actionTitleEn,
    instructionAr: guarded.instructionAr,
    instructionEn: guarded.instructionEn,
    invalidationAr: guarded.invalidationAr,
    invalidationEn: guarded.invalidationEn,
    citedStrategies:
      aiData.citedStrategies && aiData.citedStrategies.length > 0
        ? aiData.citedStrategies
        : activeStrategies.map((s) => s.id),
    steps: mergedSteps,
    recap: aiData.recap ?? base.recap,
    aiThesis: hasThesis
      ? {
          bullCaseAr: aiData.bullCaseAr ?? '',
          bullCaseEn: aiData.bullCaseEn ?? '',
          bearCaseAr: aiData.bearCaseAr ?? '',
          bearCaseEn: aiData.bearCaseEn ?? '',
          keyRiskAr: aiData.keyRiskAr ?? '',
          keyRiskEn: aiData.keyRiskEn ?? '',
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
  provider?: AiProviderId;
  model?: string;
  forceRefresh?: boolean;
}): Promise<AiAnalysisResponse> {
  const allModules = [
    ...BUILTIN_STRATEGIES,
    ...(params.customStrategies ?? []),
  ];
  const activeStrategies = selectActiveStrategies(allModules, {
    symbol: params.symbol,
    regime: params.smc.regime.regime,
    maxCount: 10,
  });

  const def = getDefaultSelection();
  const provider: AiProviderId = params.provider ?? def.provider;
  const model = params.model ?? (provider === def.provider ? def.model : def.model);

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
  const stratSig = activeStrategies.map((s) => s.id).join(',');
  const cacheKey = `${provider}:${model}:${params.symbol}:${params.timeframe}:${params.smc.lastCandleTime}:${params.smc.verdict}:${posSig}:${stratSig}`;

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

  let lastErr = '';
  for (let idx = 0; idx < attempts.length; idx++) {
    const attempt = attempts[idx];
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
          extraBody: attempt.model.startsWith('nvidia/')
            ? { chat_template_kwargs: { enable_thinking: false } }
            : undefined,
          timeoutMs: 25_000,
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
          apiKey.startsWith('AQ.') ||
          process.env.GOOGLE_GENAI_USE_VERTEXAI === 'true';
        const fullPrompt = `${OPENAI_SYSTEM_PROMPT}\n\n${userPrompt}`;
        if (useVertexExpress) {
          const ai = new GoogleGenAI({ vertexai: true, apiKey });
          const response = await ai.models.generateContent({
            model: attempt.model,
            contents: fullPrompt,
            config: {
              responseMimeType: 'application/json',
              responseJsonSchema: AI_JSON_SCHEMA,
            },
          });
          rawText = response.text ?? null;
        } else {
          const ai = new GoogleGenAI({ apiKey });
          const interaction = await ai.interactions.create({
            model: attempt.model,
            input: fullPrompt,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: AI_JSON_SCHEMA,
            },
          });
          rawText = interaction.output_text ?? null;
        }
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
      aiCache.set(cacheKey, { response: out, expiresAt: Date.now() + 30_000 });
      return out;
    } catch (err) {
      lastErr = `${attempt.provider}/${attempt.model}: ${err instanceof Error ? err.message : 'failed'}`;
    }
  }

  return deterministicFallback(`All AI providers failed — ${lastErr}`);
}
