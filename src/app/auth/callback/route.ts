import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import {
  resolveRequestOrigin,
  sanitizeAuthRedirectPath,
} from '@/app/auth/safe-redirect';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const safeNext = sanitizeAuthRedirectPath(searchParams.get('next'), '/');
  const origin = resolveRequestOrigin(request);

  if (!code) {
    const loginUrl = new URL('/login', origin);
    loginUrl.searchParams.set('error', 'missing_auth_code');
    if (safeNext !== '/') {
      loginUrl.searchParams.set('next', safeNext);
    }
    return NextResponse.redirect(loginUrl);
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      const loginUrl = new URL('/login', origin);
      loginUrl.searchParams.set('error', 'auth_callback_failed');
      if (safeNext !== '/') {
        loginUrl.searchParams.set('next', safeNext);
      }
      return NextResponse.redirect(loginUrl);
    }

    const redirectTarget = new URL(safeNext, origin);
    return NextResponse.redirect(redirectTarget);
  } catch {
    const loginUrl = new URL('/login', origin);
    loginUrl.searchParams.set('error', 'auth_callback_failed');
    if (safeNext !== '/') {
      loginUrl.searchParams.set('next', safeNext);
    }
    return NextResponse.redirect(loginUrl);
  }
}
