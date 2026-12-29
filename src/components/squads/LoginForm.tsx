'use client';

import { useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2, Mail, ShieldCheck } from 'lucide-react';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/client';
import { sanitizeAuthRedirectPath } from '@/app/auth/safe-redirect';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { ErrorBanner } from '@/components/shared/ErrorBanner';

const emailSchema = z.string().trim().email('Please enter a valid email address');

export interface LoginFormProps {
  nextPath?: string;
  initialError?: string | null;
}

function getCallbackErrorMessage(errorCode: string | null | undefined): string | null {
  if (!errorCode) return null;
  if (errorCode === 'missing_auth_code') {
    return 'Authentication was cancelled or missing an authorization code. Please try again.';
  }
  if (errorCode === 'auth_callback_failed') {
    return 'Could not complete sign in. Your link may have expired or already been used.';
  }
  return 'Sign in failed. Please try again.';
}

export function LoginForm({ nextPath = '/', initialError = null }: LoginFormProps) {
  const safeNext = sanitizeAuthRedirectPath(nextPath, '/');
  const [email, setEmail] = useState('');
  const [loadingProvider, setLoadingProvider] = useState<'google' | 'github' | 'otp' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    getCallbackErrorMessage(initialError),
  );
  const [magicLinkSentTo, setMagicLinkSentTo] = useState<string | null>(null);

  function buildRedirectUrl(): string {
    const origin = window.location.origin;
    const callback = new URL('/auth/callback', origin);
    if (safeNext !== '/') {
      callback.searchParams.set('next', safeNext);
    }
    return callback.toString();
  }

  async function handleOAuth(provider: 'google' | 'github') {
    setErrorMessage(null);
    setMagicLinkSentTo(null);
    setLoadingProvider(provider);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: buildRedirectUrl(),
        },
      });
      if (error) {
        setErrorMessage(error.message);
        setLoadingProvider(null);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to start OAuth sign in');
      setLoadingProvider(null);
    }
  }

  async function handleMagicLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setMagicLinkSentTo(null);

    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Invalid email address');
      return;
    }

    setLoadingProvider('otp');
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOtp({
        email: parsed.data,
        options: {
          emailRedirectTo: buildRedirectUrl(),
        },
      });

      if (error) {
        setErrorMessage(error.message);
      } else {
        setMagicLinkSentTo(parsed.data);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to send magic link');
    } finally {
      setLoadingProvider(null);
    }
  }

  const isBusy = loadingProvider !== null;

  return (
    <div className="space-y-5">
      {errorMessage ? (
        <ErrorBanner title="Authentication error" message={errorMessage} />
      ) : null}

      {magicLinkSentTo ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-signal-emerald/40 bg-signal-emerald/10 px-4 py-3 text-sm"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-signal-emerald" aria-hidden="true" />
          <div>
            <p className="font-medium text-foreground">Check your inbox</p>
            <p className="mt-0.5 text-muted-foreground">
              We sent a sign-in magic link to <span className="font-medium text-foreground">{magicLinkSentTo}</span>.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <Button
          type="button"
          variant="outline"
          disabled={isBusy}
          onClick={() => handleOAuth('google')}
          className="h-10 w-full border-border bg-card hover:bg-elevated"
        >
          {loadingProvider === 'google' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81"
              />
            </svg>
          )}
          <span>Continue with Google</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          disabled={isBusy}
          onClick={() => handleOAuth('github')}
          className="h-10 w-full border-border bg-card hover:bg-elevated"
        >
          {loadingProvider === 'github' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
              />
            </svg>
          )}
          <span>Continue with GitHub</span>
        </Button>
      </div>

      <div className="relative flex items-center py-1">
        <Separator className="flex-1" />
        <span className="px-3 text-xs uppercase tracking-wider text-muted-foreground">
          or magic link
        </span>
        <Separator className="flex-1" />
      </div>

      <form onSubmit={handleMagicLink} className="space-y-3" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="login-email">Email address</Label>
          <Input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@university.edu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={isBusy}
            required
          />
        </div>
        <Button type="submit" disabled={isBusy} className="h-10 w-full">
          {loadingProvider === 'otp' ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Mail className="h-4 w-4" aria-hidden="true" />
          )}
          <span>Send Magic Link</span>
        </Button>
      </form>

      <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-elevated/60 px-3 py-2 text-xs text-muted-foreground">
        <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span>Squad workspaces are strictly isolated with PostgreSQL Row-Level Security.</span>
      </div>
    </div>
  );
}
