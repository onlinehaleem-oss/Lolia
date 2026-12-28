'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Camera,
  Loader2,
  MessageSquareText,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { Lang } from '@/config/brand';
import type { AiProviderId } from '@/lib/ai/providers';
import type { StrategyModule } from '@/lib/knowledge/types';
import type { MacroIntelResponse } from '@/lib/market/macroIntel';
import type { SymbolId, Timeframe } from '@/lib/market/types';
import type { ActivePosition, SmcAnalysisResult } from '@/lib/smc/types';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  imagePreview?: string;
  meta?: string;
}

interface AiCopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  symbol: SymbolId;
  timeframe: Timeframe;
  analysis: SmcAnalysisResult;
  macroIntel: MacroIntelResponse | null;
  activePosition: ActivePosition | null;
  strategies: StrategyModule[];
  disabledBuiltinIds?: string[];
  aiSelection: { provider: AiProviderId; model: string };
}

function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxW = 1280;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(64, Math.round(img.width * scale));
        canvas.height = Math.max(64, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function AiCopilotDrawer({
  open,
  onClose,
  lang,
  symbol,
  timeframe,
  analysis,
  macroIntel,
  activePosition,
  strategies,
  disabledBuiltinIds = [],
  aiSelection,
}: AiCopilotDrawerProps) {
  const isAr = lang === 'ar';
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointerDownOnBackdropRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const chatAbortRef = useRef<AbortController | null>(null);

  const [messagesBySymbol, setMessagesBySymbol] = useState<Record<SymbolId, ChatMessage[]>>({
    XAUUSD: [],
    BTCUSDT: [],
  });
  const messages = messagesBySymbol[symbol] ?? [];
  const [input, setInput] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    chatAbortRef.current?.abort();
    chatAbortRef.current = null;
    setLoading(false);
    setError(null);
  }, [symbol]);

  useEffect(() => {
    return () => {
      chatAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const handleImageFile = async (file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setImageDataUrl(dataUrl);
      setError(null);
    } catch {
      setError(
        isAr ? 'تعذر قراءة الصورة المختارة.' : 'Could not read selected image.',
      );
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) {
          e.preventDefault();
          void handleImageFile(f);
          break;
        }
      }
    }
  };

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text && !imageDataUrl) return;
    if (loading) return;

    const reqSymbol = symbol;
    const prevInput = input;
    const attachedImg = imageDataUrl;
    const finalText =
      text ||
      (isAr
        ? 'حلّل لقطة الشارت هذه بنظام SMC وحدد الاتجاه والستوب والأهداف.'
        : 'Analyze this chart screenshot using SMC and give bias, SL, and TP.');

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: finalText,
      imagePreview: attachedImg ?? undefined,
    };

    const nextMessages = [...(messagesBySymbol[reqSymbol] ?? []), userMsg];
    setMessagesBySymbol((prev) => ({ ...prev, [reqSymbol]: nextMessages }));
    setInput('');
    setImageDataUrl(null);
    setLoading(true);
    setError(null);

    chatAbortRef.current?.abort();
    const controller = new AbortController();
    chatAbortRef.current = controller;

    const rollbackFailed = () => {
      setMessagesBySymbol((prev) => ({
        ...prev,
        [reqSymbol]: (prev[reqSymbol] ?? []).filter((m) => m.id !== userMsg.id),
      }));
      setInput(prevInput);
      setImageDataUrl(attachedImg);
    };

    try {
      const marketContext = {
        lastPrice: analysis.lastPrice,
        verdict: analysis.verdict,
        confidence: analysis.confidence,
        setup: analysis.setup,
        regime: {
          regime: analysis.regime.regime,
          adx: analysis.regime.adx,
          atrZScore: analysis.regime.atrZScore,
          volatilityState: analysis.regime.volatilityState,
        },
        session: {
          label: analysis.session.labelEn,
          asianHigh: analysis.session.asianHigh,
          asianLow: analysis.session.asianLow,
          asianSweep: analysis.session.asianSweep,
        },
        htfBias: analysis.htfBias,
        playbookMode: analysis.playbookMode ?? 'REVERSAL',
        signalQuality: analysis.signalQuality ?? null,
        liquiditySweep: analysis.structure.liquiditySweep ?? null,
        rejectionConfirmed: Boolean(analysis.structure.rejectionConfirmed),
        vwap: analysis.structure.vwap ?? null,
        rvol: analysis.structure.rvol ?? null,
        macroAlignment: analysis.macroAlignment ?? null,
        premiumDiscount: analysis.structure.premiumDiscount,
        orderBlock: analysis.structure.orderBlock,
        disciplineGate: {
          approved: analysis.disciplineGate.approved,
          score: analysis.disciplineGate.score,
          blockedReason: analysis.disciplineGate.blockedReasonEn,
        },
        news: macroIntel?.news
          ? {
              blackoutActive: macroIntel.news.blackoutActive,
              status: macroIntel.news.statusEn,
            }
          : null,
        goldMacro: macroIntel?.goldMacro ?? null,
        btcDerivatives: macroIntel?.btcDerivatives ?? null,
        mtfMatrix: macroIntel?.mtfMatrix ?? [],
        activePosition,
      };

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          messages: nextMessages.slice(-10).map((m) => ({
            role: m.role,
            content: m.content.slice(0, 4000),
          })),
          imageDataUrl: attachedImg ?? undefined,
          symbol: reqSymbol,
          timeframe,
          lang,
          marketContext,
          customStrategies: strategies.filter((s) => s.enabled && !s.builtin).slice(0, 20),
          disabledBuiltinIds,
          provider: aiSelection.provider,
          model: aiSelection.model,
        }),
      });

      const data = (await res.json()) as {
        ok: boolean;
        reply?: string;
        provider?: string;
        model?: string;
        latencyMs?: number;
        usedVision?: boolean;
        error?: string;
      };

      if (controller.signal.aborted) return;

      if (!res.ok || !data.ok || !data.reply) {
        rollbackFailed();
        setError(
          data.error ||
            (isAr ? 'تعذر الحصول على رد من الذكاء.' : 'AI reply failed.'),
        );
        return;
      }

      setMessagesBySymbol((prev) => ({
        ...prev,
        [reqSymbol]: [
          ...(prev[reqSymbol] ?? []),
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: data.reply!,
            meta: `${data.usedVision ? 'VISION · ' : ''}${data.provider?.toUpperCase()} · ${data.latencyMs}ms`,
          },
        ],
      }));
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
      rollbackFailed();
      setError(err instanceof Error ? err.message : 'Network error');
    } finally {
      if (chatAbortRef.current === controller) {
        chatAbortRef.current = null;
        setLoading(false);
      }
    }
  };

  const quickPrompts = isAr
    ? [
        'هل الدخول آمن الآن؟',
        'أين أفضل ستوب وأهداف للصفقة الحالية؟',
        'قيّم السوق حسب استراتيجياتي المتعلَّمة',
        'ما أكبر خطر الآن على هذا الفريم؟',
      ]
    : [
        'Is entry safe right now?',
        'Best SL & TP levels for this setup?',
        'Evaluate using my learned strategies',
        'What is the biggest risk right now?',
      ];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="copilot-drawer-title"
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
      <div className="flex h-[88dvh] max-h-[760px] flex-col p-3.5 sm:p-5">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1e1e22] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F5B82E]/15 text-[#F5B82E] ring-1 ring-[#F5B82E]/40">
              <MessageSquareText className="h-4 w-4" />
            </div>
            <div>
              <h2 id="copilot-drawer-title" className="text-sm font-bold text-white sm:text-base">
                {isAr
                  ? 'مساعد LOLIA الذكي + قراءة صور الشارت'
                  : 'LOLIA AI Co-Pilot & Chart Vision'}
              </h2>
              <p className="font-mono text-[10px] text-[#a1a1aa]" dir="ltr">
                {symbol === 'XAUUSD' ? 'GOLD' : 'BTC'} · {timeframe.toUpperCase()} ·{' '}
                {analysis.verdict} · Gate {analysis.disciplineGate.score}/
                {analysis.disciplineGate.maxScore}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  chatAbortRef.current?.abort();
                  chatAbortRef.current = null;
                  setLoading(false);
                  setError(null);
                  setMessagesBySymbol((prev) => ({ ...prev, [symbol]: [] }));
                }}
                className="rounded-lg p-1.5 text-[#a1a1aa] hover:bg-[#1e1e22] hover:text-red-300 cursor-pointer"
                title={isAr ? 'مسح المحادثة' : 'Clear chat'}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[#a1a1aa] hover:bg-[#1e1e22] hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="mt-3 flex-1 space-y-3 overflow-y-auto pe-1">
          {messages.length === 0 && (
            <div className="space-y-3 py-4">
              <div className="rounded-xl border border-[#1e1e22] bg-[#0b0b0e] p-3.5 text-xs leading-relaxed text-[#d4d4d8]">
                <div className="mb-1 flex items-center gap-1.5 font-bold text-[#F5B82E]">
                  <Bot className="h-4 w-4" />
                  {isAr
                    ? 'متصل بسياق الشارت الحي ومكتبة استراتيجياتك'
                    : 'Grounded in live chart context & your learned strategies'}
                </div>
                {isAr
                  ? 'اسأل أي سؤال عن الصفقة الحالية، أو الصق لقطة شاشة (Ctrl+V) من MT5 أو TradingView ليقرأها نموذج الرؤية فوراً.'
                  : 'Ask anything about the live setup, or paste a chart screenshot (Ctrl+V) from MT5/TradingView for instant Vision SMC analysis.'}
              </div>

              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {quickPrompts.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendMessage(q)}
                    className="rounded-xl border border-[#24242b] bg-[#111115] px-3 py-2 text-start text-xs text-[#e4e4e7] transition hover:border-[#F5B82E]/50 hover:text-[#F5B82E] cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[#F5B82E] font-semibold text-[#060606]'
                    : 'border border-[#24242b] bg-[#111115] text-[#f4f4f5]'
                }`}
              >
                {m.imagePreview && (
                  <img
                    src={m.imagePreview}
                    alt="Uploaded chart"
                    className="mb-2 max-h-48 rounded-lg border border-black/20 object-contain"
                  />
                )}
                <div className="whitespace-pre-wrap">{m.content}</div>
                {m.meta && (
                  <div
                    className="mt-1.5 font-mono text-[9px] text-[#F5B82E]/85"
                    dir="ltr"
                  >
                    {m.meta}
                  </div>
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-[#24242b] bg-[#111115] px-3.5 py-2.5 text-xs text-[#F5B82E]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>
                  {isAr ? 'جاري التحليل بالذكاء...' : 'Thinking...'}
                </span>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-200">
              {error}
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Composer */}
        <div
          onPaste={handlePaste}
          className="mt-3 space-y-2 border-t border-[#1e1e22] pt-3"
        >
          {imageDataUrl && (
            <div className="flex items-center gap-2 rounded-lg border border-[#F5B82E]/40 bg-[#F5B82E]/10 p-2">
              <img
                src={imageDataUrl}
                alt="Preview"
                className="h-12 w-20 rounded object-cover"
              />
              <span className="flex-1 text-[11px] font-semibold text-[#F5B82E]">
                {isAr
                  ? 'صورة جاهزة للتحليل بنموذج Vision (Qwen 27B)'
                  : 'Chart image ready for Vision analysis'}
              </span>
              <button
                type="button"
                onClick={() => setImageDataUrl(null)}
                className="rounded p-1 text-red-300 hover:bg-red-500/20 cursor-pointer"
                aria-label="Remove image"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                void handleImageFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="shrink-0 rounded-xl border border-[#2c2c32] bg-[#141416] p-2.5 text-[#F5B82E] transition hover:border-[#F5B82E]/60 cursor-pointer"
              title={isAr ? 'رفع صورة شارت للتحليل' : 'Attach chart screenshot'}
              aria-label="Attach chart screenshot"
            >
              <Camera className="h-4 w-4" />
            </button>
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder={
                isAr
                  ? 'اسأل عن الصفقة أو الصق صورة شارت (Ctrl+V)...'
                  : 'Ask about the setup or paste a chart screenshot (Ctrl+V)...'
              }
              className="min-w-0 flex-1 resize-none rounded-xl border border-[#2c2c32] bg-[#0a0a0c] px-3 py-2 text-xs text-white focus:border-[#F5B82E] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void sendMessage()}
              disabled={loading || (!input.trim() && !imageDataUrl)}
              className="shrink-0 rounded-xl bg-[#F5B82E] p-2.5 text-[#060606] transition hover:bg-[#ffd059] disabled:opacity-50 cursor-pointer"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
