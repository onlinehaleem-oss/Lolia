import { GoogleGenAI } from '@google/genai';

export type AiProviderId =
  | 'groq'
  | 'nvidia'
  | 'opencode'
  | 'gemini'
  | 'custom'
  | 'local';

export interface AiModelOption {
  provider: AiProviderId;
  model: string;
  label: string;
  labelAr: string;
  shortLabel: string;
  badge: string;
  tier: 'free' | 'paid' | 'local';
}

export const AI_MODEL_CATALOG: AiModelOption[] = [
  // Groq — fast live free-tier OpenAI-compatible inference
  {
    provider: 'groq',
    model: 'openai/gpt-oss-120b',
    label: 'GPT-OSS 120B (Groq)',
    labelAr: 'GPT-OSS 120B · Groq (مجاني وسريع)',
    shortLabel: 'Groq 120B',
    badge: 'LIVE · FREE',
    tier: 'free',
  },
  {
    provider: 'groq',
    model: 'qwen/qwen3.8-27b',
    label: 'Qwen 3.8 27B (Groq)',
    labelAr: 'Qwen 3.8 27B · Groq (عربي ورؤية بصرية)',
    shortLabel: 'Qwen 27B',
    badge: 'FAST AR / VL',
    tier: 'free',
  },
  {
    provider: 'groq',
    model: 'openai/gpt-oss-20b',
    label: 'GPT-OSS 20B (Groq)',
    labelAr: 'GPT-OSS 20B · Groq (فائق السرعة)',
    shortLabel: 'Groq 20B',
    badge: 'ULTRA FAST',
    tier: 'free',
  },
  {
    provider: 'groq',
    model: 'allam-2-7b',
    label: 'ALLaM 2 7B (Groq)',
    labelAr: 'ALLaM 2 7B · Groq (متخصص عربي)',
    shortLabel: 'ALLaM 7B',
    badge: 'ARABIC',
    tier: 'free',
  },

  // NVIDIA NIM — free-tier preview/production models
  {
    provider: 'nvidia',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    label: 'Nemotron 3.5 Super 120B (NVIDIA)',
    labelAr: 'Nemotron 3.5 Super 120B · NVIDIA (مجاني)',
    shortLabel: 'NV 120B',
    badge: 'LIVE · FREE',
    tier: 'free',
  },
  {
    provider: 'nvidia',
    model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    label: 'Nemotron 3.5 Lightning 30B (NVIDIA)',
    labelAr: 'Nemotron 3.5 Lightning 30B · NVIDIA (سريع)',
    shortLabel: 'NV 30B',
    badge: 'FAST',
    tier: 'free',
  },
  {
    provider: 'nvidia',
    model: 'z-ai/glm-5.3-flash',
    label: 'GLM 5.3 Flash (NVIDIA NIM)',
    labelAr: 'GLM 5.3 Flash · NVIDIA',
    shortLabel: 'GLM 5.3',
    badge: 'NIM',
    tier: 'free',
  },
  {
    provider: 'nvidia',
    model: 'qwen/qwen4-35b-a3b',
    label: 'Qwen 4 35B (NVIDIA NIM)',
    labelAr: 'Qwen 4 35B · NVIDIA',
    shortLabel: 'Qwen 4',
    badge: 'NIM',
    tier: 'free',
  },

  // Google Gemini (direct API or Vertex Express)
  {
    provider: 'gemini',
    model: 'gemini-helium',
    label: 'Gemini Helium (Google)',
    labelAr: 'Gemini Helium (Google AI)',
    shortLabel: 'Gemini Helium',
    badge: 'GOOGLE',
    tier: 'free',
  },
  {
    provider: 'gemini',
    model: 'gemini-4-neon',
    label: 'Gemini 4 Neon (Google)',
    labelAr: 'Gemini 4 Neon (Google عميق)',
    shortLabel: 'Gemini Neon',
    badge: 'DEEP',
    tier: 'paid',
  },

  // OpenCode (credits/BYOK; free-tier models are app-gated)
  {
    provider: 'opencode',
    model: 'deepseek-v4.1-flash',
    label: 'DeepSeek V4.1 Flash (OpenCode Paid/BYOK)',
    labelAr: 'DeepSeek V4.1 Flash (رصيد OpenCode)',
    shortLabel: 'OC DeepSeek',
    badge: 'CREDITS',
    tier: 'paid',
  },
  {
    provider: 'opencode',
    model: 'deepseek-v4.1-flash-free',
    label: 'DeepSeek V4.1 Flash Free (App-Gated)',
    labelAr: 'DeepSeek V4.1 Flash (OpenCode مجاني*)',
    shortLabel: 'DeepSeek Free',
    badge: 'FREE*',
    tier: 'free',
  },

  // Local deterministic fallback (no external API)
  {
    provider: 'local',
    model: 'deterministic-v1',
    label: 'Local Deterministic Engine',
    labelAr: 'المحرك المحلي (بدون API)',
    shortLabel: 'Local',
    badge: 'LOCAL',
    tier: 'local',
  },
];

