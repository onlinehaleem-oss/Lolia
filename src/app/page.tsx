import { cookies } from 'next/headers';
import { PortalApp } from '@/components/PortalApp';
import { parseViewPrefs, VIEW_PREFS_COOKIE_NAME } from '@/lib/prefs/viewPrefs';

export default async function HomePage() {
  const cookieStore = await cookies();
  const raw = cookieStore.get(VIEW_PREFS_COOKIE_NAME)?.value;
  const initialPrefs = parseViewPrefs(raw);
  return <PortalApp initialPrefs={initialPrefs} hasInitialCookie={Boolean(raw)} />;
}
