import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Radar } from 'lucide-react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { sanitizeAuthRedirectPath } from '@/app/auth/safe-redirect';
import { LoginForm } from '@/components/squads/LoginForm';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export const dynamic = 'force-dynamic';

interface LoginPageProps {
  searchParams: Promise<{ next?: string; error?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const { next, error } = await searchParams;
  const safeNext = sanitizeAuthRedirectPath(next, '/');

  const configured = isSupabaseConfigured();
  let user = null;
  if (configured) {
    const supabase = await createClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();
    user = authUser;
  }

  if (user) {
    redirect(safeNext);
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-foreground">
      <header className="flex h-14 items-center justify-between border-b border-border bg-surface/80 px-4 backdrop-blur-sm sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15 text-primary ring-1 ring-primary/30">
            <Radar className="h-4 w-4" aria-hidden="true" />
          </span>
          <span>Seekrs</span>
          <span className="hidden rounded border border-border bg-elevated px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground sm:inline-block">
            Mission Control
          </span>
        </Link>
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <Card className="w-full max-w-md border-border bg-card shadow-lg">
          <CardHeader className="space-y-1.5">
            <CardTitle className="text-xl tracking-tight">Sign in to Seekrs</CardTitle>
            <CardDescription>
              Enter your squad&apos;s multiplayer job &amp; internship war room.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {configured ? (
              <LoginForm nextPath={safeNext} initialError={error ?? null} />
            ) : (
              <div className="space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-foreground">
                <p className="font-medium text-amber-400">
                  Supabase is not configured in this environment
                </p>
                <p className="text-muted-foreground">
                  Copy <code className="font-mono text-foreground">.env.example</code> to{' '}
                  <code className="font-mono text-foreground">.env.local</code>, add your{' '}
                  <code className="font-mono text-foreground">NEXT_PUBLIC_SUPABASE_URL</code>{' '}
                  and{' '}
                  <code className="font-mono text-foreground">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>,
                  and restart Next.js to sign in with Google, GitHub, or Magic Link.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
