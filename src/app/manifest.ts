import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'LOLIA — رادار الذهب والبيتكوين بالذكاء الاصطناعي',
    short_name: 'LOLIA',
    description:
      'منصة تحليل مباشر للذهب (XAUUSD) والبيتكوين (BTCUSDT) بنظام SMC والذكاء الاصطناعي.',
    start_url: '/',
    display: 'standalone',
    background_color: '#060606',
    theme_color: '#060606',
    dir: 'rtl',
    lang: 'ar',
    orientation: 'portrait-primary',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
    ],
  };
}
