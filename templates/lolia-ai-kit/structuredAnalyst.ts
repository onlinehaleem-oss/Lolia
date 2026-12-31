import { z } from 'zod';
import {
  AI_MODEL_CATALOG,
  callGeminiChat,
  callOpenAiCompatibleChat,
  extractJsonObject,
  getDefaultSelection,
  resolveOpenAiEndpoint,
  type AiProviderId,
} from './aiGateway';

export interface StructuredAiResponse<TOutput> {
  source: string;
  provider: AiProviderId;
  model: string;
  latencyMs: number;
  cached: boolean;
  failoverUsed: string | null;
  generatedAt: number;
  data: TOutput;
  note?: string;
}

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const MAX_CACHE_SIZE = 100;
const responseCache = new Map<string, CacheEntry>();

function setCacheEntry(key: string, value: unknown, ttlMs: number): void {
  const now = Date.now();
  for (const [k, entry] of responseCache.entries()) {
    if (now >= entry.expiresAt) responseCache.delete(k);
  }
  while (responseCache.size >= MAX_CACHE_SIZE) {
    const oldest = responseCache.keys().next().value;
    if (oldest === undefined) break;
    responseCache.delete(oldest);
  }
  responseCache.set(key, { value, expiresAt: now + ttlMs });
}

export function quickHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Normalizes Arabic-Indic (`٠-٩`) and Extended Arabic-Indic (`۰-۹`) digits
 * and separators so numeric grounding guards work reliably on bilingual output.
 */
export function normalizeArabicDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٬/g, ',')
    .replace(/٫/g, '.');
}

function isProviderConfigured(provider: AiProviderId): boolean {
  if (provider === 'groq') return Boolean(process.env.GROQ_API_KEY);
  if (provider === 'nvidia') return Boolean(process.env.NVIDIA_API_KEY);
  if (provider === 'opencode') return Boolean(process.env.OPENCODE_API_KEY);
  if (provider === 'gemini') return Boolean(process.env.GEMINI_API_KEY);
  if (provider === 'custom') {
    return Boolean(process.env.AI_CUSTOM_BASE_URL && process.env.AI_CUSTOM_API_KEY);
  }
  return true;
}

/**
 * Domain-agnostic structured AI runner with:
 * - Automatic ordered failover (requested -> Groq 120B -> NVIDIA 120B -> Groq Qwen 27B)
 * - Shared deadline budget (`overallBudgetMs`, default 32s)
 * - Bounded in-memory LRU TTL cache keyed by FNV-1a hash
 * - `<think>` stripping + balanced JSON extraction + strict Zod validation
 * - Optional domain `guardrail` hook & deterministic `fallback`
 */
