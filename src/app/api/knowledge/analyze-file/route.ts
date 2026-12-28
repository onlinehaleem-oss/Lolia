import { NextResponse } from 'next/server';
import { extractText } from 'unpdf';
import { z } from 'zod';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';
import {
  callOpenAiCompatibleChat,
  extractJsonObject,
} from '@/lib/ai/providers';
import { detectPlaceholderRules } from '@/lib/knowledge/videoExtractor';

const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB (Vercel serverless safe)
const MAX_TEXT_CHARS = 14_000;
const MEDIA_EXTS = ['.mp4', '.mp3', '.m4a', '.wav', '.webm', '.ogg'];

const distilledSchema = z.object({
  title: z.string().min(2).max(200),
  titleAr: z.string().min(2).max(200),
  assetScope: z.enum(['XAUUSD', 'BTCUSDT', 'ALL']),
  regimeScope: z.enum(['TRENDING', 'RANGING', 'VOLATILITY_SHOCK', 'ALL']),
  priority: z.number().min(1).max(100),
  rules: z
    .union([z.string(), z.array(z.string())])
    .transform((v) => (Array.isArray(v) ? v.join('\n') : v))
    .pipe(z.string().min(15).max(5000)),
  summaryAr: z.string().min(5).max(800),
  summaryEn: z.string().min(5).max(800),
  keyConcepts: z.array(z.string()).max(10).optional(),
});

const SYSTEM_PROMPT = [
  'You are a senior institutional Gold (XAUUSD) & Bitcoin (BTCUSDT) Smart Money Concepts (SMC) educator.',
  'Extract an actionable, numbered trading strategy playbook from the provided book excerpt / trading document.',
  'Reply with ONLY a single valid JSON object (no markdown fences, no commentary) using exact keys:',
  '{',
  '  "title": string (concise English name, max 80 chars),',
  '  "titleAr": string (concise Arabic name, max 80 chars),',
  '  "assetScope": "XAUUSD" | "BTCUSDT" | "ALL",',
  '  "regimeScope": "TRENDING" | "RANGING" | "VOLATILITY_SHOCK" | "ALL",',
  '  "priority": number (integer 78..95),',
  '  "rules": string (numbered 1..6: 1. Market Context, 2. Entry Trigger, 3. Confirmation Filter, 4. Stop Loss & Invalidation, 5. Take Profit & Management, 6. Skip Conditions),',
  '  "summaryAr": string (2 crisp Arabic sentences),',
  '  "summaryEn": string (2 crisp English sentences),',
  '  "keyConcepts": string[] (2-6 concise tags)',
  '}',
  'Stay strictly faithful to the document content.',
].join('\n');

