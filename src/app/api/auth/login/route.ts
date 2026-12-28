import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isAllowedEmail } from '@/lib/auth/allowlist';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createServerSupabaseClient } from '@/lib/supabase/server';

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(256),
});

const RATE_WINDOW_MS = 5 * 60_000;
const RATE_MAX_ATTEMPTS = 15;
const attemptsByIp = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  if (attemptsByIp.size > 500) attemptsByIp.clear();
  const list = (attemptsByIp.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (list.length >= RATE_MAX_ATTEMPTS) {
    attemptsByIp.set(ip, list);
    return true;
  }
  list.push(now);
  attemptsByIp.set(ip, list);
  return false;
}

export async function POST(request: Request) {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip')?.trim() ||
    'unknown';
  if (isRateLimited(ip)) {
    return NextResponse.json(
      {
        error: 'محاولات كثيرة جداً — انتظر بضع دقائق وحاول مرة أخرى',
        errorEn: 'Too many login attempts — please try again shortly',
      },
      { status: 429 },
    );
  }

  const raw = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(raw);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'أدخل البريد الإلكتروني وكلمة المرور بشكل صحيح',
        errorEn: 'Please enter a valid email and password',
      },
      { status: 400 },
    );
  }

  // Check service configuration before email allowlist to prevent enumeration
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        error: 'نظام الدخول غير مُهيأ بعد',
        errorEn: 'Authentication service is not configured',
      },
      { status: 503 },
    );
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();

  // Uniform 401 prevents account enumeration oracle
  if (!isAllowedEmail(normalizedEmail)) {
    return NextResponse.json(
      {
        error: 'بيانات الدخول غير صحيحة',
        errorEn: 'Invalid email or password',
      },
      { status: 401 },
    );
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json(
      {
        error: 'تعذر الاتصال بنظام الدخول',
        errorEn: 'Authentication client unavailable',
      },
      { status: 503 },
    );
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password: parsed.data.password,
  });

  if (error || !data.user || !isAllowedEmail(data.user.email)) {
    if (data.user && !isAllowedEmail(data.user.email)) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    }
    return NextResponse.json(
      {
        error: 'بيانات الدخول غير صحيحة',
        errorEn: 'Invalid email or password',
      },
      { status: 401 },
    );
  }

  attemptsByIp.delete(ip);
  return NextResponse.json({
    ok: true,
    user: { email: data.user.email },
  });
}
