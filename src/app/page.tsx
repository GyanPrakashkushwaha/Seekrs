import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  ArrowRight,
  BookOpenCheck,
  Briefcase,
  CalendarClock,
  FileText,
  LogOut,
  Plus,
  Radar,
  ShieldCheck,
} from 'lucide-react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getUserSquads } from '@/lib/queries/war-room';
import { signOutAction } from '@/lib/actions/squads';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { JoinByCodeForm } from '@/components/squads/JoinByCodeForm';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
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
    const squads = await getUserSquads(user.id);
    if (squads.length > 0) {
      const cookieStore = await cookies();
      const lastSquadId = cookieStore.get('seekrs_last_squad')?.value;
      const matched = lastSquadId
        ? squads.find((entry) => entry.squad.id === lastSquadId)
        : undefined;
      const targetSquad = matched ?? squads[0]!;
      redirect(`/s/${targetSquad.squad.id}/jobs`);
    }

    return (
      <div className="flex min-h-screen flex-col bg-canvas text-foreground">
        <header className="flex h-14 items-center justify-between border-b border-border bg-surface/80 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-2.5 font-semibold tracking-tight">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15 text-primary ring-1 ring-primary/30">
              <Radar className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>Seekrs</span>
            <span className="rounded border border-border bg-elevated px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Onboarding
            </span>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <form action={signOutAction}>
              <Button type="submit" variant="ghost" size="sm" className="gap-1.5">
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Sign out</span>
              </Button>
            </form>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center px-4 py-12 sm:px-6">
          <div className="mb-8 space-y-2 text-center">
            <p className="font-telemetry text-xs font-medium uppercase tracking-widest text-primary">
              Mission Control Launchpad
            </p>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              Launch or join your squad war room
            </h1>
            <p className="mx-auto max-w-xl text-sm text-muted-foreground">
              You are signed in, but not part of any squad yet. Create a new workspace for your peers or enter an invite code to join an existing squad.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="text-lg">Create a New Squad</CardTitle>
                <CardDescription>
                  Start a private war room for 4–5 friends with shared jobs, mock interviews, question vault, and peer resume reviews.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button asChild className="h-10 w-full">
                  <Link href="/squads/new">
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Create Squad</span>
                  </Link>
                </Button>
              </CardContent>
            </Card>

            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="text-lg">Join by Invite Code</CardTitle>
                <CardDescription>
                  Have an invite code from a squadmate? Paste it below to join their workspace immediately.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <JoinByCodeForm isAuthenticated={true} label="Squad Invite Code" />
              </CardContent>
            </Card>
          </div>
        </main>
      </div>
    );
  }

  const capabilities = [
    {
      title: 'Shared Jobs & Status Matrix',
      description:
        'Track opportunities together with Smart URL parsing, 14-day deadline radar, upvotes, pinned priorities, and live application stages.',
      icon: Briefcase,
      accent: 'text-signal-sky',
    },
    {
      title: 'Quorum Mock Scheduler',
      description:
        'Propose UTC slots with timezone-smart overlap heatmaps, atomic quorum auto-lock, RFC-5545 .ics exports, and structured rubrics.',
      icon: CalendarClock,
      accent: 'text-primary',
    },
    {
      title: 'Interview Question Vault',
      description:
        'Capture company-tagged prompts with safe Markdown + syntax highlighting, blur-to-reveal practice mode, and squad coverage tracking.',
      icon: BookOpenCheck,
      accent: 'text-signal-emerald',
    },
    {
      title: 'PR-Style Peer Resume Lab',
      description:
        'Upload verified PDFs to private squad storage with short-TTL signed URLs, inline preview, and anchored feedback threads.',
      icon: FileText,
      accent: 'text-signal-amber',
    },
  ];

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

        <div className="flex items-center gap-2.5">
          <ThemeToggle />
          <Button asChild size="sm">
            <Link href="/login">
              <span>Sign In</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-14 sm:px-6">
        <section className="mx-auto max-w-3xl space-y-5 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-signal-emerald" aria-hidden="true" />
            <span>Multiplayer Job &amp; Internship War Room</span>
          </div>

          <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl">
            Coordinate every application, mock, and resume review in one war room.
          </h1>

          <p className="mx-auto max-w-2xl text-base text-muted-foreground">
            Built for tight-knit squads of 4–5 peers targeting internships and new-grad roles. Real-time presence, strict squad isolation, and zero spreadsheet chaos.
          </p>

          {!configured ? (
            <div className="mx-auto max-w-xl rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-left text-xs text-foreground">
              <p className="font-medium text-amber-400">
                Supabase environment variables not configured yet
              </p>
              <p className="mt-1 text-muted-foreground">
                Copy <code className="font-mono text-foreground">.env.example</code> to{' '}
                <code className="font-mono text-foreground">.env.local</code> and set{' '}
                <code className="font-mono text-foreground">NEXT_PUBLIC_SUPABASE_URL</code>{' '}
                and{' '}
                <code className="font-mono text-foreground">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>,
                then restart the dev server to enable Auth, RLS, Realtime, and Resume Storage.
              </p>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button asChild size="lg">
              <Link href="/login">
                <span>Sign In to Mission Control</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/login?next=%2Fsquads%2Fnew">Create a Squad</Link>
            </Button>
          </div>
        </section>

        <section className="mt-14 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {capabilities.map((cap) => {
            const Icon = cap.icon;
            return (
              <Card key={cap.title} className="border-border bg-card">
                <CardHeader className="pb-2">
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-elevated">
                    <Icon className={`h-4 w-4 ${cap.accent}`} aria-hidden="true" />
                  </div>
                  <CardTitle className="text-base">{cap.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {cap.description}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </section>
      </main>
    </div>
  );
}
