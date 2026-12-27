export type ChartThemeId = 'gold' | 'pro' | 'ice';

export interface ChartThemePalette {
  id: ChartThemeId;
  labelAr: string;
  labelEn: string;
  upColor: string;
  downColor: string;
  volUp: string;
  volDown: string;
  areaLine: string;
  areaTop: string;
  areaBottom: string;
  swatchPrimary: string;
  swatchSecondary: string;
}

export const CHART_THEME_STORAGE_KEY = 'lolia:chart-theme:v1';

export const CHART_THEMES: Record<ChartThemeId, ChartThemePalette> = {
  gold: {
    id: 'gold',
    labelAr: 'ذهبي فاخر',
    labelEn: 'LOLIA Gold',
    upColor: '#F5B82E',
    downColor: '#E4E4E7',
    volUp: 'rgba(245, 184, 46, 0.28)',
    volDown: 'rgba(161, 161, 170, 0.20)',
    areaLine: '#F5B82E',
    areaTop: 'rgba(245, 184, 46, 0.28)',
    areaBottom: 'rgba(245, 184, 46, 0.01)',
    swatchPrimary: '#F5B82E',
    swatchSecondary: '#E4E4E7',
  },
  pro: {
    id: 'pro',
    labelAr: 'كلاسيكي',
    labelEn: 'Pro Classic',
    upColor: '#10b981',
    downColor: '#ef4444',
    volUp: 'rgba(16, 185, 129, 0.30)',
    volDown: 'rgba(239, 68, 68, 0.26)',
    areaLine: '#10b981',
    areaTop: 'rgba(16, 185, 129, 0.26)',
    areaBottom: 'rgba(16, 185, 129, 0.01)',
    swatchPrimary: '#10b981',
    swatchSecondary: '#ef4444',
  },
  ice: {
    id: 'ice',
    labelAr: 'ثلجي',
    labelEn: 'Ice Inst.',
    upColor: '#38bdf8',
    downColor: '#fb7185',
    volUp: 'rgba(56, 189, 248, 0.28)',
    volDown: 'rgba(251, 113, 133, 0.24)',
    areaLine: '#38bdf8',
    areaTop: 'rgba(56, 189, 248, 0.26)',
    areaBottom: 'rgba(56, 189, 248, 0.01)',
    swatchPrimary: '#38bdf8',
    swatchSecondary: '#fb7185',
  },
};

export const CHART_THEME_LIST: ChartThemePalette[] = [
  CHART_THEMES.gold,
  CHART_THEMES.pro,
  CHART_THEMES.ice,
];
