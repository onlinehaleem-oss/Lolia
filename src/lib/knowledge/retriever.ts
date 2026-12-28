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
 * User-learned strategies ALWAYS receive reserved top-priority slots so they
 * are never crowded out by built-in skills.
 */
export function selectActiveStrategies(
  modules: StrategyModule[],
  params: {
    symbol: SymbolId;
    regime: MarketRegime;
    maxCount?: number;
  },
): StrategyModule[] {
  const maxCount = params.maxCount ?? 10;

  const eligible = modules
    .filter((m) => m.enabled)
    .filter((m) => m.assetScope === 'ALL' || m.assetScope === params.symbol)
    .filter((m) => matchesRegime(m.regimeScope, params.regime));

  const custom = eligible
    .filter((m) => !m.builtin)
    .sort((a, b) => b.priority - a.priority);
  const builtins = eligible
    .filter((m) => Boolean(m.builtin))
    .sort((a, b) => b.priority - a.priority);

  const customSlots = Math.min(
    custom.length,
    maxCount,
    Math.max(Math.min(6, maxCount), maxCount - 3),
  );
  const pickedCustom = custom.slice(0, customSlots);
  const remaining = Math.max(0, maxCount - pickedCustom.length);
  const pickedBuiltins = builtins.slice(0, remaining);

  return [...pickedCustom, ...pickedBuiltins];
}

export function formatStrategiesForPrompt(modules: StrategyModule[]): string {
  if (modules.length === 0) return 'No active strategy modules selected.';
  return modules
    .map((m, i) => {
      const tag = m.builtin ? `[STRATEGY ${i + 1}]` : `[USER LEARNED STRATEGY ${i + 1}]`;
      return `${tag} id="${m.id}" | ${m.title} (${m.sourceType}: ${m.sourceRef})\n${m.rules}`;
    })
    .join('\n\n');
}
