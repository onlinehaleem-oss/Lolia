import { GoogleGenAI } from '@google/genai';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';
import {
  callOpenAiCompatibleChat,
  extractJsonObject,
  findModelOption,
  type AiProviderId,
} from '@/lib/ai/providers';
import {
  detectPlaceholderRules,
  detectVideoPlatform,
  extractVideoContent,
  isAllowedTikTokMediaUrl,
  type ExtractedVideoInfo,
} from '@/lib/knowledge/videoExtractor';

export const maxDuration = 60;

const MAX_TIKTOK_MEDIA_BYTES = 12 * 1024 * 1024;
const MAX_GEMINI_INLINE_VIDEO_BYTES = 6 * 1024 * 1024;

function sanitizeVideoForResponse(
  video: ExtractedVideoInfo,
): Omit<
  ExtractedVideoInfo,
  'mediaVideoUrl' | 'mediaAudioUrl' | 'mediaAudioIsOriginal' | 'mediaSizeBytes'
> {
  const {
    mediaVideoUrl: _v,
    mediaAudioUrl: _a,
    mediaAudioIsOriginal: _o,
    mediaSizeBytes: _s,
    ...publicVideo
  } = video;
  void _v;
  void _a;
  void _o;
  void _s;
  return publicVideo;
}

async function downloadCappedTikTokMedia(
  startUrl: string,
  maxBytes: number,
  timeoutMs = 12_000,
): Promise<{ buffer: Uint8Array; contentType: string } | null> {
  let current = startUrl;
  let res: Response | null = null;

  for (let hop = 0; hop < 3; hop++) {
    if (!isAllowedTikTokMediaUrl(current)) return null;
    res = await fetch(current, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'video/mp4,audio/mpeg,audio/*;q=0.9,*/*;q=0.5',
      },
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return null;
      const nextUrl = new URL(loc, current).toString();
      if (!isAllowedTikTokMediaUrl(nextUrl)) return null;
      current = nextUrl;
      continue;
    }
    break;
  }

  if (!res || !res.ok) return null;
  const contentLength = Number(res.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return null;
  }

  const reader = res.body?.getReader();
  if (!reader) return null;

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }

  if (total === 0) return null;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const ch of chunks) {
    merged.set(ch, offset);
    offset += ch.byteLength;
  }
  const contentType = res.headers.get('content-type') ?? 'application/octet-stream';
  return { buffer: merged, contentType };
}

async function transcribeUrlWithGroqWhisper(
  mediaUrl: string,
  groqKey: string,
): Promise<string> {
  if (!isAllowedTikTokMediaUrl(mediaUrl)) return '';
  const wForm = new FormData();
  wForm.append('url', mediaUrl);
  wForm.append('model', 'whisper-large-v3-turbo');
  wForm.append('response_format', 'json');

  const wRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${groqKey}` },
    body: wForm,
    signal: AbortSignal.timeout(22_000),
    cache: 'no-store',
  });
  if (!wRes.ok) return '';
  const wJson = (await wRes.json()) as { text?: string };
  return String(wJson.text ?? '').replace(/\s+/g, ' ').trim();
}

async function transcribeBufferWithGroqWhisper(
  buffer: Uint8Array,
  filename: string,
  mimeType: string,
  groqKey: string,
): Promise<string> {
  const safeArrayBuf = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
  const wForm = new FormData();
  wForm.append('file', new Blob([safeArrayBuf], { type: mimeType }), filename);
  wForm.append('model', 'whisper-large-v3-turbo');
  wForm.append('response_format', 'json');

  const wRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${groqKey}` },
    body: wForm,
    signal: AbortSignal.timeout(22_000),
    cache: 'no-store',
  });
  if (!wRes.ok) return '';
  const wJson = (await wRes.json()) as { text?: string };
  return String(wJson.text ?? '').replace(/\s+/g, ' ').trim();
}

