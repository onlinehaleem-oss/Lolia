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
  steps: z.array(aiStepSchema).length(6).optional(),
  recap: z.array(aiRecapSchema).length(4).optional(),
});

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
  '  "citedStrategies": string[] (strategy IDs applied)',
  '}',
  'Optionally include "steps" (exact length 6: stepNumber 1..6 with titleAr, titleEn, bulletsAr[1..2], bulletsEn[1..2]) and "recap" (length 4: code "01".."04", labelAr, labelEn).',
  'Honor all [USER LEARNED STRATEGY] modules in ACTIVE_STRATEGY_PLAYBOOK with top priority and cite their IDs in citedStrategies whenever relevant.',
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

function mergeAiOutput(
  base: SmcAnalysisResult,
  rawText: string,
  activeStrategies: StrategyModule[],
): SmcAnalysisResult {
  const cleaned = extractJsonObject(rawText);
  const parsed = aiPayloadSchema.safeParse(JSON.parse(cleaned));
  if (!parsed.success) {
    throw new Error('AI JSON failed schema validation');
  }

  const aiData = parsed.data;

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

  return {
    ...base,
    verdict: safeVerdict,
    confidence: Math.round(aiData.confidence),
    headlineAr: aiData.headlineAr,
    headlineHighlightAr: safeHighlightAr,
    headlineEn: aiData.headlineEn,
    headlineHighlightEn: safeHighlightEn,
    actionTitleAr: aiData.actionTitleAr,
    actionTitleEn: aiData.actionTitleEn,
    instructionAr: aiData.instructionAr,
    instructionEn: aiData.instructionEn,
    invalidationAr: aiData.invalidationAr,
    invalidationEn: aiData.invalidationEn,
    citedStrategies:
      aiData.citedStrategies && aiData.citedStrategies.length > 0
        ? aiData.citedStrategies
        : activeStrategies.map((s) => s.id),
    steps: mergedSteps,
    recap: aiData.recap ?? base.recap,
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

  try {
    // 1. Groq (OpenAI-compatible fast inference — supports reasoning models)
    if (provider === 'groq') {
      const apiKey = process.env.GROQ_API_KEY;
      if (!apiKey) {
        return deterministicFallback('GROQ_API_KEY not configured');
      }
      const res = await callOpenAiCompatibleChat({
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey,
        model,
        systemPrompt: OPENAI_SYSTEM_PROMPT,
        userPrompt,
        maxCompletionTokens: 2400,
        expectJson: model !== 'allam-2-7b',
        useMaxCompletionTokensField: true,
      });
      if (!res.ok || !res.text) {
        return deterministicFallback(`Groq error: ${res.errorMessage}`);
      }
      const merged = mergeAiOutput(params.smc, res.text, activeStrategies);
      const out: AiAnalysisResponse = {
        source: `groq:${model}`,
        provider: 'groq',
        model,
        latencyMs: res.latencyMs,
        cached: false,
        generatedAt: Date.now(),
        analysis: merged,
      };
      aiCache.set(cacheKey, { response: out, expiresAt: Date.now() + 30_000 });
      return out;
    }

    // 1b. NVIDIA NIM (OpenAI-compatible — Nemotron 3.5 / GLM / Qwen4 / Kimi / MiniMax)
    if (provider === 'nvidia') {
      const apiKey = process.env.NVIDIA_API_KEY;
      if (!apiKey) {
        return deterministicFallback('NVIDIA_API_KEY not configured');
      }
      const res = await callOpenAiCompatibleChat({
        baseUrl: 'https://integrate.api.nvidia.com/v1',
        apiKey,
        model,
        systemPrompt: OPENAI_SYSTEM_PROMPT,
        userPrompt,
        maxCompletionTokens: 2400,
        expectJson: false,
        useMaxCompletionTokensField: false,
        extraBody: model.startsWith('nvidia/')
          ? { chat_template_kwargs: { enable_thinking: false } }
          : undefined,
        timeoutMs: 30_000,
      });
      if (!res.ok || !res.text) {
        const isTimeout =
          res.statusCode === 0 &&
          /abort|timeout/i.test(res.errorMessage ?? '');
        const hint = isTimeout
          ? 'Preview model timed out (cold/queued on NVIDIA NIM). Try Nemotron 3.5 Super 120B or Nemotron 3.5 Lightning 30B (~1–2s).'
          : res.errorMessage;
        return deterministicFallback(`NVIDIA NIM (${model}): ${hint}`);
      }
      const merged = mergeAiOutput(params.smc, res.text, activeStrategies);
      const out: AiAnalysisResponse = {
        source: `nvidia:${model}`,
        provider: 'nvidia',
        model,
        latencyMs: res.latencyMs,
        cached: false,
        generatedAt: Date.now(),
        analysis: merged,
      };
      aiCache.set(cacheKey, { response: out, expiresAt: Date.now() + 30_000 });
      return out;
    }

    // 2. OpenCode Console API (official endpoint, standard Bearer auth)
    if (provider === 'opencode') {
      const apiKey = process.env.OPENCODE_API_KEY;
      if (!apiKey) {
        return deterministicFallback('OPENCODE_API_KEY not configured');
      }
      const res = await callOpenAiCompatibleChat({
        baseUrl: 'https://opencode.ai/inference/openai/v1',
        apiKey,
        model,
        systemPrompt: OPENAI_SYSTEM_PROMPT,
        userPrompt,
        maxCompletionTokens: 2000,
        expectJson: false,
        useMaxCompletionTokensField: false,
      });
      if (!res.ok || !res.text) {
        const hint =
          res.statusCode === 429
            ? 'OpenCode free-tier models require the official OpenCode app (or credits/BYOK). Switch to Groq for live external inference.'
            : res.errorMessage;
        return deterministicFallback(`OpenCode: ${hint}`);
      }
      const merged = mergeAiOutput(params.smc, res.text, activeStrategies);
      const out: AiAnalysisResponse = {
        source: `opencode:${model}`,
        provider: 'opencode',
        model,
        latencyMs: res.latencyMs,
        cached: false,
        generatedAt: Date.now(),
        analysis: merged,
      };
      aiCache.set(cacheKey, { response: out, expiresAt: Date.now() + 30_000 });
      return out;
    }

    // 3. Custom OpenAI-compatible provider
    if (provider === 'custom') {
      const baseUrl = process.env.AI_CUSTOM_BASE_URL;
      const apiKey = process.env.AI_CUSTOM_API_KEY;
      if (!baseUrl || !apiKey) {
        return deterministicFallback('AI_CUSTOM_BASE_URL / AI_CUSTOM_API_KEY not configured');
      }
      const res = await callOpenAiCompatibleChat({
        baseUrl,
        apiKey,
        model,
        systemPrompt: OPENAI_SYSTEM_PROMPT,
        userPrompt,
        maxCompletionTokens: 2200,
        expectJson: true,
        useMaxCompletionTokensField: false,
      });
      if (!res.ok || !res.text) {
        return deterministicFallback(`Custom AI: ${res.errorMessage}`);
      }
      const merged = mergeAiOutput(params.smc, res.text, activeStrategies);
      const out: AiAnalysisResponse = {
        source: `custom:${model}`,
        provider: 'custom',
        model,
        latencyMs: res.latencyMs,
        cached: false,
        generatedAt: Date.now(),
        analysis: merged,
      };
      aiCache.set(cacheKey, { response: out, expiresAt: Date.now() + 30_000 });
      return out;
    }

    // 4. Google Gemini (@google/genai — supports AI Studio & Vertex Express AQ.*)
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return deterministicFallback('GEMINI_API_KEY not configured');
    }
    const start = Date.now();
    const useVertexExpress =
      apiKey.startsWith('AQ.') ||
      process.env.GOOGLE_GENAI_USE_VERTEXAI === 'true';

    let rawText: string | null | undefined;
    const fullPrompt = `${OPENAI_SYSTEM_PROMPT}\n\n${userPrompt}`;

    if (useVertexExpress) {
      const ai = new GoogleGenAI({ vertexai: true, apiKey });
      const response = await ai.models.generateContent({
        model,
        contents: fullPrompt,
        config: {
          responseMimeType: 'application/json',
          responseJsonSchema: AI_JSON_SCHEMA,
        },
      });
      rawText = response.text;
    } else {
      const ai = new GoogleGenAI({ apiKey });
      const interaction = await ai.interactions.create({
        model,
        input: fullPrompt,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: AI_JSON_SCHEMA,
        },
      });
      rawText = interaction.output_text;
    }

    if (!rawText) {
      throw new Error('Empty response from Gemini API');
    }

    const merged = mergeAiOutput(params.smc, rawText, activeStrategies);
    const out: AiAnalysisResponse = {
      source: `gemini:${model}`,
      provider: 'gemini',
      model,
      latencyMs: Date.now() - start,
      cached: false,
      generatedAt: Date.now(),
      analysis: merged,
    };
    aiCache.set(cacheKey, { response: out, expiresAt: Date.now() + 30_000 });
    return out;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI call failed';
    return deterministicFallback(`Fallback (${provider}/${model}): ${message}`);
  }
}
