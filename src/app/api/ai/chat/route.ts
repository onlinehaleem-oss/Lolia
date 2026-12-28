import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  findModelOption,
  shouldDisableNvidiaThinking,
} from '@/lib/ai/providers';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';
import { BUILTIN_STRATEGIES } from '@/lib/knowledge/builtinStrategies';
import {
  formatStrategiesForPrompt,
  selectActiveStrategies,
} from '@/lib/knowledge/retriever';
import type { StrategyModule } from '@/lib/knowledge/types';

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(4000),
});

const customStrategySchema = z.object({
  id: z.string().max(120),
  title: z.string().max(200),
  titleAr: z.string().max(200),
  sourceType: z.enum(['skill', 'book', 'video', 'custom']),
  sourceRef: z.string().max(600),
  assetScope: z.enum(['XAUUSD', 'BTCUSDT', 'ALL']),
  regimeScope: z.enum(['TRENDING', 'RANGING', 'VOLATILITY_SHOCK', 'ALL']),
  rules: z.string().max(4000),
  enabled: z.boolean(),
  priority: z.number().min(1).max(100),
});

const bodySchema = z.object({
  messages: z.array(messageSchema).min(1).max(16),
  imageDataUrl: z
    .string()
    .regex(/^data:image\/(png|jpeg|jpg|webp);base64,/)
    .max(4_500_000)
    .optional(),
  symbol: z.enum(['XAUUSD', 'BTCUSDT']).default('XAUUSD'),
  timeframe: z.enum(['1m', '5m', '15m', '1h', '4h']).default('5m'),
  lang: z.enum(['ar', 'en']).default('ar'),
  marketContext: z.record(z.string(), z.unknown()).optional(),
  customStrategies: z.array(customStrategySchema).max(20).optional(),
  disabledBuiltinIds: z.array(z.string().max(120)).max(30).optional(),
  provider: z
    .enum(['groq', 'nvidia', 'gemini', 'opencode', 'custom', 'deterministic'])
    .optional(),
  model: z.string().max(120).optional(),
});

interface ChatCandidate {
  provider: 'groq' | 'nvidia';
  model: string;
  baseUrl: string;
  apiKey: string;
  useMaxCompletionTokensField: boolean;
  extraBody?: Record<string, unknown>;
}

