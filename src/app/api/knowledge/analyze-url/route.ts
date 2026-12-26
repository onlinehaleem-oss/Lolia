import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  callOpenAiCompatibleChat,
  extractJsonObject,
  type AiProviderId,
} from '@/lib/ai/providers';
import {
  detectVideoPlatform,
  extractVideoContent,
} from '@/lib/knowledge/videoExtractor';

const requestSchema = z.object({
  url: z.string().url().max(600),
  extraNotes: z.string().max(6000).optional(),
  provider: z
    .enum(['groq', 'nvidia', 'gemini', 'opencode', 'custom', 'deterministic'])
    .optional(),
  model: z.string().max(120).optional(),
});

const distilledStrategySchema = z.object({
  title: z.string().min(2).max(160),
  titleAr: z.string().min(2).max(160),
  assetScope: z.enum(['XAUUSD', 'BTCUSDT', 'ALL']),
  regimeScope: z.enum(['TRENDING', 'RANGING', 'VOLATILITY_SHOCK', 'ALL']),
  priority: z.number().min(1).max(100),
  rules: z.string().min(15).max(3800),
  summaryAr: z.string().min(5).max(600),
  summaryEn: z.string().min(5).max(600),
  keyConcepts: z.array(z.string()).max(10).optional(),
});

const DISTILL_SYSTEM_PROMPT = [
  'You are a senior institutional Gold (XAUUSD) & Bitcoin (BTCUSDT) Smart Money Concepts (SMC) educator.',
  'Extract a precise, actionable, numbered trading strategy playbook from the provided video metadata, transcript, and optional user notes.',
  'Reply with ONLY a single valid JSON object (no markdown fences, no commentary) using exact keys:',
  '{',
  '  "title": string (concise English strategy name, max 80 chars),',
  '  "titleAr": string (concise Arabic strategy name, max 80 chars),',
  '  "assetScope": "XAUUSD" | "BTCUSDT" | "ALL",',
  '  "regimeScope": "TRENDING" | "RANGING" | "VOLATILITY_SHOCK" | "ALL",',
  '  "priority": number (integer 75..95 based on specificity),',
  '  "rules": string (numbered rules 1..6 covering: 1. Market Bias & Context, 2. Entry Setup & Trigger, 3. Confirmation Filter, 4. Stop Loss & Invalidation, 5. Take Profit & Management, 6. Skip / No-Trade Conditions),',
  '  "summaryAr": string (2 crisp Arabic sentences summarizing what the AI learned),',
  '  "summaryEn": string (2 crisp English sentences summarizing what the AI learned),',
  '  "keyConcepts": string[] (2-6 short tags like "FVG", "Liquidity Sweep", "CHoCH")',
  '}',
  'Base rules strictly on the provided content. Do NOT fabricate claims unrelated to the source.',
].join('\n');

interface CandidateProvider {
  provider: 'groq' | 'nvidia';
  model: string;
  baseUrl: string;
  apiKey: string;
  expectJson: boolean;
  useMaxCompletionTokensField: boolean;
  extraBody?: Record<string, unknown>;
}

function buildCandidates(
  preferredProvider?: AiProviderId,
  preferredModel?: string,
): CandidateProvider[] {
  const list: CandidateProvider[] = [];
  const groqKey = process.env.GROQ_API_KEY;
  const nvidiaKey = process.env.NVIDIA_API_KEY;

  const pushGroq = (model: string) => {
    if (!groqKey) return;
    if (list.some((c) => c.provider === 'groq' && c.model === model)) return;
    list.push({
      provider: 'groq',
      model,
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: groqKey,
      expectJson: model !== 'allam-2-7b',
      useMaxCompletionTokensField: true,
    });
  };

  const pushNvidia = (model: string) => {
    if (!nvidiaKey) return;
    if (list.some((c) => c.provider === 'nvidia' && c.model === model)) return;
    list.push({
      provider: 'nvidia',
      model,
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      apiKey: nvidiaKey,
      expectJson: false,
      useMaxCompletionTokensField: false,
      extraBody: model.startsWith('nvidia/')
        ? { chat_template_kwargs: { enable_thinking: false } }
        : undefined,
    });
  };

  if (preferredProvider === 'groq' && preferredModel) {
    pushGroq(preferredModel);
  } else if (preferredProvider === 'nvidia' && preferredModel) {
    pushNvidia(preferredModel);
  }

  pushGroq('openai/gpt-oss-120b');
  pushNvidia('nvidia/nemotron-3.5-super-vl-120b-a12b');
  return list;
}

