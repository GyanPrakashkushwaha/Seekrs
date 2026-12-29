import { NextResponse, type NextRequest } from 'next/server';
import { resolveRequestOrigin } from '@/app/auth/safe-redirect';
import { updateSession } from '@/lib/supabase/middleware';

function isProtectedPath(pathname: string): boolean {
  return (
    pathname === '/squads' ||
    pathname.startsWith('/squads/') ||
    pathname === '/s' ||
    pathname.startsWith('/s/')
  );
}

export async function middleware(request: NextRequest) {
  const { supabaseResponse, user } = await updateSession(request);
  const { pathname, search } = request.nextUrl;

  if (isProtectedPath(pathname) && !user) {
    const loginUrl = new URL('/login', resolveRequestOrigin(request));
    loginUrl.searchParams.set('next', `${pathname}${search}`);

    const redirectResponse = NextResponse.redirect(loginUrl);
    for (const cookie of supabaseResponse.cookies.getAll()) {
      redirectResponse.cookies.set(cookie);
    }
    return redirectResponse;
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
