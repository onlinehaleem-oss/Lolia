'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bot,
  Brain,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import { BRAND, type Lang } from '@/config/brand';
import { AI_MODEL_CATALOG, findModelOption, type AiProviderId } from '@/lib/ai/providers';
import { computeTradeRMultiple } from '@/lib/journal/analytics';
import type { StrategyModule } from '@/lib/knowledge/types';
import type { MacroIntelResponse } from '@/lib/market/macroIntel';
import type { SymbolId, Timeframe } from '@/lib/market/types';
import type { ActivePosition, SignalVerdict, SmcAnalysisResult } from '@/lib/smc/types';
import { calculatePositionSize } from '@/lib/strategy/positionSizer';
import { loadUiTabs, updateUiTabsClient } from '@/lib/prefs/viewPrefs';
import { GateSixPips, VisualPriceLadder } from './DecisionVisuals';

interface AiTestResult {
  ok: boolean;
  provider: AiProviderId;
  model: string;
  statusCode: number;
  latencyMs: number;
  jsonValid: boolean;
  preview: string | null;
  errorDetail: string | null;
}

interface ConsensusResult {
  ok: boolean;
  agreement: 'AGREED' | 'SPLIT' | 'SINGLE';
  recommendedVerdict: 'ENTER_BUY' | 'ENTER_SELL' | 'WAIT';
  votes: Array<{
    provider: 'groq' | 'nvidia';
    model: string;
    verdict: 'ENTER_BUY' | 'ENTER_SELL' | 'WAIT';
    confidence: number;
    latencyMs: number;
    summaryAr: string;
    summaryEn: string;
    devilAdvocateAr: string;
    devilAdvocateEn: string;
  }>;
  error?: string;
}

interface DecisionRailProps {
  lang: Lang;
  symbol: SymbolId;
  timeframe?: Timeframe;
  macroIntel?: MacroIntelResponse | null;
  customStrategies?: StrategyModule[];
  analysis: SmcAnalysisResult;
  aiSource: string;
  aiProvider: AiProviderId;
  aiLatencyMs: number;
  aiModelNote: string | null;
  aiSelection: { provider: AiProviderId; model: string };
  onChangeAiSelection: (next: { provider: AiProviderId; model: string }) => void;
  aiLoading: boolean;
  onRefreshAi: () => void;
  activeStep: number;
  onSelectStep: (step: number) => void;
  activePosition: ActivePosition | null;
  onTrackTrade: (custom?: {
    side: 'BUY' | 'SELL';
    entryPrice: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
  }) => void;
  onCloseTrade: () => void;
  onMoveSlToBreakeven?: () => void;
  strategies: StrategyModule[];
  onOpenBrain: () => void;
  onOpenCopilot?: () => void;
  isPlanLocked?: boolean;
  onResetPlan?: () => void;
}

type RailTab = 'setup' | 'gate' | 'steps' | 'ai';

const EQUITY_STORAGE_KEY = 'lolia:risk-settings:v1';

