import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isAllowedEmail } from '@/lib/auth/allowlist';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createServerSupabaseClient } from '@/lib/supabase/server';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: Request) {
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

  const normalizedEmail = parsed.data.email.trim().toLowerCase();

  // Strictly block any email other than the single authorized owner account
  if (!isAllowedEmail(normalizedEmail)) {
    return NextResponse.json(
      {
        error: 'هذا الحساب غير مصرح له بالدخول',
        errorEn: 'This account is not authorized',
      },
      { status: 403 },
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        error: 'نظام الدخول غير مُهيأ بعد',
        errorEn: 'Authentication service is not configured',
      },
      { status: 503 },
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

  if (error || !data.user) {
    return NextResponse.json(
      {
        error: 'بيانات الدخول غير صحيحة',
        errorEn: 'Invalid email or password',
      },
      { status: 401 },
    );
  }

  if (!isAllowedEmail(data.user.email)) {
    await supabase.auth.signOut();
    return NextResponse.json(
      {
        error: 'هذا الحساب غير مصرح له بالدخول',
        errorEn: 'This account is not authorized',
      },
      { status: 403 },
    );
  }

  return NextResponse.json({
    ok: true,
    user: { email: data.user.email },
  });
}