export function findModelOption(
  provider: AiProviderId,
  model: string,
): AiModelOption | undefined {
  return AI_MODEL_CATALOG.find(
    (m) => m.provider === provider && m.model === model,
  );
}

export function getConfiguredProviders(): Record<
  Exclude<AiProviderId, 'local'>,
  boolean
> {
  return {
    groq: Boolean(process.env.GROQ_API_KEY),
    nvidia: Boolean(process.env.NVIDIA_API_KEY),
    opencode: Boolean(process.env.OPENCODE_API_KEY),
    gemini: Boolean(process.env.GEMINI_API_KEY),
    custom: Boolean(
      process.env.AI_CUSTOM_BASE_URL && process.env.AI_CUSTOM_API_KEY,
    ),
  };
}

export function getDefaultSelection(): {
  provider: AiProviderId;
  model: string;
} {
  if (process.env.GROQ_API_KEY) {
    return { provider: 'groq', model: 'openai/gpt-oss-120b' };
  }
  if (process.env.NVIDIA_API_KEY) {
    return {
      provider: 'nvidia',
      model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    };
  }
  if (process.env.GEMINI_API_KEY) {
    return { provider: 'gemini', model: 'gemini-helium' };
  }
  if (process.env.OPENCODE_API_KEY) {
    return { provider: 'opencode', model: 'deepseek-v4.1-flash-free' };
  }
  if (process.env.AI_CUSTOM_BASE_URL && process.env.AI_CUSTOM_API_KEY) {
    return {
      provider: 'custom',
      model: process.env.AI_CUSTOM_MODEL || 'custom-model',
    };
  }
  return { provider: 'local', model: 'deterministic-v1' };
}

/**
 * NVIDIA NIM reasoning families emit `<think>` blocks by default; disabling
 * thinking cuts latency and prevents truncated JSON responses.
 */
export function shouldDisableNvidiaThinking(model: string): boolean {
  return /^(nvidia|qwen|z-ai|moonshotai|stepfun-ai)\//i.test(model);
}

function findBalancedJsonObject(input: string): string | null {
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0 && start !== -1) {
        const candidate = input.slice(start, i + 1);
        try {
          JSON.parse(candidate);
          return candidate;
        } catch {
          start = -1;
        }
      }
    }
  }
  return null;
}

/**
 * Strips closed AND unclosed `<think>` blocks, markdown code fences, and
 * surrounding prose so strict JSON parsing survives reasoning models.
 */
export function extractJsonObject(raw: string): string {
  const withoutClosedThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const withoutAnyThink = withoutClosedThink.replace(/<think>[\s\S]*$/gi, '');
  const cleaned = withoutAnyThink
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const balanced = findBalancedJsonObject(cleaned);
  if (balanced) return balanced;

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
}

export interface ChatCallResult {
  ok: boolean;
  statusCode: number;
  latencyMs: number;
  text: string | null;
  errorMessage: string | null;
}

export interface ProviderEndpoint {
  baseUrl: string;
  apiKey: string;
  useMaxCompletionTokensField: boolean;
  supportsJsonMode: boolean;
  extraBody?: Record<string, unknown>;
}

