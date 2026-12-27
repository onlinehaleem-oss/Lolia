'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Cloud, Database, Radio, Sparkles, X } from 'lucide-react';
import type { Lang } from '@/config/brand';

interface HealthData {
  ok: boolean;
  services: {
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
  const [health, setHealth] = useState<HealthData | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
      void fetch('/api/health')
        .then((r) => r.json())
        .then((d: HealthData) => setHealth(d))
        .catch(() => setHealth(null));
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) {
      onClose();
    }
  };

  const rows = [
    {
      icon: Radio,
      title: isAr ? 'بيانات البيتكوين (BTCUSDT)' : 'Bitcoin Feed (BTCUSDT)',
      status: health?.services.btcFeed ?? 'binance-vision-live',
      ok: true,
      note: isAr
        ? 'مجاني وفوري 24/7 بدون مفتاح API'
        : 'Free 24/7 real-time REST + WebSocket',
    },
    {
      icon: Radio,
      title: isAr ? 'بيانات الذهب (XAUUSD)' : 'Gold Feed (XAUUSD)',
      status: health?.services.goldFeed ?? 'comex-gcf-institutional',
      ok: true,
      note:
        health?.services.goldFeed === 'twelve-data-spot'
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
      status: health?.services.groqAi ?? 'checking...',
      ok: health?.services.groqAi === 'configured',
      note:
        health?.services.groqAi === 'configured'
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
      status: health?.services.nvidiaAi ?? 'checking...',
      ok: health?.services.nvidiaAi === 'configured',
      note:
        health?.services.nvidiaAi === 'configured'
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
      status: health?.services.opencodeAi ?? 'checking...',
      ok: health?.services.opencodeAi === 'configured',
      note:
        health?.services.opencodeAi === 'configured'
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
      status: health?.services.geminiAi ?? 'checking...',
      ok: health?.services.geminiAi === 'configured',
      note:
        health?.services.geminiAi === 'configured'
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
      status: health?.services.supabase ?? 'checking...',
      ok: health?.services.supabase === 'configured',
      note:
        health?.services.supabase === 'configured'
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
      onClose={onClose}
      onClick={handleBackdropClick}
      className="status-dialog m-auto"
    >
      <div className="p-5">
        <div className="flex items-center justify-between border-b border-[#1e1e22] pb-3">
          <div className="flex items-center gap-2">
            <Cloud className="h-5 w-5 text-[#F5B82E]" />
            <h2 className="text-base font-bold text-white">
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
                    r.ok
                      ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                      : 'bg-[#F5B82E]/15 text-[#F5B82E] ring-1 ring-[#F5B82E]/30'
                  }`}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  {r.ok ? (isAr ? 'مفعل' : 'LIVE') : isAr ? 'احتياطي' : 'READY'}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-4 rounded-xl border border-[#26262b] bg-[#0a0a0c] p-3.5 text-xs text-[#d4d4d8]">
          <div className="font-bold text-[#F5B82E]">
            {isAr
              ? 'روابط التشغيل السريع — lolia.capsolu.com:'
              : 'Quick Deployment Links — lolia.capsolu.com:'}
          </div>
          <ol className="mt-2 list-decimal space-y-1.5 ps-5 leading-relaxed">
            <li>
              {isAr ? 'مستودع GitHub: ' : 'GitHub Repo: '}
              <a
                href="https://github.com/onlinehaleem-oss/Lolia"
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[#F5B82E] underline-offset-2 hover:underline"
              >
                onlinehaleem-oss/Lolia
              </a>
            </li>
            <li>
              {isAr
                ? 'شغّل supabase/migrations/0001_init.sql في '
                : 'Run supabase/migrations/0001_init.sql in '}
              <a
                href="https://supabase.com/dashboard/project/noatemyctojbrmeelgie/sql/new"
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[#F5B82E] underline-offset-2 hover:underline"
              >
                Supabase SQL Editor
              </a>
            </li>
            <li>
              {isAr ? 'اعمل Import للمشروع وأضف المتغيرات في ' : 'Import & set env vars in '}
              <a
                href="https://vercel.com/cupsdeeps-5405s-projects"
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[#F5B82E] underline-offset-2 hover:underline"
              >
                Vercel Dashboard
              </a>
            </li>
            <li>
              {isAr ? 'اربط الدومين ' : 'Attach custom domain '}
              <span className="font-mono text-white">lolia.capsolu.com</span>
            </li>
          </ol>
        </div>
      </div>
    </dialog>
  );
}
