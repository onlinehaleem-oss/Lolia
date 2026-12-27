import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  callOpenAiCompatibleChat,
  extractJsonObject,
} from '@/lib/ai/providers';

const requestSchema = z.object({
  symbol: z.enum(['XAUUSD', 'BTCUSDT']),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']),
  lang: z.enum(['ar', 'en']).default('ar'),
  analysis: z.object({
    verdict: z.string(),
    confidence: z.number(),
    lastPrice: z.number(),
    playbookMode: z.string().optional(),
    setup: z.any().nullable().optional(),
    regime: z.any().optional(),
    session: z.any().optional(),
    htfBias: z.any().nullable().optional(),
    signalQuality: z.any().optional(),
    macroAlignment: z.any().nullable().optional(),
    disciplineGate: z.any().optional(),
    liquiditySweep: z.any().nullable().optional(),
    rejectionConfirmed: z.boolean().optional(),
    vwap: z.number().nullable().optional(),
    rvol: z.number().nullable().optional(),
    premiumDiscount: z.any().nullable().optional(),
  }),
  customStrategies: z
    .array(
      z.object({
        title: z.string(),
        titleAr: z.string().optional(),
        rules: z.string(),
      }),
    )
    .max(8)
    .optional(),
  macroIntel: z.any().nullable().optional(),
});

const voteSchema = z.object({
  verdict: z.enum(['ENTER_BUY', 'ENTER_SELL', 'WAIT']),
  confidence: z.number().min(0).max(100),
  summaryAr: z.string(),
  summaryEn: z.string(),
  devilAdvocateAr: z.string(),
  devilAdvocateEn: z.string(),
});

export interface ConsensusVote {
  provider: 'groq' | 'nvidia';
  model: string;
  verdict: 'ENTER_BUY' | 'ENTER_SELL' | 'WAIT';
  confidence: number;
  latencyMs: number;
  summaryAr: string;
  summaryEn: string;
  devilAdvocateAr: string;
  devilAdvocateEn: string;
}

const CONSENSUS_SYSTEM_PROMPT = [
  'You are an independent institutional Gold (XAUUSD) & Bitcoin (BTCUSDT) risk committee member.',
  'Evaluate the provided SMC + Macro snapshot objectively. Always act as a strict devil\'s advocate against weak or trapped entries.',
  'Reply with ONLY a single valid JSON object (no markdown fences):',
  '{',
  '  "verdict": "ENTER_BUY" | "ENTER_SELL" | "WAIT",',
  '  "confidence": number (0..100),',
  '  "summaryAr": string (1-2 crisp Arabic sentences),',
  '  "summaryEn": string (1-2 crisp English sentences),',
  '  "devilAdvocateAr": string (1 crisp Arabic objection / biggest trap risk),',
  '  "devilAdvocateEn": string (1 crisp English objection / biggest trap risk)',
  '}',
  'NEVER invent prices outside the provided snapshot. If the engine verdict is WAIT or a sweep trap/shock is active, return WAIT.',
].join('\n');

