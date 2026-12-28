'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Cloud, Database, Loader2, Radio, Sparkles, X } from 'lucide-react';
import { BRAND, type Lang } from '@/config/brand';

interface HealthData {
  ok: boolean;
  services?: {
    btcFeed: string;
    goldFeed: string;
    groqAi?: string;
    nvidiaAi?: string;
    opencodeAi?: string;
    geminiAi: string;
    supabase: string;
    supabaseAdmin: string;
  };
}

interface OnlineStatusDrawerProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
}

export function OnlineStatusDrawer({
  open,
  onClose,
  lang,
}: OnlineStatusDrawerProps) {
  const isAr = lang === 'ar';
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointerDownOnBackdropRef = useRef(false);
  const [health, setHealth] = useState<HealthData | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) dialog.showModal();
      const controller = new AbortController();
      setLoading(true);
      setLoadError(false);
      void fetch('/api/health', { signal: controller.signal })
        .then(async (r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const d = (await r.json()) as HealthData;
          if (!d.ok || !d.services) throw new Error('Missing health details');
          if (!controller.signal.aborted) {
            setHealth(d);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setHealth(null);
            setLoadError(true);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
      return () => {
        controller.abort();
      };
    }
    if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const services = health?.services;
  const appHost = BRAND.appUrl.replace(/^https?:\/\//, '');

  const rows: Array<{
    icon: typeof Radio;
    title: string;
    state: 'loading' | 'error' | 'live' | 'fallback';
    note: string;
  }> = [
    {
      icon: Radio,
      title: isAr ? 'بيانات البيتكوين (BTCUSDT)' : 'Bitcoin Feed (BTCUSDT)',
      state: loading ? 'loading' : loadError || !services ? 'error' : 'live',
      note: isAr
        ? 'مجاني وفوري 24/7 بدون مفتاح API'
        : 'Free 24/7 real-time REST + WebSocket',
    },
    {
      icon: Radio,
      title: isAr ? 'بيانات الذهب (XAUUSD)' : 'Gold Feed (XAUUSD)',
      state: loading ? 'loading' : loadError || !services ? 'error' : 'live',
      note:
        services?.goldFeed === 'twelve-data-spot'
          ? isAr
            ? 'مربوط بـ Twelve Data Spot'
            : 'Connected to Twelve Data Spot'
          : isAr
            ? 'عقود الذهب المؤسسية COMEX (GC=F) مع خيار PAXG 24/7 لعطلة نهاية الأسبوع'
            : 'Institutional COMEX Gold Futures (GC=F) with PAXG 24/7 weekend toggle',
    },
    {
      icon: Sparkles,
      title: isAr ? 'محلل Groq AI السريع' : 'Groq AI Fast Inference',
      state: loading
        ? 'loading'
        : loadError || !services
          ? 'error'
          : services.groqAi === 'configured'
            ? 'live'
            : 'fallback',
      note:
        services?.groqAi === 'configured'
          ? isAr
            ? 'مفعل (GPT-OSS 120B / Qwen 3.8 27B / ALLaM)'
            : 'Active (GPT-OSS 120B / Qwen 3.8 27B / ALLaM)'
          : isAr
            ? 'غير مفعل — أضف GROQ_API_KEY'
            : 'Add GROQ_API_KEY to activate',
    },
    {
      icon: Sparkles,
      title: isAr ? 'بوابة NVIDIA NIM AI' : 'NVIDIA NIM AI Inference',
      state: loading
        ? 'loading'
        : loadError || !services
          ? 'error'
          : services.nvidiaAi === 'configured'
            ? 'live'
            : 'fallback',
      note:
        services?.nvidiaAi === 'configured'
          ? isAr
            ? 'مفعل (Nemotron 3.5 120B / Lightning 30B / GLM 5.3 / Qwen4)'
            : 'Active (Nemotron 3.5 120B / Lightning 30B / GLM 5.3 / Qwen4)'
          : isAr
            ? 'غير مفعل — أضف NVIDIA_API_KEY'
            : 'Add NVIDIA_API_KEY to activate',
    },
    {
      icon: Sparkles,
      title: isAr ? 'بوابة OpenCode AI' : 'OpenCode Console API',
      state: loading
        ? 'loading'
        : loadError || !services
          ? 'error'
          : services.opencodeAi === 'configured'
            ? 'live'
            : 'fallback',
      note:
        services?.opencodeAi === 'configured'
          ? isAr
            ? 'المفتاح موجود (الموديلات المجانية مقيدة بتطبيق OpenCode — الرصيد/BYOK يعمل خارجياً)'
            : 'Key configured (free models app-gated; credits/BYOK work externally)'
          : isAr
            ? 'غير مفعل — أضف OPENCODE_API_KEY'
            : 'Add OPENCODE_API_KEY to activate',
    },
    {
      icon: Sparkles,
      title: isAr ? 'تحليل Gemini AI' : 'Gemini AI Analyst',
      state: loading
        ? 'loading'
        : loadError || !services
          ? 'error'
          : services.geminiAi === 'configured'
            ? 'live'
            : 'fallback',
      note:
        services?.geminiAi === 'configured'
          ? isAr
            ? 'متصل بنموذج gemini-helium'
            : 'Connected to gemini-helium'
          : isAr
            ? 'يعمل بمحرك SMC الاحتياطي (أضف GEMINI_API_KEY لتفعيل AI)'
            : 'Using deterministic SMC fallback (add GEMINI_API_KEY)',
    },
    {
      icon: Database,
      title: isAr ? 'قاعدة بيانات Supabase' : 'Supabase Database',
      state: loading
        ? 'loading'
        : loadError || !services
          ? 'error'
          : services.supabase === 'configured'
            ? 'live'
            : 'fallback',
      note:
        services?.supabase === 'configured'
          ? isAr
            ? 'مربوط وجاهز لحفظ الصفقات والإشارات'
            : 'Connected for positions & signal logs'
          : isAr
            ? 'يحفظ الصفقات مؤقتاً في المتصفح (أضف مفاتيح Supabase)'
            : 'Saving trades locally in browser (add Supabase env vars)',
    },
  ];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="status-drawer-title"
      onClose={onClose}
      onPointerDown={(e) => {
        pointerDownOnBackdropRef.current = e.target === dialogRef.current;
      }}
      onClick={(e) => {
        if (pointerDownOnBackdropRef.current && e.target === dialogRef.current) onClose();
        pointerDownOnBackdropRef.current = false;
      }}
      className="status-dialog m-auto"
    >
      <div className="p-5">
        <div className="flex items-center justify-between border-b border-[#1e1e22] pb-3">
          <div className="flex items-center gap-2">
            <Cloud className="h-5 w-5 text-[#F5B82E]" />
            <h2 id="status-drawer-title" className="text-base font-bold text-white">
              {isAr
                ? 'حالة النظام والنشر أونلاين (Vercel + Supabase)'
                : 'Online Status & Vercel / Supabase Readiness'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#a1a1aa] transition hover:bg-[#1e1e22] hover:text-white cursor-pointer"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loadError && !loading && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span>
              {isAr
                ? 'تعذر قراءة حالة الخدمات من /api/health — تحقق من الاتصال أو تسجيل الدخول.'
                : 'Could not read service status from /api/health — check connection or sign in.'}
            </span>
          </div>
        )}

        <div className="mt-4 space-y-2.5">
          {rows.map((r) => {
            const Icon = r.icon;
            return (
              <div
                key={r.title}
                className="flex items-start justify-between gap-3 rounded-xl border border-[#1e1e22] bg-[#111113] p-3"
              >
                <div className="flex items-start gap-2.5">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#F5B82E]" />
                  <div>
                    <div className="text-sm font-bold text-white">{r.title}</div>
                    <div className="mt-0.5 text-xs text-[#a1a1aa]">{r.note}</div>
                  </div>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                    r.state === 'live'
                      ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                      : r.state === 'loading'
                        ? 'bg-zinc-500/15 text-zinc-300 ring-1 ring-zinc-500/30'
                        : r.state === 'error'
                          ? 'bg-red-500/15 text-red-300 ring-1 ring-red-500/30'
                          : 'bg-[#F5B82E]/15 text-[#F5B82E] ring-1 ring-[#F5B82E]/30'
                  }`}
                >
                  {r.state === 'loading' ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : r.state === 'error' ? (
                    <AlertCircle className="h-3 w-3" />
                  ) : (
                    <CheckCircle2 className="h-3 w-3" />
                  )}
                  {r.state === 'live'
                    ? isAr ? 'مفعل' : 'LIVE'
                    : r.state === 'loading'
                      ? isAr ? 'فحص...' : 'CHECKING'
                      : r.state === 'error'
                        ? isAr ? 'غير متصل' : 'ERROR'
                        : isAr ? 'احتياطي' : 'READY'}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-4 rounded-xl border border-[#26262b] bg-[#0a0a0c] p-3.5 text-xs text-[#d4d4d8]">
          <div className="font-bold text-[#F5B82E]">
            {isAr
              ? `روابط التشغيل السريع — ${appHost}:`
              : `Quick Deployment Links — ${appHost}:`}
          </div>
          <ol className="mt-2 list-decimal space-y-1.5 ps-5 leading-relaxed">
            <li>
              {isAr ? 'مستودع GitHub: ' : 'GitHub Repo: '}
              <a
                href={BRAND.githubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[#F5B82E] underline-offset-2 hover:underline"
              >
                {BRAND.githubUrl.replace(/^https?:\/\/github\.com\//, '')}
              </a>
            </li>
            <li>
              {isAr ? 'شغّل ملفات الترحيل في ' : 'Run migrations in '}
              <a
                href={`${BRAND.supabaseDashboardUrl}/sql/new`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[#F5B82E] underline-offset-2 hover:underline"
              >
                Supabase SQL Editor
              </a>
              <span className="mt-0.5 block font-mono text-[10px] text-[#a1a1aa]" dir="ltr">
                0001_init.sql · 0002_strategy_knowledge.sql · 0003_security_and_positions_hardening.sql
              </span>
            </li>
            <li>
              {isAr ? 'اعمل Import للمشروع وأضف المتغيرات في ' : 'Import & set env vars in '}
              <a
                href={BRAND.vercelDashboardUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[#F5B82E] underline-offset-2 hover:underline"
              >
                Vercel Dashboard
              </a>
            </li>
            <li>
              {isAr ? 'اربط الدومين ' : 'Attach custom domain '}
              <span className="font-mono text-white">{appHost}</span>
            </li>
          </ol>
        </div>
      </div>
    </dialog>
  );
}