const requestSchema = z.object({
  url: z.string().url().max(600),
  extraNotes: z.string().max(6000).optional(),
  provider: z
    .enum(['groq', 'nvidia', 'gemini', 'opencode', 'custom', 'deterministic'])
    .optional(),
  model: z.string().max(120).optional(),
});

const distilledStrategySchema = z.object({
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
  'CRITICAL RULES:',
  '- Extract SPECIFIC concrete details: exact timeframes (e.g. 1H, 15m, 5m), exact indicators (or explicitly state "Naked charts / zero indicators"), exact patterns/drawings, exact entry trigger, exact SL placement, exact TP/R:R target, and exact skip/invalidation rules.',
  '- FORBIDDEN placeholder phrasing: NEVER write "presented in the video", "outlined by the presenter", "instructed in the tutorial", "as shown in the video", or "follow the video to".',
  '- Base rules strictly on actual video audio, visuals, transcript, or user notes. Do NOT fabricate claims unrelated to the source.',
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
      extraBody: { chat_template_kwargs: { enable_thinking: false } },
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
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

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
  if (provider === 'deterministic') {
    return NextResponse.json(
      {
        ok: false,
        errorAr: 'تحليل الروابط يتطلب نموذج ذكاء اصطناعي فعّال (وليس المحرك المحلي).',
        errorEn: 'URL distillation requires a live AI model (not deterministic mode).',
      },
      { status: 400 },
    );
  }
  if (provider && model && provider !== 'custom' && !findModelOption(provider, model)) {
    return NextResponse.json(
      {
        ok: false,
        errorAr: 'النموذج المختار غير مدعوم.',
        errorEn: 'Selected AI model is not in the allowed catalog.',
      },
      { status: 400 },
    );
  }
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

    // 0. Automatic TikTok Audio/Video Transcription (Groq Whisper direct URL fast path -> buffer fallback -> Gemini inline video)
    if (
      platform === 'tiktok' &&
      video.transcript.length < 120 &&
      (video.mediaVideoUrl || video.mediaAudioUrl)
    ) {
      const preferAudioFirst = Boolean(
        video.mediaAudioIsOriginal ||
          (video.mediaSizeBytes && video.mediaSizeBytes > MAX_TIKTOK_MEDIA_BYTES),
      );
      const mediaCandidates: Array<{
        url: string;
        kind: 'mp4' | 'mp3';
        filename: string;
        mime: string;
      }> = [];
      const pushVideo = () => {
        if (video.mediaVideoUrl) {
          mediaCandidates.push({
            url: video.mediaVideoUrl,
            kind: 'mp4',
            filename: 'tiktok.mp4',
            mime: 'video/mp4',
          });
        }
      };
      const pushAudio = () => {
        if (video.mediaAudioUrl) {
          mediaCandidates.push({
            url: video.mediaAudioUrl,
            kind: 'mp3',
            filename: 'tiktok.mp3',
            mime: 'audio/mpeg',
          });
        }
      };
      if (preferAudioFirst) {
        pushAudio();
        pushVideo();
      } else {
        pushVideo();
        pushAudio();
      }

      const groqKey = process.env.GROQ_API_KEY;

      // 0a. Fast path: let Groq's US servers fetch & transcribe the allowlisted TikTok CDN URL directly
      if (groqKey) {
        for (const cand of mediaCandidates) {
          try {
            const tx = await transcribeUrlWithGroqWhisper(cand.url, groqKey);
            if (tx.length >= 40) {
              video.transcript = tx.slice(0, 12_000);
              video.wordCount = `${video.title} ${video.description} ${video.transcript}`
                .trim()
                .split(/\s+/)
                .filter(Boolean).length;
              video.quality = 'full_transcript';
              break;
            }
          } catch {
            // Try next candidate or buffer fallback below
          }
        }
      }

      // 0b. Fallback: download capped media & upload buffer to Whisper / Gemini inline video
      let downloadedMp4: Uint8Array | null = null;
      if (video.transcript.length < 40) {
        for (const cand of mediaCandidates) {
          try {
            const dl = await downloadCappedTikTokMedia(
              cand.url,
              MAX_TIKTOK_MEDIA_BYTES,
              12_000,
            );
            if (!dl) continue;
            if (cand.kind === 'mp4' && dl.buffer.byteLength <= MAX_GEMINI_INLINE_VIDEO_BYTES) {
              downloadedMp4 = dl.buffer;
            }
            if (groqKey) {
              const tx = await transcribeBufferWithGroqWhisper(
                dl.buffer,
                cand.filename,
                cand.mime,
                groqKey,
              );
              if (tx.length >= 40) {
                video.transcript = tx.slice(0, 12_000);
                video.wordCount = `${video.title} ${video.description} ${video.transcript}`
                  .trim()
                  .split(/\s+/)
                  .filter(Boolean).length;
                video.quality = 'full_transcript';
                break;
              }
            }
          } catch {
            // Try next media candidate
          }
        }
      }

      // If silent/text-only chart clip (or Whisper unavailable), try Gemini Helium inline MP4
      if (
        video.transcript.length < 40 &&
        downloadedMp4 &&
        process.env.GEMINI_API_KEY
      ) {
        const gemStart = Date.now();
        try {
          const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
          const promptParts = [
            DISTILL_SYSTEM_PROMPT,
            'Watch and listen to this FULL TikTok trading clip (spoken audio and on-screen chart drawings/text).',
            video.title ? `VIDEO_TITLE: ${video.title}` : null,
            video.author ? `AUTHOR: ${video.author}` : null,
            notesClean ? `USER_ADDITIONAL_NOTES:\n${notesClean}` : null,
          ]
            .filter(Boolean)
            .join('\n\n');

          const interaction = await Promise.race([
            ai.interactions.create({
              model: 'gemini-helium',
              input: [
                { type: 'text', text: promptParts },
                {
                  type: 'video',
                  data: Buffer.from(downloadedMp4).toString('base64'),
                  mime_type: 'video/mp4',
                },
              ],
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('Gemini TikTok video timeout')), 25_000),
            ),
          ]);
          const rawText = interaction.output_text ?? '';
          if (rawText.trim()) {
            const obj = JSON.parse(extractJsonObject(rawText));
            const validated = distilledStrategySchema.safeParse(obj);
            if (validated.success && !detectPlaceholderRules(validated.data.rules)) {
              return NextResponse.json({
                ok: true,
                needsNotes: false,
                provider: 'gemini',
                model: 'gemini-helium',
                latencyMs: Date.now() - gemStart,
                video: sanitizeVideoForResponse({
                  ...video,
                  quality: 'full_video_multimodal' as const,
                }),
                strategy: {
                  title: validated.data.title.trim().slice(0, 160),
                  titleAr: validated.data.titleAr.trim().slice(0, 160),
                  sourceType: 'video' as const,
                  sourceRef: video.canonicalUrl.slice(0, 600),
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
            }
          }
        } catch {
          // Fall through cleanly to normal gate below
        }
      }
    }

    // 1. Primary YouTube Path: Native Multimodal Video Watching via Gemini Helium (Audio + Visual Charts)
    // Runs on Google servers directly -> immune to Vercel cloud IP caption blocks!
    if (platform === 'youtube' && process.env.GEMINI_API_KEY) {
      const gemStart = Date.now();
      try {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const promptParts = [
          DISTILL_SYSTEM_PROMPT,
          'Watch and listen to the FULL YouTube video (both spoken audio and all on-screen chart drawings/markups/examples).',
          video.title ? `VIDEO_TITLE: ${video.title}` : null,
          video.author ? `AUTHOR: ${video.author}` : null,
          notesClean ? `USER_ADDITIONAL_NOTES:\n${notesClean}` : null,
        ]
          .filter(Boolean)
          .join('\n\n');

        const interaction = await Promise.race([
          ai.interactions.create({
            model: 'gemini-helium',
            input: [
              { type: 'text', text: promptParts },
              { type: 'video', uri: video.canonicalUrl },
            ],
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Gemini video timeout')), 25_000),
          ),
        ]);
        const rawText = interaction.output_text ?? '';
        if (rawText.trim()) {
          const obj = JSON.parse(extractJsonObject(rawText));
          const validated = distilledStrategySchema.safeParse(obj);
          if (validated.success && !detectPlaceholderRules(validated.data.rules)) {
            return NextResponse.json({
              ok: true,
              needsNotes: false,
              provider: 'gemini',
              model: 'gemini-helium',
              latencyMs: Date.now() - gemStart,
              video: sanitizeVideoForResponse({
                ...video,
                quality: 'full_video_multimodal' as const,
              }),
              strategy: {
                title: validated.data.title.trim().slice(0, 160),
                titleAr: validated.data.titleAr.trim().slice(0, 160),
                sourceType: 'video' as const,
                sourceRef: video.canonicalUrl.slice(0, 600),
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
          }
        }
      } catch {
        // Fall through cleanly to transcript/notes distillation path below
      }
    }

    // 2. Anti-Hallucination Gate: NEVER run text LLM on a bare title with no real transcript/notes!
    const minTranscriptLen = platform === 'tiktok' ? 80 : 250;
    const hasRealTranscript = video.transcript.length >= minTranscriptLen;
    const hasRealNotes = notesClean.length >= 60;
    const hasSubstantiveDesc =
      video.description.length >= 300 &&
      /(entry|stop|tp|sl|fvg|order block|choch|bos|ema|rsi|liquidity|scalp|swing|strategy|دخول|ستوب|وقف|هدف)/i.test(
        video.description,
      );

    if (!hasRealTranscript && !hasRealNotes && !hasSubstantiveDesc) {
      return NextResponse.json({
        ok: false,
        needsNotes: true,
        video: sanitizeVideoForResponse(video),
        errorAr:
          platform === 'tiktok'
            ? 'تم التعرف على رابط TikTok، لكن المنصة لم تعرض النص المنطوق لهذا الفيديو. حمّل المقطع/الصوت في تبويب (فيديو · صوت) لتفريغه عبر Whisper، أو الصق ملخص الاستراتيجية في الملاحظات (60+ حرف).'
            : 'لم يُتح تفريغ صوتي كافٍ لهذا الرابط ولم تنجح المشاهدة المباشرة الآن. الصق نص التفريغ أو أهم القواعد في الملاحظات (60+ حرف) أو ارفع المقطع في تبويب (فيديو · صوت) حتى لا يكتب الذكاء قواعد فارغة.',
        errorEn:
          platform === 'tiktok'
            ? 'TikTok did not expose spoken captions for this clip. Upload the video/audio in the PDF/Video-Audio tab (Groq Whisper) or paste 60+ chars of notes so rules stay accurate.'
            : 'No spoken transcript was exposed and direct video watching was unavailable. Paste transcript/rules in notes (60+ chars) or upload the clip in the Video/Audio tab to prevent fake placeholder rules.',
      });
    }

    const candidates = buildCandidates(provider, model);
    if (candidates.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          video: sanitizeVideoForResponse(video),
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
        if (detectPlaceholderRules(validated.data.rules)) {
          lastError = `${c.provider}/${c.model}: rejected generic placeholder rules`;
          continue;
        }

        return NextResponse.json({
          ok: true,
          needsNotes: false,
          provider: c.provider,
          model: c.model,
          latencyMs: res.latencyMs,
          video: sanitizeVideoForResponse(video),
          strategy: {
            title: validated.data.title.trim().slice(0, 160),
            titleAr: validated.data.titleAr.trim().slice(0, 160),
            sourceType: 'video' as const,
            sourceRef: video.canonicalUrl.slice(0, 600),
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
        video: sanitizeVideoForResponse(video),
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