export function resolveOpenAiEndpoint(
  provider: Exclude<AiProviderId, 'gemini' | 'local'>,
  model: string,
): ProviderEndpoint | null {
  if (provider === 'groq') {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) return null;
    return {
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey,
      useMaxCompletionTokensField: true,
      supportsJsonMode: model !== 'allam-2-7b',
    };
  }
  if (provider === 'nvidia') {
    const apiKey = process.env.NVIDIA_API_KEY;
    if (!apiKey) return null;
    return {
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      apiKey,
      useMaxCompletionTokensField: false,
      supportsJsonMode: false,
      extraBody: shouldDisableNvidiaThinking(model)
        ? { chat_template_kwargs: { enable_thinking: false } }
        : undefined,
    };
  }
  if (provider === 'opencode') {
    const apiKey = process.env.OPENCODE_API_KEY;
    if (!apiKey) return null;
    return {
      baseUrl: 'https://opencode.ai/inference/openai/v1',
      apiKey,
      useMaxCompletionTokensField: false,
      supportsJsonMode: false,
    };
  }
  const baseUrl = process.env.AI_CUSTOM_BASE_URL;
  const apiKey = process.env.AI_CUSTOM_API_KEY;
  if (!baseUrl || !apiKey) return null;
  return {
    baseUrl,
    apiKey,
    useMaxCompletionTokensField: false,
    supportsJsonMode: true,
  };
}