export async function POST(request: Request) {
  const raw = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        errorAr: 'يرجى إدخال رابط YouTube أو TikTok صحيح.',
        errorEn: 'Please enter a valid YouTube or TikTok URL.',
      },
      { status: 400 },
    );
  }

  const { url, extraNotes, provider, model } = parsed.data;
  const platform = detectVideoPlatform(url);
  if (!platform) {
    return NextResponse.json(
      {
        ok: false,
        errorAr: 'الروابط المدعومة حالياً هي YouTube و TikTok فقط.',
        errorEn: 'Only YouTube and TikTok URLs are currently supported.',
      },
      { status: 400 },
    );
  }

  try {
    const video = await extractVideoContent(url);
    const notesClean = extraNotes?.trim() ?? '';
    const meaningfulLength =
      `${video.title} ${video.description} ${video.transcript} ${notesClean}`.trim()
        .length;

    if (meaningfulLength < 20) {
      return NextResponse.json({
        ok: false,
        needsNotes: true,
        video,
        errorAr:
          platform === 'tiktok'
            ? 'تم التعرف على رابط TikTok، لكن المنصة لم تعرض النص المنطوق لهذا الفيديو. اكتب 2–3 سطور تلخص فكرة الاستراتيجية في خانة الملاحظات الإضافية ثم اضغط التحليل مرة أخرى.'
            : 'تم التعرف على رابط YouTube، لكن لا يوجد وصف أو نص تفريغ متاح لهذا الفيديو. أضف ملخصاً قصيراً في خانة الملاحظات ثم أعد التحليل.',
        errorEn:
          platform === 'tiktok'
            ? 'TikTok link detected, but no spoken transcript/caption was exposed for this clip. Add 2–3 lines of notes summarizing the setup and click Analyze again.'
            : 'YouTube link detected, but no transcript or description was exposed. Add a short summary in the notes box and click Analyze again.',
      });
    }

    const candidates = buildCandidates(provider, model);
    if (candidates.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          video,
          errorAr: 'لا يوجد مزود ذكاء اصطناعي مفعل (GROQ_API_KEY أو NVIDIA_API_KEY).',
          errorEn: 'No live AI provider configured (GROQ_API_KEY or NVIDIA_API_KEY).',
        },
        { status: 503 },
      );
    }

    const userPrompt = [
      `SOURCE_PLATFORM: ${video.platform.toUpperCase()}`,
      `SOURCE_URL: ${video.canonicalUrl}`,
      video.title ? `VIDEO_TITLE: ${video.title}` : null,
      video.author ? `AUTHOR: ${video.author}` : null,
      video.description ? `VIDEO_DESCRIPTION:\n${video.description}` : null,
      video.transcript ? `VIDEO_TRANSCRIPT:\n${video.transcript}` : null,
      notesClean ? `USER_ADDITIONAL_NOTES:\n${notesClean}` : null,
    ]
      .filter(Boolean)
      .join('\n\n');

    let lastError = 'AI distillation failed';
    for (const c of candidates) {
      const res = await callOpenAiCompatibleChat({
        baseUrl: c.baseUrl,
        apiKey: c.apiKey,
        model: c.model,
        systemPrompt: DISTILL_SYSTEM_PROMPT,
        userPrompt,
        maxCompletionTokens: 2200,
        expectJson: c.expectJson,
        useMaxCompletionTokensField: c.useMaxCompletionTokensField,
        extraBody: c.extraBody,
        timeoutMs: 28_000,
      });

      if (!res.ok || !res.text) {
        lastError = `${c.provider}/${c.model}: ${res.errorMessage ?? 'empty response'}`;
        continue;
      }

      try {
        const cleaned = extractJsonObject(res.text);
        const obj = JSON.parse(cleaned);
        const validated = distilledStrategySchema.safeParse(obj);
        if (!validated.success) {
          lastError = `${c.provider}/${c.model}: invalid strategy JSON schema`;
          continue;
        }

        return NextResponse.json({
          ok: true,
          needsNotes: false,
          provider: c.provider,
          model: c.model,
          latencyMs: res.latencyMs,
          video,
          strategy: {
            title: validated.data.title.trim(),
            titleAr: validated.data.titleAr.trim(),
            sourceType: 'video' as const,
            sourceRef: video.canonicalUrl,
            assetScope: validated.data.assetScope,
            regimeScope: validated.data.regimeScope,
            priority: Math.round(
              Math.min(100, Math.max(1, validated.data.priority)),
            ),
            rules: validated.data.rules.trim().slice(0, 3800),
            summaryAr: validated.data.summaryAr.trim(),
            summaryEn: validated.data.summaryEn.trim(),
            keyConcepts: validated.data.keyConcepts ?? [],
          },
        });
      } catch (err) {
        lastError = `${c.provider}/${c.model}: ${err instanceof Error ? err.message : 'parse error'}`;
      }
    }

    return NextResponse.json(
      {
        ok: false,
        video,
        errorAr: `تعذر تحليل الفيديو بالذكاء حالياً (${lastError}).`,
        errorEn: `Failed to distill strategy from video (${lastError}).`,
      },
      { status: 502 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Extraction failed';
    return NextResponse.json(
      {
        ok: false,
        errorAr: `تعذر قراءة الرابط: ${message}`,
        errorEn: `Could not extract video data: ${message}`,
      },
      { status: 422 },
    );
  }
}
