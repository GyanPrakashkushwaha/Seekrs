import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, Radar } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { CreateSquadForm } from '@/components/squads/CreateSquadForm';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export const dynamic = 'force-dynamic';

export default async function NewSquadPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?next=%2Fsquads%2Fnew');
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-foreground">
      <header className="flex h-14 items-center justify-between border-b border-border bg-surface/80 px-4 backdrop-blur-sm sm:px-6">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="sm" className="gap-1.5">
            <Link href="/">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back</span>
            </Link>
          </Button>
          <div className="flex items-center gap-2 font-semibold tracking-tight">
            <Radar className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Seekrs</span>
          </div>
        </div>
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <Card className="w-full max-w-lg border-border bg-card shadow-lg">
          <CardHeader>
            <CardTitle className="text-xl tracking-tight">Create a Squad War Room</CardTitle>
            <CardDescription>
              Set up your squad workspace. A unique shareable invite code will be generated automatically.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CreateSquadForm />
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