export async function callOpenAiCompatibleChat(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  maxCompletionTokens?: number;
  temperature?: number;
  expectJson?: boolean;
  useMaxCompletionTokensField?: boolean;
  extraBody?: Record<string, unknown>;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ChatCallResult> {
  const start = Date.now();
  const endpoint = `${params.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const limit = params.maxCompletionTokens ?? 2400;

  const payload: Record<string, unknown> = {
    model: params.model,
    messages: [
      { role: 'system', content: params.systemPrompt },
      { role: 'user', content: params.userPrompt },
    ],
    temperature: params.temperature ?? 0.2,
    ...(params.extraBody ?? {}),
  };

  if (params.useMaxCompletionTokensField) {
    payload.max_completion_tokens = limit;
  } else {
    payload.max_tokens = limit;
  }

  if (params.expectJson) {
    payload.response_format = { type: 'json_object' };
  }

  const timeoutSignal = AbortSignal.timeout(params.timeoutMs ?? 25_000);
  const combinedSignal = params.signal
    ? AbortSignal.any([params.signal, timeoutSignal])
    : timeoutSignal;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: combinedSignal,
      cache: 'no-store',
    });

    const latencyMs = Date.now() - start;

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let message = `HTTP ${res.status} ${res.statusText}`;
      if (errText) {
        try {
          const parsed = JSON.parse(errText) as { error?: { message?: string } };
          if (parsed.error?.message) {
            message = `HTTP ${res.status}: ${parsed.error.message}`;
          }
        } catch {
          message = `HTTP ${res.status}: ${errText.slice(0, 180)}`;
        }
      }
      return {
        ok: false,
        statusCode: res.status,
        latencyMs,
        text: null,
        errorMessage: message,
      };
    }

    let body: {
      choices?: Array<{
        finish_reason?: string | null;
        message?: { content?: string | null; reasoning_content?: string | null };
      }>;
    };
    try {
      body = (await res.json()) as typeof body;
    } catch {
      return {
        ok: false,
        statusCode: res.status,
        latencyMs,
        text: null,
        errorMessage: `HTTP ${res.status}: Provider returned non-JSON response`,
      };
    }

    const choice = body.choices?.[0];
    if (choice?.finish_reason === 'length') {
      return {
        ok: false,
        statusCode: res.status,
        latencyMs,
        text: null,
        errorMessage: 'Response truncated at max_tokens limit',
      };
    }

    const msg = choice?.message;
    const rawContent = msg?.content?.trim() ?? '';
    const reasoningRaw = msg?.reasoning_content?.trim() ?? '';
    const reasoningJson =
      !rawContent && reasoningRaw ? findBalancedJsonObject(reasoningRaw) : null;
    const content = rawContent || reasoningJson || null;

    if (!content) {
      return {
        ok: false,
        statusCode: res.status,
        latencyMs,
        text: null,
        errorMessage: 'Provider returned empty content',
      };
    }

    return {
      ok: true,
      statusCode: res.status,
      latencyMs,
      text: content,
      errorMessage: null,
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: 0,
      latencyMs: Date.now() - start,
      text: null,
      errorMessage: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export async function callGeminiChat(params: {
  model?: string;
  systemPrompt: string;
  userPrompt: string;
  jsonSchema?: Record<string, unknown>;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ChatCallResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      ok: false,
      statusCode: 503,
      latencyMs: 0,
      text: null,
      errorMessage: 'GEMINI_API_KEY is not configured',
    };
  }

  const model = params.model ?? 'gemini-helium';
  const timeoutMs = params.timeoutMs ?? 20_000;
  const start = Date.now();
  const fullPrompt = `${params.systemPrompt}\n\n${params.userPrompt}`;
  const useVertex = process.env.GOOGLE_GENAI_USE_VERTEXAI === 'true';

  try {
    const gemPromise = useVertex
      ? new GoogleGenAI({
          vertexai: true,
          apiKey,
          httpOptions: { timeout: timeoutMs },
        })
          .models.generateContent({
            model,
            contents: fullPrompt,
            config: {
              ...(params.jsonSchema
                ? {
                    responseMimeType: 'application/json',
                    responseJsonSchema: params.jsonSchema,
                  }
                : {}),
              ...(params.signal ? { abortSignal: params.signal } : {}),
            },
          })
          .then((r) => r.text ?? null)
      : new GoogleGenAI({
          apiKey,
          httpOptions: { timeout: timeoutMs },
        })
          .interactions.create({
            model,
            input: fullPrompt,
            ...(params.jsonSchema
              ? {
                  response_format: {
                    type: 'text' as const,
                    mime_type: 'application/json',
                    schema: params.jsonSchema,
                  },
                }
              : {}),
          })
          .then((r) => r.output_text ?? null);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const text = await Promise.race([
      gemPromise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Gemini timeout')), timeoutMs);
        params.signal?.addEventListener(
          'abort',
          () => {
            if (timer) clearTimeout(timer);
            reject(new Error('Aborted'));
          },
          { once: true },
        );
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });

    if (!text) {
      return {
        ok: false,
        statusCode: 502,
        latencyMs: Date.now() - start,
        text: null,
        errorMessage: 'Gemini returned empty content',
      };
    }

    return {
      ok: true,
      statusCode: 200,
      latencyMs: Date.now() - start,
      text,
      errorMessage: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gemini call failed';
    const statusMatch = msg.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
    return {
      ok: false,
      statusCode: statusMatch ? Number(statusMatch[1]) : 502,
      latencyMs: Date.now() - start,
      text: null,
      errorMessage: msg.slice(0, 220),
    };
  }
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface VisionChatResult {
  ok: boolean;
  reply: string | null;
  provider: 'groq' | 'nvidia' | null;
  model: string | null;
  latencyMs: number;
  usedVision: boolean;
  error: string | null;
}

/**
 * Multi-turn chat with optional base64 image vision routing:
 * - With image: Qwen 3.8 27B (Groq) -> Nemotron 3.5 Super VL 120B (NVIDIA)
 * - Text only:  preferred -> GPT-OSS 120B (Groq) -> Nemotron 120B -> Qwen 27B
 */
export async function callVisionChat(params: {
  systemPrompt: string;
  messages: ChatTurn[];
  imageDataUrl?: string;
  preferredProvider?: AiProviderId;
  preferredModel?: string;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}): Promise<VisionChatResult> {
  const groqKey = process.env.GROQ_API_KEY;
  const nvidiaKey = process.env.NVIDIA_API_KEY;

  type Candidate = {
    provider: 'groq' | 'nvidia';
    model: string;
    baseUrl: string;
    apiKey: string;
    useMaxCompletionTokensField: boolean;
    extraBody?: Record<string, unknown>;
  };

  const candidates: Candidate[] = [];
  const pushGroq = (model: string) => {
    if (!groqKey || candidates.some((c) => c.provider === 'groq' && c.model === model)) return;
    candidates.push({
      provider: 'groq',
      model,
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: groqKey,
      useMaxCompletionTokensField: true,
    });
  };
  const pushNvidia = (model: string) => {
    if (!nvidiaKey || candidates.some((c) => c.provider === 'nvidia' && c.model === model)) return;
    candidates.push({
      provider: 'nvidia',
      model,
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      apiKey: nvidiaKey,
      useMaxCompletionTokensField: false,
      extraBody: shouldDisableNvidiaThinking(model)
        ? { chat_template_kwargs: { enable_thinking: false } }
        : undefined,
    });
  };

  const lastUserIdx = (() => {
    for (let i = params.messages.length - 1; i >= 0; i--) {
      if (params.messages[i].role === 'user') return i;
    }
    return -1;
  })();
  const hasImage = Boolean(params.imageDataUrl && lastUserIdx >= 0);

  if (hasImage) {
    pushGroq('qwen/qwen3.8-27b');
    pushNvidia('nvidia/nemotron-3.5-super-vl-120b-a12b');
  } else {
    if (params.preferredProvider === 'groq' && params.preferredModel) {
      pushGroq(params.preferredModel);
    } else if (params.preferredProvider === 'nvidia' && params.preferredModel) {
      pushNvidia(params.preferredModel);
    }
    pushGroq('openai/gpt-oss-120b');
    pushNvidia('nvidia/nemotron-3.5-super-vl-120b-a12b');
    pushGroq('qwen/qwen3.8-27b');
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      reply: null,
      provider: null,
      model: null,
      latencyMs: 0,
      usedVision: hasImage,
      error: 'No live chat provider configured (GROQ_API_KEY / NVIDIA_API_KEY)',
    };
  }

  const apiMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: params.systemPrompt },
  ];
  params.messages.forEach((m, idx) => {
    if (idx === lastUserIdx && hasImage && params.imageDataUrl) {
      apiMessages.push({
        role: 'user',
        content: [
          { type: 'text', text: m.content },
          { type: 'image_url', image_url: { url: params.imageDataUrl } },
        ],
      });
    } else {
      apiMessages.push({ role: m.role, content: m.content });
    }
  });

  let lastErr = 'All chat providers failed';
  for (const c of candidates) {
    const start = Date.now();
    try {
      const payload: Record<string, unknown> = {
        model: c.model,
        messages: apiMessages,
        temperature: params.temperature ?? 0.25,
        ...(c.extraBody ?? {}),
      };
      const limit = params.maxTokens ?? 1200;
      if (c.useMaxCompletionTokensField) {
        payload.max_completion_tokens = limit;
      } else {
        payload.max_tokens = limit;
      }

      const timeoutSignal = AbortSignal.timeout(25_000);
      const signal = params.signal
        ? AbortSignal.any([params.signal, timeoutSignal])
        : timeoutSignal;

      const res = await fetch(`${c.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${c.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal,
        cache: 'no-store',
      });

      const latencyMs = Date.now() - start;
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        lastErr = `${c.provider}/${c.model} HTTP ${res.status}: ${txt.slice(0, 120)}`;
        continue;
      }

      const body = (await res.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
      };
      const rawReply = body.choices?.[0]?.message?.content ?? '';
      const reply = rawReply
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/<think>[\s\S]*$/gi, '')
        .trim();

      if (!reply) {
        lastErr = `${c.provider}/${c.model} returned empty content`;
        continue;
      }

      return {
        ok: true,
        reply,
        provider: c.provider,
        model: c.model,
        latencyMs,
        usedVision: hasImage,
        error: null,
      };
    } catch (err) {
      lastErr = `${c.provider}/${c.model}: ${err instanceof Error ? err.message : 'network error'}`;
    }
  }

  return {
    ok: false,
    reply: null,
    provider: null,
    model: null,
    latencyMs: 0,
    usedVision: hasImage,
    error: lastErr,
  };
}

