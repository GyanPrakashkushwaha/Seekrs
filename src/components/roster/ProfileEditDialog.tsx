'use client';

import { useState, useTransition } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { updateProfileAction } from '@/lib/actions/profiles';
import type { SquadMemberWithProfile } from '@/types/domain';

export interface ProfileEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  squadId: string;
  profile: SquadMemberWithProfile['profile'];
  onSaved?: (updatedLinksChanged: boolean) => void;
}

function ProfileEditForm({
  squadId,
  profile,
  onOpenChange,
  onSaved,
}: Omit<ProfileEditDialogProps, 'open'>) {
  const [isPending, startTransition] = useTransition();

  const [displayName, setDisplayName] = useState(profile.display_name);
  const [bio, setBio] = useState(profile.bio);
  const [targetRolesText, setTargetRolesText] = useState(profile.target_roles.join(', '));
  const [graduationWindow, setGraduationWindow] = useState(profile.graduation_window);
  const [timezone, setTimezone] = useState(profile.timezone || 'UTC');
  const [githubUrl, setGithubUrl] = useState(profile.github_url ?? '');
  const [linkedinUrl, setLinkedinUrl] = useState(profile.linkedin_url ?? '');
  const [leetcodeUrl, setLeetcodeUrl] = useState(profile.leetcode_url ?? '');
  const [portfolioUrl, setPortfolioUrl] = useState(profile.portfolio_url ?? '');
  const [otherUrl, setOtherUrl] = useState(profile.other_url ?? '');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    const targetRoles = targetRolesText
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);

    const linksChanged =
      (githubUrl.trim() || null) !== (profile.github_url ?? null) ||
      (leetcodeUrl.trim() || null) !== (profile.leetcode_url ?? null);

    startTransition(async () => {
      const res = await updateProfileAction({
        squadId,
        displayName,
        bio,
        targetRoles,
        graduationWindow,
        timezone,
        githubUrl,
        linkedinUrl,
        leetcodeUrl,
        portfolioUrl,
        otherUrl,
      });

      if (!res.ok) {
        setErrorMessage(res.error ?? 'Failed to save profile.');
        return;
      }

      toast.success('Profile updated');
      onOpenChange(false);
      onSaved?.(linksChanged);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {errorMessage ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {errorMessage}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="profile-display-name">Display Name *</Label>
          <Input
            id="profile-display-name"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={80}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="profile-grad-window">Graduation / Availability</Label>
          <Input
            id="profile-grad-window"
            placeholder="e.g., May 2026"
            value={graduationWindow}
            onChange={(e) => setGraduationWindow(e.target.value)}
            maxLength={80}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="profile-timezone">Timezone (IANA)</Label>
          <Input
            id="profile-timezone"
            placeholder="e.g., America/Los_Angeles"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            maxLength={64}
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="profile-target-roles">Target Roles (comma-separated)</Label>
          <Input
            id="profile-target-roles"
            placeholder="Backend SWE, Distributed Systems, ML Engineer"
            value={targetRolesText}
            onChange={(e) => setTargetRolesText(e.target.value)}
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="profile-bio">Bio</Label>
          <Textarea
            id="profile-bio"
            rows={3}
            placeholder="Share your stack, focus areas, and internship/new-grad goals..."
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            maxLength={1000}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="profile-github">GitHub URL</Label>
          <Input
            id="profile-github"
            type="url"
            placeholder="https://github.com/username"
            value={githubUrl}
            onChange={(e) => setGithubUrl(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="profile-leetcode">LeetCode URL</Label>
          <Input
            id="profile-leetcode"
            type="url"
            placeholder="https://leetcode.com/u/username"
            value={leetcodeUrl}
            onChange={(e) => setLeetcodeUrl(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="profile-linkedin">LinkedIn URL</Label>
          <Input
            id="profile-linkedin"
            type="url"
            placeholder="https://linkedin.com/in/username"
            value={linkedinUrl}
            onChange={(e) => setLinkedinUrl(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="profile-portfolio">Portfolio / Site URL</Label>
          <Input
            id="profile-portfolio"
            type="url"
            placeholder="https://yoursite.dev"
            value={portfolioUrl}
            onChange={(e) => setPortfolioUrl(e.target.value)}
          />
        </div>

        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="profile-other">X / Other Link</Label>
          <Input
            id="profile-other"
            type="url"
            placeholder="https://x.com/handle"
            value={otherUrl}
            onChange={(e) => setOtherUrl(e.target.value)}
          />
        </div>
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Save Profile
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ProfileEditDialog({
  open,
  onOpenChange,
  squadId,
  profile,
  onSaved,
}: ProfileEditDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit Your Squad Profile</DialogTitle>
          <DialogDescription>
            Update your bio, target roles, timezone, and external developer links visible to your
            squad.
          </DialogDescription>
        </DialogHeader>

        {open ? (
          <ProfileEditForm
            key={profile.id}
            squadId={squadId}
            profile={profile}
            onOpenChange={onOpenChange}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
