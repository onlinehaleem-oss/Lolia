import { getMacroIntel } from './macroIntel';
import { getMarketCandles } from './providers';
import type { SymbolId } from './types';
import { analyzeMarketSmc } from '@/lib/smc/signalEngine';
import type { SignalVerdict } from '@/lib/smc/types';
import { computeHtfBias } from '@/lib/strategy/goldPlaybook';

export interface RadarCell {
  symbol: SymbolId;
  timeframe: '5m' | '15m' | '1h';
  lastPrice: number;
  verdict: SignalVerdict;
  side: 'BUY' | 'SELL' | null;
  confidence: number;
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
}

let cachedRadar: { data: RadarScanResponse; expiresAt: number } | null = null;

export function pickBestOpportunity(cells: RadarCell[]): RadarCell | null {
  if (cells.length === 0) return null;
  const rank = (c: RadarCell): number => {
    const actionable =
      c.verdict === 'ENTER_BUY' || c.verdict === 'ENTER_SELL' ? 1000 : 0;
    const approved = c.gateApproved ? 200 : 0;
    return actionable + approved + c.gateScore * 20 + c.confidence;
  };
  return [...cells].sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

export async function scanMarketOpportunities(): Promise<RadarScanResponse> {
  if (cachedRadar && Date.now() < cachedRadar.expiresAt) {
    return cachedRadar.data;
  }

  const symbols: SymbolId[] = ['XAUUSD', 'BTCUSDT'];
  const timeframes: Array<'5m' | '15m' | '1h'> = ['5m', '15m', '1h'];

  const [goldIntel] = await Promise.allSettled([getMacroIntel('XAUUSD')]);
  const goldNews =
    goldIntel.status === 'fulfilled' && goldIntel.value.news.blackoutActive
      ? {
          active: true,
          title: goldIntel.value.news.activeEvent?.title,
          minutesUntil: goldIntel.value.news.activeEvent?.minutesUntil,
        }
      : null;

  const jobs = symbols.flatMap((symbol) =>
    timeframes.map(async (timeframe): Promise<RadarCell> => {
      const htfTf: '1h' | '4h' = timeframe === '1h' ? '4h' : '1h';
      const [feed, htfFeed] = await Promise.all([
        getMarketCandles(symbol, timeframe, 120),
        getMarketCandles(symbol, htfTf, 60).catch(() => null),
      ]);
      const htfBias = htfFeed ? computeHtfBias(htfFeed.candles, htfTf) : null;
      const smc = analyzeMarketSmc(feed.candles, null, {
        symbol,
        htfBias,
        newsBlackout: symbol === 'XAUUSD' ? goldNews : null,
      });
      return {
        symbol,
        timeframe,
        lastPrice: smc.lastPrice,
        verdict: smc.verdict,
        side: smc.setup?.side ?? null,
        confidence: smc.confidence,
        gateScore: smc.disciplineGate.score,
        gateMax: smc.disciplineGate.maxScore,
        gateApproved: smc.disciplineGate.approved,
        riskReward: smc.setup?.riskReward ?? null,
        headlineAr: smc.headlineAr,
        headlineEn: smc.headlineEn,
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
  };

  cachedRadar = { data, expiresAt: Date.now() + 30_000 };
  return data;
}
