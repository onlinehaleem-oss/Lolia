export const BRAND = {
  name: 'LOLIA',
  modelTag: 'SMC × AI',
  appUrl: process.env.NEXT_PUBLIC_APP_URL || 'https://lolia.capsolu.com',
  githubUrl: 'https://github.com/onlinehaleem-oss/Lolia',
  vercelDashboardUrl: 'https://vercel.com/cupsdeeps-5405s-projects',
  supabaseDashboardUrl:
    'https://supabase.com/dashboard/project/noatemyctojbrmeelgie',
  ctaLabelAr: 'انضم لقناة التوصيات',
  ctaLabelEn: 'Join Signal Channel',
  ctaUrl: process.env.NEXT_PUBLIC_CTA_URL || '',
  disclaimerAr: 'مش نصيحة مالية – إدارة مخاطر أولاً',
  disclaimerEn: 'Not financial advice — risk management first',
  taglineAr: 'رادار الهيكل والسيولة المباشر · ذهب × بيتكوين',
  taglineEn: 'Live Structure & Liquidity Radar · Gold × Bitcoin',
  defaultTz: process.env.NEXT_PUBLIC_DEFAULT_TZ || 'Africa/Cairo',
} as const;

export type Lang = 'ar' | 'en';
