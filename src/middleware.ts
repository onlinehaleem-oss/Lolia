import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { isAllowedEmail } from '@/lib/auth/allowlist';
import { isSupabaseConfigured } from '@/lib/supabase/config';

const STATIC_PUBLIC_PATHS = new Set([
  '/manifest.webmanifest',
  '/favicon.ico',
  '/robots.txt',
  '/sitemap.xml',
]);

const PUBLIC_PATHS = new Set([
  '/login',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/health',
  '/api/cron/radar-log',
  ...STATIC_PUBLIC_PATHS,
]);

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/_next/') || STATIC_PUBLIC_PATHS.has(pathname)) {
    return NextResponse.next();
  }

  const isPublic = PUBLIC_PATHS.has(pathname);
  const isApi = pathname.startsWith('/api/');

  // Fail closed when Supabase env vars are missing
  if (!isSupabaseConfigured()) {
    if (isPublic) return NextResponse.next();
    if (isApi) {
      return NextResponse.json(
        { error: 'Authentication service is not configured' },
        { status: 503 },
      );
    }
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('error', 'auth_unconfigured');
    return NextResponse.redirect(url);
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
          });
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, {
              ...options,
              httpOnly: true,
              sameSite: 'lax',
              secure: process.env.NODE_ENV === 'production',
            });
          });
        },
      },
    },
  );

  // Public API routes (login/logout/health) bypass auth check
  if (isPublic && isApi) {
    return response;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const authorized = Boolean(user && isAllowedEmail(user.email));

  if (pathname === '/login') {
    if (authorized) {
      const url = request.nextUrl.clone();
      url.pathname = '/';
      url.search = '';
      const redirectResp = NextResponse.redirect(url);
      // Preserve rotated Supabase refresh cookies across redirect
      response.cookies.getAll().forEach((cookie) => {
        redirectResp.cookies.set(cookie);
      });
      return redirectResp;
    }
    return response;
  }

  if (isPublic) {
    return response;
  }

  if (!authorized) {
    if (isApi) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    const redirectResp = NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => {
      redirectResp.cookies.set(cookie);
    });
    return redirectResp;
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
