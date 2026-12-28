import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthorizedUser } from '@/lib/auth/routeGuard';

const bodySchema = z.object({
  text: z.string().min(1).max(2000),
});

export async function GET() {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  return NextResponse.json({
    configured: Boolean(
      process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID,
    ),
  });
}

export async function POST(request: Request) {
  const auth = await requireAuthorizedUser();
  if (!auth.ok) return auth.response;

  const raw = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'Invalid text' }, { status: 400 });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    return NextResponse.json(
      { ok: false, configured: false, error: 'Telegram alerts are not configured' },
      { status: 503 },
    );
  }

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: parsed.data.text,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8_000),
      },
    );
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, configured: true, status: res.status, error: 'Telegram delivery failed' },
        { status: 502 },
      );
    }
    return NextResponse.json({ ok: true, configured: true, status: res.status });
  } catch {
    return NextResponse.json(
      { ok: false, configured: true, error: 'Telegram delivery failed' },
      { status: 502 },
    );
  }
}