/**
 * Transcribes audio/video using Groq Whisper (`whisper-large-v3-turbo`).
 * Supports either a direct HTTPS URL fast path or a binary buffer upload.
 * IMPORTANT: Always validate user-supplied URLs against an SSRF allowlist first!
 */
export async function transcribeWithGroqWhisper(
  input:
    | { kind: 'url'; mediaUrl: string }
    | { kind: 'buffer'; buffer: Uint8Array; filename: string; mimeType: string },
  options?: { apiKey?: string; timeoutMs?: number },
): Promise<{ ok: boolean; text: string; error: string | null }> {
  const apiKey = options?.apiKey ?? process.env.GROQ_API_KEY;
  if (!apiKey) {
    return { ok: false, text: '', error: 'GROQ_API_KEY is not configured' };
  }

  const form = new FormData();
  if (input.kind === 'url') {
    form.append('url', input.mediaUrl);
  } else {
    const safeArrayBuf = input.buffer.buffer.slice(
      input.buffer.byteOffset,
      input.buffer.byteOffset + input.buffer.byteLength,
    ) as ArrayBuffer;
    form.append(
      'file',
      new Blob([safeArrayBuf], { type: input.mimeType }),
      input.filename,
    );
  }
  form.append('model', 'whisper-large-v3-turbo');
  form.append('response_format', 'json');

  try {
    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(options?.timeoutMs ?? 24_000),
      cache: 'no-store',
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        text: '',
        error: `Whisper HTTP ${res.status}: ${errText.slice(0, 120)}`,
      };
    }
    const json = (await res.json()) as { text?: string };
    const text = String(json.text ?? '').replace(/\s+/g, ' ').trim();
    return { ok: Boolean(text), text, error: text ? null : 'Empty transcript' };
  } catch (err) {
    return {
      ok: false,
      text: '',
      error: err instanceof Error ? err.message : 'Whisper request failed',
    };
  }
}

