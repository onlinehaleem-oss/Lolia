'use client';

import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Brain, Plus, Trash2, Video, Wrench, X } from 'lucide-react';
import type { Lang } from '@/config/brand';
import type {
  AssetScope,
  RegimeScope,
  SourceType,
  StrategyModule,
} from '@/lib/knowledge/types';

interface StrategyBrainDrawerProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  dbReady: boolean;
  strategies: StrategyModule[];
  onToggleStrategy: (id: string, enabled: boolean) => void;
  onAddStrategy: (item: Omit<StrategyModule, 'id' | 'enabled' | 'builtin'>) => void;
  onDeleteStrategy: (id: string) => void;
}

function sourceIcon(type: SourceType) {
  if (type === 'book') return BookOpen;
  if (type === 'video') return Video;
  return Wrench;
}

export function StrategyBrainDrawer({
  open,
  onClose,
  lang,
  dbReady,
  strategies,
  onToggleStrategy,
  onAddStrategy,
  onDeleteStrategy,
}: StrategyBrainDrawerProps) {
  const isAr = lang === 'ar';
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [titleAr, setTitleAr] = useState('');
  const [sourceType, setSourceType] = useState<SourceType>('book');
  const [sourceRef, setSourceRef] = useState('');
  const [assetScope, setAssetScope] = useState<AssetScope>('XAUUSD');
  const [regimeScope, setRegimeScope] = useState<RegimeScope>('ALL');
  const [rules, setRules] = useState('');
  const [priority, setPriority] = useState(85);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || rules.trim().length < 10) return;
    onAddStrategy({
      title: title.trim(),
      titleAr: titleAr.trim() || title.trim(),
      sourceType,
      sourceRef: sourceRef.trim() || sourceType,
      assetScope,
      regimeScope,
      rules: rules.trim(),
      priority,
    });
    setTitle('');
    setTitleAr('');
    setSourceRef('');
    setRules('');
    setShowAdd(false);
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="status-dialog m-auto max-w-2xl"
    >
      <div className="max-h-[88vh] overflow-y-auto p-5">
        <div className="flex items-center justify-between border-b border-[#1e1e22] pb-3">
          <div className="flex items-center gap-2">
            <Brain className="h-5 w-5 text-[#F5B82E]" />
            <div>
              <h2 className="text-base font-bold text-white">
                {isAr ? 'مكتبة الاستراتيجيات وعقل الذكاء' : 'Strategy Knowledge Brain'}
              </h2>
              <p className="text-[11px] text-[#a1a1aa]">
                {dbReady
                  ? isAr
                    ? 'متصل بقاعدة بيانات Supabase لحفظ الكتب والفيديوهات'
                    : 'Synced with Supabase strategy_knowledge table'
                  : isAr
                    ? 'حفظ محلي مؤقت — شغّل ملف 0002_strategy_knowledge.sql للمزامنة السحابية'
                    : 'Local browser storage — run 0002_strategy_knowledge.sql for cloud sync'}
              </p>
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

        {/* Add Book / Video / Strategy Button */}
        <div className="mt-4 flex items-center justify-between gap-2">
          <span className="text-xs text-[#d4d4d8]">
            {isAr
              ? `${strategies.filter((s) => s.enabled).length} استراتيجية مفعلة تُرسل مباشرة لمحلل AI`
              : `${strategies.filter((s) => s.enabled).length} active strategies injected into AI analysis`}
          </span>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B82E] px-3 py-1.5 text-xs font-extrabold text-[#060606] hover:bg-[#ffd059] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isAr ? 'إضافة استراتيجية' : 'Add Strategy'}</span>
          </button>
        </div>

        {showAdd && (
          <form
            onSubmit={handleSubmit}
            className="mt-3 space-y-2.5 rounded-xl border border-[#F5B82E]/40 bg-[#101012] p-3.5"
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isAr ? 'اسم الاستراتيجية (EN)' : 'Strategy title (EN)'}
                className="rounded-lg border border-[#2c2c32] bg-[#09090b] px-3 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
              />
              <input
                type="text"
                value={titleAr}
                onChange={(e) => setTitleAr(e.target.value)}
                placeholder={isAr ? 'الاسم بالعربية' : 'Arabic title (optional)'}
                className="rounded-lg border border-[#2c2c32] bg-[#09090b] px-3 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as SourceType)}
                className="rounded-lg border border-[#2c2c32] bg-[#09090b] px-2.5 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
              >
                <option value="book">{isAr ? 'كتاب (Book)' : 'Book'}</option>
                <option value="video">{isAr ? 'فيديو (Video)' : 'Video'}</option>
                <option value="skill">{isAr ? 'مهارة (Skill)' : 'Skill'}</option>
                <option value="custom">{isAr ? 'قاعدة خاصة' : 'Custom'}</option>
              </select>
              <select
                value={assetScope}
                onChange={(e) => setAssetScope(e.target.value as AssetScope)}
                className="rounded-lg border border-[#2c2c32] bg-[#09090b] px-2.5 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
              >
                <option value="XAUUSD">GOLD (XAUUSD)</option>
                <option value="BTCUSDT">BTC (BTCUSDT)</option>
                <option value="ALL">{isAr ? 'الكل' : 'ALL'}</option>
              </select>
              <select
                value={regimeScope}
                onChange={(e) => setRegimeScope(e.target.value as RegimeScope)}
                className="rounded-lg border border-[#2c2c32] bg-[#09090b] px-2.5 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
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
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value) || 70)}
                placeholder="Priority"
                className="rounded-lg border border-[#2c2c32] bg-[#09090b] px-2.5 py-2 font-mono text-xs text-white focus:border-[#F5B82E] focus:outline-none"
              />
            </div>

            <input
              type="text"
              value={sourceRef}
              onChange={(e) => setSourceRef(e.target.value)}
              placeholder={isAr ? 'اسم الكتاب أو رابط الفيديو (اختياري)' : 'Book title or video URL (optional)'}
              className="w-full rounded-lg border border-[#2c2c32] bg-[#09090b] px-3 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
            />

            <textarea
              required
              rows={4}
              value={rules}
              onChange={(e) => setRules(e.target.value)}
              placeholder={
                isAr
                  ? 'اكتب شروط الدخول، شروط الخروج، ومتى يتم تجاهل الصفقة كقواعد واضحة مرقمة...'
                  : 'Paste exact entry rules, exit rules, invalidations, and market conditions...'
              }
              className="w-full rounded-lg border border-[#2c2c32] bg-[#09090b] px-3 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-lg border border-[#2c2c32] px-3 py-1.5 text-xs text-[#a1a1aa] hover:text-white cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#F5B82E] px-4 py-1.5 text-xs font-extrabold text-[#060606] hover:bg-[#ffd059] cursor-pointer"
              >
                {isAr ? 'حفظ وتعليم الذكاء' : 'Save & Teach AI'}
              </button>
            </div>
          </form>
        )}

        {/* Strategy Module List */}
        <div className="mt-4 space-y-2.5">
          {strategies.map((s) => {
            const Icon = sourceIcon(s.sourceType);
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
                  <div className="flex items-start gap-2.5">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#F5B82E]" />
                    <div>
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
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[#71717a]">
                        {s.sourceType.toUpperCase()} · {s.sourceRef}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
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
