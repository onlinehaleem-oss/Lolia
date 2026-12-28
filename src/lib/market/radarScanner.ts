import { getMacroIntel, type MacroIntelResponse } from './macroIntel';
import { getMarketCandles } from './providers';
import type { SymbolId } from './types';
import { logVerifiedSignalSnapshot } from '@/lib/journal/signalLogger';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';
import type { SignalGrade, SignalVerdict } from '@/lib/smc/types';
import { computeHtfBias } from '@/lib/strategy/goldPlaybook';

export interface RadarCell {
  symbol: SymbolId;
  timeframe: '5m' | '15m' | '1h';
  lastPrice: number;
  verdict: SignalVerdict;
  side: 'BUY' | 'SELL' | null;
  confidence: number;
  grade: SignalGrade;
  playbookMode?: 'REVERSAL' | 'TREND_CONTINUATION';
  gateScore: number;
  gateMax: number;
  gateApproved: boolean;
  riskReward: number | null;
  headlineAr: string;
  headlineEn: string;
}

export interface RadarScanResponse {
  updatedAt: number;
  cells: RadarCell[];
  bestOpportunity: RadarCell | null;
  loggedCount?: number;
}

export interface ScanMarketOptions {
  forceFresh?: boolean;
  awaitLog?: boolean;
  logSource?: string;
}

let cachedRadar: { data: RadarScanResponse; expiresAt: number } | null = null;

export function pickBestOpportunity(cells: RadarCell[]): RadarCell | null {
  if (cells.length === 0) return null;
  const rank = (c: RadarCell): number => {
    const actionable =
      c.verdict === 'ENTER_BUY' || c.verdict === 'ENTER_SELL' ? 1000 : 0;
    const gradeBoost = c.grade === 'A+' ? 300 : c.grade === 'A' ? 150 : 0;
    const approved = c.gateApproved ? 200 : 0;
    return actionable + gradeBoost + approved + c.gateScore * 20 + c.confidence;
  };
  return [...cells].sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

export async function scanMarketOpportunities(
  options?: ScanMarketOptions,
): Promise<RadarScanResponse> {
  const forceFresh = Boolean(options?.forceFresh);
  const awaitLog = Boolean(options?.awaitLog);
  const logSource = options?.logSource ?? 'radar-live-smc';

  if (!forceFresh && cachedRadar && Date.now() < cachedRadar.expiresAt) {
    return cachedRadar.data;
  }

  let loggedCount = 0;

  const symbols: SymbolId[] = ['XAUUSD', 'BTCUSDT'];
  const timeframes: Array<'5m' | '15m' | '1h'> = ['5m', '15m', '1h'];

  const [goldRes, btcRes] = await Promise.allSettled([
    getMacroIntel('XAUUSD'),
    getMacroIntel('BTCUSDT'),
  ]);
  const macroBySymbol: Record<SymbolId, MacroIntelResponse | null> = {
    XAUUSD: goldRes.status === 'fulfilled' ? goldRes.value : null,
    BTCUSDT: btcRes.status === 'fulfilled' ? btcRes.value : null,
  };
  const goldNews = macroBySymbol.XAUUSD?.news.blackoutActive
    ? {
        active: true,
        title: macroBySymbol.XAUUSD.news.activeEvent?.title,
        minutesUntil: macroBySymbol.XAUUSD.news.activeEvent?.minutesUntil,
      }
    : null;

  const jobs = symbols.flatMap((symbol) =>
    timeframes.map(async (timeframe): Promise<RadarCell> => {
      const htfTf: '1h' | '4h' = timeframe === '1h' ? '4h' : '1h';
      const [feed, htfFeed] = await Promise.all([
        getMarketCandles(symbol, timeframe, 180, { preferSpot: false }),
        getMarketCandles(symbol, htfTf, 120, { preferSpot: false }).catch(() => null),
      ]);
      const htfBias = htfFeed ? computeHtfBias(htfFeed.candles, htfTf) : null;
      const smc = analyzeMarketSmc(feed.candles, null, {
        symbol,
        htfBias,
        newsBlackout: symbol === 'XAUUSD' ? goldNews : null,
        macroIntel: macroBySymbol[symbol],
      });
      const marketClosed = Boolean(feed.marketClosed);
      if (
        !marketClosed &&
        (smc.verdict === 'ENTER_BUY' || smc.verdict === 'ENTER_SELL') &&
        smc.setup
      ) {
        const logPromise = logVerifiedSignalSnapshot({
          symbol,
          timeframe,
          analysis: smc,
          source: logSource,
          provider: 'deterministic',
          model: 'smc-v2',
          sourceFeed: feed.provider,
        });
        if (awaitLog) {
          const ok = await logPromise;
          if (ok) loggedCount += 1;
        } else {
          void logPromise;
        }
      }
      return {
        symbol,
        timeframe,
        lastPrice: smc.lastPrice,
        verdict: marketClosed ? 'WAIT' : smc.verdict,
        side: marketClosed ? null : (smc.setup?.side ?? null),
        confidence: marketClosed ? Math.min(smc.confidence, 40) : smc.confidence,
        grade: marketClosed ? 'WAIT' : (smc.signalQuality?.grade ?? 'WAIT'),
        playbookMode: smc.playbookMode,
        gateScore: smc.disciplineGate.score,
        gateMax: smc.disciplineGate.maxScore,
        gateApproved: marketClosed ? false : smc.disciplineGate.approved,
        riskReward: marketClosed ? null : (smc.setup?.riskReward ?? null),
        headlineAr: marketClosed ? 'السوق مغلق حالياً (عطلة)' : smc.headlineAr,
        headlineEn: marketClosed ? 'Market closed (weekend/holiday)' : smc.headlineEn,
      };
    }),
  );

  const settled = await Promise.allSettled(jobs);
  const cells = settled
    .filter((r): r is PromiseFulfilledResult<RadarCell> => r.status === 'fulfilled')
    .map((r) => r.value);

  const data: RadarScanResponse = {
    updatedAt: Date.now(),
    cells,
    bestOpportunity: pickBestOpportunity(cells),
    ...(awaitLog ? { loggedCount } : {}),
  };

  if (cells.length > 0) {
    cachedRadar = { data, expiresAt: Date.now() + 30_000 };
  }
  return data;
}