function buildCandidates(params: {
  hasImage: boolean;
  preferredProvider?: string;
  preferredModel?: string;
}): ChatCandidate[] {
  const groqKey = process.env.GROQ_API_KEY;
  const nvidiaKey = process.env.NVIDIA_API_KEY;
  const out: ChatCandidate[] = [];

  const pushGroq = (model: string) => {
    if (!groqKey) return;
    if (out.some((c) => c.provider === 'groq' && c.model === model)) return;
    out.push({
      provider: 'groq',
      model,
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: groqKey,
      useMaxCompletionTokensField: true,
    });
  };

  const pushNvidia = (model: string) => {
    if (!nvidiaKey) return;
    if (out.some((c) => c.provider === 'nvidia' && c.model === model)) return;
    out.push({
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

  if (params.hasImage) {
    pushGroq('qwen/qwen3.8-27b');
    pushNvidia('nvidia/nemotron-3.5-super-vl-120b-a12b');
    return out;
  }

  if (params.preferredProvider === 'groq' && params.preferredModel) {
    pushGroq(params.preferredModel);
  } else if (params.preferredProvider === 'nvidia' && params.preferredModel) {
    pushNvidia(params.preferredModel);
  }

  pushGroq('openai/gpt-oss-120b');
  pushNvidia('nvidia/nemotron-3.5-super-vl-120b-a12b');
  pushGroq('qwen/qwen3.8-27b');
  return out;
}

export async function POST(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const raw = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Invalid chat payload', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const {
    messages,
    imageDataUrl,
    symbol,
    timeframe,
    lang,
    marketContext,
    customStrategies,
    disabledBuiltinIds,
    provider,
    model,
  } = parsed.data;

  if (provider === 'deterministic') {
    return NextResponse.json(
      {
        ok: false,
        error:
          lang === 'ar'
            ? 'المحادثة المباشرة (اسأل AI) تتطلب نموذج ذكاء مفعّل (مثل Groq أو NVIDIA).'
            : 'Ask AI chat requires a live AI model (e.g. Groq or NVIDIA).',
      },
      { status: 400 },
    );
  }

  if (provider && model && provider !== 'custom' && !findModelOption(provider, model)) {
    return NextResponse.json(
      { ok: false, error: 'Selected AI model is not allowed' },
      { status: 400 },
    );
  }

  const lastUserIdx = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return i;
    }
    return -1;
  })();
  const hasImage = Boolean(imageDataUrl && lastUserIdx >= 0);

  const candidates = buildCandidates({
    hasImage,
    preferredProvider: provider,
    preferredModel: model,
  });

  if (candidates.length === 0) {
    return NextResponse.json(
      { ok: false, error: 'No live AI provider configured (GROQ/NVIDIA).' },
      { status: 503 },
    );
  }

  const disabledSet = new Set(disabledBuiltinIds ?? []);
  const allModules: StrategyModule[] = [
    ...BUILTIN_STRATEGIES.filter((s) => !disabledSet.has(s.id)),
    ...(customStrategies ?? []),
  ];
  const rawRegime = String(
    (marketContext as { regime?: { regime?: string } } | undefined)?.regime
      ?.regime ?? 'RANGING',
  );
  const safeRegime =
    rawRegime === 'TRENDING_BULL' ||
    rawRegime === 'TRENDING_BEAR' ||
    rawRegime === 'VOLATILITY_SHOCK'
      ? rawRegime
      : 'RANGING';

  const activeStrategies = selectActiveStrategies(allModules, {
    symbol,
    regime: safeRegime,
    maxCount: 8,
  });

  const sysPrompt = [
    'You are LOLIA Co-Pilot, an institutional Gold (XAUUSD) & Bitcoin (BTCUSDT) Smart Money Concepts (SMC) trading analyst.',
    lang === 'ar'
      ? 'Respond clearly, concisely, and practically in crisp Arabic (use exact LTR English tickers/terms like ENTRY, SL, TP1, TP2, FVG, CHoCH, BOS, OB).'
      : 'Respond clearly, concisely, and practically in crisp English.',
    'Rules:',
    '1. Ground every price level strictly in LIVE_MARKET_CONTEXT or visible chart screenshot prices. NEVER invent random prices.',
    '2. Respect the Discipline Gate, news blackout window, and volatility shock safety rules — never urge reckless entry.',
    '3. Honor [USER LEARNED STRATEGY] modules in ACTIVE_PLAYBOOK first and cite them briefly when relevant.',
    '4. Structure answers tightly with short bullet points: Bias/Read, Key Levels, Action (ENTER/WAIT/EXIT), and Main Risk.',
    hasImage
      ? '5. Analyze the attached chart screenshot directly (trend structure, sweeps, BOS/CHoCH, FVG, OB, rejection wicks, SL/TP placement).'
      : '',
    '',
    `ACTIVE_PLAYBOOK:\n${formatStrategiesForPrompt(activeStrategies)}`,
    marketContext
      ? `\nLIVE_MARKET_CONTEXT (${symbol} ${timeframe}):\n${JSON.stringify(marketContext).slice(0, 4500)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const apiMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: sysPrompt },
  ];

  messages.forEach((m, idx) => {
    if (idx === lastUserIdx && hasImage && imageDataUrl) {
      apiMessages.push({
        role: 'user',
        content: [
          { type: 'text', text: m.content },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ],
      });
    } else {
      apiMessages.push({ role: m.role, content: m.content });
    }
  });

  let lastErr = 'All AI providers failed';
  for (const c of candidates) {
    const t0 = Date.now();
    try {
      const payload: Record<string, unknown> = {
        model: c.model,
        messages: apiMessages,
        temperature: 0.25,
        ...(c.extraBody ?? {}),
      };
      if (c.useMaxCompletionTokensField) {
        payload.max_completion_tokens = 1200;
      } else {
        payload.max_tokens = 1200;
      }

      const res = await fetch(`${c.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${c.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]),
        cache: 'no-store',
      });

      const latencyMs = Date.now() - t0;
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

      return NextResponse.json({
        ok: true,
        reply,
        provider: c.provider,
        model: c.model,
        latencyMs,
        usedVision: hasImage,
      });
    } catch (err) {
      lastErr = `${c.provider}/${c.model}: ${err instanceof Error ? err.message : 'network error'}`;
    }
  }

  return NextResponse.json({ ok: false, error: lastErr }, { status: 502 });
}
