import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function POST() {
  const supabase = await createServerSupabaseClient();
  if (supabase) {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        const local = await supabase.auth.signOut({ scope: 'local' });
        if (local.error) {
          return NextResponse.json({ ok: false, error: 'Sign out failed' }, { status: 500 });
        }
      }
    } catch {
      try {
        const local = await supabase.auth.signOut({ scope: 'local' });
        if (local.error) {
          return NextResponse.json({ ok: false, error: 'Sign out failed' }, { status: 500 });
        }
      } catch {
        return NextResponse.json({ ok: false, error: 'Sign out failed' }, { status: 500 });
      }
    }
  }
  return NextResponse.json({ ok: true });
}