export interface ProviderTestResult {
  ok: boolean;
  provider: AiProviderId;
  model: string;
  statusCode: number;
  latencyMs: number;
  jsonValid: boolean;
  preview: string | null;
  errorDetail: string | null;
}

/**
 * 1-click live connectivity, latency, and JSON compliance test for any catalog model.
 */
export async function testProviderConnection(
  provider: AiProviderId,
  model: string,
  signal?: AbortSignal,
): Promise<ProviderTestResult> {
  if (provider === 'local') {
    return {
      ok: true,
      provider,
      model,
      statusCode: 200,
      latencyMs: 1,
      jsonValid: true,
      preview: 'Local deterministic engine ready',
      errorDetail: null,
    };
  }

  const testSys = 'You are a connectivity test. Reply with ONLY valid JSON, no markdown.';
  const testUser = 'Return ONLY JSON: {"ok":true,"status":"ready"}';

  let res: ChatCallResult;
  if (provider === 'gemini') {
    res = await callGeminiChat({
      model,
      systemPrompt: testSys,
      userPrompt: testUser,
      timeoutMs: 20_000,
      signal,
    });
  } else {
    const endpoint = resolveOpenAiEndpoint(provider, model);
    if (!endpoint) {
      return {
        ok: false,
        provider,
        model,
        statusCode: 503,
        latencyMs: 0,
        jsonValid: false,
        preview: null,
        errorDetail: `${provider.toUpperCase()} API key is not configured on the server.`,
      };
    }
    res = await callOpenAiCompatibleChat({
      baseUrl: endpoint.baseUrl,
      apiKey: endpoint.apiKey,
      model,
      systemPrompt: testSys,
      userPrompt: testUser,
      maxCompletionTokens: 400,
      expectJson: endpoint.supportsJsonMode,
      useMaxCompletionTokensField: endpoint.useMaxCompletionTokensField,
      extraBody: endpoint.extraBody,
      timeoutMs: provider === 'nvidia' ? 22_000 : 25_000,
      signal,
    });
  }

  if (!res.ok || !res.text) {
    const hint =
      provider === 'opencode' && res.statusCode === 429
        ? 'HTTP 429 — OpenCode free-tier models are gated to the official OpenCode app. Add credits/BYOK or switch to Groq.'
        : res.errorMessage;
    return {
      ok: false,
      provider,
      model,
      statusCode: res.statusCode,
      latencyMs: res.latencyMs,
      jsonValid: false,
      preview: null,
      errorDetail: hint,
    };
  }

  let jsonValid = false;
  let preview = res.text.trim().slice(0, 120);
  try {
    const obj = JSON.parse(extractJsonObject(res.text)) as { status?: string };
    jsonValid = true;
    if (obj.status) preview = obj.status;
  } catch {
    jsonValid = false;
  }

  return {
    ok: jsonValid,
    provider,
    model,
    statusCode: res.statusCode,
    latencyMs: res.latencyMs,
    jsonValid,
    preview,
    errorDetail: jsonValid ? null : 'Provider responded with invalid JSON',
  };
}
