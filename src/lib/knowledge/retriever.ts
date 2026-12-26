import type { SymbolId } from '@/lib/market/types';
import type { MarketRegime } from '@/lib/strategy/types';
import type { StrategyModule } from './types';

function matchesRegime(
  moduleRegime: StrategyModule['regimeScope'],
  marketRegime: MarketRegime,
): boolean {
  if (moduleRegime === 'ALL') return true;
  if (moduleRegime === 'TRENDING') {
    return marketRegime === 'TRENDING_BULL' || marketRegime === 'TRENDING_BEAR';
  }
  return moduleRegime === marketRegime;
}

/**
 * Selects the top relevant, enabled strategy modules from built-in skills +
 * user-added books/videos/custom rules for grounded AI prompt injection.
 */
export function selectActiveStrategies(
  modules: StrategyModule[],
  params: {
    symbol: SymbolId;
    regime: MarketRegime;
    maxCount?: number;
  },
): StrategyModule[] {
  const maxCount = params.maxCount ?? 5;

  return modules
    .filter((m) => m.enabled)
    .filter((m) => m.assetScope === 'ALL' || m.assetScope === params.symbol)
    .filter((m) => matchesRegime(m.regimeScope, params.regime))
    .sort((a, b) => b.priority - a.priority)
    .slice(0, maxCount);
}

export function formatStrategiesForPrompt(modules: StrategyModule[]): string {
  if (modules.length === 0) return 'No active strategy modules selected.';
  return modules
    .map(
      (m, i) =>
        `[STRATEGY ${i + 1}] id="${m.id}" | ${m.title} (${m.sourceType}: ${m.sourceRef})\n${m.rules}`,
    )
    .join('\n\n');
}
