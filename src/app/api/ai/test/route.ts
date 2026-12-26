import { GoogleGenAI } from '@google/genai';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  AI_MODEL_CATALOG,
  callOpenAiCompatibleChat,
  extractJsonObject,
  getConfiguredProviders,
  getDefaultSelection,
} from '@/lib/ai/providers';

const testSchema = z.object({
  provider: z.enum([
    'groq',
    'nvidia',
    'opencode',
    'gemini',
    'custom',
    'deterministic',
  ]),
  model: z.string().min(1).max(120),
});

export async function GET() {
  return NextResponse.json({
    providers: getConfiguredProviders(),
    defaultSelection: getDefaultSelection(),
    models: AI_MODEL_CATALOG,
  });
}

export async function POST(request: Request) {
  const raw = await request.json().catch(() => null);
  const parsed = testSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid test request', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { provider, model } = parsed.data;
  const testSys =
    'You are a connectivity test. Reply with ONLY valid JSON, no markdown.';
  const testUser =
    'Return ONLY JSON: {"ok":true,"verdict":"WAIT","ar":"متصل وجاهز للتحليل"}';

  if (provider === 'deterministic') {
    return NextResponse.json({
      ok: true,
      provider,
      model,
      statusCode: 200,
      latencyMs: 1,
      jsonValid: true,
      preview: 'محرك SMC المحلي يعمل فوراً بدون API خارجي',
      errorDetail: null,
    });
  }

  if (
    provider === 'groq' ||
    provider === 'nvidia' ||
    provider === 'opencode' ||
    provider === 'custom'
  ) {
    const apiKey =
      provider === 'groq'
        ? process.env.GROQ_API_KEY
        : provider === 'nvidia'
          ? process.env.NVIDIA_API_KEY
          : provider === 'opencode'
            ? process.env.OPENCODE_API_KEY
            : process.env.AI_CUSTOM_API_KEY;
    const baseUrl =
      provider === 'groq'
        ? 'https://api.groq.com/openai/v1'
        : provider === 'nvidia'
          ? 'https://integrate.api.nvidia.com/v1'
          : provider === 'opencode'
            ? 'https://opencode.ai/inference/openai/v1'
            : process.env.AI_CUSTOM_BASE_URL;

    if (!apiKey || !baseUrl) {
      return NextResponse.json({
        ok: false,
        provider,
        model,
        statusCode: 0,
        latencyMs: 0,
        jsonValid: false,
        preview: null,
        errorDetail: `${provider.toUpperCase()} API key is not configured on the server.`,
      });
    }

    const res = await callOpenAiCompatibleChat({
      baseUrl,
      apiKey,
      model,
      systemPrompt: testSys,
      userPrompt: testUser,
      maxCompletionTokens: 600,
      expectJson: provider === 'groq' && model !== 'allam-2-7b',
      useMaxCompletionTokensField: provider === 'groq',
      extraBody:
        provider === 'nvidia' && model.startsWith('nvidia/')
          ? { chat_template_kwargs: { enable_thinking: false } }
          : undefined,
      timeoutMs: provider === 'nvidia' ? 22_000 : 25_000,
    });

    if (!res.ok || !res.text) {
      const isNvidiaTimeout =
        provider === 'nvidia' &&
        res.statusCode === 0 &&
        /abort|timeout/i.test(res.errorMessage ?? '');
      const hint =
        provider === 'opencode' && res.statusCode === 429
          ? 'HTTP 429 — OpenCode free-tier models are gated to the official OpenCode app. Add OpenCode credits/BYOK, or select Groq (live & free).'
          : isNvidiaTimeout
            ? 'NVIDIA preview model timed out (cold/queued on NVIDIA NIM). Try Nemotron 3.5 Super 120B or Nemotron 3.5 Lightning 30B (live ~1–2s).'
            : res.errorMessage;
      return NextResponse.json({
        ok: false,
        provider,
        model,
        statusCode: res.statusCode,
        latencyMs: res.latencyMs,
        jsonValid: false,
        preview: null,
        errorDetail: hint,
      });
    }

    let jsonValid = false;
    let preview = res.text.trim().slice(0, 120);
    try {
      const obj = JSON.parse(extractJsonObject(res.text)) as { ar?: string };
      jsonValid = true;
      if (obj.ar) preview = obj.ar;
    } catch {
      jsonValid = false;
    }

    return NextResponse.json({
      ok: true,
      provider,
      model,
      statusCode: res.statusCode,
      latencyMs: res.latencyMs,
      jsonValid,
      preview,
      errorDetail: null,
    });
  }

  // Gemini test
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({
      ok: false,
      provider,
      model,
      statusCode: 0,
      latencyMs: 0,
      jsonValid: false,
      preview: null,
      errorDetail: 'GEMINI_API_KEY is not configured on the server.',
    });
  }

  const start = Date.now();
  try {
    const useVertex =
      apiKey.startsWith('AQ.') ||
      process.env.GOOGLE_GENAI_USE_VERTEXAI === 'true';
    let text: string | null | undefined;
    if (useVertex) {
      const ai = new GoogleGenAI({ vertexai: true, apiKey });
      const r = await ai.models.generateContent({
        model,
        contents: `${testSys}\n${testUser}`,
        config: { responseMimeType: 'application/json' },
      });
      text = r.text;
    } else {
      const ai = new GoogleGenAI({ apiKey });
      const r = await ai.interactions.create({
        model,
        input: `${testSys}\n${testUser}`,
      });
      text = r.output_text;
    }

    let jsonValid = false;
    let preview = (text ?? '').slice(0, 120);
    try {
      const obj = JSON.parse(extractJsonObject(text ?? '')) as { ar?: string };
      jsonValid = true;
      if (obj.ar) preview = obj.ar;
    } catch {
      jsonValid = false;
    }

    return NextResponse.json({
      ok: Boolean(text),
      provider,
      model,
      statusCode: 200,
      latencyMs: Date.now() - start,
      jsonValid,
      preview,
      errorDetail: text ? null : 'Empty response from Gemini',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gemini call failed';
    return NextResponse.json({
      ok: false,
      provider,
      model,
      statusCode: 403,
      latencyMs: Date.now() - start,
      jsonValid: false,
      preview: null,
      errorDetail: msg.slice(0, 220),
    });
  }
}