export async function POST(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_FILE_BYTES + 256 * 1024) {
    return NextResponse.json(
      {
        ok: false,
        errorAr: 'حجم الملف يتجاوز الحد المسموح (4 ميجابايت).',
        errorEn: 'File size exceeds the 4 MB limit.',
      },
      { status: 413 },
    );
  }

  try {
    const form = await request.formData();
    const file = form.get('file');
    const extraNotes = String(form.get('extraNotes') ?? '').trim().slice(0, 4000);

    if (!(file instanceof File)) {
      return NextResponse.json(
        {
          ok: false,
          errorAr: 'يرجى اختيار ملف PDF أو TXT أو MD أولاً.',
          errorEn: 'Please select a PDF, TXT, or MD file first.',
        },
        { status: 400 },
      );
    }

    const rawName = file.name || 'document';
    const name = rawName.replace(/[\r\n\t\0]/g, '').slice(0, 240) || 'document';
    const lower = name.toLowerCase();
    const isMedia = MEDIA_EXTS.some((ext) => lower.endsWith(ext));
    const allowed =
      isMedia ||
      lower.endsWith('.pdf') ||
      lower.endsWith('.txt') ||
      lower.endsWith('.md');

    if (!allowed) {
      return NextResponse.json(
        {
          ok: false,
          errorAr: 'الصيغ المدعومة: PDF / TXT / MD وملفات الفيديو/الصوت MP4 / MP3 / M4A / WAV / WEBM / OGG.',
          errorEn: 'Supported formats: PDF, TXT, MD, and audio/video MP4, MP3, M4A, WAV, WEBM, OGG.',
        },
        { status: 400 },
      );
    }

    if (file.size === 0 || file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        {
          ok: false,
          errorAr: 'حجم الملف يجب أن يكون بين 1 بايت و 4 ميجابايت.',
          errorEn: 'File size must be under 4 MB.',
        },
        { status: 400 },
      );
    }

    let extracted = '';
    let pages = 1;

    if (isMedia) {
      const groqKey = process.env.GROQ_API_KEY;
      if (!groqKey) {
        return NextResponse.json(
          {
            ok: false,
            errorAr: 'تفريغ الفيديو/الصوت يتطلب GROQ_API_KEY مفعّل.',
            errorEn: 'Audio/video transcription requires GROQ_API_KEY.',
          },
          { status: 503 },
        );
      }
      const wForm = new FormData();
      wForm.append('file', file, name);
      wForm.append('model', 'whisper-large-v3-turbo');
      wForm.append('response_format', 'json');
      const wRes = await fetch(
        'https://api.groq.com/openai/v1/audio/transcriptions',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${groqKey}` },
          body: wForm,
          signal: AbortSignal.timeout(25_000),
          cache: 'no-store',
        },
      );
      if (!wRes.ok) {
        const wErr = await wRes.text().catch(() => '');
        return NextResponse.json(
          {
            ok: false,
            errorAr: `تعذر تفريغ الصوت عبر Whisper (HTTP ${wRes.status}).`,
            errorEn: `Whisper transcription failed (HTTP ${wRes.status}): ${wErr.slice(0, 120)}`,
          },
          { status: 502 },
        );
      }
      const wJson = (await wRes.json()) as { text?: string };
      extracted = String(wJson.text ?? '').replace(/\s+/g, ' ').trim();
    } else if (lower.endsWith('.pdf')) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const isPdfMagic =
        bytes.length >= 4 &&
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46;
      if (!isPdfMagic) {
        return NextResponse.json(
          {
            ok: false,
            errorAr: 'الملف المرفوع ليس PDF صالحاً.',
            errorEn: 'Uploaded file is not a valid PDF document.',
          },
          { status: 400 },
        );
      }
      const res = await extractText(bytes, { mergePages: true });
      pages = res.totalPages ?? 1;
      extracted = String(res.text ?? '').replace(/\s+/g, ' ').trim();
    } else {
      extracted = (await file.text()).replace(/\s+/g, ' ').trim();
    }

    const combined = `${extracted}\n${extraNotes}`.trim();
    if (combined.length < 30) {
      return NextResponse.json(
        {
          ok: false,
          needsText: true,
          errorAr: isMedia
            ? 'لم يُلتقط كلام واضح كافٍ من المقطع الصوتي/الفيديو. تأكد من جودة الصوت أو الصق النقاط الأساسية.'
            : lower.endsWith('.pdf')
              ? 'ملف PDF هذا يبدو كصور ممسوحة بدون نص قابل للاستخراج. الصق النقاط الأساسية في الملاحظات أو استخدم قراءة الصور في "اسأل AI".'
              : 'محتوى الملف النصي قصير جداً لاستخراج استراتيجية. أضف المزيد من التفاصيل أو الملاحظات.',
          errorEn: isMedia
            ? 'No clear spoken speech could be transcribed from this media file. Check audio quality or paste key rules.'
            : lower.endsWith('.pdf')
              ? 'This PDF appears to be scanned images without extractable text. Paste key points or use Chart Vision in Ask AI.'
              : 'Text file content is too short to distill a strategy. Add more detail or notes.',
        },
        { status: 422 },
      );
    }

    const trimmed = combined.slice(0, MAX_TEXT_CHARS);
    const wordCount = trimmed.split(/\s+/).length;

    const groqKey = process.env.GROQ_API_KEY;
    const nvidiaKey = process.env.NVIDIA_API_KEY;
    const candidates = [
      groqKey
        ? {
            provider: 'groq' as const,
            model: 'openai/gpt-oss-120b',
            baseUrl: 'https://api.groq.com/openai/v1',
            apiKey: groqKey,
            expectJson: true,
            useMaxCompletionTokensField: true,
            extraBody: undefined,
          }
        : null,
      nvidiaKey
        ? {
            provider: 'nvidia' as const,
            model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
            baseUrl: 'https://integrate.api.nvidia.com/v1',
            apiKey: nvidiaKey,
            expectJson: false,
            useMaxCompletionTokensField: false,
            extraBody: { chat_template_kwargs: { enable_thinking: false } },
          }
        : null,
    ].filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (candidates.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          errorAr: 'لا يوجد مزود ذكاء اصطناعي مفعل.',
          errorEn: 'No live AI provider configured.',
        },
        { status: 503 },
      );
    }

    const userPrompt = [
      `DOCUMENT_NAME: ${name}`,
      `TOTAL_PAGES: ${pages}`,
      `DOCUMENT_CONTENT:\n${trimmed}`,
    ].join('\n\n');

    let lastErr = 'Extraction distillation failed';
    for (const c of candidates) {
      const res = await callOpenAiCompatibleChat({
        baseUrl: c.baseUrl,
        apiKey: c.apiKey,
        model: c.model,
        systemPrompt: SYSTEM_PROMPT,
        userPrompt,
        maxCompletionTokens: 2200,
        expectJson: c.expectJson,
        useMaxCompletionTokensField: c.useMaxCompletionTokensField,
        extraBody: c.extraBody,
        timeoutMs: 28_000,
      });

      if (!res.ok || !res.text) {
        lastErr = `${c.provider}/${c.model}: ${res.errorMessage ?? 'empty'}`;
        continue;
      }

      try {
        const parsed = distilledSchema.safeParse(
          JSON.parse(extractJsonObject(res.text)),
        );
        if (!parsed.success) {
          lastErr = `${c.provider}/${c.model}: invalid JSON schema`;
          continue;
        }
        if (detectPlaceholderRules(parsed.data.rules)) {
          lastErr = `${c.provider}/${c.model}: rejected generic placeholder rules`;
          continue;
        }
        return NextResponse.json({
          ok: true,
          provider: c.provider,
          model: isMedia ? `whisper-large-v3-turbo+${c.model}` : c.model,
          latencyMs: res.latencyMs,
          fileMeta: {
            name,
            pages,
            wordCount,
            kind: isMedia ? 'audio_video_whisper' : 'document',
          },
          strategy: {
            title: parsed.data.title.trim().slice(0, 160),
            titleAr: parsed.data.titleAr.trim().slice(0, 160),
            sourceType: isMedia ? ('video' as const) : ('book' as const),
            sourceRef: name.slice(0, 240),
            assetScope: parsed.data.assetScope,
            regimeScope: parsed.data.regimeScope,
            priority: Math.round(
              Math.min(100, Math.max(1, parsed.data.priority)),
            ),
            rules: parsed.data.rules.trim().slice(0, 3800),
            summaryAr: parsed.data.summaryAr.trim(),
            summaryEn: parsed.data.summaryEn.trim(),
            keyConcepts: parsed.data.keyConcepts ?? [],
          },
        });
      } catch (err) {
        lastErr = `${c.provider}/${c.model}: ${err instanceof Error ? err.message : 'parse error'}`;
      }
    }

    return NextResponse.json(
      {
        ok: false,
        errorAr: `تعذر تحليل الملف بالذكاء (${lastErr}).`,
        errorEn: `Could not distill file (${lastErr}).`,
      },
      { status: 502 },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'File processing error';
    return NextResponse.json(
      {
        ok: false,
        errorAr: `خطأ أثناء قراءة الملف: ${msg}`,
        errorEn: `File error: ${msg}`,
      },
      { status: 422 },
    );
  }
}
