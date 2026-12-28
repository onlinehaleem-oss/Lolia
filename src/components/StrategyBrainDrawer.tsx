'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileUp,
  FlaskConical,
  Link2,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Video,
  Wrench,
  X,
} from 'lucide-react';
import type { Lang } from '@/config/brand';
import type { AiProviderId } from '@/lib/ai/providers';
import type {
  AssetScope,
  RegimeScope,
  SourceType,
  StrategyModule,
} from '@/lib/knowledge/types';
import {
  detectVideoPlatform,
  type ExtractedVideoInfo,
} from '@/lib/knowledge/videoExtractor';
import { loadUiTabs, updateUiTabsClient } from '@/lib/prefs/viewPrefs';

interface StrategyBrainDrawerProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  dbReady: boolean;
  strategies: StrategyModule[];
  aiSelection?: { provider: AiProviderId; model: string };
  onToggleStrategy: (id: string, enabled: boolean) => void;
  onAddStrategy: (item: Omit<StrategyModule, 'id' | 'enabled' | 'builtin'>) => void;
  onDeleteStrategy: (id: string) => void;
  onTestStrategy?: (strategyId: string) => void;
}

interface AnalyzeUrlResponse {
  ok: boolean;
  needsNotes?: boolean;
  needsText?: boolean;
  provider?: string;
  model?: string;
  latencyMs?: number;
  video?: ExtractedVideoInfo;
  fileMeta?: { name: string; pages: number; wordCount: number; kind?: string };
  strategy?: {
    title: string;
    titleAr: string;
    sourceType: 'video' | 'book';
    sourceRef: string;
    assetScope: AssetScope;
    regimeScope: RegimeScope;
    priority: number;
    rules: string;
    summaryAr: string;
    summaryEn: string;
    keyConcepts: string[];
  };
  errorAr?: string;
  errorEn?: string;
}

const CLOUD_SYNC_SQL = `create table if not exists public.strategy_knowledge (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  title_ar text,
  source_type text not null default 'custom' check (source_type in ('skill', 'book', 'video', 'custom')),
  source_ref text,
  asset_scope text not null default 'ALL' check (asset_scope in ('XAUUSD', 'BTCUSDT', 'ALL')),
  regime_scope text not null default 'ALL' check (regime_scope in ('TRENDING', 'RANGING', 'VOLATILITY_SHOCK', 'ALL')),
  rules text not null,
  enabled boolean not null default true,
  priority smallint not null default 70 check (priority between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists strategy_knowledge_user_enabled_asset_idx
  on public.strategy_knowledge (user_id, enabled, asset_scope);
alter table public.strategy_knowledge enable row level security;
alter table public.strategy_knowledge force row level security;
create policy strategy_knowledge_select_own on public.strategy_knowledge for select to authenticated using ((select auth.uid()) = user_id);
create policy strategy_knowledge_insert_own on public.strategy_knowledge for insert to authenticated with check ((select auth.uid()) = user_id);
create policy strategy_knowledge_update_own on public.strategy_knowledge for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy strategy_knowledge_delete_own on public.strategy_knowledge for delete to authenticated using ((select auth.uid()) = user_id);`;

function sourceIcon(type: SourceType) {
  if (type === 'book') return BookOpen;
  if (type === 'video') return Video;
  return Wrench;
}

function qualityBadgeText(
  q: ExtractedVideoInfo['quality'] | undefined,
  isAr: boolean,
): string {
  if (q === 'full_video_multimodal')
    return isAr ? 'مشاهدة كاملة (صوت + شارت)' : 'Full Video (Audio + Charts)';
  if (q === 'full_transcript') return isAr ? 'تفريغ صوتي كامل' : 'Full Transcript';
  if (q === 'description_only') return isAr ? 'وصف الفيديو' : 'Video Caption';
  if (q === 'metadata_only') return isAr ? 'بيانات أساسية فقط' : 'Metadata Only';
  return isAr ? 'محدود' : 'Minimal';
}

