import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import type { Candle, SymbolId, Timeframe } from '@/lib/market/types';
import type { ActivePosition, SmcAnalysisResult } from '@/lib/smc/types';

export interface AiAnalysisResponse {
  source: 'gemini-helium' | 'deterministic-smc';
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

interface CachedAi {
  response: AiAnalysisResponse;
  expiresAt: number;
}

const aiCache = new Map<string, CachedAi>();

function buildPrompt(params: {
  symbol: SymbolId;
  timeframe: Timeframe;
  candles: Candle[];
  smc: SmcAnalysisResult;
  activePosition?: ActivePosition | null;
}): string {
  const recent = params.candles.slice(-15).map((c) => ({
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
    bias: params.smc.structure.bias,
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
    activePosition: params.activePosition ?? null,
    positionMetrics: params.smc.positionMetrics,
    recentCandles: recent,
  };

  return [
    'You are an institutional Smart Money Concepts (SMC) trading analyst.',
    'Analyze ONLY the verified deterministic numbers below — NEVER invent prices outside the provided setup/candles.',
    'Write crisp, direct Arabic (natural Egyptian/neutral trading Arabic like "لسه بدري على الشرا", "ادخل عند الفجوة FVG", "اخرج فوراً") AND concise English.',
    'If activePosition is null, keep verdict aligned strictly with entry readiness (ENTER_BUY / ENTER_SELL / WAIT).',
    'If activePosition is present, focus on EXIT_PROFIT / EXIT_INVALIDATED / HOLD_POSITION instructions.',
    'Return ONLY valid JSON matching the required schema. Include 6 concise steps (stepNumber 1..6) and 4 recap items ("01".."04").',
    `DATA:\n${JSON.stringify(context)}`,
  ].join('\n\n');
}

export async function runGeminiAnalyst(params: {
  symbol: SymbolId;
  timeframe: Timeframe;
  candles: Candle[];
  smc: SmcAnalysisResult;
  activePosition?: ActivePosition | null;
  forceRefresh?: boolean;
}): Promise<AiAnalysisResponse> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      source: 'deterministic-smc',
      cached: false,
      generatedAt: Date.now(),
      analysis: params.smc,
      modelNote: 'GEMINI_API_KEY not configured — using deterministic SMC engine',
    };
  }

  const posSig = params.activePosition
    ? `${params.activePosition.side}:${params.activePosition.entryPrice}:${params.activePosition.stopLoss}`
    : 'none';
  const cacheKey = `${params.symbol}:${params.timeframe}:${params.smc.lastCandleTime}:${params.smc.verdict}:${posSig}`;

  if (!params.forceRefresh) {
    const hit = aiCache.get(cacheKey);
    if (hit && Date.now() < hit.expiresAt) {
      return { ...hit.response, cached: true };
    }
  }

  try {
    const useVertexExpress =
      apiKey.startsWith('AQ.') ||
      process.env.GOOGLE_GENAI_USE_VERTEXAI === 'true';

    let rawText: string | null | undefined;
    if (useVertexExpress) {
      const ai = new GoogleGenAI({ vertexai: true, apiKey });
      const response = await ai.models.generateContent({
        model: 'gemini-helium',
        contents: buildPrompt(params),
        config: {
          responseMimeType: 'application/json',
          responseJsonSchema: AI_JSON_SCHEMA,
        },
      });
      rawText = response.text;
    } else {
      const ai = new GoogleGenAI({ apiKey });
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: buildPrompt(params),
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

    const cleaned = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');

    const parsed = aiPayloadSchema.safeParse(JSON.parse(cleaned));
    if (!parsed.success) {
      throw new Error('Gemini JSON failed schema validation');
    }

    const aiData = parsed.data;
    const mergedSteps = aiData.steps
      ? params.smc.steps.map((base) => {
          const override = aiData.steps?.find(
            (s) => s.stepNumber === base.stepNumber,
          );
          if (!override) return base;
          return {
            ...base,
            titleAr: override.titleAr,
            titleEn: override.titleEn,
            bulletsAr: override.bulletsAr,
            bulletsEn: override.bulletsEn,
          };
        })
      : params.smc.steps;

    const mergedAnalysis: SmcAnalysisResult = {
      ...params.smc,
      verdict: aiData.verdict,
      confidence: Math.round(aiData.confidence),
      headlineAr: aiData.headlineAr,
      headlineHighlightAr: aiData.headlineHighlightAr,
      headlineEn: aiData.headlineEn,
      headlineHighlightEn: aiData.headlineHighlightEn,
      actionTitleAr: aiData.actionTitleAr,
      actionTitleEn: aiData.actionTitleEn,
      instructionAr: aiData.instructionAr,
      instructionEn: aiData.instructionEn,
      invalidationAr: aiData.invalidationAr,
      invalidationEn: aiData.invalidationEn,
      steps: mergedSteps,
      recap: aiData.recap ?? params.smc.recap,
    };

    const result: AiAnalysisResponse = {
      source: 'gemini-helium',
      cached: false,
      generatedAt: Date.now(),
      analysis: mergedAnalysis,
    };

    aiCache.set(cacheKey, {
      response: result,
      expiresAt: Date.now() + 30_000,
    });

    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini call failed';
    return {
      source: 'deterministic-smc',
      cached: false,
      generatedAt: Date.now(),
      analysis: params.smc,
      modelNote: `Fallback to SMC engine: ${message}`,
    };
  }
}
