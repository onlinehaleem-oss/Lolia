import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  callOpenAiCompatibleChat,
  extractJsonObject,
} from '@/lib/ai/providers';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';

const coachRequestSchema = z.object({
  lang: z.enum(['ar', 'en']).default('ar'),
  symbol: z.enum(['XAUUSD', 'BTCUSDT']).optional(),
  closedTrades: z
    .array(
      z.object({
        symbol: z.string().max(20),
        timeframe: z.string().max(10),
        side: z.string().max(10),
        rMultiple: z.number().finite(),
        entryPrice: z.number().finite().optional(),
        exitPrice: z.number().finite().optional(),
        closedAt: z.number().finite().optional(),
      }),
    )
    .max(50)
    .optional(),
  gradedSignals: z
    .array(
      z.object({
        symbol: z.string().max(20),
        timeframe: z.string().max(10),
        verdict: z.string().max(30),
        gradeStatus: z.string().max(30),
        rMultiple: z.number().finite().nullable().optional(),
        confidence: z.number().finite().nullable().optional(),
      }),
    )
    .max(50)
    .optional(),
  scoreboard: z
    .object({
      gradedCount: z.number().finite(),
      winRate: z.number().finite(),
      tp1HitRate: z.number().finite(),
      netR: z.number().finite(),
      avgR: z.number().finite(),
    })
    .nullable()
    .optional(),
  activeStrategies: z.array(z.string().max(180)).max(20).optional(),
});

const coachResponseSchema = z.object({
  diagnosisAr: z.string().max(1200),
  diagnosisEn: z.string().max(1200),
  weakSpots: z.array(z.string().max(400)).min(1).max(4),
  strengths: z.array(z.string().max(400)).min(1).max(4),
  suggestedRule: z.object({
    title: z.string().trim().min(2).max(160),
    titleAr: z.string().trim().min(2).max(160),
    assetScope: z.enum(['ALL', 'XAUUSD', 'BTCUSDT']),
    regimeScope: z.enum(['ALL', 'TRENDING', 'RANGING', 'VOLATILITY_SHOCK']),
    rules: z.string().trim().min(10).max(4000),
    priority: z.number().int().min(50).max(100),
  }),
});

const COACH_SYSTEM_PROMPT = [
  'You are an institutional trading performance coach & quantitative risk auditor for Gold (XAUUSD) and Bitcoin (BTCUSDT).',
  "Analyze the trader's live closed trades and graded SMC signals to find real edge weaknesses and strengths.",
  'Reply with ONLY a single valid JSON object (no markdown fences, no commentary):',
  '{',
  '  "diagnosisAr": string (crisp actionable Arabic summary <= 3 sentences),',
  '  "diagnosisEn": string (crisp actionable English summary <= 3 sentences),',
  '  "weakSpots": string[] (1-4 concise bullet items matching requested language),',
  '  "strengths": string[] (1-4 concise bullet items matching requested language),',
  '  "suggestedRule": {',
  '    "title": string (concise EN strategy rule name, max 120 chars),',
  '    "titleAr": string (concise AR strategy rule name, max 120 chars),',
  '    "assetScope": "ALL" | "XAUUSD" | "BTCUSDT",',
  '    "regimeScope": "ALL" | "TRENDING" | "RANGING" | "VOLATILITY_SHOCK",',
  '    "rules": string (numbered concrete IF/THEN entry/skip rules to inject into AI brain),',
  '    "priority": number (70..95)',
  '  }',
  '}',
  'Be honest if sample size is small — recommend disciplined data collection and specific execution guardrails.',
].join('\n');

