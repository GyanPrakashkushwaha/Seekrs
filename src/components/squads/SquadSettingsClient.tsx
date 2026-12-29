'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  Check,
  Copy,
  Crown,
  Link2,
  Loader2,
  RefreshCw,
  Save,
  Shield,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  regenerateInviteCodeAction,
  updateSquadSettingsAction,
} from '@/lib/actions/squads';
import { updateSquadSchema } from '@/lib/validators/squad';
import { formatRelativeTime, getInitials } from '@/lib/utils';
import type { WorkbookSettingsData } from '@/lib/queries/workbook';
import type { Squad, SquadMemberWithProfile } from '@/types/domain';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ErrorBanner } from '@/components/shared/ErrorBanner';
import { WorkbookSyncPanel } from '@/components/squads/WorkbookSyncPanel';

export interface SquadSettingsClientProps {
  squad: Squad;
  userRole: 'owner' | 'member';
  members: SquadMemberWithProfile[];
  workbookData?: WorkbookSettingsData;
}

export function SquadSettingsClient({
  squad,
  userRole,
  members,
  workbookData,
}: SquadSettingsClientProps) {
  const router = useRouter();
  const isOwner = userRole === 'owner';

  const [name, setName] = useState(squad.name);
  const [targetSeason, setTargetSeason] = useState(squad.target_season);
  const [roleFocus, setRoleFocus] = useState(squad.role_focus);
  const [inviteCode, setInviteCode] = useState(squad.invite_code);
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const sharePath = `/join/${inviteCode}`;

  async function handleSaveMetadata(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOwner) return;

    setErrorMessage(null);
    const parsed = updateSquadSchema.safeParse({
      squadId: squad.id,
      name,
      targetSeason,
      roleFocus,
    });

    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Invalid squad metadata.');
      return;
    }

    setSaving(true);
    try {
      const result = await updateSquadSettingsAction(parsed.data);
      if (!result.ok || !result.data) {
        setErrorMessage(result.error ?? 'Failed to save squad settings.');
      } else {
        toast.success('Squad settings updated');
        router.refresh();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  }

  async function handleCopy(type: 'code' | 'link') {
    const text =
      type === 'code'
        ? inviteCode
        : typeof window !== 'undefined'
          ? `${window.location.origin}${sharePath}`
          : sharePath;

    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      toast.success(type === 'code' ? 'Invite code copied' : 'Invite link copied');
      setTimeout(() => setCopiedType(null), 2000);
    } catch {
      toast.error('Unable to copy to clipboard');
    }
  }

  async function handleRegenerateInviteCode() {
    if (!isOwner) return;
    setErrorMessage(null);
    setRegenerating(true);
    try {
      const result = await regenerateInviteCodeAction(squad.id);
      if (!result.ok || !result.data) {
        setErrorMessage(result.error ?? 'Failed to regenerate invite code.');
      } else {
        setInviteCode(result.data.inviteCode);
        toast.success('Invite code regenerated');
        router.refresh();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to regenerate invite code.');
    } finally {
      setRegenerating(false);
    }
  }

  const pendingConflictCount =
    workbookData?.conflicts.filter((c) => c.resolved_choice === 'PENDING').length ?? 0;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Squad Settings
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage squad metadata, invite access, roster permissions, and workbook sync.
          </p>
        </div>
        <Badge variant={isOwner ? 'default' : 'secondary'} className="gap-1">
          {isOwner ? (
            <Crown className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{isOwner ? 'Squad Owner' : 'Member'}</span>
        </Badge>
      </div>

      <Tabs defaultValue="general" className="space-y-6">
        <TabsList>
          <TabsTrigger value="general">General</TabsTrigger>
          {workbookData ? (
            <TabsTrigger value="workbook" className="gap-1.5">
              <span>Workbook Sync</span>
              {pendingConflictCount > 0 ? (
                <Badge
                  variant="secondary"
                  className="h-4 min-w-4 rounded-full bg-signal-amber/20 px-1 font-telemetry text-[10px] text-signal-amber"
                >
                  {pendingConflictCount}
                </Badge>
              ) : null}
            </TabsTrigger>
          ) : null}
        </TabsList>

        <TabsContent value="general" className="space-y-6">
          {errorMessage ? <ErrorBanner title="Settings error" message={errorMessage} /> : null}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="border-border bg-card lg:col-span-7">
          <CardHeader>
            <CardTitle className="text-base">Workspace Metadata</CardTitle>
            <CardDescription>
              {isOwner
                ? 'Update your squad name, target hiring cycle, and focus areas.'
                : 'Only squad owners can edit workspace metadata.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveMetadata} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="settings-squad-name">Squad Name</Label>
                <Input
                  id="settings-squad-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={!isOwner || saving}
                  maxLength={80}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="settings-target-season">Target Season</Label>
                <Input
                  id="settings-target-season"
                  value={targetSeason}
                  onChange={(e) => setTargetSeason(e.target.value)}
                  placeholder="Summer 2026"
                  disabled={!isOwner || saving}
                  maxLength={80}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="settings-role-focus">Role Focus</Label>
                <Input
                  id="settings-role-focus"
                  value={roleFocus}
                  onChange={(e) => setRoleFocus(e.target.value)}
                  placeholder="SWE / Systems / ML"
                  disabled={!isOwner || saving}
                  maxLength={120}
                />
              </div>

              {isOwner ? (
                <Button type="submit" disabled={saving}>
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>Save Changes</span>
                </Button>
              ) : null}
            </form>
          </CardContent>
        </Card>

        <Card className="border-border bg-card lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base">Shareable Invite</CardTitle>
            <CardDescription>
              Invite peers to join this isolated war room.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label>Invite Code</Label>
              <div className="flex items-center gap-2">
                <div className="flex h-9 flex-1 items-center rounded-md border border-border bg-elevated px-3 font-telemetry text-sm font-semibold tracking-wider text-foreground">
                  {inviteCode}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleCopy('code')}
                  aria-label="Copy invite code"
                >
                  {copiedType === 'code' ? (
                    <Check className="h-4 w-4 text-signal-emerald" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>Copy</span>
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Invite Link</Label>
              <div className="flex items-center gap-2">
                <div className="flex h-9 flex-1 items-center truncate rounded-md border border-border bg-elevated px-3 font-telemetry text-xs text-muted-foreground">
                  <span className="truncate">{sharePath}</span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleCopy('link')}
                  aria-label="Copy invite link"
                >
                  {copiedType === 'link' ? (
                    <Check className="h-4 w-4 text-signal-emerald" aria-hidden="true" />
                  ) : (
                    <Link2 className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>Copy Link</span>
                </Button>
              </div>
            </div>

            {isOwner ? (
              <div className="border-t border-border pt-3">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleRegenerateInviteCode}
                  disabled={regenerating}
                  className="w-full"
                >
                  {regenerating ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>Regenerate Invite Code</span>
                </Button>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  Previous invite links stop working immediately after regeneration.
                </p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card className="border-border bg-card">
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>Squad Roster</span>
            </CardTitle>
            <CardDescription className="mt-1">
              {members.length} active {members.length === 1 ? 'member' : 'members'} in this workspace.
            </CardDescription>
          </div>
          <Badge variant="outline" className="font-telemetry">
            {members.length} total
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-border">
            {members.map((member) => {
              const displayName = member.profile.display_name.trim() || 'Squad Member';
              return (
                <div
                  key={member.id}
                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar>
                      {member.profile.avatar_url ? (
                        <AvatarImage src={member.profile.avatar_url} alt={displayName} />
                      ) : null}
                      <AvatarFallback>{getInitials(displayName)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {displayName}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {member.profile.target_roles.length > 0
                          ? member.profile.target_roles.join(' · ')
                          : 'Squad member'}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className="hidden font-telemetry text-xs text-muted-foreground sm:inline">
                      Joined {formatRelativeTime(member.joined_at)}
                    </span>
                    <Badge
                      variant={member.role === 'owner' ? 'default' : 'secondary'}
                      className="capitalize"
                    >
                      {member.role}
                    </Badge>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
        </TabsContent>

        {workbookData ? (
          <TabsContent value="workbook">
            <WorkbookSyncPanel
              squadId={squad.id}
              userRole={userRole}
              workbookData={workbookData}
            />
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}
