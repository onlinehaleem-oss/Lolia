import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  callOpenAiCompatibleChat,
  extractJsonObject,
} from '@/lib/ai/providers';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';

const verdictEnum = z.enum([
  'ENTER_BUY',
  'ENTER_SELL',
  'WAIT',
  'HOLD_POSITION',
  'EXIT_PROFIT',
  'EXIT_INVALIDATED',
]);

const requestSchema = z.object({
  symbol: z.enum(['XAUUSD', 'BTCUSDT']),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']),
  lang: z.enum(['ar', 'en']).default('ar'),
  analysis: z.object({
    verdict: verdictEnum,
    confidence: z.number().finite().min(0).max(100),
    lastPrice: z.number().finite().positive(),
    playbookMode: z.string().max(40).optional(),
    setup: z.record(z.string(), z.unknown()).nullable().optional(),
    regime: z.record(z.string(), z.unknown()).optional(),
    session: z.record(z.string(), z.unknown()).optional(),
    htfBias: z.record(z.string(), z.unknown()).nullable().optional(),
    signalQuality: z.record(z.string(), z.unknown()).optional(),
    macroAlignment: z.record(z.string(), z.unknown()).nullable().optional(),
    disciplineGate: z.record(z.string(), z.unknown()).optional(),
    liquiditySweep: z.record(z.string(), z.unknown()).nullable().optional(),
    rejectionConfirmed: z.boolean().optional(),
    vwap: z.number().finite().nullable().optional(),
    rvol: z.number().finite().nullable().optional(),
    premiumDiscount: z.record(z.string(), z.unknown()).nullable().optional(),
  }),
  customStrategies: z
    .array(
      z.object({
        title: z.string().max(200),
        titleAr: z.string().max(200).optional(),
        rules: z.string().max(1500),
      }),
    )
    .max(8)
    .optional(),
  macroIntel: z.record(z.string(), z.unknown()).nullable().optional(),
});

const voteSchema = z.object({
  verdict: z.enum(['ENTER_BUY', 'ENTER_SELL', 'WAIT']),
  confidence: z.number().min(0).max(100),
  summaryAr: z.string().max(600),
  summaryEn: z.string().max(600),
  devilAdvocateAr: z.string().max(600),
  devilAdvocateEn: z.string().max(600),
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
  "Evaluate the provided SMC + Macro snapshot objectively. Always act as a strict devil's advocate against weak or trapped entries.",
  'Reply with ONLY a single valid JSON object (no markdown fences):',
  '{',
  '  "verdict": "ENTER_BUY" | "ENTER_SELL" | "WAIT",',
  '  "confidence": number (0..100),',
  '  "summaryAr": string (1-2 crisp Arabic sentences),',
  '  "summaryEn": string (1-2 crisp English sentences),',
  '  "devilAdvocateAr": string (1 crisp Arabic objection / biggest trap risk),',
  '  "devilAdvocateEn": string (1 crisp English objection / biggest trap risk)',
  '}',
  'NEVER invent prices outside the provided snapshot. If the engine verdict is WAIT, HOLD_POSITION, or EXIT_*, return WAIT. Never flip direction.',
].join('\n');

function clampConsensusVerdict(
  voted: 'ENTER_BUY' | 'ENTER_SELL' | 'WAIT',
  engineVerdict: z.infer<typeof verdictEnum>,
): 'ENTER_BUY' | 'ENTER_SELL' | 'WAIT' {
  if (voted === 'WAIT') return 'WAIT';
  return voted === engineVerdict ? voted : 'WAIT';
}

export async function POST(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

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
  }).slice(0, 12_000);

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
          signal: request.signal,
        });
        if (!res.ok || !res.text) return null;
        const v = voteSchema.safeParse(JSON.parse(extractJsonObject(res.text)));
        if (!v.success) return null;
        return {
          provider: 'groq' as const,
          model: 'openai/gpt-oss-120b',
          verdict: clampConsensusVerdict(v.data.verdict, analysis.verdict),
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
          signal: request.signal,
        });
        if (!res.ok || !res.text) return null;
        const v = voteSchema.safeParse(JSON.parse(extractJsonObject(res.text)));
        if (!v.success) return null;
        return {
          provider: 'nvidia' as const,
          model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
          verdict: clampConsensusVerdict(v.data.verdict, analysis.verdict),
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

  recommendedVerdict = clampConsensusVerdict(recommendedVerdict, analysis.verdict);

  return NextResponse.json({
    ok: true,
    agreement,
    recommendedVerdict,
    votes,
  });
}
