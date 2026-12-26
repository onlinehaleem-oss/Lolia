export type SourceType = 'skill' | 'book' | 'video' | 'custom';
export type AssetScope = 'XAUUSD' | 'BTCUSDT' | 'ALL';
export type RegimeScope = 'TRENDING' | 'RANGING' | 'VOLATILITY_SHOCK' | 'ALL';

export interface StrategyModule {
  id: string;
  title: string;
  titleAr: string;
  sourceType: SourceType;
  sourceRef: string;
  assetScope: AssetScope;
  regimeScope: RegimeScope;
  rules: string;
  enabled: boolean;
  priority: number; // 1..100
  builtin?: boolean;
  createdAt?: string;
}
