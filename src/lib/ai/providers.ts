export type AiProviderId =
  | 'groq'
  | 'nvidia'
  | 'opencode'
  | 'gemini'
  | 'custom'
  | 'deterministic';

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
  // Groq (Verified live free external API inference)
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
    labelAr: 'Qwen 3.8 27B · Groq (عربي سريع)',
    shortLabel: 'Qwen 27B',
    badge: 'FAST AR',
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

  // NVIDIA NIM (Verified live free external API inference)
  {
    provider: 'nvidia',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    label: 'Nemotron 3.5 Super 120B (NVIDIA)',
    labelAr: 'Nemotron 3.5 Super 120B · NVIDIA (مجاني وسريع)',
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
    model: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    label: 'Nemotron 3 Nano Omni 30B (NVIDIA)',
    labelAr: 'Nemotron 3 Nano 30B · NVIDIA (استدلال سريع)',
    shortLabel: 'NV Nano',
    badge: 'FAST',
    tier: 'free',
  },
  {
    provider: 'nvidia',
    model: 'z-ai/glm-5.3-flash',
    label: 'GLM 5.3 Flash (NVIDIA NIM)',
    labelAr: 'GLM 5.3 Flash · NVIDIA (معاينة مجانية)',
    shortLabel: 'GLM 5.3',
    badge: 'NIM',
    tier: 'free',
  },
  {
    provider: 'nvidia',
    model: 'qwen/qwen4-35b-a3b',
    label: 'Qwen 4 35B (NVIDIA NIM)',
    labelAr: 'Qwen 4 35B · NVIDIA (معاينة مجانية)',
    shortLabel: 'Qwen 4',
    badge: 'NIM',
    tier: 'free',
  },
  {
    provider: 'nvidia',
    model: 'moonshotai/kimi-k3.1-pro',
    label: 'Kimi K3.1 Pro (NVIDIA NIM)',
    labelAr: 'Kimi K3.1 Pro · NVIDIA (معاينة مجانية)',
    shortLabel: 'Kimi K3.1',
    badge: 'NIM',
    tier: 'free',
  },
  {
    provider: 'nvidia',
    model: 'minimaxai/minimax-m3.1-flash',
    label: 'MiniMax M3.1 Flash (NVIDIA NIM)',
    labelAr: 'MiniMax M3.1 Flash · NVIDIA (معاينة مجانية)',
    shortLabel: 'MiniMax',
    badge: 'NIM',
    tier: 'free',
  },
  {
    provider: 'nvidia',
    model: 'nvidia/nemotron-3.5-bolt-e4b',
    label: 'Nemotron 3.5 Bolt E4B (NVIDIA NIM)',
    labelAr: 'Nemotron 3.5 Bolt E4B · NVIDIA',
    shortLabel: 'NV Bolt',
    badge: 'NIM',
    tier: 'free',
  },
  {
    provider: 'nvidia',
    model: 'stepfun-ai/step-5-preview',
    label: 'Step 5 Preview (NVIDIA NIM)',
    labelAr: 'Step 5 Preview · NVIDIA (معاينة)',
    shortLabel: 'Step 5',
    badge: 'NIM',
    tier: 'free',
  },

  // OpenCode Free Models (note: restricted to official OpenCode app unless credits/BYOK added)
  {
    provider: 'opencode',
    model: 'deepseek-v4.1-flash-free',
    label: 'DeepSeek V4.1 Flash Free',
    labelAr: 'DeepSeek V4.1 Flash (OpenCode مجاني)',
    shortLabel: 'DeepSeek Free',
    badge: 'FREE*',
    tier: 'free',
  },
  {
    provider: 'opencode',
    model: 'big-pickle',
    label: 'Big Pickle (OpenCode)',
    labelAr: 'Big Pickle (OpenCode مجاني)',
    shortLabel: 'Big Pickle',
    badge: 'FREE*',
    tier: 'free',
  },
  {
    provider: 'opencode',
    model: 'mimo-v2.6-flash-free',
    label: 'MiMo V2.6 Flash Free',
    labelAr: 'MiMo V2.6 Flash (OpenCode مجاني)',
    shortLabel: 'MiMo Free',
    badge: 'FREE*',
    tier: 'free',
  },
  {
    provider: 'opencode',
    model: 'hy4-flash-free',
    label: 'Hy4.1 Flash Free',
    labelAr: 'Hy4.1 Flash (OpenCode مجاني)',
    shortLabel: 'Hy4 Free',
    badge: 'FREE*',
    tier: 'free',
  },
  {
    provider: 'opencode',
    model: 'flint-v1.1-free',
    label: 'Flint 1.1 Free',
    labelAr: 'Flint 1.1 (OpenCode مجاني)',
    shortLabel: 'Flint Free',
    badge: 'FREE*',
    tier: 'free',
  },
  {
    provider: 'opencode',
    model: 'iceman-free',
    label: 'Iceman Free',
    labelAr: 'Iceman (OpenCode مجاني)',
    shortLabel: 'Iceman Free',
    badge: 'FREE*',
    tier: 'free',
  },
  {
    provider: 'opencode',
    model: 'muse-ember-1.1-free',
    label: 'Muse Ember 1.1 Free',
    labelAr: 'Muse Ember 1.1 (OpenCode مجاني)',
    shortLabel: 'Muse Free',
    badge: 'FREE*',
    tier: 'free',
  },
  {
    provider: 'opencode',
    model: 'nemotron-3.5-lightning-free',
    label: 'Nemotron 3.5 Lightning Free',
    labelAr: 'Nemotron 3.5 Lightning (مجاني)',
    shortLabel: 'Nemotron',
    badge: 'FREE*',
    tier: 'free',
  },
  {
    provider: 'opencode',
    model: 'nemotron-3.5-super-vl-free',
    label: 'Nemotron 3.5 Super VL Free',
    labelAr: 'Nemotron 3.5 Super VL (مجاني)',
    shortLabel: 'Nemotron VL',
    badge: 'FREE*',
    tier: 'free',
  },

  // OpenCode Paid / BYOK Models
  {
    provider: 'opencode',
    model: 'deepseek-v4.1-flash',
    label: 'DeepSeek V4.1 Flash (Paid/BYOK)',
    labelAr: 'DeepSeek V4.1 Flash (رصيد OpenCode)',
    shortLabel: 'OC DeepSeek',
    badge: 'CREDITS',
    tier: 'paid',
  },
  {
    provider: 'opencode',
    model: 'gpt-5.4-mini',
    label: 'GPT-5.4 Mini (OpenCode)',
    labelAr: 'GPT-5.4 Mini (رصيد OpenCode)',
    shortLabel: 'OC GPT-5.4m',
    badge: 'CREDITS',
    tier: 'paid',
  },
  {
    provider: 'opencode',
    model: 'claude-sonnet-5',
    label: 'Claude Sonnet 5 (OpenCode)',
    labelAr: 'Claude Sonnet 5 (رصيد OpenCode)',
    shortLabel: 'OC Sonnet 5',
    badge: 'CREDITS',
    tier: 'paid',
  },
  {
    provider: 'opencode',
    model: 'qwen3.8-flash',
    label: 'Qwen 3.8 Flash (OpenCode)',
    labelAr: 'Qwen 3.8 Flash (رصيد OpenCode)',
    shortLabel: 'OC Qwen 3.8',
    badge: 'CREDITS',
    tier: 'paid',
  },

  // Google Gemini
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

  // Deterministic Local Engine
  {
    provider: 'deterministic',
    model: 'smc-v2',
    label: 'Deterministic SMC Engine',
    labelAr: 'محرك SMC المحلي (بدون AI)',
    shortLabel: 'SMC Engine',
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

export function getConfiguredProviders() {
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
  return { provider: 'deterministic', model: 'smc-v2' };
}

/**
 * Checks whether a model ID is known to use `<think>`/reasoning tokens on NVIDIA NIM.
 */
export function shouldDisableNvidiaThinking(model: string): boolean {
  return /^(nvidia|qwen|z-ai|moonshotai|stepfun-ai)\//i.test(model);
}

/**
 * Finds the first balanced top-level JSON object substring inside arbitrary text.
 */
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
 * Strips closed AND unclosed `<think>` blocks, markdown fences, and leading/trailing prose
 * so strict JSON parsing works across reasoning models (GPT-OSS, Qwen, DeepSeek).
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

export interface OpenAiChatResult {
  ok: boolean;
  statusCode: number;
  latencyMs: number;
  text: string | null;
  errorMessage: string | null;
}

export async function callOpenAiCompatibleChat(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  maxCompletionTokens?: number;
  expectJson?: boolean;
  useMaxCompletionTokensField?: boolean;
  extraBody?: Record<string, unknown>;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<OpenAiChatResult> {
  const start = Date.now();
  const endpoint = `${params.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const limit = params.maxCompletionTokens ?? 2400;

  const payload: Record<string, unknown> = {
    model: params.model,
    messages: [
      { role: 'system', content: params.systemPrompt },
      { role: 'user', content: params.userPrompt },
    ],
    temperature: 0.2,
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
