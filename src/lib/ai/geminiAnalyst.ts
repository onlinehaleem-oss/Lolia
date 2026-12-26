import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { BUILTIN_STRATEGIES } from '@/lib/knowledge/builtinStrategies';
import {
  formatStrategiesForPrompt,
  selectActiveStrategies,
} from '@/lib/knowledge/retriever';
import type { StrategyModule } from '@/lib/knowledge/types';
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
  citedStrategies: z.array(z.string()).max(6).optional(),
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
  activeStrategies: StrategyModule[];
}): string {
  const recent = params.candles.slice(-18).map((c) => ({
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
    exitGuidance: params.smc.exitGuidance,
    recentCandles: recent,
  };

  return [
    'You are an institutional Gold (XAUUSD) & Bitcoin (BTCUSDT) Smart Money Concepts (SMC) analyst operating inside LOLIA.',
    'STRICT RULE 1: Analyze ONLY the verified numbers in MARKET_DATA below. NEVER invent prices outside the provided setup/candles/levels.',
    'STRICT RULE 2: Follow the ACTIVE_STRATEGY_PLAYBOOK strictly. Cite the strategy IDs you applied in `citedStrategies`.',
    'STRICT RULE 3: Respect the 6-point Pre-Trade Discipline Gate and CRITICAL_SHOCK volatility circuit breaker. If volatility is CRITICAL_SHOCK and no position is open, verdict MUST be WAIT.',
    'STRICT RULE 4: If activePosition is null, focus on ENTER_BUY / ENTER_SELL / WAIT. If activePosition is present, focus on EXIT_PROFIT / EXIT_INVALIDATED / HOLD_POSITION with breakeven/trailing guidance.',
    'STRICT RULE 5: Write crisp, practical Egyptian/neutral trading Arabic (e.g. "لسه بدري على الشرا", "سحب سيولة آسيا", "انتظر إعادة اختبار FVG") AND concise English.',
    'Return ONLY valid JSON matching the required schema (6 steps + 4 recap items).',
    `ACTIVE_STRATEGY_PLAYBOOK:\n${formatStrategiesForPrompt(params.activeStrategies)}`,
    `MARKET_DATA:\n${JSON.stringify(context)}`,
  ].join('\n\n');
}

export async function runGeminiAnalyst(params: {
  symbol: SymbolId;
  timeframe: Timeframe;
  candles: Candle[];
  smc: SmcAnalysisResult;
  activePosition?: ActivePosition | null;
  customStrategies?: StrategyModule[];
  forceRefresh?: boolean;
}): Promise<AiAnalysisResponse> {
  const allModules = [
    ...BUILTIN_STRATEGIES,
    ...(params.customStrategies ?? []),
  ];
  const activeStrategies = selectActiveStrategies(allModules, {
    symbol: params.symbol,
    regime: params.smc.regime.regime,
    maxCount: 6,
  });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      source: 'deterministic-smc',
      cached: false,
      generatedAt: Date.now(),
      analysis: {
        ...params.smc,
        citedStrategies: activeStrategies.map((s) => s.id),
      },
      modelNote: 'GEMINI_API_KEY not configured — using deterministic SMC engine',
    };
  }

  const posSig = params.activePosition
    ? `${params.activePosition.side}:${params.activePosition.entryPrice}:${params.activePosition.stopLoss}`
    : 'none';
  const stratSig = activeStrategies.map((s) => s.id).join(',');
  const cacheKey = `${params.symbol}:${params.timeframe}:${params.smc.lastCandleTime}:${params.smc.verdict}:${posSig}:${stratSig}`;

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

    const prompt = buildPrompt({ ...params, activeStrategies });

    let rawText: string | null | undefined;
    if (useVertexExpress) {
      const ai = new GoogleGenAI({ vertexai: true, apiKey });
      const response = await ai.models.generateContent({
        model: 'gemini-helium',
        contents: prompt,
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
        input: prompt,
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
      citedStrategies:
        aiData.citedStrategies && aiData.citedStrategies.length > 0
          ? aiData.citedStrategies
          : activeStrategies.map((s) => s.id),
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
      analysis: {
        ...params.smc,
        citedStrategies: activeStrategies.map((s) => s.id),
      },
      modelNote: `Fallback to SMC engine: ${message}`,
    };
  }
}
