import { z } from 'zod';
import {
  callOpenAiCompatibleChat,
  extractJsonObject,
  resolveOpenAiEndpoint,
} from './aiGateway';

export type KnowledgeSourceType = 'skill' | 'book' | 'video' | 'doc' | 'custom';

export interface KnowledgeModule {
  id: string;
  title: string;
  titleAr?: string;
  sourceType: KnowledgeSourceType;
  sourceRef: string;
  domainScope: string; // e.g. 'ALL', 'BILLING', 'SUPPORT', 'PRODUCT'
  contextTag: string;  // e.g. 'ALL', 'ONBOARDING', 'ESCALATION'
  rules: string;
  enabled: boolean;
  priority: number; // 1..100
  builtin?: boolean;
  createdAt?: string;
}

/**
 * Selects top enabled knowledge modules matching the current domain & context.
 * User-taught modules ALWAYS receive reserved top-priority slots so they are
 * never crowded out by built-in defaults (dynamic RAG without a vector DB).
 */
export function selectActiveKnowledge(
  modules: KnowledgeModule[],
  params: {
    domainScope: string;
    contextTag?: string;
    maxCount?: number;
  },
): KnowledgeModule[] {
  const maxCount = params.maxCount ?? 10;
  const targetDomain = params.domainScope.toUpperCase();
  const targetCtx = (params.contextTag ?? 'ALL').toUpperCase();

  const eligible = modules
    .filter((m) => m.enabled)
    .filter((m) => {
      const dom = m.domainScope.toUpperCase();
      return dom === 'ALL' || dom === targetDomain;
    })
    .filter((m) => {
      const ctx = m.contextTag.toUpperCase();
      return targetCtx === 'ALL' || ctx === 'ALL' || ctx === targetCtx;
    });

  const userModules = eligible
    .filter((m) => !m.builtin)
    .sort((a, b) => b.priority - a.priority);
  const builtinModules = eligible
    .filter((m) => Boolean(m.builtin))
    .sort((a, b) => b.priority - a.priority);

  const userSlots = Math.min(
    userModules.length,
    maxCount,
    Math.max(Math.min(6, maxCount), maxCount - 3),
  );
  const pickedUser = userModules.slice(0, userSlots);
  const remaining = Math.max(0, maxCount - pickedUser.length);
  const pickedBuiltins = builtinModules.slice(0, remaining);

  return [...pickedUser, ...pickedBuiltins];
}

export function formatKnowledgeForPrompt(modules: KnowledgeModule[]): string {
  if (modules.length === 0) return 'No active knowledge rules selected.';
  return modules
    .map((m, i) => {
      const tag = m.builtin ? `[BUILTIN RULE ${i + 1}]` : `[USER LEARNED RULE ${i + 1}]`;
      return `${tag} id="${m.id}" | ${m.title} (${m.sourceType}: ${m.sourceRef})\n${m.rules}`;
    })
    .join('\n\n');
}

const PLACEHOLDER_RULE_RE =
  /(presented in the video|outlined by the presenter|instructed in the tutorial|shown in the video|according to the video|as explained in the video|follow the video to|method shown|criteria presented|signals outlined|اتبع الفيديو|كما في الشرح|حسب الفيديو|الطريقة الموضحة في الفيديو|المعروض في الفيديو)/i;

/**
 * Anti-hallucination gate: rejects thin or generic placeholder rules
 * generated when source text/transcript was insufficient.
 */
export function detectPlaceholderRules(rules: string): boolean {
  const clean = rules.trim();
  if (clean.length < 80) return true;
  return PLACEHOLDER_RULE_RE.test(clean);
}

export const distilledKnowledgeSchema = z.object({
  title: z.string().min(2).max(200),
  titleAr: z.string().max(200).optional(),
  domainScope: z.string().min(1).max(40).default('ALL'),
  contextTag: z.string().min(1).max(40).default('ALL'),
  priority: z.number().min(1).max(100).default(80),
  rules: z
    .union([z.string(), z.array(z.string())])
    .transform((v) => (Array.isArray(v) ? v.join('\n') : v))
    .pipe(z.string().min(15).max(5000)),
  summary: z.string().min(5).max(800),
  keyConcepts: z.array(z.string()).max(10).optional(),
});

export type DistilledKnowledge = z.infer<typeof distilledKnowledgeSchema>;

