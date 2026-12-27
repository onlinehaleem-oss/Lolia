import { NextResponse } from 'next/server';
import { isSupabaseAdminConfigured, isSupabaseConfigured } from '@/lib/supabase/config';

export async function GET() {
  return NextResponse.json({
    ok: true,
    timestamp: Date.now(),
    services: {
      btcFeed: 'binance-vision-live',
      goldFeed: process.env.TWELVE_DATA_API_KEY
        ? 'twelve-data-spot'
        : 'comex-gcf-institutional',
      groqAi: process.env.GROQ_API_KEY ? 'configured' : 'disabled',
      nvidiaAi: process.env.NVIDIA_API_KEY ? 'configured' : 'disabled',
      opencodeAi: process.env.OPENCODE_API_KEY ? 'configured' : 'disabled',
      geminiAi: process.env.GEMINI_API_KEY
        ? 'configured'
        : 'deterministic-fallback',
      supabase: isSupabaseConfigured()
        ? 'configured'
        : 'local-storage-fallback',
      supabaseAdmin: isSupabaseAdminConfigured() ? 'configured' : 'disabled',
    },
  });
}
