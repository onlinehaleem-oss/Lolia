import type { SymbolId, Timeframe } from '@/lib/market/types';
import { estimateRoundTripCostPerUnit } from '@/lib/quant/statsAndCosts';
import type { SmcAnalysisResult } from '@/lib/smc/types';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

const recentSnapshotKeys = new Map<string, number>();
const MAX_DEDUPE_ENTRIES = 500;

export interface LogSignalSnapshotParams {
  symbol: SymbolId;
  timeframe: Timeframe;
  analysis: SmcAnalysisResult;
  source: string;
  provider?: string;
  model?: string;
  latencyMs?: number;
  sourceFeed?: string;
  frozenConfigId?: string | null;
  configHash?: string | null;
}

/**
 * Persists a deduped before-the-fact signal snapshot to Supabase `signal_snapshots`.
 * No-ops gracefully when Supabase service_role is not configured or the exact bar+verdict was already logged.
 */
export async function logVerifiedSignalSnapshot(
  params: LogSignalSnapshotParams,
): Promise<boolean> {
  const { symbol, timeframe, analysis } = params;
  if (!analysis.lastCandleTime || analysis.lastCandleTime <= 0) return false;

  const dedupeKey = `${symbol}:${timeframe}:${analysis.lastCandleTime}:${analysis.verdict}`;
  if (recentSnapshotKeys.has(dedupeKey)) return false;

  const admin = createAdminSupabaseClient();
  if (!admin) return false;

  if (recentSnapshotKeys.size >= MAX_DEDUPE_ENTRIES) {
    recentSnapshotKeys.clear();
  }
  recentSnapshotKeys.set(dedupeKey, Date.now());

  const setup = analysis.setup;
  const stopDist = setup ? Math.abs(setup.entry - setup.stopLoss) : 0;
  const cost = estimateRoundTripCostPerUnit({
    symbol,
    entryPrice: setup?.entry ?? analysis.lastPrice,
    stopDistance: stopDist,
    costProfile: 'RAW_ECN',
    slippageBps: 0,
    holdHours: 0,
  });

  try {
    const { error } = await admin.from('signal_snapshots').insert({
      symbol,
      timeframe,
      verdict: analysis.verdict,
      confidence: Math.round(analysis.confidence),
      entry_price: setup?.entry ?? null,
      stop_loss: setup?.stopLoss ?? null,
      tp1: setup?.tp1 ?? null,
      tp2: setup?.tp2 ?? null,
      risk_reward: setup?.riskReward ?? null,
      headline_ar: analysis.headlineAr,
      headline_en: analysis.headlineEn,
      payload: {
        loggedBeforeFact: true,
        computedFromPrice: analysis.lastPrice,
        estimatedSpreadUsd: cost.spreadCommissionPerUnit,
        costPctOf1R: cost.costPctOf1R,
        frozenConfigId: params.frozenConfigId ?? null,
        configHash: params.configHash ?? null,
        sourceFeed: params.sourceFeed ?? params.source,
        source: params.source,
        provider: params.provider ?? 'deterministic',
        model: params.model ?? 'smc-v2',
        latencyMs: params.latencyMs ?? 0,
        lastPrice: analysis.lastPrice,
        regime: analysis.regime.regime,
        adx: analysis.regime.adx,
        session: analysis.session.activeSession,
        gateScore: analysis.disciplineGate.score,
        citedStrategies: analysis.citedStrategies,
        grade: analysis.signalQuality?.grade ?? null,
        qualityScore: analysis.signalQuality?.score ?? null,
        playbookMode: analysis.playbookMode ?? null,
      },
    });
    if (error) {
      recentSnapshotKeys.delete(dedupeKey);
      return false;
    }
    return true;
  } catch {
    recentSnapshotKeys.delete(dedupeKey);
    return false;
  }
}