const DEFAULT_DISTILL_SYSTEM_PROMPT = [
  'You are a senior knowledge engineer. Distill concrete, numbered, actionable rules from the provided source text.',
  'Reply with ONLY a single valid JSON object (no markdown fences, no commentary):',
  '{',
  '  "title": string (concise English title, max 80 chars),',
  '  "titleAr": string (optional Arabic title, max 80 chars),',
  '  "domainScope": string (use "ALL" or a short uppercase domain tag),',
  '  "contextTag": string (use "ALL" or a short uppercase context tag),',
  '  "priority": number (integer 70..95 based on specificity),',
  '  "rules": string (numbered rules 1..6 specifying concrete triggers, constraints, steps, and exceptions),',
  '  "summary": string (2 concise sentences summarizing the learned knowledge),',
  '  "keyConcepts": string[] (2-6 concise tags)',
  '}',
  'NEVER write generic filler like "as shown in the video" or "follow the guide". Stay strictly faithful to the source.',
].join('\n');

export interface DistillResult {
  ok: boolean;
  provider: 'groq' | 'nvidia' | null;
  model: string | null;
  latencyMs: number;
  knowledge: DistilledKnowledge | null;
  error: string | null;
}

/**
 * Distills structured, reusable rules from raw text (transcript, PDF excerpt, notes)
 * with Groq -> NVIDIA failover and automatic placeholder-rule rejection.
 */
export async function distillKnowledgeFromText(params: {
  sourceName: string;
  content: string;
  systemPrompt?: string;
  minContentLength?: number;
  maxContentChars?: number;
  signal?: AbortSignal;
}): Promise<DistillResult> {
  const minLen = params.minContentLength ?? 60;
  const trimmed = params.content.trim().slice(0, params.maxContentChars ?? 14_000);
  if (trimmed.length < minLen) {
    return {
      ok: false,
      provider: null,
      model: null,
      latencyMs: 0,
      knowledge: null,
      error: `Source content too short (${trimmed.length} < ${minLen} chars). Provide more detail to avoid hallucinated rules.`,
    };
  }

  const candidates: Array<{ provider: 'groq' | 'nvidia'; model: string }> = [
    { provider: 'groq', model: 'openai/gpt-oss-120b' },
    { provider: 'nvidia', model: 'nvidia/nemotron-3.5-super-vl-120b-a12b' },
  ];

  const userPrompt = `SOURCE_NAME: ${params.sourceName}\n\nSOURCE_CONTENT:\n${trimmed}`;
  let lastError = 'No live AI provider configured (GROQ_API_KEY / NVIDIA_API_KEY)';

  for (const c of candidates) {
    const endpoint = resolveOpenAiEndpoint(c.provider, c.model);
    if (!endpoint) continue;

    const res = await callOpenAiCompatibleChat({
      baseUrl: endpoint.baseUrl,
      apiKey: endpoint.apiKey,
      model: c.model,
      systemPrompt: params.systemPrompt ?? DEFAULT_DISTILL_SYSTEM_PROMPT,
      userPrompt,
      maxCompletionTokens: 2200,
      expectJson: endpoint.supportsJsonMode,
      useMaxCompletionTokensField: endpoint.useMaxCompletionTokensField,
      extraBody: endpoint.extraBody,
      timeoutMs: 28_000,
      signal: params.signal,
    });

    if (!res.ok || !res.text) {
      lastError = `${c.provider}/${c.model}: ${res.errorMessage ?? 'empty response'}`;
      continue;
    }

    try {
      const obj = JSON.parse(extractJsonObject(res.text));
      const validated = distilledKnowledgeSchema.safeParse(obj);
      if (!validated.success) {
        lastError = `${c.provider}/${c.model}: invalid distilled JSON schema`;
        continue;
      }
      if (detectPlaceholderRules(validated.data.rules)) {
        lastError = `${c.provider}/${c.model}: rejected generic placeholder rules`;
        continue;
      }
      return {
        ok: true,
        provider: c.provider,
        model: c.model,
        latencyMs: res.latencyMs,
        knowledge: validated.data,
        error: null,
      };
    } catch (err) {
      lastError = `${c.provider}/${c.model}: ${err instanceof Error ? err.message : 'parse error'}`;
    }
  }

  return {
    ok: false,
    provider: null,
    model: null,
    latencyMs: 0,
    knowledge: null,
    error: lastError,
  };
}
