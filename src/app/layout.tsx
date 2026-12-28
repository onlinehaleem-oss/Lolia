import type { Metadata, Viewport } from 'next';
import { Cairo, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-cairo',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jetbrains',
  display: 'swap',
});

const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://lolia.capsolu.com';
const metadataBaseUrl = (() => {
  try {
    return new URL(appUrl);
  } catch {
    return new URL('https://lolia.capsolu.com');
  }
})();

export const metadata: Metadata = {
  metadataBase: metadataBaseUrl,
  title: 'LOLIA — رادار الذهب والبيتكوين بالذكاء الاصطناعي',
  description:
    'منصة تحليل مباشر للذهب (XAUUSD) والبيتكوين (BTCUSDT) بنظام SMC والذكاء الاصطناعي لتحديد قرارات الدخول والخروج والانتظار.',
  appleWebApp: {
    capable: true,
    title: 'LOLIA',
    statusBarStyle: 'black-translucent',
  },
  icons: {
    icon: '/icon.svg',
    apple: '/icon.svg',
  },
  openGraph: {
    title: 'LOLIA — رادار الذهب والبيتكوين بالذكاء الاصطناعي',
    description:
      'تحليل مباشر للذهب والبيتكوين بنظام Smart Money Concepts والذكاء الاصطناعي.',
    url: metadataBaseUrl.toString(),
    siteName: 'LOLIA',
    locale: 'ar_EG',
    type: 'website',
  },
};

export const viewport: Viewport = {
  themeColor: '#060606',
  colorScheme: 'dark',
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ar"
      dir="rtl"
      className={`dark ${cairo.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen bg-[#060606] text-[#F4F4F5] font-sans antialiased selection:bg-[#F5B82E]/30 selection:text-[#F5B82E]">
        {children}
      </body>
    </html>
  );
}
