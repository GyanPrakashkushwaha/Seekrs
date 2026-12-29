'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Briefcase,
  Clock,
  Code2,
  ExternalLink,
  FileCheck2,
  FileText,
  GitBranch,
  Globe,
  GraduationCap,
  Pencil,
  Upload,
  Users,
} from 'lucide-react';
import { ExternalStatsPanel } from '@/components/roster/ExternalStatsPanel';
import { ProfileEditDialog } from '@/components/roster/ProfileEditDialog';
import { ResumeLabPane } from '@/components/roster/ResumeLabPane';
import { EmptyState } from '@/components/shared/EmptyState';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { RosterMemberData } from '@/lib/queries/roster';
import { createClient } from '@/lib/supabase/client';
import { cn, getSafeHttpHref } from '@/lib/utils';

export interface RosterClientProps {
  squadId: string;
  viewerUserId: string;
  isSquadOwner: boolean;
  members: RosterMemberData[];
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function RosterClient({
  squadId,
  viewerUserId,
  isSquadOwner,
  members,
}: RosterClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const memberParam = searchParams.get('member');
  const actionParam = searchParams.get('action');

  const [selectedUserId, setSelectedUserId] = useState<string>(
    () =>
      (memberParam && members.some((m) => m.user_id === memberParam) ? memberParam : null) ??
      members.find((m) => m.user_id === viewerUserId)?.user_id ??
      members[0]?.user_id ??
      '',
  );
  const [activeTab, setActiveTab] = useState<'resume' | 'profile'>('resume');
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [highlightUpload, setHighlightUpload] = useState(
    () => actionParam === 'upload-resume',
  );
  const [prevSearchKey, setPrevSearchKey] = useState(`${memberParam ?? ''}|${actionParam ?? ''}`);

  const currentSearchKey = `${memberParam ?? ''}|${actionParam ?? ''}`;
  if (currentSearchKey !== prevSearchKey) {
    setPrevSearchKey(currentSearchKey);
    if (memberParam && members.some((m) => m.user_id === memberParam)) {
      setSelectedUserId(memberParam);
    }
    if (actionParam === 'upload-resume') {
      setSelectedUserId(viewerUserId);
      setActiveTab('resume');
      setHighlightUpload(true);
    }
  }

  // Clear ?action=upload-resume from URL without full reload
  useEffect(() => {
    if (actionParam === 'upload-resume') {
      const next = new URLSearchParams(searchParams.toString());
      next.delete('action');
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
  }, [actionParam, searchParams, pathname, router]);

  // Realtime sync for roster, resume comments, and stats cache
  useEffect(() => {
    let supabase: ReturnType<typeof createClient> | null = null;
    try {
      supabase = createClient();
    } catch {
      return;
    }

    const channel = supabase
      .channel(`roster:${squadId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'squad_members',
          filter: `squad_id=eq.${squadId}`,
        },
        () => router.refresh(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'resume_comments',
          filter: `squad_id=eq.${squadId}`,
        },
        () => router.refresh(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'external_stats_cache',
          filter: `squad_id=eq.${squadId}`,
        },
        () => router.refresh(),
      )
      .subscribe();

    return () => {
      if (supabase) {
        void supabase.removeChannel(channel);
      }
    };
  }, [squadId, router]);

  const selectedMember = useMemo(
    () => members.find((m) => m.user_id === selectedUserId) ?? members[0] ?? null,
    [members, selectedUserId],
  );

  const viewerMember = useMemo(
    () => members.find((m) => m.user_id === viewerUserId) ?? null,
    [members, viewerUserId],
  );

  function handleSelectMember(userId: string) {
    setSelectedUserId(userId);
    setHighlightUpload(false);
    const next = new URLSearchParams(searchParams.toString());
    next.set('member', userId);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  function handleJumpToUpload() {
    setSelectedUserId(viewerUserId);
    setActiveTab('resume');
    setHighlightUpload(true);
  }

  if (members.length === 0 || !selectedMember) {
    return (
      <EmptyState
        icon={Users}
        title="No squad members found"
        description="Invite peers to your squad to compare profiles, sync GitHub/LeetCode telemetry, and review resumes."
      />
    );
  }

  const profileLinks = [
    {
      label: 'GitHub',
      url: getSafeHttpHref(selectedMember.profile.github_url),
      icon: GitBranch,
    },
    {
      label: 'LeetCode',
      url: getSafeHttpHref(selectedMember.profile.leetcode_url),
      icon: Code2,
    },
    {
      label: 'LinkedIn',
      url: getSafeHttpHref(selectedMember.profile.linkedin_url),
      icon: Briefcase,
    },
    {
      label: 'Portfolio',
      url: getSafeHttpHref(selectedMember.profile.portfolio_url),
      icon: Globe,
    },
    {
      label: 'Other',
      url: getSafeHttpHref(selectedMember.profile.other_url),
      icon: ExternalLink,
    },
  ].filter((item): item is { label: string; url: string; icon: typeof GitBranch } =>
    Boolean(item.url),
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Squad Roster & Peer Resume Lab
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Inspect squad profiles, 6h cached GitHub/LeetCode telemetry, and anchored PR-style
            resume feedback.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewerMember ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setEditProfileOpen(true)}
            >
              <Pencil className="mr-1.5 h-4 w-4" />
              Edit My Profile
            </Button>
          ) : null}
          <Button type="button" size="sm" onClick={handleJumpToUpload}>
            <Upload className="mr-1.5 h-4 w-4" />
            Upload My Resume
          </Button>
        </div>
      </div>

      {/* Squad Roster Cards Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {members.map((member) => {
          const isSelected = member.user_id === selectedMember.user_id;
          const isSelf = member.user_id === viewerUserId;

          return (
            <button
              key={member.user_id}
              type="button"
              onClick={() => handleSelectMember(member.user_id)}
              aria-pressed={isSelected}
              className={cn(
                'flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all',
                isSelected
                  ? 'border-primary bg-card ring-1 ring-primary/40 shadow-xs'
                  : 'border-border bg-card/70 hover:border-primary/40 hover:bg-card',
              )}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar className="h-9 w-9 shrink-0">
                      <AvatarImage
                        src={member.profile.avatar_url ?? undefined}
                        alt={member.profile.display_name}
                      />
                      <AvatarFallback>{getInitials(member.profile.display_name)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {member.profile.display_name}
                      </p>
                      <p className="font-telemetry truncate text-[11px] text-muted-foreground">
                        {member.profile.timezone || 'UTC'}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {isSelf ? (
                      <Badge variant="default" className="text-[10px]">
                        You
                      </Badge>
                    ) : null}
                    {member.role === 'owner' ? (
                      <Badge variant="secondary" className="text-[10px]">
                        Owner
                      </Badge>
                    ) : null}
                  </div>
                </div>

                {member.profile.target_roles.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap gap-1">
                    {member.profile.target_roles.slice(0, 2).map((role) => (
                      <Badge key={role} variant="outline" className="text-[10px] font-normal">
                        {role}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-border/70 pt-2 text-[11px]">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 font-medium',
                    member.resume_path ? 'text-signal-emerald' : 'text-muted-foreground',
                  )}
                >
                  {member.resume_path ? (
                    <>
                      <FileCheck2 className="h-3.5 w-3.5" />
                      PDF Ready
                    </>
                  ) : (
                    <>
                      <FileText className="h-3.5 w-3.5" />
                      No PDF
                    </>
                  )}
                </span>

                {member.openCommentsCount > 0 ? (
                  <span className="font-telemetry text-signal-amber">
                    {member.openCommentsCount} open
                  </span>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Member Profile + Telemetry + Resume Lab */}
      <Card className="border-border bg-card">
        <CardHeader className="border-b border-border pb-4">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="flex items-start gap-3.5">
              <Avatar className="h-14 w-14">
                <AvatarImage
                  src={selectedMember.profile.avatar_url ?? undefined}
                  alt={selectedMember.profile.display_name}
                />
                <AvatarFallback className="text-base">
                  {getInitials(selectedMember.profile.display_name)}
                </AvatarFallback>
              </Avatar>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-semibold text-foreground">
                    {selectedMember.profile.display_name}
                  </h2>
                  <Badge variant="secondary" className="capitalize">
                    {selectedMember.role}
                  </Badge>
                  {selectedMember.profile.graduation_window ? (
                    <Badge variant="outline" className="font-telemetry text-xs">
                      <GraduationCap className="mr-1 h-3.5 w-3.5" />
                      {selectedMember.profile.graduation_window}
                    </Badge>
                  ) : null}
                  <Badge variant="outline" className="font-telemetry text-xs">
                    <Clock className="mr-1 h-3.5 w-3.5" />
                    {selectedMember.profile.timezone || 'UTC'}
                  </Badge>
                </div>

                {selectedMember.profile.bio ? (
                  <p className="max-w-2xl text-sm text-muted-foreground">
                    {selectedMember.profile.bio}
                  </p>
                ) : (
                  <p className="text-xs italic text-muted-foreground">No bio added yet.</p>
                )}

                {selectedMember.profile.target_roles.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {selectedMember.profile.target_roles.map((role) => (
                      <Badge key={role} variant="secondary" className="text-xs font-normal">
                        {role}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {profileLinks.map((link) => {
                const Icon = link.icon;
                return (
                  <Button key={link.label} asChild type="button" variant="outline" size="sm">
                    <a href={link.url} target="_blank" rel="noopener noreferrer">
                      <Icon className="mr-1.5 h-3.5 w-3.5" />
                      {link.label}
                    </a>
                  </Button>
                );
              })}

              {selectedMember.user_id === viewerUserId ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setEditProfileOpen(true)}
                >
                  <Pencil className="mr-1.5 h-3.5 w-3.5" />
                  Edit Profile
                </Button>
              ) : null}
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5">
          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as 'resume' | 'profile')}
            className="space-y-5"
          >
            <TabsList>
              <TabsTrigger value="resume">
                PR-Style Peer Resume Lab
                {selectedMember.openCommentsCount > 0 ? (
                  <Badge variant="secondary" className="ml-1.5 font-telemetry text-[10px]">
                    {selectedMember.openCommentsCount}
                  </Badge>
                ) : null}
              </TabsTrigger>
              <TabsTrigger value="profile">Coding Telemetry & Profile</TabsTrigger>
            </TabsList>

            <TabsContent value="resume" className="space-y-6">
              <ResumeLabPane
                squadId={squadId}
                viewerUserId={viewerUserId}
                isSquadOwner={isSquadOwner}
                member={selectedMember}
                highlightUpload={highlightUpload}
                onMutated={() => router.refresh()}
              />
            </TabsContent>

            <TabsContent value="profile" className="space-y-6">
              <ExternalStatsPanel
                squadId={squadId}
                userId={selectedMember.user_id}
                githubUrl={selectedMember.profile.github_url}
                leetcodeUrl={selectedMember.profile.leetcode_url}
                initialStats={selectedMember.stats}
                onRefreshed={() => router.refresh()}
              />
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {viewerMember ? (
        <ProfileEditDialog
          open={editProfileOpen}
          onOpenChange={setEditProfileOpen}
          squadId={squadId}
          profile={viewerMember.profile}
          onSaved={(linksChanged) => {
            if (linksChanged) {
              void fetch('/api/stats/refresh', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ squadId, userId: viewerUserId, force: false }),
              }).finally(() => router.refresh());
            } else {
              router.refresh();
            }
          }}
        />
      ) : null}
    </div>
  );
}
