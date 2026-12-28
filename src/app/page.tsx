import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { PortalApp } from '@/components/PortalApp';
import { isAllowedEmail } from '@/lib/auth/allowlist';
import { parseViewPrefs, VIEW_PREFS_COOKIE_NAME } from '@/lib/prefs/viewPrefs';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export default async function HomePage() {
  if (isSupabaseConfigured()) {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = (await supabase?.auth.getUser()) ?? { data: { user: null } };
    if (!user || !isAllowedEmail(user.email)) {
      redirect('/login');
    }
  } else if (process.env.NODE_ENV === 'production') {
    redirect('/login?error=auth_unconfigured');
  }

  const cookieStore = await cookies();
  const raw = cookieStore.get(VIEW_PREFS_COOKIE_NAME)?.value;
  const initialPrefs = parseViewPrefs(raw);
  return <PortalApp initialPrefs={initialPrefs} hasInitialCookie={Boolean(raw)} />;
}