export function StrategyBrainDrawer({
  open,
  onClose,
  lang,
  dbReady,
  strategies,
  aiSelection,
  onToggleStrategy,
  onAddStrategy,
  onDeleteStrategy,
  onTestStrategy,
}: StrategyBrainDrawerProps) {
  const isAr = lang === 'ar';
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointerDownOnBackdropRef = useRef(false);
  const analyzeAbortRef = useRef<AbortController | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [titleAr, setTitleAr] = useState('');
  const [sourceType, setSourceType] = useState<SourceType>('video');
  const [sourceRef, setSourceRef] = useState('');
  const [assetScope, setAssetScope] = useState<AssetScope>('XAUUSD');
  const [regimeScope, setRegimeScope] = useState<RegimeScope>('ALL');
  const [rules, setRules] = useState('');
  const [priority, setPriority] = useState(85);

  // YouTube / TikTok URL Analyzer & Book/PDF Upload state
  const [ingestMode, setIngestMode] = useState<'url' | 'file'>('url');
  const handleSelectIngestMode = (next: 'url' | 'file') => {
    analyzeAbortRef.current?.abort();
    analyzeAbortRef.current = null;
    setAnalyzing(false);
    setIngestMode(next);
    setAnalysisResult(null);
    updateUiTabsClient({ ingestMode: next });
  };
  useEffect(() => {
    setIngestMode(loadUiTabs().ingestMode);
  }, []);
  const [videoUrl, setVideoUrl] = useState('');
  const [extraNotes, setExtraNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] =
    useState<AnalyzeUrlResponse | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const detectedPlatform = useMemo(
    () => (videoUrl.trim() ? detectVideoPlatform(videoUrl) : null),
    [videoUrl],
  );

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) {
      analyzeAbortRef.current?.abort();
      analyzeAbortRef.current = null;
      setAnalyzing(false);
      d.close();
    }
  }, [open]);

  useEffect(() => {
    return () => {
      analyzeAbortRef.current?.abort();
    };
  }, []);

  const resetForm = () => {
    analyzeAbortRef.current?.abort();
    analyzeAbortRef.current = null;
    setAnalyzing(false);
    setFormError(null);
    setTitle('');
    setTitleAr('');
    setSourceRef('');
    setRules('');
    setVideoUrl('');
    setExtraNotes('');
    setSelectedFile(null);
    setAnalysisResult(null);
    setShowAdd(false);
  };

  const handleAnalyzeFile = async (fileOverride?: File) => {
    const file = fileOverride ?? selectedFile;
    if (!file) {
      setAnalysisResult({
        ok: false,
        errorAr: 'يرجى اختيار ملف PDF أو TXT أو MD أولاً.',
        errorEn: 'Please choose a PDF, TXT, or MD file first.',
      });
      return;
    }

    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    setAnalyzing(true);
    setAnalysisResult(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (extraNotes.trim()) fd.append('extraNotes', extraNotes.trim());

      const res = await fetch('/api/knowledge/analyze-file', {
        method: 'POST',
        body: fd,
        signal: controller.signal,
      });
      const data = (await res.json()) as AnalyzeUrlResponse;
      if (controller.signal.aborted) return;
      setAnalysisResult(data);

      if (data.ok && data.strategy) {
        setTitle(data.strategy.title);
        setTitleAr(data.strategy.titleAr);
        setSourceType(data.strategy.sourceType);
        setSourceRef(data.strategy.sourceRef);
        setAssetScope(data.strategy.assetScope);
        setRegimeScope(data.strategy.regimeScope);
        setPriority(data.strategy.priority);
        setRules(data.strategy.rules);
        setFormError(null);
      }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
      setAnalysisResult({
        ok: false,
        errorAr: 'حدث خطأ أثناء رفع وتحليل الملف.',
        errorEn: err instanceof Error ? err.message : 'Upload error',
      });
    } finally {
      if (analyzeAbortRef.current === controller) {
        analyzeAbortRef.current = null;
        setAnalyzing(false);
      }
    }
  };

  const handleAnalyzeUrl = async () => {
    const cleanUrl = videoUrl.trim();
    if (!cleanUrl || !detectedPlatform) {
      setAnalysisResult({
        ok: false,
        errorAr: 'يرجى لصق رابط YouTube أو TikTok صحيح أولاً.',
        errorEn: 'Please paste a valid YouTube or TikTok URL first.',
      });
      return;
    }

    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    setAnalyzing(true);
    setAnalysisResult(null);
    try {
      const res = await fetch('/api/knowledge/analyze-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          url: cleanUrl,
          extraNotes: extraNotes.trim() || undefined,
          provider: aiSelection?.provider,
          model: aiSelection?.model,
        }),
      });
      const data = (await res.json()) as AnalyzeUrlResponse;
      if (controller.signal.aborted) return;
      setAnalysisResult(data);

      if (data.ok && data.strategy) {
        setTitle(data.strategy.title);
        setTitleAr(data.strategy.titleAr);
        setSourceType('video');
        setSourceRef(data.strategy.sourceRef);
        setAssetScope(data.strategy.assetScope);
        setRegimeScope(data.strategy.regimeScope);
        setPriority(data.strategy.priority);
        setRules(data.strategy.rules);
        setFormError(null);
      } else if (data.video) {
        setSourceType('video');
        setSourceRef(data.video.canonicalUrl);
      }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
      setAnalysisResult({
        ok: false,
        errorAr: 'حدث خطأ أثناء الاتصال بخادم التحليل.',
        errorEn: err instanceof Error ? err.message : 'Network error',
      });
    } finally {
      if (analyzeAbortRef.current === controller) {
        analyzeAbortRef.current = null;
        setAnalyzing(false);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || rules.trim().length < 10) {
      setFormError(
        isAr
          ? 'يرجى إدخال اسم الاستراتيجية (EN) وقواعد لا تقل عن 10 أحرف.'
          : 'Please enter a strategy title and rules of at least 10 characters.',
      );
      return;
    }
    setFormError(null);
    onAddStrategy({
      title: title.trim(),
      titleAr: titleAr.trim() || title.trim(),
      sourceType,
      sourceRef: sourceRef.trim() || videoUrl.trim() || sourceType,
      assetScope,
      regimeScope,
      rules: rules.trim(),
      priority,
    });
    resetForm();
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(CLOUD_SYNC_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="brain-drawer-title"
      onClose={onClose}
      onPointerDown={(e) => {
        pointerDownOnBackdropRef.current = e.target === dialogRef.current;
      }}
      onClick={(e) => {
        if (pointerDownOnBackdropRef.current && e.target === dialogRef.current) onClose();
        pointerDownOnBackdropRef.current = false;
      }}
      className="status-dialog m-auto max-w-2xl"
    >
      <div className="max-h-[88dvh] overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-2 border-b border-[#1e1e22] pb-3">
          <div className="flex items-start gap-2.5">
            <Brain className="mt-0.5 h-5 w-5 shrink-0 text-[#F5B82E]" />
            <div>
              <h2 id="brain-drawer-title" className="text-base font-bold text-white">
                {isAr ? 'مكتبة الاستراتيجيات وعقل الذكاء' : 'Strategy Knowledge Brain'}
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#a1a1aa]">
                <span>
                  {dbReady
                    ? isAr
                      ? 'متصل بقاعدة بيانات Supabase لحفظ الكتب والفيديوهات'
                      : 'Synced with Supabase strategy_knowledge table'
                    : isAr
                      ? 'حفظ محلي مؤقت — فعّل المزامنة السحابية لحفظ دائم'
                      : 'Local browser storage — enable cloud sync for permanent save'}
                </span>
                {!dbReady && (
                  <span className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopySql()}
                      className="inline-flex items-center gap-1 rounded border border-[#F5B82E]/40 bg-[#F5B82E]/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#F5B82E] hover:bg-[#F5B82E]/20 cursor-pointer"
                    >
                      {copiedSql ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedSql
                        ? isAr
                          ? 'تم النسخ'
                          : 'Copied'
                        : isAr
                          ? 'نسخ SQL السحابي'
                          : 'Copy Cloud SQL'}
                    </button>
                    <a
                      href="https://supabase.com/dashboard/project/noatemyctojbrmeelgie/sql/new"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-mono text-[10px] text-sky-300 hover:underline"
                    >
                      Supabase
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#a1a1aa] hover:bg-[#1e1e22] hover:text-white cursor-pointer"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Action Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-[#d4d4d8]">
            {isAr
              ? `${strategies.filter((s) => s.enabled).length} استراتيجية مفعلة تُرسل مباشرة لمحلل AI الكبير`
              : `${strategies.filter((s) => s.enabled).length} active strategies injected into the Big AI Model`}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                handleSelectIngestMode('url');
                setSourceType('video');
                setShowAdd(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B82E] px-3 py-1.5 text-xs font-extrabold text-[#060606] hover:bg-[#ffd059] cursor-pointer"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>
                {isAr ? 'تحليل YouTube / TikTok' : 'Analyze YouTube / TikTok'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#2c2c32] bg-[#141416] px-2.5 py-1.5 text-xs font-semibold text-white hover:border-[#F5B82E]/50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isAr ? 'إضافة يدوية' : 'Manual'}</span>
            </button>
          </div>
        </div>

        {showAdd && (
          <form
            onSubmit={handleSubmit}
            className="mt-3 space-y-3 rounded-xl border border-[#F5B82E]/40 bg-[#101012] p-3.5"
          >
            {/* Smart YouTube/TikTok & Book/PDF Analyzer Box */}
            <div className="space-y-2.5 rounded-lg border border-[#26262d] bg-[#09090b] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 rounded-lg border border-[#24242b] bg-[#121216] p-0.5 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => handleSelectIngestMode('url')}
                    className={`rounded-md px-2 py-1 transition cursor-pointer ${
                      ingestMode === 'url'
                        ? 'bg-[#F5B82E] text-[#060606]'
                        : 'text-[#a1a1aa] hover:text-white'
                    }`}
                  >
                    YouTube / TikTok
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectIngestMode('file')}
                    className={`rounded-md px-2 py-1 transition cursor-pointer ${
                      ingestMode === 'file'
                        ? 'bg-[#F5B82E] text-[#060606]'
                        : 'text-[#a1a1aa] hover:text-white'
                    }`}
                  >
                    {isAr ? 'كتاب PDF / فيديو · صوت' : 'PDF · Video / Audio'}
                  </button>
                </div>

                {ingestMode === 'url' && detectedPlatform && (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                      detectedPlatform === 'youtube'
                        ? 'bg-red-500/20 text-red-300 ring-1 ring-red-500/40'
                        : 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                    }`}
                  >
                    {detectedPlatform === 'youtube' ? 'YouTube ✓' : 'TikTok ✓'}
                  </span>
                )}
              </div>

              {ingestMode === 'url' ? (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="url"
                    dir="ltr"
                    value={videoUrl}
                    onChange={(e) => {
                      setVideoUrl(e.target.value);
                      if (analysisResult) setAnalysisResult(null);
                    }}
                    placeholder="https://youtube.com/watch?v=...  |  https://vt.tiktok.com/..."
                    className="min-w-0 flex-1 rounded-lg border border-[#2c2c32] bg-[#121216] px-3 py-2 font-mono text-xs text-white focus:border-[#F5B82E] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleAnalyzeUrl()}
                    disabled={analyzing || !videoUrl.trim()}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#F5B82E] px-3.5 py-2 text-xs font-extrabold text-[#060606] transition hover:bg-[#ffd059] disabled:opacity-50 cursor-pointer"
                  >
                    {analyzing ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>
                          {detectedPlatform === 'youtube'
                            ? isAr
                              ? 'جاري مشاهدة وتحليل الفيديو...'
                              : 'Watching & analyzing...'
                            : isAr
                              ? 'جاري التحليل...'
                              : 'Analyzing...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>
                          {isAr ? 'تحليل الرابط بالذكاء' : 'Analyze URL'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.md,.mp4,.mp3,.m4a,.wav,.webm,.ogg,application/pdf,text/plain,text/markdown,audio/*,video/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      e.target.value = '';
                      setSelectedFile(f);
                      setAnalysisResult(null);
                      if (f) void handleAnalyzeFile(f);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={analyzing}
                    className="flex min-w-0 flex-1 items-center justify-center gap-2 rounded-lg border border-dashed border-[#3f3f46] bg-[#121216] px-3 py-2.5 text-xs text-[#d4d4d8] transition hover:border-[#F5B82E] hover:text-[#F5B82E] cursor-pointer disabled:opacity-50"
                  >
                    <FileUp className="h-4 w-4 shrink-0 text-[#F5B82E]" />
                    <span className="truncate">
                      {selectedFile
                        ? selectedFile.name
                        : isAr
                          ? 'اختر ملف PDF/TXT أو فيديو/صوت TikTok (MP4/MP3 حتى 4MB)'
                          : 'Choose PDF/TXT or TikTok Video/Audio (MP4/MP3 max 4MB)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAnalyzeFile()}
                    disabled={analyzing || !selectedFile}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#F5B82E] px-3.5 py-2 text-xs font-extrabold text-[#060606] transition hover:bg-[#ffd059] disabled:opacity-50 cursor-pointer"
                  >
                    {analyzing ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>{isAr ? 'جاري الاستخراج...' : 'Extracting...'}</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>
                          {selectedFile && /\.(mp4|mp3|m4a|wav|webm|ogg)$/i.test(selectedFile.name)
                            ? isAr
                              ? 'تحليل الفيديو/الصوت'
                              : 'Analyze Media'
                            : isAr
                              ? 'تحليل الكتاب'
                              : 'Distill Book'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <textarea
                rows={2}
                value={extraNotes}
                onChange={(e) => setExtraNotes(e.target.value)}
                placeholder={
                  isAr
                    ? 'ملاحظات إضافية أو أهم نقاط الفيديو (اختياري — مفيد جداً لفيديوهات TikTok القصيرة)'
                    : 'Optional notes or spoken points from the video (helpful for short TikTok clips)'
                }
                className="w-full rounded-lg border border-[#26262d] bg-[#121216] px-3 py-1.5 text-[11px] text-white focus:border-[#F5B82E] focus:outline-none"
              />

              {/* Extraction & AI Distillation Feedback */}
              {analysisResult && !analysisResult.ok && (
                <div
                  className={`flex items-start gap-2 rounded-lg border p-2.5 text-[11px] leading-relaxed ${
                    analysisResult.needsNotes || analysisResult.needsText
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                      : 'border-red-500/40 bg-red-500/10 text-red-200'
                  }`}
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{isAr ? analysisResult.errorAr : analysisResult.errorEn}</span>
                </div>
              )}

              {analysisResult?.ok && analysisResult.strategy && (
                <div className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                      {isAr
                        ? 'تم استخراج الاستراتيجية وتعبئة الحقول بالأسفل'
                        : 'Strategy extracted & populated below'}
                    </span>
                    <span className="font-mono text-[10px] text-emerald-200/90" dir="ltr">
                      {analysisResult.video
                        ? `${qualityBadgeText(analysisResult.video.quality, isAr)} · `
                        : analysisResult.fileMeta
                          ? `${analysisResult.fileMeta.pages > 0 ? `${analysisResult.fileMeta.pages}p · ` : ''}${analysisResult.fileMeta.wordCount}w · `
                          : ''}
                      {analysisResult.provider?.toUpperCase()} ·{' '}
                      {analysisResult.latencyMs}ms
                    </span>
                  </div>
                  {analysisResult.video &&
                    (analysisResult.video.title || analysisResult.video.author) && (
                      <div className="text-[10px] text-zinc-300">
                        {analysisResult.video.title}
                        {analysisResult.video.author
                          ? ` — ${analysisResult.video.author}`
                          : ''}
                      </div>
                    )}
                  {analysisResult.fileMeta && (
                    <div className="text-[10px] text-zinc-300" dir="ltr">
                      {analysisResult.fileMeta.name}
                      {analysisResult.fileMeta.kind
                        ? ` (${analysisResult.fileMeta.kind.toUpperCase()})`
                        : ''}
                    </div>
                  )}
                  <p className="leading-relaxed text-white">
                    {isAr
                      ? analysisResult.strategy.summaryAr
                      : analysisResult.strategy.summaryEn}
                  </p>
                  {analysisResult.strategy.keyConcepts.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {analysisResult.strategy.keyConcepts.map((tag) => (
                        <span
                          key={tag}
                          className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-200"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Strategy Fields (editable & auto-filled by analyzer) */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isAr ? 'اسم الاستراتيجية (EN)' : 'Strategy title (EN)'}
                className="min-w-0 w-full rounded-lg border border-[#2c2c32] bg-[#09090b] px-3 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
              />
              <input
                type="text"
                value={titleAr}
                onChange={(e) => setTitleAr(e.target.value)}
                placeholder={isAr ? 'الاسم بالعربية' : 'Arabic title (optional)'}
                className="min-w-0 w-full rounded-lg border border-[#2c2c32] bg-[#09090b] px-3 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as SourceType)}
                className="min-w-0 w-full rounded-lg border border-[#2c2c32] bg-[#09090b] px-2 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
              >
                <option value="video">{isAr ? 'فيديو' : 'Video'}</option>
                <option value="book">{isAr ? 'كتاب' : 'Book'}</option>
                <option value="skill">{isAr ? 'مهارة' : 'Skill'}</option>
                <option value="custom">{isAr ? 'مخصص' : 'Custom'}</option>
              </select>
              <select
                value={assetScope}
                onChange={(e) => setAssetScope(e.target.value as AssetScope)}
                className="min-w-0 w-full rounded-lg border border-[#2c2c32] bg-[#09090b] px-2 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
              >
                <option value="XAUUSD">GOLD · XAU</option>
                <option value="BTCUSDT">BTC · USDT</option>
                <option value="ALL">{isAr ? 'الكل' : 'ALL'}</option>
              </select>
              <select
                value={regimeScope}
                onChange={(e) => setRegimeScope(e.target.value as RegimeScope)}
                className="min-w-0 w-full rounded-lg border border-[#2c2c32] bg-[#09090b] px-2 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
              >
                <option value="ALL">{isAr ? 'كل الحالات' : 'All Regimes'}</option>
                <option value="TRENDING">{isAr ? 'اتجاه' : 'Trending'}</option>
                <option value="RANGING">{isAr ? 'عرضي' : 'Ranging'}</option>
                <option value="VOLATILITY_SHOCK">{isAr ? 'صدمة تقلب' : 'Vol Shock'}</option>
              </select>
              <input
                type="number"
                min={1}
                max={100}
                dir="ltr"
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value) || 70)}
                placeholder="Priority"
                className="min-w-0 w-full rounded-lg border border-[#2c2c32] bg-[#09090b] px-2.5 py-2 font-mono text-xs text-white focus:border-[#F5B82E] focus:outline-none"
              />
            </div>

            <input
              type="text"
              dir="ltr"
              value={sourceRef}
              onChange={(e) => setSourceRef(e.target.value)}
              placeholder={
                isAr
                  ? 'اسم الكتاب أو رابط الفيديو (اختياري)'
                  : 'Book title or video URL (optional)'
              }
              className="w-full rounded-lg border border-[#2c2c32] bg-[#09090b] px-3 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
            />

            <textarea
              required
              rows={5}
              value={rules}
              onChange={(e) => setRules(e.target.value)}
              placeholder={
                isAr
                  ? 'اكتب شروط الدخول، شروط الخروج، ومتى يتم تجاهل الصفقة كقواعد واضحة مرقمة...'
                  : 'Paste exact entry rules, exit rules, invalidations, and market conditions...'
              }
              className="w-full rounded-lg border border-[#2c2c32] bg-[#09090b] px-3 py-2 text-xs leading-relaxed text-white focus:border-[#F5B82E] focus:outline-none"
            />

            {formError && (
              <p className="text-[11px] font-semibold text-red-300">{formError}</p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg border border-[#2c2c32] px-3 py-1.5 text-xs text-[#a1a1aa] hover:text-white cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className={`rounded-lg px-4 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                  analysisResult?.ok
                    ? 'bg-emerald-400 text-[#060606] hover:bg-emerald-300'
                    : 'bg-[#F5B82E] text-[#060606] hover:bg-[#ffd059]'
                }`}
              >
                {isAr ? 'حفظ وتعليم الذكاء الآن' : 'Save & Teach AI'}
              </button>
            </div>
          </form>
        )}

        {/* Strategy Module List */}
        <div className="mt-4 space-y-2.5">
          {strategies.map((s) => {
            const Icon = sourceIcon(s.sourceType);
            const isUrl = s.sourceRef.startsWith('https://');
            const urlPlatform = isUrl ? detectVideoPlatform(s.sourceRef) : null;
            return (
              <div
                key={s.id}
                className={`rounded-xl border p-3 transition ${
                  s.enabled
                    ? 'border-[#2c2c32] bg-[#111114]'
                    : 'border-[#1a1a1f] bg-[#0a0a0c] opacity-60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#F5B82E]" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-white">
                          {isAr ? s.titleAr : s.title}
                        </span>
                        <span className="rounded bg-[#1e1e22] px-1.5 py-0.5 font-mono text-[9px] text-[#a1a1aa]">
                          {s.assetScope}
                        </span>
                        <span className="rounded bg-[#F5B82E]/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#F5B82E]">
                          P{s.priority}
                        </span>
                        {!s.builtin && s.enabled && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                            {isAr ? 'مُدرَّب في AI' : 'TRAINED IN AI'}
                          </span>
                        )}
                        {urlPlatform && (
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                              urlPlatform === 'youtube'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-cyan-500/20 text-cyan-300'
                            }`}
                          >
                            {urlPlatform}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10px] text-[#71717a]" dir="ltr">
                        {isUrl ? (
                          <a
                            href={s.sourceRef}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                          >
                            {s.sourceRef}
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                          </a>
                        ) : (
                          `${s.sourceType.toUpperCase()} · ${s.sourceRef}`
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {onTestStrategy && (
                      <button
                        type="button"
                        onClick={() => onTestStrategy(s.id)}
                        className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 font-mono text-[10px] font-bold text-emerald-300 transition hover:bg-emerald-500/20 cursor-pointer"
                        title={isAr ? 'اختبار هذه القاعدة في Backtest Studio' : 'Test in Backtest Studio'}
                      >
                        <FlaskConical className="h-3 w-3" />
                        <span>{isAr ? 'اختبار' : 'Test'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleStrategy(s.id, !s.enabled)}
                      className={`rounded-full px-2.5 py-1 font-mono text-[10px] font-bold transition cursor-pointer ${
                        s.enabled
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-[#222227] text-[#a1a1aa]'
                      }`}
                    >
                      {s.enabled ? 'ON' : 'OFF'}
                    </button>
                    {!s.builtin && (
                      <button
                        type="button"
                        onClick={() => onDeleteStrategy(s.id)}
                        className="rounded-lg p-1 text-[#71717a] hover:bg-red-500/15 hover:text-red-300 cursor-pointer"
                        aria-label="Delete strategy"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-[#09090b] p-2 font-sans text-[11px] leading-relaxed text-[#d4d4d8]">
                  {s.rules}
                </pre>
              </div>
            );
          })}
        </div>
      </div>
    </dialog>
  );
}