export async function POST(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const raw = await request.json().catch(() => null);
  const parsed = coachRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'Invalid coach request body' },
      { status: 400 },
    );
  }

  const { lang, symbol, closedTrades = [], gradedSignals = [], scoreboard, activeStrategies = [] } =
    parsed.data;

  const userPrompt = JSON.stringify({
    language: lang,
    focusSymbol: symbol ?? 'ALL',
    closedTradesCount: closedTrades.length,
    closedTrades: closedTrades.slice(0, 25),
    gradedSignalsCount: gradedSignals.length,
    gradedSignals: gradedSignals.slice(0, 25),
    scoreboard: scoreboard ?? null,
    activeStrategies,
  }).slice(0, 10_000);

  // Primary: Groq openai/gpt-oss-120b
  if (process.env.GROQ_API_KEY) {
    const res = await callOpenAiCompatibleChat({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: process.env.GROQ_API_KEY,
      model: 'openai/gpt-oss-120b',
      systemPrompt: COACH_SYSTEM_PROMPT,
      userPrompt,
      maxCompletionTokens: 1600,
      expectJson: true,
      useMaxCompletionTokensField: true,
      timeoutMs: 22_000,
      signal: request.signal,
    });
    if (res.ok && res.text) {
      try {
        const json = coachResponseSchema.safeParse(
          JSON.parse(extractJsonObject(res.text)),
        );
        if (json.success) {
          return NextResponse.json({
            ok: true,
            provider: 'groq',
            model: 'openai/gpt-oss-120b',
            latencyMs: res.latencyMs,
            ...json.data,
          });
        }
      } catch {
        // Fallback below
      }
    }
  }

  // Fallback: NVIDIA nvidia/nemotron-3.5-super-vl-120b-a12b
  if (process.env.NVIDIA_API_KEY) {
    const res = await callOpenAiCompatibleChat({
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      apiKey: process.env.NVIDIA_API_KEY,
      model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      systemPrompt: COACH_SYSTEM_PROMPT,
      userPrompt,
      maxCompletionTokens: 1600,
      expectJson: false,
      extraBody: { chat_template_kwargs: { enable_thinking: false } },
      timeoutMs: 24_000,
      signal: request.signal,
    });
    if (res.ok && res.text) {
      try {
        const json = coachResponseSchema.safeParse(
          JSON.parse(extractJsonObject(res.text)),
        );
        if (json.success) {
          return NextResponse.json({
            ok: true,
            provider: 'nvidia',
            model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
            latencyMs: res.latencyMs,
            ...json.data,
          });
        }
      } catch {
        // Return fallback deterministic audit below
      }
    }
  }

  const wins = closedTrades.filter((t) => t.rMultiple > 0).length;
  const losses = closedTrades.filter((t) => t.rMultiple < 0).length;
  const isAr = lang === 'ar';

  return NextResponse.json({
    ok: true,
    provider: 'deterministic',
    model: 'audit-local-v1',
    latencyMs: 0,
    diagnosisAr:
      closedTrades.length < 5
        ? `العيّنة الحالية (${closedTrades.length} صفقات مغلقة) ما زالت صغيرة. التزم بإشارة مغلقة مع توافق الماكرو وبوابة الانضباط حتى جمع 20 صفقة.`
        : `أداء السجل الحالي: ${wins} رابحة مقابل ${losses} خاسرة. ركّز على الصفقات المتوافقة مع اتجاه الفريم الأكبر وتجنّب الدخول بعد انطلاق السعر.`,
    diagnosisEn:
      closedTrades.length < 5
        ? `Current sample (${closedTrades.length} closed trades) is still small. Stick to closed-bar setups aligned with macro flow until 20+ trades.`
        : `Current journal shows ${wins}W vs ${losses}L. Focus on HTF-aligned setups and avoid chasing extended moves.`,
    weakSpots: isAr
      ? ['حجم عينة الإشارات المقيّمة ما زال بحاجة لمزيد من البيانات الحقيقية.']
      : ['Graded sample size still needs more live executions for statistical confidence.'],
    strengths: isAr
      ? ['وجود بوابة انضباط ومفتاح إيقاف يومي (-2R) يحمي رأس المال.']
      : ['Discipline gate and daily -2R kill-switch actively cap downside.'],
    suggestedRule: {
      title: 'Strict Rejection + Macro Alignment Filter',
      titleAr: 'فلتر شمعة الرفض وتوافق الماكرو الصارم',
      assetScope: 'ALL',
      regimeScope: 'ALL',
      rules:
        '1. Require a closed rejection pin-bar or engulfing candle inside FVG/OB before entry.\n2. Skip XAUUSD BUY when DXY >= +0.35% and skip BTC BUY when funding is crowded long.\n3. Move SL to breakeven immediately upon TP1 (1:1.2).',
      priority: 85,
    },
  });
}