export async function runStructuredAi<TOutput>(params: {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<TOutput>;
  jsonSchema?: Record<string, unknown>;
  guardrail?: (parsed: TOutput) => TOutput;
  fallback: () => TOutput;
  provider?: AiProviderId;
  model?: string;
  cacheKeyPrefix?: string;
  cacheTtlMs?: number;
  forceRefresh?: boolean;
  overallBudgetMs?: number;
  maxCompletionTokens?: number;
  signal?: AbortSignal;
}): Promise<StructuredAiResponse<TOutput>> {
  const def = getDefaultSelection();
  const provider: AiProviderId = params.provider ?? def.provider;
  const defaultModelForProvider =
    AI_MODEL_CATALOG.find((m) => m.provider === provider)?.model ??
    (provider === 'custom' ? process.env.AI_CUSTOM_MODEL || 'custom-model' : def.model);
  const model = params.model ?? defaultModelForProvider;

  const makeFallback = (note?: string): StructuredAiResponse<TOutput> => ({
    source: 'local:deterministic-v1',
    provider: 'local',
    model: 'deterministic-v1',
    latencyMs: 0,
    cached: false,
    failoverUsed: null,
    generatedAt: Date.now(),
    data: params.fallback(),
    note,
  });

  if (provider === 'local') {
    return makeFallback();
  }

  const cacheTtlMs = params.cacheTtlMs ?? 30_000;
  const cacheKey = `${params.cacheKeyPrefix ?? 'ai'}:${provider}:${model}:${quickHash(params.systemPrompt + '\n' + params.userPrompt)}`;

  if (!params.forceRefresh && cacheTtlMs > 0) {
    const hit = responseCache.get(cacheKey);
    if (hit && Date.now() < hit.expiresAt) {
      return {
        ...(hit.value as StructuredAiResponse<TOutput>),
        cached: true,
      };
    }
  }

  const attempts: Array<{ provider: AiProviderId; model: string }> = [];
  const pushAttempt = (p: AiProviderId, m: string) => {
    if (p === 'local' || !isProviderConfigured(p)) return;
    if (attempts.some((a) => a.provider === p && a.model === m)) return;
    attempts.push({ provider: p, model: m });
  };
  pushAttempt(provider, model);
  pushAttempt('groq', 'openai/gpt-oss-120b');
  pushAttempt('nvidia', 'nvidia/nemotron-3.5-super-vl-120b-a12b');
  pushAttempt('groq', 'qwen/qwen3.8-27b');

  if (attempts.length === 0) {
    return makeFallback('No configured AI provider API keys available');
  }

  const deadline = Date.now() + (params.overallBudgetMs ?? 32_000);
  let lastErr = '';

  for (let idx = 0; idx < attempts.length; idx++) {
    if (params.signal?.aborted) {
      return makeFallback('Request aborted');
    }
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 1500) {
      lastErr = lastErr || 'AI failover deadline exhausted';
      break;
    }

    const attempt = attempts[idx];
    const timeoutMs = Math.min(remainingMs, attempt.provider === 'nvidia' ? 22_000 : 18_000);
    const failoverUsed =
      idx > 0 ? `${provider}/${model} -> ${attempt.provider}/${attempt.model}` : null;

    const callRes =
      attempt.provider === 'gemini'
        ? await callGeminiChat({
            model: attempt.model,
            systemPrompt: params.systemPrompt,
            userPrompt: params.userPrompt,
            jsonSchema: params.jsonSchema,
            timeoutMs,
            signal: params.signal,
          })
        : await (async () => {
            const ep = resolveOpenAiEndpoint(
              attempt.provider as Exclude<AiProviderId, 'gemini' | 'local'>,
              attempt.model,
            );
            if (!ep) {
              return {
                ok: false,
                statusCode: 503,
                latencyMs: 0,
                text: null,
                errorMessage: `${attempt.provider} not configured`,
              };
            }
            return callOpenAiCompatibleChat({
              baseUrl: ep.baseUrl,
              apiKey: ep.apiKey,
              model: attempt.model,
              systemPrompt: params.systemPrompt,
              userPrompt: params.userPrompt,
              maxCompletionTokens: params.maxCompletionTokens ?? 2400,
              expectJson: ep.supportsJsonMode,
              useMaxCompletionTokensField: ep.useMaxCompletionTokensField,
              extraBody: ep.extraBody,
              timeoutMs,
              signal: params.signal,
            });
          })();

    if (!callRes.ok || !callRes.text) {
      lastErr = `${attempt.provider}/${attempt.model}: ${callRes.errorMessage ?? 'failed'}`;
      continue;
    }

    try {
      const parsedJson = JSON.parse(extractJsonObject(callRes.text));
      const validated = params.schema.safeParse(parsedJson);
      if (!validated.success) {
        lastErr = `${attempt.provider}/${attempt.model}: schema validation failed`;
        continue;
      }

      const data = params.guardrail
        ? params.guardrail(validated.data)
        : validated.data;

      const out: StructuredAiResponse<TOutput> = {
        source: `${attempt.provider}:${attempt.model}`,
        provider: attempt.provider,
        model: attempt.model,
        latencyMs: callRes.latencyMs,
        cached: false,
        failoverUsed,
        generatedAt: Date.now(),
        data,
        note: failoverUsed ? `Auto-failover: ${failoverUsed}` : undefined,
      };
      if (cacheTtlMs > 0) {
        setCacheEntry(cacheKey, out, cacheTtlMs);
      }
      return out;
    } catch (err) {
      lastErr = `${attempt.provider}/${attempt.model}: ${err instanceof Error ? err.message : 'JSON parse error'}`;
    }
  }

  return makeFallback(`All AI providers failed — ${lastErr}`);
}

