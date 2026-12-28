'use client';

import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Globe, Lock, ShieldCheck } from 'lucide-react';
import { BRAND, type Lang } from '@/config/brand';

export default function LoginPage() {
  const [lang, setLang] = useState<Lang>('ar');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [configWarning, setConfigWarning] = useState(false);

  const isAr = lang === 'ar';

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('error') === 'auth_unconfigured') {
        setConfigWarning(true);
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = isAr ? 'rtl' : 'ltr';
    document.title = isAr
      ? `${BRAND.name} — تسجيل الدخول الخاص`
      : `${BRAND.name} — Private Sign In`;
  }, [lang, isAr]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });

      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        errorEn?: string;
      };

      if (!res.ok || !body.ok) {
        setErrorMsg(
          isAr
            ? body.error || 'تعذر تسجيل الدخول'
            : body.errorEn || 'Sign in failed',
        );
        return;
      }

      window.location.assign('/');
    } catch {
      setErrorMsg(
        isAr
          ? 'حدث خطأ في الاتصال. حاول مرة أخرى.'
          : 'Network error. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060606] flex flex-col justify-between">
      {/* Top gold progress accent */}
      <div className="h-[3px] w-full bg-gradient-to-l from-[#ffd059] via-[#f5b82e] to-[#c9921c]" />

      {/* Top right/left language switch */}
      <div className="hero-glow flex-1 flex flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          <div className="mb-6 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#F5B82E] text-[#060606] shadow-[0_0_24px_rgba(245,184,46,0.35)]">
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5 fill-current"
                  aria-hidden="true"
                >
                  <path d="M12 2L20.5 12L12 22L3.5 12L12 2ZM12 6.6L7.4 12L12 17.4L16.6 12L12 6.6Z" />
                </svg>
              </div>
              <div className="flex flex-col leading-none">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-base font-bold tracking-[0.14em] text-white">
                    {BRAND.name}
                  </span>
                  <span className="rounded border border-[#2c2c32] bg-[#141416] px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-[#a1a1aa]">
                    {BRAND.modelTag}
                  </span>
                </div>
                <span className="mt-1 text-[10px] text-[#71717a]">
                  {isAr ? BRAND.taglineAr : BRAND.taglineEn}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
              className="flex items-center gap-1.5 rounded-lg border border-[#26262b] bg-[#0d0d0d] px-2.5 py-1.5 font-mono text-xs font-semibold text-[#F5B82E] transition hover:border-[#F5B82E]/60 cursor-pointer"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{isAr ? 'EN' : 'AR'}</span>
            </button>
          </div>

          <div
            className="card-luxury rounded-2xl p-6 sm:p-7"
            style={{ borderInlineStart: '3px solid #F5B82E' }}
          >
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#F5B82E]/40 bg-[#F5B82E]/10 px-3 py-1 text-[11px] font-bold text-[#F5B82E]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>
                {isAr
                  ? 'دخول خاص مصرح به فقط'
                  : 'Authorized Private Access Only'}
              </span>
            </div>

            <h1 className="mt-4 text-2xl font-extrabold text-white">
              {isAr ? 'تسجيل الدخول إلى ' : 'Sign in to '}
              <span className="text-[#F5B82E]">{BRAND.name}</span>
            </h1>
            <p className="mt-1.5 text-sm text-[#a1a1aa]">
              {isAr
                ? 'أدخل البريد الإلكتروني وكلمة المرور المصرح بهما للوصول إلى الرادار المباشر.'
                : 'Enter the authorized email and password to access the live radar.'}
            </p>

            {configWarning && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-amber-400/45 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold text-amber-200"
              >
                {isAr
                  ? 'خدمة المصادقة (Supabase) غير مهيّأة بعد. يرجى إضافة متغيرات البيئة المطلوبة.'
                  : 'Supabase authentication is not configured yet. Please set the required environment variables.'}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="mb-1.5 block text-xs font-semibold text-[#d4d4d8]"
                >
                  {isAr ? 'البريد الإلكتروني' : 'Email'}
                </label>
                <input
                  id="login-email"
                  type="email"
                  dir="ltr"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full rounded-xl border border-[#2c2c32] bg-[#0a0a0c] px-3.5 py-2.5 font-mono text-sm text-white placeholder-[#52525b] transition focus:border-[#F5B82E] focus:outline-none focus:ring-1 focus:ring-[#F5B82E]/40"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="mb-1.5 block text-xs font-semibold text-[#d4d4d8]"
                >
                  {isAr ? 'كلمة المرور' : 'Password'}
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full rounded-xl border border-[#2c2c32] bg-[#0a0a0c] px-3.5 py-2.5 pe-10 font-mono text-sm text-white placeholder-[#52525b] transition focus:border-[#F5B82E] focus:outline-none focus:ring-1 focus:ring-[#F5B82E]/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 end-0 flex items-center px-3 text-[#71717a] transition hover:text-[#F5B82E] cursor-pointer"
                    aria-label={
                      showPassword ? 'Hide password' : 'Show password'
                    }
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold text-red-300"
                >
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F5B82E] py-3 text-sm font-extrabold text-[#060606] shadow-[0_0_24px_rgba(245,184,46,0.22)] transition hover:bg-[#ffd059] disabled:opacity-60 cursor-pointer"
              >
                <Lock className="h-4 w-4" />
                <span>
                  {submitting
                    ? isAr
                      ? 'جارٍ التحقق...'
                      : 'Signing in...'
                    : isAr
                      ? 'تسجيل الدخول'
                      : 'Sign In'}
                </span>
              </button>
            </form>

            <div className="mt-5 flex items-center justify-center gap-2 border-t border-[#1e1e22] pt-4 text-[11px] text-[#71717a]">
              <Lock className="h-3 w-3 text-[#F5B82E]/80" />
              <span>
                {isAr
                  ? 'لا يتوفر تسجيل حسابات جديدة — حساب واحد مصرح به فقط'
                  : 'Registration disabled — single authorized account only'}
              </span>
            </div>
          </div>
        </div>
      </div>

      <footer className="mx-auto w-full max-w-6xl border-t border-[#16161a] px-4 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-mono font-semibold tracking-wider text-[#71717a]">
            {BRAND.name} · WIN WIN SITUATION
          </span>
          <span className="text-[#a1a1aa]">
            {isAr ? BRAND.disclaimerAr : BRAND.disclaimerEn}
          </span>
        </div>
      </footer>
    </div>
  );
}