export async function POST(request: Request) {
  const raw = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Invalid consensus request' },
      { status: 400 },
    );
  }

  const { symbol, timeframe, analysis, customStrategies, macroIntel } = parsed.data;
  const userPrompt = JSON.stringify({
    symbol,
    timeframe,
    analysis,
    activeUserStrategies:
      customStrategies && customStrategies.length > 0 ? customStrategies : null,
    macroIntel: macroIntel ?? null,
  });

  const jobs: Array<Promise<ConsensusVote | null>> = [];

  if (process.env.GROQ_API_KEY) {
    jobs.push(
      (async () => {
        const res = await callOpenAiCompatibleChat({
          baseUrl: 'https://api.groq.com/openai/v1',
          apiKey: process.env.GROQ_API_KEY!,
          model: 'openai/gpt-oss-120b',
          systemPrompt: CONSENSUS_SYSTEM_PROMPT,
          userPrompt,
          maxCompletionTokens: 900,
          expectJson: true,
          useMaxCompletionTokensField: true,
          timeoutMs: 22_000,
        });
        if (!res.ok || !res.text) return null;
        const v = voteSchema.safeParse(JSON.parse(extractJsonObject(res.text)));
        if (!v.success) return null;
        const safeVerdict =
          (v.data.verdict === 'ENTER_BUY' || v.data.verdict === 'ENTER_SELL') &&
          analysis.verdict === 'WAIT'
            ? 'WAIT'
            : v.data.verdict;
        return {
          provider: 'groq' as const,
          model: 'openai/gpt-oss-120b',
          verdict: safeVerdict,
          confidence: Math.round(v.data.confidence),
          latencyMs: res.latencyMs,
          summaryAr: v.data.summaryAr,
          summaryEn: v.data.summaryEn,
          devilAdvocateAr: v.data.devilAdvocateAr,
          devilAdvocateEn: v.data.devilAdvocateEn,
        };
      })().catch(() => null),
    );
  }

  if (process.env.NVIDIA_API_KEY) {
    jobs.push(
      (async () => {
        const res = await callOpenAiCompatibleChat({
          baseUrl: 'https://integrate.api.nvidia.com/v1',
          apiKey: process.env.NVIDIA_API_KEY!,
          model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
          systemPrompt: CONSENSUS_SYSTEM_PROMPT,
          userPrompt,
          maxCompletionTokens: 900,
          expectJson: false,
          extraBody: { chat_template_kwargs: { enable_thinking: false } },
          timeoutMs: 22_000,
        });
        if (!res.ok || !res.text) return null;
        const v = voteSchema.safeParse(JSON.parse(extractJsonObject(res.text)));
        if (!v.success) return null;
        const safeVerdict =
          (v.data.verdict === 'ENTER_BUY' || v.data.verdict === 'ENTER_SELL') &&
          analysis.verdict === 'WAIT'
            ? 'WAIT'
            : v.data.verdict;
        return {
          provider: 'nvidia' as const,
          model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
          verdict: safeVerdict,
          confidence: Math.round(v.data.confidence),
          latencyMs: res.latencyMs,
          summaryAr: v.data.summaryAr,
          summaryEn: v.data.summaryEn,
          devilAdvocateAr: v.data.devilAdvocateAr,
          devilAdvocateEn: v.data.devilAdvocateEn,
        };
      })().catch(() => null),
    );
  }

  if (jobs.length === 0) {
    return NextResponse.json(
      { ok: false, error: 'No AI providers configured (GROQ/NVIDIA).' },
      { status: 503 },
    );
  }

  const settled = await Promise.allSettled(jobs);
  const votes = settled
    .filter((s): s is PromiseFulfilledResult<ConsensusVote | null> => s.status === 'fulfilled')
    .map((s) => s.value)
    .filter((v): v is ConsensusVote => v !== null);

  if (votes.length === 0) {
    return NextResponse.json(
      { ok: false, error: 'Both consensus models timed out or failed.' },
      { status: 502 },
    );
  }

  let agreement: 'AGREED' | 'SPLIT' | 'SINGLE' = 'SINGLE';
  let recommendedVerdict: 'ENTER_BUY' | 'ENTER_SELL' | 'WAIT' = votes[0].verdict;

  if (votes.length >= 2) {
    if (votes[0].verdict === votes[1].verdict) {
      agreement = 'AGREED';
      recommendedVerdict = votes[0].verdict;
    } else {
      agreement = 'SPLIT';
      recommendedVerdict = 'WAIT';
    }
  }

  // Final risk-first clamp
  if (
    (recommendedVerdict === 'ENTER_BUY' || recommendedVerdict === 'ENTER_SELL') &&
    analysis.verdict === 'WAIT'
  ) {
    recommendedVerdict = 'WAIT';
  }

  return NextResponse.json({
    ok: true,
    agreement,
    recommendedVerdict,
    votes,
  });
}