export interface ConsensusVoteResult<TVote> {
  provider: 'groq' | 'nvidia';
  model: string;
  latencyMs: number;
  vote: TVote;
}

export interface TwoModelConsensusResponse<TVote> {
  ok: boolean;
  agreement: 'AGREED' | 'SPLIT' | 'SINGLE';
  votes: ConsensusVoteResult<TVote>[];
  error?: string;
}

/**
 * Parallel 2-model committee (Groq 120B + NVIDIA 120B) using `Promise.allSettled`.
 * Pass `getDecisionKey` to determine whether both independent models agree.
 */
export async function runTwoModelConsensus<TVote>(params: {
  systemPrompt: string;
  userPrompt: string;
  voteSchema: z.ZodType<TVote>;
  getDecisionKey: (vote: TVote) => string;
  maxCompletionTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<TwoModelConsensusResponse<TVote>> {
  const candidates: Array<{ provider: 'groq' | 'nvidia'; model: string }> = [
    { provider: 'groq', model: 'openai/gpt-oss-120b' },
    { provider: 'nvidia', model: 'nvidia/nemotron-3.5-super-vl-120b-a12b' },
  ];

  const jobs = candidates
    .map((c) => {
      const ep = resolveOpenAiEndpoint(c.provider, c.model);
      if (!ep) return null;
      return (async (): Promise<ConsensusVoteResult<TVote> | null> => {
        const res = await callOpenAiCompatibleChat({
          baseUrl: ep.baseUrl,
          apiKey: ep.apiKey,
          model: c.model,
          systemPrompt: params.systemPrompt,
          userPrompt: params.userPrompt,
          maxCompletionTokens: params.maxCompletionTokens ?? 900,
          expectJson: ep.supportsJsonMode,
          useMaxCompletionTokensField: ep.useMaxCompletionTokensField,
          extraBody: ep.extraBody,
          timeoutMs: params.timeoutMs ?? 22_000,
          signal: params.signal,
        });
        if (!res.ok || !res.text) return null;
        const parsed = params.voteSchema.safeParse(
          JSON.parse(extractJsonObject(res.text)),
        );
        if (!parsed.success) return null;
        return {
          provider: c.provider,
          model: c.model,
          latencyMs: res.latencyMs,
          vote: parsed.data,
        };
      })().catch(() => null);
    })
    .filter((j): j is Promise<ConsensusVoteResult<TVote> | null> => j !== null);

  if (jobs.length === 0) {
    return {
      ok: false,
      agreement: 'SINGLE',
      votes: [],
      error: 'No AI providers configured (GROQ_API_KEY / NVIDIA_API_KEY)',
    };
  }

  const settled = await Promise.allSettled(jobs);
  const votes = settled
    .filter(
      (s): s is PromiseFulfilledResult<ConsensusVoteResult<TVote> | null> =>
        s.status === 'fulfilled',
    )
    .map((s) => s.value)
    .filter((v): v is ConsensusVoteResult<TVote> => v !== null);

  if (votes.length === 0) {
    return {
      ok: false,
      agreement: 'SINGLE',
      votes: [],
      error: 'Both consensus models timed out or failed.',
    };
  }

  let agreement: 'AGREED' | 'SPLIT' | 'SINGLE' = 'SINGLE';
  if (votes.length >= 2) {
    agreement =
      params.getDecisionKey(votes[0].vote) === params.getDecisionKey(votes[1].vote)
        ? 'AGREED'
        : 'SPLIT';
  }

  return { ok: true, agreement, votes };
}