function fmt(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function verdictStyle(verdict: SignalVerdict) {
  switch (verdict) {
    case 'ENTER_BUY':
      return {
        badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50',
        bar: 'bg-emerald-400',
        icon: ArrowUpRight,
      };
    case 'ENTER_SELL':
      return {
        badge: 'bg-red-500/20 text-red-300 border-red-500/50',
        bar: 'bg-red-400',
        icon: ArrowDownRight,
      };
    case 'EXIT_PROFIT':
      return {
        badge: 'bg-emerald-500/25 text-emerald-200 border-emerald-400',
        bar: 'bg-emerald-400',
        icon: Target,
      };
    case 'EXIT_INVALIDATED':
      return {
        badge: 'bg-red-500/25 text-red-200 border-red-400',
        bar: 'bg-red-500',
        icon: ShieldAlert,
      };
    case 'HOLD_POSITION':
      return {
        badge: 'bg-sky-500/20 text-sky-300 border-sky-400/50',
        bar: 'bg-sky-400',
        icon: TrendingUp,
      };
    default:
      return {
        badge: 'bg-[#F5B82E]/15 text-[#F5B82E] border-[#F5B82E]/50',
        bar: 'bg-[#F5B82E]',
        icon: Clock,
      };
  }
}

export function DecisionRail({
  lang,
  symbol,
  timeframe = '15m',
  macroIntel = null,
  customStrategies = [],
  analysis,
  aiSource,
  aiProvider,
  aiLatencyMs,
  aiModelNote,
  aiSelection,
  onChangeAiSelection,
  aiLoading,
  onRefreshAi,
  activeStep,
  onSelectStep,
  activePosition,
  onTrackTrade,
  onCloseTrade,
  onMoveSlToBreakeven,
  strategies,
  onOpenBrain,
  onOpenCopilot,
  isPlanLocked = false,
  onResetPlan,
}: DecisionRailProps) {
  const isAr = lang === 'ar';
  const style = verdictStyle(analysis.verdict);
  const VerdictIcon = style.icon;

  const [tab, setTab] = useState<RailTab>('setup');
  const handleSelectTab = (next: RailTab) => {
    setTab(next);
    updateUiTabsClient({ decisionTab: next });
  };
  useEffect(() => {
    setTab(loadUiTabs().decisionTab);
  }, []);
  const [testingApi, setTestingApi] = useState(false);
  const [testResult, setTestResult] = useState<AiTestResult | null>(null);
  const [consensusLoading, setConsensusLoading] = useState(false);
  const [consensusResult, setConsensusResult] = useState<ConsensusResult | null>(null);
  const [consensusError, setConsensusError] = useState<string | null>(null);
  const consensusAbortRef = useRef<AbortController | null>(null);
  const consensusSeqRef = useRef(0);
  const testAbortRef = useRef<AbortController | null>(null);
  const testSeqRef = useRef(0);

  useEffect(() => {
    consensusAbortRef.current?.abort();
    consensusAbortRef.current = null;
    setConsensusLoading(false);
    setConsensusResult(null);
    setConsensusError(null);
  }, [symbol, timeframe]);

  useEffect(() => {
    return () => {
      consensusAbortRef.current?.abort();
      testAbortRef.current?.abort();
    };
  }, []);

  const handleRunConsensus = async () => {
    consensusAbortRef.current?.abort();
    const controller = new AbortController();
    consensusAbortRef.current = controller;
    const seq = ++consensusSeqRef.current;
    setConsensusLoading(true);
    setConsensusError(null);
    try {
      const res = await fetch('/api/ai/consensus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          symbol,
          timeframe,
          lang,
          analysis: {
            verdict: analysis.verdict,
            confidence: analysis.confidence,
            lastPrice: analysis.lastPrice,
            playbookMode: analysis.playbookMode,
            setup: analysis.setup,
            regime: analysis.regime,
            session: analysis.session,
            htfBias: analysis.htfBias,
            signalQuality: analysis.signalQuality,
            macroAlignment: analysis.macroAlignment,
            disciplineGate: analysis.disciplineGate,
            liquiditySweep: analysis.structure.liquiditySweep ?? null,
            rejectionConfirmed: Boolean(analysis.structure.rejectionConfirmed),
            vwap: analysis.structure.vwap ?? null,
            rvol: analysis.structure.rvol ?? null,
            premiumDiscount: analysis.structure.premiumDiscount,
          },
          customStrategies: customStrategies
            .filter((s) => !s.builtin && s.enabled)
            .slice(0, 6)
            .map((s) => ({
              title: s.title,
              titleAr: s.titleAr,
              rules: s.rules.slice(0, 1200),
            })),
          macroIntel,
        }),
      });
      const data = (await res.json()) as ConsensusResult;
      if (controller.signal.aborted || seq !== consensusSeqRef.current) return;
      if (!res.ok || !data.ok) {
        setConsensusError(
          data.error ?? (isAr ? 'تعذر تشغيل التحكيم المزدوج' : 'Consensus call failed'),
        );
        return;
      }
      setConsensusResult(data);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
      setConsensusError(isAr ? 'خطأ في الاتصال بالخادم' : 'Network error');
    } finally {
      if (seq === consensusSeqRef.current) {
        setConsensusLoading(false);
      }
    }
  };
  const [accountEquity, setAccountEquity] = useState<number>(1000);
  const [equityInput, setEquityInput] = useState<string>('1000');
  const [riskPercent, setRiskPercent] = useState<number>(1);
  const [showCustomEntry, setShowCustomEntry] = useState(false);
  const [copiedTicket, setCopiedTicket] = useState(false);
  const [customSide, setCustomSide] = useState<'BUY' | 'SELL'>('BUY');
  const [customEntry, setCustomEntry] = useState('');
  const [customSl, setCustomSl] = useState('');
  const [customTp1, setCustomTp1] = useState('');
  const [customTp2, setCustomTp2] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(EQUITY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { equity?: number; risk?: number };
        if (parsed.equity && parsed.equity > 0) {
          setAccountEquity(parsed.equity);
          setEquityInput(String(parsed.equity));
        }
        if (parsed.risk && parsed.risk > 0) setRiskPercent(parsed.risk);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const saveRisk = (eq: number, rk: number) => {
    setAccountEquity(eq);
    setRiskPercent(rk);
    try {
      window.localStorage.setItem(
        EQUITY_STORAGE_KEY,
        JSON.stringify({ equity: eq, risk: rk }),
      );
    } catch {
      // Ignore storage errors
    }
  };

  const sizePlan = useMemo(() => {
    const target = activePosition
      ? {
          entry: activePosition.entryPrice,
          stopLoss: activePosition.stopLoss,
          tp1: activePosition.tp1,
          tp2: activePosition.tp2,
        }
      : analysis.setup;
    if (!target) return null;
    return calculatePositionSize({
      symbol,
      accountEquity,
      riskPercent,
      entry: target.entry,
      stopLoss: target.stopLoss,
      tp1: target.tp1,
      tp2: target.tp2,
      volatilityState: analysis.regime.volatilityState,
      costProfile: 'RAW_ECN',
    });
  }, [symbol, accountEquity, riskPercent, activePosition, analysis.setup, analysis.regime.volatilityState]);

  const citedModules = useMemo(() => {
    const ids = new Set(analysis.citedStrategies);
    return strategies.filter((s) => ids.has(s.id) || (s.enabled && !s.builtin)).slice(0, 6);
  }, [analysis.citedStrategies, strategies]);

  const currentStep =
    activeStep >= 1 && activeStep <= 6 ? analysis.steps[activeStep - 1] : null;

  const openCustomForm = () => {
    setCustomError(null);
    if (analysis.setup) {
      setCustomSide(analysis.setup.side);
      setCustomEntry(String(analysis.setup.entry));
      setCustomSl(String(analysis.setup.stopLoss));
      setCustomTp1(String(analysis.setup.tp1));
      setCustomTp2(String(analysis.setup.tp2));
    }
    setShowCustomEntry((v) => !v);
  };

  const submitCustomTrade = (e: React.FormEvent) => {
    e.preventDefault();
    const entry = Number(customEntry);
    const sl = Number(customSl);
    const tp1 = Number(customTp1);
    const tp2 = Number(customTp2);
    if (
      !Number.isFinite(entry) ||
      !Number.isFinite(sl) ||
      !Number.isFinite(tp1) ||
      !Number.isFinite(tp2) ||
      entry <= 0 ||
      sl <= 0 ||
      tp1 <= 0 ||
      tp2 <= 0
    ) {
      setCustomError(isAr ? 'أدخل أسعاراً موجبة صحيحة.' : 'Enter valid positive prices.');
      return;
    }
    const validGeom =
      customSide === 'BUY'
        ? sl < entry && entry < tp1 && tp1 <= tp2
        : sl > entry && entry > tp1 && tp1 >= tp2;
    if (!validGeom) {
      setCustomError(
        customSide === 'BUY'
          ? isAr
            ? 'لصفقة شراء يجب: SL < ENTRY < TP1 ≤ TP2'
            : 'For BUY require: SL < ENTRY < TP1 ≤ TP2'
          : isAr
            ? 'لصفقة بيع يجب: SL > ENTRY > TP1 ≥ TP2'
            : 'For SELL require: SL > ENTRY > TP1 ≥ TP2',
      );
      return;
    }
    setCustomError(null);
    onTrackTrade({
      side: customSide,
      entryPrice: entry,
      stopLoss: sl,
      tp1,
      tp2,
    });
    setShowCustomEntry(false);
  };

  const activeOption = findModelOption(
    aiProvider,
    aiSource.includes(':') ? aiSource.split(':').slice(1).join(':') : aiSource,
  );
  const sourceBadge =
    aiProvider === 'deterministic'
      ? isAr
        ? 'SMC محلي'
        : 'SMC'
      : activeOption?.shortLabel ?? aiProvider.toUpperCase();

  const handleTestApi = async () => {
    testAbortRef.current?.abort();
    const controller = new AbortController();
    testAbortRef.current = controller;
    const seq = ++testSeqRef.current;
    setTestingApi(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/ai/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(aiSelection),
      });
      const data = (await res.json()) as AiTestResult;
      if (controller.signal.aborted || seq !== testSeqRef.current) return;
      setTestResult(data);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
      setTestResult({
        ok: false,
        provider: aiSelection.provider,
        model: aiSelection.model,
        statusCode: 0,
        latencyMs: 0,
        jsonValid: false,
        preview: null,
        errorDetail: err instanceof Error ? err.message : 'Network error',
      });
    } finally {
      if (seq === testSeqRef.current) {
        setTestingApi(false);
      }
    }
  };

  const displaySetup = activePosition
    ? {
        side: activePosition.side,
        entry: activePosition.entryPrice,
        stopLoss: activePosition.stopLoss,
        tp1: activePosition.tp1,
        tp2: activePosition.tp2,
        riskReward: analysis.setup?.riskReward ?? (() => {
          const risk = Math.abs(activePosition.entryPrice - (activePosition.initialStopLoss ?? activePosition.stopLoss));
          const reward = Math.abs(activePosition.tp2 - activePosition.entryPrice);
          return risk > 0 ? Number((reward / risk).toFixed(2)) : 0;
        })(),
        entryRationaleAr: isAr ? 'صفقتك المفتوحة' : 'Active trade',
        entryRationaleEn: 'Active trade',
        stopRationaleAr: activePosition.stopLoss === activePosition.entryPrice ? 'نقطة التعادل (BE)' : 'وقف الخسارة النشط',
        stopRationaleEn: activePosition.stopLoss === activePosition.entryPrice ? 'Breakeven (BE)' : 'Active stop loss',
        tp1RationaleAr: 'الهدف الأول (1:1.2)',
        tp1RationaleEn: 'Target 1 (1:1.2)',
        tp2RationaleAr: 'الهدف الثاني',
        tp2RationaleEn: 'Target 2',
      }
    : analysis.setup;

  const handleCopyMt5Ticket = async () => {
    const s = displaySetup;
    if (!s) return;
    const lotText = sizePlan
      ? symbol === 'XAUUSD'
        ? `${sizePlan.goldLots} lot (Risk $${sizePlan.dollarRisk})`
        : `${sizePlan.units} ${sizePlan.unitLabel} (Risk $${sizePlan.dollarRisk})`
      : '';
    const ticket = [
      `LOLIA · ${symbol === 'XAUUSD' ? 'XAUUSD (GOLD)' : 'BTCUSDT'} · ${s.side}`,
      `ENTRY: ${fmt(s.entry)}`,
      `SL: ${fmt(s.stopLoss)}`,
      `TP1: ${fmt(s.tp1)} (1:1.2 BE)`,
      `TP2: ${fmt(s.tp2)} (R:R 1:${s.riskReward})`,
      lotText ? `SIZE: ${lotText}` : null,
      `GATE: ${analysis.disciplineGate.score}/${analysis.disciplineGate.maxScore} · ${analysis.verdict}`,
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(ticket);
      setCopiedTicket(true);
      window.setTimeout(() => setCopiedTicket(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const activeR = useMemo(() => {
    if (!activePosition) return null;
    return computeTradeRMultiple({
      side: activePosition.side,
      entryPrice: activePosition.entryPrice,
      stopLoss: activePosition.initialStopLoss ?? activePosition.stopLoss,
      exitPrice: analysis.lastPrice,
    });
  }, [activePosition, analysis.lastPrice]);

  const renderHeadline = () => {
    const text = isAr ? analysis.headlineAr : analysis.headlineEn;
    const hl = isAr ? analysis.headlineHighlightAr : analysis.headlineHighlightEn;
    if (!hl || !text.includes(hl)) return <span>{text}</span>;
    const idx = text.indexOf(hl);
    return (
      <>
        <span>{text.slice(0, idx)}</span>
        <span className="text-[#F5B82E]">{hl}</span>
        <span>{text.slice(idx + hl.length)}</span>
      </>
    );
  };

  return (
    <aside
      className="card-luxury overflow-hidden rounded-2xl lg:sticky lg:top-[68px]"
      style={{ borderInlineStart: '2px solid rgba(245, 184, 46, 0.7)' }}
    >
      {/* Streamlined 4-Block Obsidian Hero (tabs + ladder + prices fit above the fold) */}
      <div className="border-b border-white/[0.07] p-3.5">
        {/* Block 1: Verdict Badge + Grade Pill + Model Selector & Refresh */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-extrabold ${style.badge}`}
            >
              <VerdictIcon className="h-3.5 w-3.5" />
              <span>{isAr ? analysis.actionTitleAr : analysis.actionTitleEn}</span>
            </span>
            {analysis.signalQuality && analysis.signalQuality.grade !== 'WAIT' && (
              <span
                className={`inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-extrabold ${
                  analysis.signalQuality.grade === 'A+'
                    ? 'border-[#F5B82E]/80 bg-[#F5B82E]/15 text-[#F5B82E]'
                    : analysis.signalQuality.grade === 'A'
                      ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                }`}
              >
                {analysis.signalQuality.grade}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleSelectTab('ai')}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-white/[0.08] bg-[#12141a] px-2 font-mono text-[10px] text-zinc-300 transition hover:border-white/20 hover:text-white cursor-pointer"
              title={isAr ? 'تبديل أو اختبار نموذج الذكاء' : 'Switch or test AI model'}
            >
              <Bot className="h-3 w-3 text-[#F5B82E]" />
              {sourceBadge}
              {aiLatencyMs > 0 ? ` · ${aiLatencyMs}ms` : ''}
            </button>
            <button
              type="button"
              onClick={onRefreshAi}
              disabled={aiLoading}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] bg-[#12141a] text-zinc-300 transition hover:border-white/20 hover:text-white disabled:opacity-50 cursor-pointer"
              title={isAr ? 'تحديث تحليل الذكاء الاصطناعي' : 'Refresh AI Analysis'}
              aria-label={isAr ? 'تحديث تحليل الذكاء الاصطناعي' : 'Refresh AI Analysis'}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Block 2: Strategy Caption + Headline + Crisp Instruction */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="inline-flex items-center gap-1 font-semibold text-[#F5B82E]/90">
            <Sparkles className="h-3 w-3" />
            <span>{isAr ? analysis.activeStrategyAr : analysis.activeStrategyEn}</span>
          </span>
          {analysis.playbookMode && (
            <span className="rounded border border-white/[0.08] bg-[#12141a] px-1.5 py-0.5 text-zinc-400">
              {analysis.playbookMode === 'TREND_CONTINUATION'
                ? isAr ? 'استمرار اتجاه' : 'Trend Cont.'
                : isAr ? 'انعكاس SMC' : 'SMC Reversal'}
            </span>
          )}
        </div>

        <h2 className="mt-1 text-base font-extrabold leading-snug text-white">
          {renderHeadline()}
        </h2>

        <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-zinc-300">
          {isAr ? analysis.instructionAr : analysis.instructionEn}
        </p>

        {/* Block 3: Single Symmetrical 3-Column Metrics Bar (No Duplication) */}
        <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
          {/* Confidence */}
          <div className="rounded-lg border border-white/[0.07] bg-[#0a0b0f] px-2 py-1.5">
            <div className="text-[10px] text-zinc-400">
              {isAr ? 'الثقة' : 'Confidence'}
            </div>
            <div className="mt-0.5 font-mono text-xs font-extrabold text-white tabular-nums" dir="ltr">
              {Math.max(0, Math.min(100, Math.round(analysis.confidence)))}%
            </div>
            <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className={`h-full rounded-full transition-all duration-500 ${style.bar}`}
                style={{ width: `${Math.max(0, Math.min(100, Math.round(analysis.confidence)))}%` }}
              />
            </div>
          </div>

          {/* Gate (clickable jump to Gate tab with compact 6-pip strip) */}
          <button
            type="button"
            onClick={() => handleSelectTab('gate')}
            className="rounded-lg border border-white/[0.07] bg-[#0a0b0f] px-2 py-1.5 transition hover:border-[#F5B82E]/40 cursor-pointer"
            title={isAr ? 'عرض تفاصيل بوابة الانضباط' : 'View Discipline Gate details'}
          >
            <div className="text-[10px] text-zinc-400">
              {isAr ? 'البوابة' : 'Gate'}
            </div>
            <div
              className={`mt-0.5 font-mono text-xs font-extrabold tabular-nums ${
                analysis.disciplineGate.approved ? 'text-emerald-300' : 'text-amber-300'
              }`}
              dir="ltr"
            >
              {analysis.disciplineGate.score}/{analysis.disciplineGate.maxScore}
            </div>
            <div className="mt-1 flex items-center justify-center gap-0.5" dir="ltr">
              {analysis.disciplineGate.checks.map((chk) => (
                <span
                  key={chk.id}
                  className={`h-1 w-2.5 rounded-full ${
                    chk.passed
                      ? 'bg-emerald-400'
                      : chk.critical
                        ? 'bg-red-500/80'
                        : 'bg-[#F5B82E]/40'
                  }`}
                />
              ))}
            </div>
          </button>

          {/* Bias / Next Missing Condition */}
          <div className="rounded-lg border border-white/[0.07] bg-[#0a0b0f] px-2 py-1.5">
            <div className="text-[10px] text-zinc-400">
              {analysis.verdict === 'ENTER_BUY' || analysis.verdict === 'ENTER_SELL'
                ? isAr ? 'الاتجاه' : 'Bias'
                : isAr ? 'الشرط القادم' : 'Next'}
            </div>
            <div
              className={`mt-0.5 truncate text-[11px] font-extrabold ${
                analysis.verdict === 'ENTER_BUY'
                  ? 'text-emerald-300'
                  : analysis.verdict === 'ENTER_SELL'
                    ? 'text-red-300'
                    : 'text-[#F5B82E]'
              }`}
            >
              {analysis.verdict === 'ENTER_BUY'
                ? isAr ? 'شراء BUY' : 'BUY'
                : analysis.verdict === 'ENTER_SELL'
                  ? isAr ? 'بيع SELL' : 'SELL'
                  : analysis.missingChecks[0] === 'TREND_BREAK'
                    ? isAr ? 'كسر ترند' : 'Trend Break'
                    : analysis.missingChecks[0] === 'CHoCH'
                      ? 'CHoCH'
                      : analysis.missingChecks[0] === 'FVG_RETEST' || analysis.missingChecks[0] === 'FVG'
                        ? isAr ? 'اختبار FVG' : 'FVG Retest'
                        : analysis.missingChecks[0] === 'DOUBLE_BOTTOM'
                          ? isAr ? 'قاع مزدوج' : 'Double Btm'
                          : analysis.missingChecks[0] === 'DOUBLE_TOP'
                            ? isAr ? 'قمة مزدوجة' : 'Double Top'
                            : analysis.missingChecks[0] === 'HTF_BIAS'
                              ? isAr ? 'اتجاه HTF' : 'HTF Bias'
                              : analysis.missingChecks[0] === 'BOS_TREND'
                                ? isAr ? 'كسر BOS' : 'BOS Break'
                                : analysis.missingChecks[0] === 'ZONE_RETEST' ||
                                    analysis.missingChecks[0] === 'FVG_OR_OB'
                                  ? isAr ? 'اختبار FVG/OB' : 'Zone Retest'
                                  : analysis.missingChecks[0] === 'REJECTION_TRIGGER'
                                    ? isAr ? 'شمعة رفض' : 'Rejection'
                                    : analysis.missingChecks[0] === 'ADX_TREND'
                                      ? isAr ? 'زخم ADX' : 'ADX Trend'
                                      : isAr ? 'البوابة' : 'Gate'}
            </div>
            <div className="mt-0.5 font-mono text-[9px] text-zinc-500" dir="ltr">
              {analysis.setup ? analysis.setup.side : '—'}
            </div>
          </div>
        </div>

        {/* Block 4: Collapsible Signal Proof & Invalidation (<details>) */}
        <details
          open={analysis.verdict === 'EXIT_INVALIDATED' || activePosition !== null}
          className="group mt-2.5 rounded-lg border border-white/[0.07] bg-[#0a0b0f]"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 select-none [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle
                className={`h-3 w-3 shrink-0 ${
                  analysis.verdict === 'EXIT_INVALIDATED'
                    ? 'text-red-400'
                    : 'text-[#F5B82E]'
                }`}
              />
              <span>
                {isAr ? 'لماذا هذه الإشارة؟ · الإبطال' : 'Signal Proof · Invalidation'}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px]">
              {analysis.signalQuality && (
                <span className="text-[#F5B82E]" dir="ltr">
                  {analysis.signalQuality.score}/100
                </span>
              )}
              <ChevronDown className="h-3.5 w-3.5 text-zinc-400 transition-transform duration-150 group-open:rotate-180" />
            </span>
          </summary>

          <div className="space-y-2 border-t border-white/[0.06] px-2.5 py-2 text-[11px]">
            {analysis.signalQuality && analysis.signalQuality.reasonsAr.length > 0 && (
              <ul className="space-y-1 text-zinc-200">
                {(isAr
                  ? analysis.signalQuality.reasonsAr
                  : analysis.signalQuality.reasonsEn
                ).map((r, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-start gap-1.5 rounded-md border border-white/[0.06] bg-[#12141a] px-2 py-1.5 text-zinc-300">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[#F5B82E]" />
              <span>{isAr ? analysis.invalidationAr : analysis.invalidationEn}</span>
            </div>
          </div>
        </details>
      </div>

      {/* 4 Clean Cockpit Tabs */}
      <div
        role="tablist"
        aria-label={isAr ? 'أقسام لوحة القرار' : 'Decision panel tabs'}
        className="grid grid-cols-4 border-b border-white/[0.07] bg-[#08090c] text-xs font-bold"
      >
        {[
          { id: 'setup' as RailTab, label: isAr ? 'الصفقة' : 'Setup' },
          { id: 'gate' as RailTab, label: isAr ? `البوابة ${analysis.disciplineGate.score}` : `Gate ${analysis.disciplineGate.score}` },
          { id: 'steps' as RailTab, label: isAr ? 'الخطوات' : 'Steps' },
          { id: 'ai' as RailTab, label: isAr ? 'الذكاء' : 'AI Brief' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => handleSelectTab(t.id)}
            className={`relative min-h-[38px] px-1 py-2 text-center transition cursor-pointer ${
              tab === t.id
                ? 'bg-[#111319] text-[#F5B82E]'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            {t.label}
            {tab === t.id && (
              <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#F5B82E]" />
            )}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="p-4">
        {/* TAB 1: SETUP + LOT SIZER + ACTIVE TRADE EXIT MONITOR */}
        {tab === 'setup' && (
          <div className="space-y-4">
            {/* Live Applied Custom Strategy Checklist */}
            {analysis.activeCustomStrategy && (
              <div
                className={`rounded-xl border p-3 text-xs ${
                  analysis.activeCustomStrategy.triggered
                    ? 'border-emerald-500/50 bg-emerald-500/10'
                    : 'border-[#F5B82E]/35 bg-[#0c0c11]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold text-[#F5B82E]">
                      {isAr
                        ? 'استراتيجيتك المطبّقة حياً على الشارت'
                        : 'Your Strategy Live on Chart'}
                    </div>
                    <div className="truncate font-bold text-white">
                      {isAr
                        ? analysis.activeCustomStrategy.titleAr
                        : analysis.activeCustomStrategy.title}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-[10px] font-extrabold">
                    <span className="rounded bg-[#1a1a22] px-1.5 py-0.5 text-[#F5B82E]">
                      P{analysis.activeCustomStrategy.priority}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 ${
                        analysis.activeCustomStrategy.triggered
                          ? 'bg-emerald-500/25 text-emerald-200'
                          : 'bg-[#F5B82E]/15 text-[#F5B82E]'
                      }`}
                    >
                      {analysis.activeCustomStrategy.triggered
                        ? isAr ? 'مكتملة ✓' : 'LIVE ✓'
                        : `${analysis.activeCustomStrategy.matchedCount}/${analysis.activeCustomStrategy.totalChecks}`}
                    </span>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px]">
                  {analysis.activeCustomStrategy.checks.map((chk) => (
                    <div
                      key={chk.id}
                      className={`flex items-center gap-1 rounded-md border px-2 py-1 ${
                        chk.passed
                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                          : 'border-[#23232c] bg-[#08080b] text-[#a1a1aa]'
                      }`}
                    >
                      {chk.passed ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
                      ) : (
                        <Clock className="h-3 w-3 shrink-0 text-[#F5B82E]" />
                      )}
                      <span className="truncate">{isAr ? chk.labelAr : chk.labelEn}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[9px] text-[#a1a1aa]" dir="ltr">
                  <span>SL: {analysis.activeCustomStrategy.slRule === 'SWEEP_WICK' ? 'SWEEP WICK' : 'STRUCTURE'}</span>
                  <span>TARGET: 1:{analysis.activeCustomStrategy.targetRr}</span>
                </div>
              </div>
            )}

            {analysis.setup ? (
              <div>
                {!activePosition && analysis.setup.status === 'MISSED_RAN_AWAY' ? (
                  <div className="mb-2.5 flex items-start gap-2 rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-2 text-[11px] font-bold text-amber-100">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                    <span>
                      {isAr
                        ? 'السعر انطلق وتجاوز منطقة الدخول — لا تطارد السعر. تم إخفاء الخطوط القديمة عن الشارت.'
                        : 'Price already ran past the entry zone — do not chase. Stale lines hidden from chart.'}
                    </span>
                  </div>
                ) : !activePosition && analysis.setup.status === 'INVALIDATED' ? (
                  <div className="mb-2.5 flex items-start gap-2 rounded-lg border border-red-500/45 bg-red-500/10 px-2.5 py-2 text-[11px] font-bold text-red-200">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                    <span>
                      {isAr
                        ? 'تم إبطال خطة المراقبة السابقة بكسر الوقف — بانتظار هيكل جديد.'
                        : 'Previous watchlist plan invalidated by SL breach — awaiting fresh structure.'}
                    </span>
                  </div>
                ) : analysis.verdict === 'WAIT' && !activePosition ? (
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-bold text-amber-200">
                    <span>
                      {isAr
                        ? 'خطة مراقبة مسبقة — بانتظار التأكيد (لا تدخل الآن)'
                        : 'Watchlist Plan — Pending Confirmation (Do Not Enter Yet)'}
                    </span>
                    {isPlanLocked && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#0a0a0c]/70 px-1.5 py-0.5 font-mono text-[9px] text-emerald-300">
                        <Lock className="h-2.5 w-2.5" />
                        {isAr ? 'مثبّت على الإغلاق' : 'LOCKED'}
                        {onResetPlan && (
                          <button
                            type="button"
                            onClick={onResetPlan}
                            className="ms-0.5 text-[#a1a1aa] hover:text-white cursor-pointer"
                            title={isAr ? 'إعادة حساب الخطة يدوياً' : 'Force recalculate plan'}
                            aria-label="Reset locked plan"
                          >
                            <RefreshCw className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </span>
                    )}
                  </div>
                ) : isPlanLocked && !activePosition ? (
                  <div className="mb-2 flex items-center justify-end gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[9px] font-bold text-emerald-300">
                      <Lock className="h-2.5 w-2.5" />
                      {isAr ? 'مثبّت على إغلاق الشمعة' : 'LOCKED TO CLOSED BAR'}
                    </span>
                    {onResetPlan && (
                      <button
                        type="button"
                        onClick={onResetPlan}
                        className="rounded border border-[#24242b] bg-[#101014] p-1 text-[#a1a1aa] hover:border-[#F5B82E]/50 hover:text-white cursor-pointer"
                        title={isAr ? 'إعادة حساب الخطة يدوياً' : 'Force recalculate plan'}
                        aria-label="Reset locked plan"
                      >
                        <RefreshCw className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                ) : null}
                <div className="flex items-center justify-between border-b border-[#1e1e22] pb-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-[11px] font-extrabold ${
                        (displaySetup?.side ?? analysis.setup.side) === 'BUY'
                          ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                          : 'bg-red-500/20 text-red-300 ring-1 ring-red-500/40'
                      }`}
                    >
                      {displaySetup?.side ?? analysis.setup.side}
                    </span>
                    <span className="font-mono text-xs font-bold text-white">{symbol}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#F5B82E] tabular-nums" dir="ltr">
                      R:R 1 : {displaySetup?.riskReward ?? analysis.setup.riskReward}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyMt5Ticket()}
                      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold transition cursor-pointer ${
                        copiedTicket
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/[0.08] bg-[#12141a] text-zinc-300 hover:border-white/20 hover:text-white'
                      }`}
                      title={isAr ? 'نسخ تذكرة الصفقة لـ MT5' : 'Copy MT5 order ticket'}
                    >
                      {copiedTicket ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedTicket ? (isAr ? 'نُسخ' : 'Copied') : 'MT5'}</span>
                    </button>
                  </div>
                </div>

                {(activePosition ||
                  (analysis.setup.status !== 'MISSED_RAN_AWAY' &&
                    analysis.setup.status !== 'INVALIDATED')) && (
                  <div className="mt-2.5 space-y-2">
                    {!activePosition &&
                      analysis.signalQuality &&
                      analysis.signalQuality.entryDistanceUsd !== null && (
                        <div className="flex items-center justify-between rounded-lg border border-[#1f1f26] bg-[#0a0a0d] px-2.5 py-1.5 text-[11px]">
                          <span className="font-semibold text-[#a1a1aa]">
                            {isAr ? 'القرب من الدخول' : 'Entry Proximity'}
                          </span>
                          <span
                            className={`font-mono text-[10px] font-bold tabular-nums ${
                              analysis.signalQuality.proximityState === 'AT_ZONE'
                                ? 'text-emerald-300'
                                : analysis.signalQuality.proximityState === 'APPROACHING'
                                  ? 'text-[#F5B82E]'
                                  : analysis.signalQuality.proximityState === 'EXTENDED'
                                    ? 'text-red-300'
                                    : 'text-[#d4d4d8]'
                            }`}
                          >
                            {analysis.signalQuality.proximityState === 'AT_ZONE'
                              ? isAr
                                ? 'في منطقة الدخول الآن'
                                : 'AT ENTRY ZONE'
                              : analysis.signalQuality.proximityState === 'EXTENDED'
                                ? isAr
                                  ? 'ممتد — لا تطارد'
                                  : 'EXTENDED — SKIP'
                                : isAr
                                  ? `يبعد $${fmt(analysis.signalQuality.entryDistanceUsd)} (${analysis.signalQuality.entryDistancePct}%)`
                                  : `$${fmt(analysis.signalQuality.entryDistanceUsd)} (${analysis.signalQuality.entryDistancePct}%) away`}
                          </span>
                        </div>
                      )}
                    <VisualPriceLadder
                      lang={lang}
                      side={activePosition?.side ?? analysis.setup.side}
                      entry={activePosition?.entryPrice ?? analysis.setup.entry}
                      stopLoss={activePosition?.stopLoss ?? analysis.setup.stopLoss}
                      tp1={activePosition?.tp1 ?? analysis.setup.tp1}
                      tp2={activePosition?.tp2 ?? analysis.setup.tp2}
                      livePrice={analysis.lastPrice}
                    />
                  </div>
                )}

                <div className="divide-y divide-[#18181c]">
                  {[
                    {
                      label: 'ENTRY',
                      price: displaySetup!.entry,
                      note: isAr ? displaySetup!.entryRationaleAr : displaySetup!.entryRationaleEn,
                    },
                    {
                      label: 'STOP',
                      price: displaySetup!.stopLoss,
                      note: isAr ? displaySetup!.stopRationaleAr : displaySetup!.stopRationaleEn,
                    },
                    {
                      label: 'TP 1',
                      price: displaySetup!.tp1,
                      note: isAr ? displaySetup!.tp1RationaleAr : displaySetup!.tp1RationaleEn,
                    },
                    {
                      label: 'TP 2',
                      price: displaySetup!.tp2,
                      note: isAr ? displaySetup!.tp2RationaleAr : displaySetup!.tp2RationaleEn,
                    },
                  ].map((row) => (
                    <div key={row.label} className="grid grid-cols-3 items-center py-2 text-xs">
                      <span className="font-mono font-semibold text-[#a1a1aa]">{row.label}</span>
                      <span className="text-center font-mono text-sm font-bold text-[#F5B82E] tabular-nums" dir="ltr">
                        {fmt(row.price)}
                      </span>
                      <span className="text-end text-[11px] text-[#d4d4d8]">{row.note}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-3 text-center text-xs text-[#a1a1aa]">
                {isAr ? 'لا يوجد نموذج صفقة مكتمل بعد.' : 'No trade setup computed yet.'}
              </div>
            )}

            {/* Built-In Risk & Gold Lot / BTC Position Sizer */}
            {sizePlan && (
              <div className="rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-3">
                <div className="flex items-center justify-between text-xs font-bold text-white">
                  <span className="inline-flex items-center gap-1.5">
                    <Calculator className="h-3.5 w-3.5 text-[#F5B82E]" />
                    {isAr ? 'حاسبة اللوت والمخاطرة' : 'Position Size Calculator'}
                  </span>
                  {sizePlan.volatilityMultiplier < 1 && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] text-amber-300">
                      {isAr ? `تقليص ${sizePlan.volatilityMultiplier}x` : `${sizePlan.volatilityMultiplier}x VOL`}
                    </span>
                  )}
                </div>

                <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-[#a1a1aa]">
                      {isAr ? 'رأس المال ($)' : 'Account ($)'}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      value={equityInput}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/[^0-9.]/g, '');
                        const normalized =
                          raw.length > 1 && raw.startsWith('0') && !raw.startsWith('0.')
                            ? raw.replace(/^0+/, '') || '0'
                            : raw;
                        setEquityInput(normalized);
                        const num = Number(normalized);
                        if (Number.isFinite(num) && num >= 0) {
                          saveRisk(num, riskPercent);
                        }
                      }}
                      className="w-full rounded-lg border border-[#2c2c32] bg-[#141416] px-2.5 py-1.5 font-mono text-xs text-white focus:border-[#F5B82E] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-[#a1a1aa]">
                      {isAr ? 'المخاطرة (%)' : 'Risk (%)'}
                    </label>
                    <div className="flex gap-1">
                      {[0.5, 1, 2].map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => saveRisk(accountEquity, r)}
                          className={`flex-1 rounded-lg border py-1.5 font-mono text-[11px] font-bold transition cursor-pointer ${
                            riskPercent === r
                              ? 'border-[#F5B82E] bg-[#F5B82E] text-[#060606]'
                              : 'border-[#2c2c32] bg-[#141416] text-[#a1a1aa] hover:text-white'
                          }`}
                        >
                          {r}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg bg-[#121215] p-2 text-center font-mono tabular-nums" dir="ltr">
                  <div>
                    <div className="text-[9px] text-[#71717a]">
                      {symbol === 'XAUUSD' ? 'GOLD LOT' : 'SIZE'}
                    </div>
                    <div className="text-xs font-extrabold text-[#F5B82E]">
                      {symbol === 'XAUUSD'
                        ? `${sizePlan.goldLots} lot`
                        : `${sizePlan.units} ${sizePlan.unitLabel}`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] text-[#71717a]">RISK USD</div>
                    <div className="text-xs font-bold text-red-300">-${sizePlan.dollarRisk}</div>
                  </div>
                  <div>
                    <div className="text-[9px] text-[#71717a]">TP2 USD</div>
                    <div className="text-xs font-bold text-emerald-300">+${sizePlan.tp2ProfitUsd}</div>
                  </div>
                </div>

                {/* Transparent formula & broker cost verification */}
                <div className="mt-2 space-y-1 rounded-lg border border-[#1e1e26] bg-[#0d0d11] px-2.5 py-1.5 font-mono text-[10px] tabular-nums" dir="ltr">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[#d4d4d8]">
                    <span>
                      {symbol === 'XAUUSD'
                        ? `${sizePlan.goldLots} lot × 100oz × $${sizePlan.stopDistance}`
                        : `${sizePlan.units} BTC × $${sizePlan.stopDistance}`}
                    </span>
                    <span className="font-bold text-[#F5B82E]">
                      = -${sizePlan.dollarRisk} ({sizePlan.actualRiskPercent}% / {sizePlan.effectiveRiskPercent}%)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-[#a1a1aa]">
                      {isAr ? 'تكلفة الوسيط المقدّرة (Raw ECN):' : 'Est. Broker Cost (Raw ECN):'}
                    </span>
                    <span
                      className={`font-bold ${
                        sizePlan.costPctOf1R >= 10
                          ? 'text-red-300'
                          : sizePlan.costPctOf1R >= 6
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      ≈ {sizePlan.costPctOf1R}% of 1R (${sizePlan.estimatedCostPerUnit}/u)
                    </span>
                  </div>
                </div>

                {sizePlan.minLotTooWide && (
                  <div className="mt-2 rounded-lg border border-red-500/45 bg-red-500/10 px-2.5 py-1.5 text-[10px] font-bold text-red-200">
                    {isAr
                      ? `تحذير: أقل لوت ذهب (0.01 = 1oz) يخاطر بـ $${sizePlan.stopDistance}، وهو أعلى من ميزانيتك ($${sizePlan.budgetRiskUsd}). لا تفتح الصفقة بهذا الرصيد أو انتظر ستوب أقرب.`
                      : `Warning: min Gold lot (0.01 = 1oz) risks $${sizePlan.stopDistance}, exceeding your $${sizePlan.budgetRiskUsd} budget.`}
                  </div>
                )}

                {!sizePlan.minLotTooWide && sizePlan.costPctOf1R >= 10 && (
                  <div className="mt-2 rounded-lg border border-amber-500/45 bg-amber-500/10 px-2.5 py-1.5 text-[10px] font-semibold text-amber-200">
                    {isAr
                      ? `الستوب ضيق جداً: تكلفة الوسيط تلتهم ${sizePlan.costPctOf1R}% من وحدة المخاطرة (1R).`
                      : `Tight stop: broker fees consume ${sizePlan.costPctOf1R}% of 1R before price moves.`}
                  </div>
                )}
              </div>
            )}

            {/* Track Entry / Active Trade Exit Manager */}
            <div className="border-t border-[#1e1e22] pt-3">
              {!activePosition ? (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    {analysis.setup && (
                      <button
                        type="button"
                        onClick={() => onTrackTrade()}
                        className={`flex-1 rounded-xl px-3 py-2.5 text-xs font-extrabold transition cursor-pointer ${
                          analysis.verdict === 'ENTER_BUY'
                            ? 'bg-emerald-400 text-[#060606] hover:bg-emerald-300'
                            : analysis.verdict === 'ENTER_SELL'
                              ? 'bg-red-400 text-[#060606] hover:bg-red-300'
                              : 'border border-[#F5B82E]/45 bg-[#F5B82E]/10 text-[#F5B82E] hover:bg-[#F5B82E]/20'
                        }`}
                      >
                        {analysis.verdict === 'ENTER_BUY' || analysis.verdict === 'ENTER_SELL'
                          ? isAr
                            ? `ادخل وتتبع الصفقة الآن (${analysis.setup.side === 'BUY' ? 'شراء' : 'بيع'})`
                            : `Enter & Track Now (${analysis.setup.side})`
                          : isAr
                            ? `مراقبة كصفقة (${analysis.setup.side === 'BUY' ? 'شراء' : 'بيع'})`
                            : `Track Watchlist (${analysis.setup.side})`}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={openCustomForm}
                      className="rounded-xl border border-white/[0.08] bg-[#12141a] px-3 py-2.5 text-xs font-semibold text-zinc-200 transition hover:border-white/20 hover:text-white cursor-pointer"
                    >
                      {isAr ? 'يدوي' : 'Custom'}
                    </button>
                  </div>

                  {showCustomEntry && (
                    <form
                      onSubmit={submitCustomTrade}
                      className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#26262b] bg-[#09090b] p-2.5"
                    >
                      <div className="col-span-2 grid grid-cols-2 gap-1">
                        {(['BUY', 'SELL'] as const).map((sideOpt) => (
                          <button
                            key={sideOpt}
                            type="button"
                            onClick={() => {
                              setCustomSide(sideOpt);
                              setCustomError(null);
                            }}
                            className={`rounded-lg border py-1 font-mono text-[11px] font-extrabold transition cursor-pointer ${
                              customSide === sideOpt
                                ? sideOpt === 'BUY'
                                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                                  : 'border-red-400 bg-red-500/20 text-red-300'
                                : 'border-[#2c2c32] bg-[#141416] text-[#a1a1aa]'
                            }`}
                          >
                            {sideOpt === 'BUY' ? (isAr ? 'شراء BUY' : 'BUY') : isAr ? 'بيع SELL' : 'SELL'}
                          </button>
                        ))}
                      </div>
                      <input type="number" step="any" min="0" required value={customEntry} onChange={(e) => { setCustomEntry(e.target.value); setCustomError(null); }} placeholder="ENTRY" className="rounded-lg border border-[#2c2c32] bg-[#141416] px-2 py-1.5 font-mono text-xs text-white focus:border-[#F5B82E] focus:outline-none" />
                      <input type="number" step="any" min="0" required value={customSl} onChange={(e) => { setCustomSl(e.target.value); setCustomError(null); }} placeholder="SL" className="rounded-lg border border-[#2c2c32] bg-[#141416] px-2 py-1.5 font-mono text-xs text-white focus:border-[#F5B82E] focus:outline-none" />
                      <input type="number" step="any" min="0" required value={customTp1} onChange={(e) => { setCustomTp1(e.target.value); setCustomError(null); }} placeholder="TP1" className="rounded-lg border border-[#2c2c32] bg-[#141416] px-2 py-1.5 font-mono text-xs text-white focus:border-[#F5B82E] focus:outline-none" />
                      <input type="number" step="any" min="0" required value={customTp2} onChange={(e) => { setCustomTp2(e.target.value); setCustomError(null); }} placeholder="TP2" className="rounded-lg border border-[#2c2c32] bg-[#141416] px-2 py-1.5 font-mono text-xs text-white focus:border-[#F5B82E] focus:outline-none" />
                      {customError && (
                        <p className="col-span-2 text-[10px] font-semibold text-red-300">
                          {customError}
                        </p>
                      )}
                      <button type="submit" className="col-span-2 rounded-lg bg-[#F5B82E] py-1.5 text-xs font-bold text-[#060606] hover:bg-[#ffd059] cursor-pointer">
                        {isAr ? 'ابدأ مراقبة الخروج' : 'Start Exit Monitor'}
                      </button>
                    </form>
                  )}
                </div>
              ) : (
                <div className="space-y-2 rounded-xl border border-[#F5B82E]/40 bg-[#F5B82E]/[0.07] p-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="rounded bg-[#F5B82E] px-1.5 py-0.5 font-mono font-extrabold text-[#060606]">
                        {activePosition.side}
                      </span>
                      <span className="font-mono text-white tabular-nums" dir="ltr">
                        @ {fmt(activePosition.entryPrice)}
                      </span>
                    </div>
                    {analysis.positionMetrics && (
                      <div className="text-end font-mono tabular-nums" dir="ltr">
                        <div
                          className={`text-sm font-extrabold ${
                            analysis.positionMetrics.unrealizedPercent >= 0
                              ? 'text-emerald-400'
                              : 'text-red-400'
                          }`}
                        >
                          {analysis.positionMetrics.unrealizedPercent >= 0 ? '+' : ''}
                          {analysis.positionMetrics.unrealizedPercent.toFixed(2)}%
                        </div>
                        {activeR && (
                          <div
                            className={`text-[10px] font-bold ${
                              activeR.rMultiple >= 0 ? 'text-emerald-300' : 'text-red-300'
                            }`}
                          >
                            {activeR.rMultiple >= 0 ? '+' : ''}
                            {activeR.rMultiple.toFixed(2)}R
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {analysis.exitGuidance && (
                    <div className="text-[11px] text-[#e4e4e7]">
                      {analysis.exitGuidance.trailingStopPrice && (
                        <div className="mb-1 font-mono text-[#F5B82E]" dir="ltr">
                          TRAIL SL: {fmt(analysis.exitGuidance.trailingStopPrice)}
                        </div>
                      )}
                      <span>
                        {isAr ? analysis.exitGuidance.reasonAr : analysis.exitGuidance.reasonEn}
                      </span>
                    </div>
                  )}

                  <div className="flex gap-2">
                    {onMoveSlToBreakeven &&
                      activePosition.stopLoss !== activePosition.entryPrice && (
                        <button
                          type="button"
                          onClick={onMoveSlToBreakeven}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-500/45 bg-emerald-500/15 py-1.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25 cursor-pointer"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>{isAr ? 'تأمين BE' : 'Move SL → BE'}</span>
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={onCloseTrade}
                      className="flex-1 rounded-lg border border-red-500/40 bg-red-500/15 py-1.5 text-xs font-bold text-red-200 transition hover:bg-red-500/25 cursor-pointer"
                    >
                      {isAr ? 'إغلاق الصفقة' : 'Close Trade'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: 6-POINT PRE-TRADE DISCIPLINE GATE */}
        {tab === 'gate' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-zinc-300">
                {isAr ? 'حالة فلاتر الانضباط' : 'Discipline Gate Overview'}
              </span>
              <GateSixPips
                checks={analysis.disciplineGate.checks}
                lang={lang}
              />
            </div>
            {analysis.disciplineGate.checks.map((chk) => (
              <div
                key={chk.id}
                className="flex items-start gap-2.5 rounded-xl border border-white/[0.07] bg-[#0a0b0f] p-2.5"
              >
                {chk.passed ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold text-white">
                    <span>{isAr ? chk.labelAr : chk.labelEn}</span>
                    {chk.critical && (
                      <span className="rounded bg-[#1e1e22] px-1.5 py-0.5 font-mono text-[9px] text-[#F5B82E]">
                        {isAr ? 'حرج' : 'CORE'}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#a1a1aa]">
                    {isAr ? chk.detailAr : chk.detailEn}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 3: PLAYBOOK STEPS 01–06 + MODEL + RECAP */}
        {tab === 'steps' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1">
              {[
                { idx: 0, label: 'MODEL' },
                { idx: 1, label: '01' },
                { idx: 2, label: '02' },
                { idx: 3, label: '03' },
                { idx: 4, label: '04' },
                { idx: 5, label: '05' },
                { idx: 6, label: '06' },
                { idx: 7, label: 'RECAP' },
              ].map((t) => {
                const active = activeStep === t.idx;
                const done = t.idx >= 1 && t.idx <= 6 && analysis.steps[t.idx - 1]?.completed;
                return (
                  <button
                    key={t.idx}
                    type="button"
                    onClick={() => onSelectStep(t.idx)}
                    className={`rounded-md border px-2 py-1 font-mono text-[10px] font-bold transition cursor-pointer ${
                      active
                        ? 'border-[#F5B82E] bg-[#F5B82E] text-[#060606]'
                        : done
                          ? 'border-[#F5B82E]/40 bg-[#F5B82E]/10 text-[#F5B82E]'
                          : 'border-[#26262b] bg-[#121215] text-[#a1a1aa]'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {activeStep === 0 && (
              <div className="space-y-2">
                {analysis.recap.map((item) => (
                  <div key={item.code} className="flex items-center justify-between rounded-lg border border-[#1e1e22] bg-[#0a0a0c] px-3 py-2 text-xs">
                    <span className="font-mono font-bold text-[#F5B82E]">{item.code}</span>
                    <span className="font-semibold text-white">{isAr ? item.labelAr : item.labelEn}</span>
                  </div>
                ))}
              </div>
            )}

            {activeStep >= 1 && activeStep <= 6 && currentStep && (
              <div className="rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-3">
                <div className="font-mono text-[10px] text-[#F5B82E]">
                  {isAr ? currentStep.eyebrowAr : currentStep.eyebrowEn}
                </div>
                <div className="mt-1 text-sm font-bold text-white">
                  {isAr ? currentStep.titleAr : currentStep.titleEn}
                </div>
                <ul className="mt-2 space-y-1.5 text-xs text-[#d4d4d8]">
                  {(isAr ? currentStep.bulletsAr : currentStep.bulletsEn).map((b, i) => (
                    <li key={i} className="flex items-start gap-2">
                      {currentStep.completed ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#71717a]" />
                      )}
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {activeStep === 7 && (
              <div className="space-y-2">
                {analysis.recap.map((item) => (
                  <div key={item.code} className="flex items-center justify-between rounded-lg border border-[#1e1e22] bg-[#0a0a0c] px-3 py-2 text-xs">
                    <span className="font-mono font-bold text-[#F5B82E]">{item.code}</span>
                    <span className="font-semibold text-white">{isAr ? item.labelAr : item.labelEn}</span>
                  </div>
                ))}
                {BRAND.ctaUrl && (
                  <a
                    href={BRAND.ctaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 block w-full rounded-xl bg-[#F5B82E] py-2 text-center text-xs font-extrabold text-[#060606] hover:bg-[#ffd059]"
                  >
                    {isAr ? BRAND.ctaLabelAr : BRAND.ctaLabelEn}
                  </a>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: AI STRATEGY BRAIN BRIEF + MODEL SELECTOR & TESTER */}
        {tab === 'ai' && (
          <div className="space-y-3">
            {/* Multi-Provider Model Selector & 1-Click Live Test */}
            <div className="rounded-xl border border-[#F5B82E]/35 bg-[#0c0c0f] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#F5B82E]">
                  <Bot className="h-3.5 w-3.5" />
                  {isAr ? 'نموذج الذكاء الاصطناعي' : 'AI Provider & Model'}
                </span>
                <span className="font-mono text-[9px] text-[#71717a]" dir="ltr">
                  {aiSelection.provider.toUpperCase()}
                </span>
              </div>

              <select
                aria-label={isAr ? 'اختيار مزوّد ونموذج الذكاء الاصطناعي' : 'Select AI provider and model'}
                value={`${aiSelection.provider}::${aiSelection.model}`}
                onChange={(e) => {
                  const [prov, ...rest] = e.target.value.split('::');
                  setTestResult(null);
                  onChangeAiSelection({
                    provider: prov as AiProviderId,
                    model: rest.join('::'),
                  });
                }}
                className="w-full rounded-lg border border-[#2c2c32] bg-[#141416] px-2.5 py-2 font-mono text-[11px] text-white focus:border-[#F5B82E] focus:outline-none"
              >
                <optgroup label={isAr ? 'Groq — مجاني وسريع جداً' : 'Groq — Live Free (Fastest)'}>
                  {AI_MODEL_CATALOG.filter((m) => m.provider === 'groq').map((m) => (
                    <option key={`${m.provider}::${m.model}`} value={`${m.provider}::${m.model}`}>
                      {isAr ? m.labelAr : m.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={isAr ? 'NVIDIA NIM — مجاني (Nemotron 120B / GLM / Qwen4)' : 'NVIDIA NIM — Live Free (Nemotron 120B / GLM / Qwen4)'}>
                  {AI_MODEL_CATALOG.filter((m) => m.provider === 'nvidia').map((m) => (
                    <option key={`${m.provider}::${m.model}`} value={`${m.provider}::${m.model}`}>
                      {isAr ? m.labelAr : m.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={isAr ? 'OpenCode — مجاني* (مقيد) ورصيد/BYOK' : 'OpenCode — Free* (App-Gated) & Credits/BYOK'}>
                  {AI_MODEL_CATALOG.filter((m) => m.provider === 'opencode').map((m) => (
                    <option key={`${m.provider}::${m.model}`} value={`${m.provider}::${m.model}`}>
                      {isAr ? m.labelAr : m.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={isAr ? 'Google Gemini' : 'Google Gemini'}>
                  {AI_MODEL_CATALOG.filter((m) => m.provider === 'gemini').map((m) => (
                    <option key={`${m.provider}::${m.model}`} value={`${m.provider}::${m.model}`}>
                      {isAr ? m.labelAr : m.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={isAr ? 'المحرك المحلي (بدون API)' : 'Local Engine'}>
                  {AI_MODEL_CATALOG.filter((m) => m.provider === 'deterministic').map((m) => (
                    <option key={`${m.provider}::${m.model}`} value={`${m.provider}::${m.model}`}>
                      {isAr ? m.labelAr : m.label}
                    </option>
                  ))}
                </optgroup>
              </select>

              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleTestApi()}
                  disabled={testingApi}
                  className="flex-1 rounded-lg bg-[#F5B82E] py-1.5 text-[11px] font-extrabold text-[#060606] transition hover:bg-[#ffd059] disabled:opacity-60 cursor-pointer"
                >
                  {testingApi
                    ? isAr
                      ? 'جارٍ الاختبار...'
                      : 'Testing...'
                    : isAr
                      ? 'اختبار API الآن'
                      : 'Test API Live'}
                </button>
                <button
                  type="button"
                  onClick={onRefreshAi}
                  disabled={aiLoading}
                  className="rounded-lg border border-[#2c2c32] bg-[#141416] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:border-[#F5B82E]/60 cursor-pointer disabled:opacity-50"
                >
                  {isAr ? 'تحليل' : 'Run'}
                </button>
              </div>

              {testResult && (
                <div
                  className={`rounded-lg border p-2 text-[11px] ${
                    testResult.ok
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-red-500/40 bg-red-500/10 text-red-200'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[10px] font-bold" dir="ltr">
                    <span>
                      {testResult.ok ? 'PASS' : 'FAIL'} · HTTP {testResult.statusCode}
                    </span>
                    <span>
                      {testResult.latencyMs}ms · {testResult.jsonValid ? 'JSON OK' : 'RAW'}
                    </span>
                  </div>
                  <div className="mt-1 text-[10px] leading-relaxed">
                    {testResult.ok ? testResult.preview : testResult.errorDetail}
                  </div>
                </div>
              )}

              {aiModelNote && !testResult && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[10px] text-amber-200 leading-relaxed">
                  {aiModelNote}
                </div>
              )}
            </div>

            {/* Structured Bull / Bear / Key Risk AI Thesis */}
            {analysis.aiThesis &&
              (analysis.aiThesis.bullCaseAr ||
                analysis.aiThesis.bullCaseEn ||
                analysis.aiThesis.bearCaseAr ||
                analysis.aiThesis.bearCaseEn ||
                analysis.aiThesis.keyRiskAr ||
                analysis.aiThesis.keyRiskEn ||
                analysis.aiThesis.hallucinationGuarded) && (
                <div className="rounded-xl border border-[#24242d] bg-[#0a0a0e] p-3 space-y-2 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-bold text-[#F5B82E]">
                      {isAr ? 'رؤية الذكاء المؤسسية (صعود / هبوط / مخاطرة)' : 'AI Thesis (Bull / Bear / Risk)'}
                    </span>
                    {analysis.aiThesis.hallucinationGuarded && (
                      <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-300">
                        {isAr ? 'محمي ضد هلوسة الأسعار' : 'PRICE GUARDED'}
                      </span>
                    )}
                  </div>
                  {(isAr ? analysis.aiThesis.bullCaseAr : analysis.aiThesis.bullCaseEn) && (
                    <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-1.5 text-emerald-200">
                      <span className="font-bold">{isAr ? 'السيناريو الصاعد: ' : 'Bull Case: '}</span>
                      {isAr ? analysis.aiThesis.bullCaseAr : analysis.aiThesis.bullCaseEn}
                    </div>
                  )}
                  {(isAr ? analysis.aiThesis.bearCaseAr : analysis.aiThesis.bearCaseEn) && (
                    <div className="rounded-lg border border-red-500/20 bg-red-500/5 px-2.5 py-1.5 text-red-200">
                      <span className="font-bold">{isAr ? 'السيناريو الهابط: ' : 'Bear Case: '}</span>
                      {isAr ? analysis.aiThesis.bearCaseAr : analysis.aiThesis.bearCaseEn}
                    </div>
                  )}
                  {(isAr ? analysis.aiThesis.keyRiskAr : analysis.aiThesis.keyRiskEn) && (
                    <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-amber-200">
                      <span className="font-bold">{isAr ? 'الخطر الرئيسي: ' : 'Key Risk: '}</span>
                      {isAr ? analysis.aiThesis.keyRiskAr : analysis.aiThesis.keyRiskEn}
                    </div>
                  )}
                </div>
              )}

            {/* 2-Model AI Consensus Committee */}
            <div className="rounded-xl border border-[#2c2c38] bg-[#0c0c11] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-bold text-white">
                  {isAr ? 'لجنة الإجماع المزدوج (2 AI)' : '2-Model Consensus Committee'}
                </div>
                <button
                  type="button"
                  onClick={() => void handleRunConsensus()}
                  disabled={consensusLoading}
                  className="rounded-lg border border-[#F5B82E]/50 bg-[#F5B82E]/15 px-2.5 py-1 text-[10px] font-extrabold text-[#F5B82E] transition hover:bg-[#F5B82E] hover:text-[#060606] disabled:opacity-50 cursor-pointer"
                >
                  {consensusLoading
                    ? isAr
                      ? 'جارٍ التحكيم...'
                      : 'Polling 2 AIs...'
                    : isAr
                      ? 'تحكيم مزدوج (2 AI)'
                      : 'Run 2-AI Vote'}
                </button>
              </div>
              {consensusError && (
                <p className="text-[10px] text-red-300">{consensusError}</p>
              )}
              {consensusResult && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span
                      className={`rounded border px-1.5 py-0.5 font-extrabold ${
                        consensusResult.agreement === 'AGREED'
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : consensusResult.agreement === 'SPLIT'
                            ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                            : 'border-sky-400/40 bg-sky-500/10 text-sky-300'
                      }`}
                    >
                      {consensusResult.agreement === 'AGREED'
                        ? isAr ? 'اتفاق 2/2 · AGREED' : 'AGREED 2/2'
                        : consensusResult.agreement === 'SPLIT'
                          ? isAr ? 'انقسام 1/2 · SPLIT (حذر)' : 'SPLIT 1/2 · CAUTION'
                          : isAr ? 'تصويت نموذج واحد' : 'SINGLE VOTE'}
                    </span>
                    <span className="font-bold text-white">
                      {consensusResult.recommendedVerdict}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {consensusResult.votes.map((v) => (
                      <div
                        key={v.provider}
                        className="rounded-lg border border-[#1f1f26] bg-[#08080b] p-2 text-[10px]"
                      >
                        <div className="flex items-center justify-between font-mono font-bold" dir="ltr">
                          <span className="text-[#F5B82E]">
                            {v.provider.toUpperCase()} 120B
                          </span>
                          <span
                            className={
                              v.verdict === 'ENTER_BUY'
                                ? 'text-emerald-300'
                                : v.verdict === 'ENTER_SELL'
                                  ? 'text-red-300'
                                  : 'text-amber-300'
                            }
                          >
                            {v.verdict} · {v.confidence}% · {v.latencyMs}ms
                          </span>
                        </div>
                        <p className="mt-1 leading-relaxed text-[#e4e4e7]">
                          {isAr ? v.summaryAr : v.summaryEn}
                        </p>
                        <p className="mt-1 text-amber-200/90">
                          <span className="font-bold">
                            {isAr ? 'محامي الشيطان: ' : 'Devil\'s Advocate: '}
                          </span>
                          {isAr ? v.devilAdvocateAr : v.devilAdvocateEn}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#1e1e22] bg-[#0a0a0c] p-3">
              <div className="text-[11px] font-bold text-[#F5B82E]">
                {isAr ? 'الاستراتيجية المُفعّلة حالياً' : 'Active Strategy Selection'}
              </div>
              <div className="mt-1 text-xs font-semibold text-white">
                {isAr ? analysis.regime.recommendedStrategyAr : analysis.regime.recommendedStrategyEn}
              </div>
              <p className="mt-1 text-[11px] text-[#a1a1aa]">
                {isAr ? analysis.session.noteAr : analysis.session.noteEn}
              </p>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-bold text-[#d4d4d8]">
                {isAr ? 'الاستراتيجيات المرجعية المطبقة:' : 'Cited Strategy Modules:'}
              </div>
              <div className="space-y-1.5">
                {citedModules.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#1e1e22] bg-[#0f0f12] px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white">
                        {isAr ? m.titleAr : m.title}
                      </div>
                      <div className="truncate font-mono text-[9px] text-[#71717a]">
                        {m.sourceType.toUpperCase()} · {m.assetScope}
                      </div>
                    </div>
                    <span className="rounded bg-[#F5B82E]/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#F5B82E]">
                      P{m.priority}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              {onOpenCopilot && (
                <button
                  type="button"
                  onClick={onOpenCopilot}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.1] bg-[#12141a] py-2.5 text-xs font-bold text-zinc-200 transition hover:border-white/20 hover:text-white cursor-pointer"
                >
                  <Bot className="h-4 w-4 text-zinc-400" />
                  <span>
                    {isAr
                      ? 'فتح المحادثة وتحليل صور الشارت (Vision)'
                      : 'Open AI Co-Pilot & Chart Vision'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenBrain}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#F5B82E]/40 bg-[#F5B82E]/10 py-2.5 text-xs font-bold text-[#F5B82E] transition hover:bg-[#F5B82E]/20 cursor-pointer"
              >
                <Brain className="h-4 w-4" />
                <span>
                  {isAr ? 'إضافة كتاب PDF / فيديو / استراتيجية' : 'Teach AI: Add PDF / Video / Rule'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
