import Link from 'next/link';
import { AlertCircle, ArrowLeft, Radar } from 'lucide-react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { inviteCodeSchema } from '@/lib/validators/squad';
import type { InvitePreview } from '@/types/domain';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { JoinByCodeForm } from '@/components/squads/JoinByCodeForm';
import { JoinSquadCard } from '@/components/squads/JoinSquadCard';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export const dynamic = 'force-dynamic';

interface JoinCodePageProps {
  params: Promise<{ code: string }>;
}

export default async function JoinCodePage({ params }: JoinCodePageProps) {
  const { code: rawCode } = await params;
  let decodedCode = '';
  try {
    decodedCode = decodeURIComponent(rawCode).trim().toUpperCase();
  } catch {
    decodedCode = '';
  }
  const parsedCode = inviteCodeSchema.safeParse(decodedCode);

  const configured = isSupabaseConfigured();
  let user = null;
  let preview: InvitePreview | null = null;
  let isAlreadyMember = false;

  if (configured) {
    const supabase = await createClient();
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();
    user = authUser;

    if (parsedCode.success) {
      const { data, error } = await supabase.rpc('get_invite_preview', {
        p_invite_code: parsedCode.data,
      });
      if (!error && Array.isArray(data) && data[0]) {
        preview = data[0];
      }
    }

    if (preview && user) {
      const { data: membership } = await supabase
        .from('squad_members')
        .select('id')
        .eq('squad_id', preview.squad_id)
        .eq('user_id', user.id)
        .maybeSingle();
      isAlreadyMember = Boolean(membership);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-foreground">
      <header className="flex h-14 items-center justify-between border-b border-border bg-surface/80 px-4 backdrop-blur-sm sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15 text-primary ring-1 ring-primary/30">
            <Radar className="h-4 w-4" aria-hidden="true" />
          </span>
          <span>Seekrs</span>
        </Link>
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <Card className="w-full max-w-md border-border bg-card shadow-lg">
          {!configured ? (
            <>
              <CardHeader>
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-400">
                  <AlertCircle className="h-5 w-5" aria-hidden="true" />
                </div>
                <CardTitle className="text-xl tracking-tight">Supabase Setup Required</CardTitle>
                <CardDescription>
                  Copy <code className="font-mono text-foreground">.env.example</code> to{' '}
                  <code className="font-mono text-foreground">.env.local</code>, add{' '}
                  <code className="font-mono text-foreground">NEXT_PUBLIC_SUPABASE_URL</code>{' '}
                  and{' '}
                  <code className="font-mono text-foreground">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>,
                  and restart Next.js to look up invite codes.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild variant="outline" size="sm">
                  <Link href="/">
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Back Home</span>
                  </Link>
                </Button>
              </CardContent>
            </>
          ) : preview ? (
            <>
              <CardHeader>
                <CardTitle className="text-xl tracking-tight">Join Squad Workspace</CardTitle>
                <CardDescription>
                  Review the squad details below before joining.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <JoinSquadCard
                  preview={preview}
                  inviteCode={parsedCode.success ? parsedCode.data : decodedCode}
                  isAuthenticated={Boolean(user)}
                  isAlreadyMember={isAlreadyMember}
                />
              </CardContent>
            </>
          ) : (
            <>
              <CardHeader>
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl border border-destructive/30 bg-destructive/10 text-destructive">
                  <AlertCircle className="h-5 w-5" aria-hidden="true" />
                </div>
                <CardTitle className="text-xl tracking-tight">Invite Code Not Found</CardTitle>
                <CardDescription>
                  We couldn&apos;t find an active squad for{' '}
                  <span className="font-telemetry font-semibold text-foreground">
                    {decodedCode || 'that code'}
                  </span>
                  . It may have been regenerated by the squad owner.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <JoinByCodeForm
                  isAuthenticated={Boolean(user)}
                  label="Try another invite code"
                />
                <div className="flex items-center justify-between border-t border-border pt-3">
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/">
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                      <span>Back Home</span>
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <Link href={user ? '/squads/new' : '/login?next=%2Fsquads%2Fnew'}>
                      Create Squad
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </>
          )}
        </Card>
      </main>
    </div>
  );
}
