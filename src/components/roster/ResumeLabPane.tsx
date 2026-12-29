'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/EmptyState';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  createResumeCommentAction,
  deleteResumeCommentAction,
  updateResumeCommentStatusAction,
} from '@/lib/actions/resumes';
import { validatePdfFile } from '@/lib/pdf-validation';
import type { ResumeCommentWithAuthors, RosterMemberData } from '@/lib/queries/roster';
import { cn } from '@/lib/utils';

export const RESUME_ANCHOR_SECTIONS = [
  'Header',
  'Experience',
  'Projects',
  'Skills',
  'Education',
  'Formatting',
  'General',
] as const;

export interface ResumeLabPaneProps {
  squadId: string;
  viewerUserId: string;
  isSquadOwner: boolean;
  member: RosterMemberData;
  highlightUpload?: boolean;
  onMutated: () => void;
}

interface SignedResumeInfo {
  signedUrl: string;
  fileName: string;
  sizeBytes: number;
  updatedAt: string;
  expiresInSeconds: number;
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function ResumeLabPane({
  squadId,
  viewerUserId,
  isSquadOwner,
  member,
  highlightUpload = false,
  onMutated,
}: ResumeLabPaneProps) {
  const isOwnResume = member.user_id === viewerUserId;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isPending, startTransition] = useTransition();

  const [signedInfo, setSignedInfo] = useState<SignedResumeInfo | null>(null);
  const [signedLoading, setSignedLoading] = useState(false);
  const [signedError, setSignedError] = useState<string | null>(null);

  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'RESOLVED'>('ALL');
  const [anchorSection, setAnchorSection] = useState<string>('Experience');
  const [pageNumber, setPageNumber] = useState<string>('1');
  const [commentBody, setCommentBody] = useState<string>('');

  const [prevMemberKey, setPrevMemberKey] = useState(`${member.user_id}:${member.resume_path ?? ''}`);
  const memberKey = `${member.user_id}:${member.resume_path ?? ''}`;
  if (memberKey !== prevMemberKey) {
    setPrevMemberKey(memberKey);
    setSignedInfo(null);
    setSignedError(null);
  }

  const fetchSignedUrl = useCallback(async () => {
    if (!member.resume_path) {
      return;
    }

    setSignedLoading(true);
    setSignedError(null);
    try {
      const res = await fetch(
        `/api/resumes/signed-url?squadId=${encodeURIComponent(squadId)}&targetUserId=${encodeURIComponent(member.user_id)}`,
        { cache: 'no-store' },
      );
      const json = (await res.json()) as SignedResumeInfo & { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setSignedInfo(null);
        setSignedError(json.error ?? 'Could not load signed PDF preview URL.');
        return;
      }
      setSignedInfo({
        signedUrl: json.signedUrl,
        fileName: json.fileName,
        sizeBytes: json.sizeBytes,
        updatedAt: json.updatedAt,
        expiresInSeconds: json.expiresInSeconds,
      });
    } catch {
      setSignedInfo(null);
      setSignedError('Network error loading resume preview.');
    } finally {
      setSignedLoading(false);
    }
  }, [squadId, member.user_id, member.resume_path]);

  useEffect(() => {
    if (!member.resume_path) {
      return;
    }

    let cancelled = false;

    async function load() {
      try {
        const res = await fetch(
          `/api/resumes/signed-url?squadId=${encodeURIComponent(squadId)}&targetUserId=${encodeURIComponent(member.user_id)}`,
          { cache: 'no-store' },
        );
        const json = (await res.json()) as SignedResumeInfo & { ok?: boolean; error?: string };
        if (cancelled) return;
        if (!res.ok || !json.ok) {
          setSignedInfo(null);
          setSignedError(json.error ?? 'Could not load signed PDF preview URL.');
          return;
        }
        setSignedError(null);
        setSignedInfo({
          signedUrl: json.signedUrl,
          fileName: json.fileName,
          sizeBytes: json.sizeBytes,
          updatedAt: json.updatedAt,
          expiresInSeconds: json.expiresInSeconds,
        });
      } catch {
        if (cancelled) return;
        setSignedInfo(null);
        setSignedError('Network error loading resume preview.');
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [squadId, member.user_id, member.resume_path]);

  async function handleFileSelect(file: File | undefined) {
    if (!file) return;
    setUploadError(null);

    const validation = await validatePdfFile({
      name: file.name,
      type: file.type,
      size: file.size,
      arrayBuffer: () => file.arrayBuffer(),
    });

    if (!validation.ok) {
      setUploadError(validation.error);
      toast.error(validation.error);
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('squadId', squadId);
      formData.append('file', file);

      const res = await fetch('/api/resumes/upload', {
        method: 'POST',
        body: formData,
      });

      const json = (await res.json()) as { ok?: boolean; error?: string; resumeFileName?: string };
      if (!res.ok || !json.ok) {
        const msg = json.error ?? 'Resume upload failed';
        setUploadError(msg);
        toast.error(msg);
        return;
      }

      toast.success(`Uploaded ${json.resumeFileName ?? 'resume.pdf'}`);
      onMutated();
      await fetchSignedUrl();
    } catch {
      setUploadError('Network error uploading resume.');
      toast.error('Network error uploading resume.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!commentBody.trim()) return;

    const parsedPage = pageNumber.trim() ? Number.parseInt(pageNumber.trim(), 10) : null;

    startTransition(async () => {
      const res = await createResumeCommentAction({
        squadId,
        targetUserId: member.user_id,
        anchorSection,
        pageNumber: parsedPage && Number.isFinite(parsedPage) ? parsedPage : null,
        body: commentBody,
      });

      if (!res.ok) {
        toast.error(res.error ?? 'Failed to add resume feedback');
        return;
      }

      setCommentBody('');
      toast.success('Feedback anchored to resume');
      onMutated();
    });
  }

  function handleToggleStatus(comment: ResumeCommentWithAuthors) {
    const nextStatus = comment.status === 'OPEN' ? 'RESOLVED' : 'OPEN';
    startTransition(async () => {
      const res = await updateResumeCommentStatusAction({
        squadId,
        commentId: comment.id,
        status: nextStatus,
      });

      if (!res.ok) {
        toast.error(res.error ?? 'Failed to update comment status');
        return;
      }

      toast.success(nextStatus === 'RESOLVED' ? 'Feedback resolved' : 'Feedback reopened');
      onMutated();
    });
  }

  function handleDeleteComment(commentId: string) {
    startTransition(async () => {
      const res = await deleteResumeCommentAction({ squadId, commentId });
      if (!res.ok) {
        toast.error(res.error ?? 'Failed to delete comment');
        return;
      }
      toast.success('Feedback deleted');
      onMutated();
    });
  }

  const filteredComments = member.comments.filter((c) => {
    if (statusFilter === 'ALL') return true;
    return c.status === statusFilter;
  });

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left / Center: PDF Preview + Fallback Card + Upload Dropzone */}
      <div className="space-y-4 lg:col-span-7">
        {isOwnResume ? (
          <div
            className={cn(
              'rounded-xl border border-dashed bg-card p-4 transition-colors',
              highlightUpload ? 'border-primary ring-2 ring-primary/30' : 'border-border',
            )}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium text-foreground">
                  {member.resume_path ? 'Replace Your Resume PDF' : 'Upload Your Resume PDF'}
                </p>
                <p className="text-xs text-muted-foreground">
                  Private squad bucket · Validated `.pdf` extension, MIME, %PDF- header, max 10 MB.
                </p>
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  aria-label="Upload Resume PDF"
                  onChange={(e) => void handleFileSelect(e.target.files?.[0])}
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {isUploading ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="mr-1.5 h-4 w-4" />
                  )}
                  {member.resume_path ? 'Replace PDF' : 'Upload PDF'}
                </Button>
              </div>
            </div>

            {uploadError ? (
              <p role="alert" className="mt-2 text-xs text-destructive">
                {uploadError}
              </p>
            ) : null}
          </div>
        ) : null}

        {!member.resume_path ? (
          <EmptyState
            icon={FileText}
            title={`${member.profile.display_name} hasn't uploaded a resume yet`}
            description={
              isOwnResume
                ? 'Upload your PDF resume above to unlock native inline preview and PR-style peer review comments.'
                : 'Once they upload a PDF resume, you can review it side-by-side and anchor section feedback.'
            }
            action={
              isOwnResume ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="mr-1.5 h-4 w-4" />
                  Upload Resume PDF
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-3">
            {/* Persistent Fallback Download / Open Card */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-primary">
                  <FileText className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {member.resume_file_name ?? 'resume.pdf'}
                  </p>
                  <p className="font-telemetry text-xs text-muted-foreground">
                    {formatBytes(member.resume_size_bytes)}
                    {member.resume_updated_at
                      ? ` · Updated ${new Date(member.resume_updated_at).toLocaleDateString()}`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={signedLoading}
                  onClick={() => void fetchSignedUrl()}
                >
                  <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', signedLoading && 'animate-spin')} />
                  Refresh Link
                </Button>

                {signedInfo ? (
                  <>
                    <Button asChild type="button" variant="outline" size="sm">
                      <a href={signedInfo.signedUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                        Open in New Tab
                      </a>
                    </Button>
                    <Button asChild type="button" size="sm">
                      <a
                        href={signedInfo.signedUrl}
                        download={signedInfo.fileName}
                      >
                        <Download className="mr-1.5 h-3.5 w-3.5" />
                        Download PDF
                      </a>
                    </Button>
                  </>
                ) : null}
              </div>
            </div>

            {/* Native iframe PDF Preview */}
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              {signedLoading && !signedInfo ? (
                <div className="flex h-[520px] items-center justify-center text-sm text-muted-foreground">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Generating 120s signed preview URL...
                </div>
              ) : signedError ? (
                <div className="flex h-[320px] flex-col items-center justify-center gap-3 p-6 text-center">
                  <p className="text-sm font-medium text-foreground">
                    PDF inline preview unavailable
                  </p>
                  <p className="max-w-md text-xs text-muted-foreground">{signedError}</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => void fetchSignedUrl()}>
                    Retry Signed URL
                  </Button>
                </div>
              ) : signedInfo ? (
                <iframe
                  src={signedInfo.signedUrl}
                  title="Resume PDF Preview"
                  className="h-[580px] w-full border-0 bg-background"
                />
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* Right Pane: Anchored Peer Resume Feedback Comments */}
      <div className="space-y-4 lg:col-span-5">
        <div className="rounded-xl border border-border bg-card p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                PR-Style Resume Feedback
              </h3>
              <p className="font-telemetry text-xs text-muted-foreground">
                {member.openCommentsCount} open · {member.resolvedCommentsCount} resolved
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-border bg-secondary/40 p-0.5">
              {(['ALL', 'OPEN', 'RESOLVED'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                    statusFilter === status
                      ? 'bg-background text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {status === 'ALL' ? 'All' : status === 'OPEN' ? 'Open' : 'Resolved'}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleAddComment} className="space-y-3 rounded-lg border border-border bg-secondary/30 p-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1">
                <Label className="text-xs">Section Anchor</Label>
                <Select value={anchorSection} onValueChange={setAnchorSection}>
                  <SelectTrigger size="sm" className="w-full" aria-label="Section Anchor">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RESUME_ANCHOR_SECTIONS.map((sec) => (
                      <SelectItem key={sec} value={sec}>
                        {sec}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="resume-comment-page" className="text-xs">
                  Page #
                </Label>
                <Input
                  id="resume-comment-page"
                  type="number"
                  min={1}
                  max={20}
                  className="h-8 text-xs"
                  value={pageNumber}
                  onChange={(e) => setPageNumber(e.target.value)}
                />
              </div>
            </div>

            <Textarea
              rows={3}
              aria-label="Resume feedback comment"
              placeholder="Suggest impact metrics, stronger action verbs, or layout tweaks..."
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
            />

            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={isPending || !commentBody.trim()}>
                {isPending ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <MessageSquarePlus className="mr-1.5 h-3.5 w-3.5" />
                )}
                Add Anchored Comment
              </Button>
            </div>
          </form>

          {filteredComments.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">
              {member.comments.length === 0
                ? 'No peer feedback comments yet. Anchor a comment to start a resume review.'
                : `No ${statusFilter.toLowerCase()} feedback comments.`}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredComments.map((comment) => {
                const canResolve =
                  comment.author_id === viewerUserId ||
                  comment.target_user_id === viewerUserId;
                const canDelete = comment.author_id === viewerUserId || isSquadOwner;
                const isResolved = comment.status === 'RESOLVED';

                return (
                  <div
                    key={comment.id}
                    className={cn(
                      'rounded-lg border p-3 transition-colors',
                      isResolved
                        ? 'border-border/60 bg-secondary/20 opacity-80'
                        : 'border-border bg-card',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Avatar className="h-6 w-6">
                          <AvatarImage
                            src={comment.author.avatar_url ?? undefined}
                            alt={comment.author.display_name}
                          />
                          <AvatarFallback className="text-[10px]">
                            {getInitials(comment.author.display_name)}
                          </AvatarFallback>
                        </Avatar>
                        <span className="text-xs font-medium text-foreground">
                          {comment.author.display_name}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Badge variant="outline" className="text-[11px]">
                          {comment.anchor_section}
                          {comment.page_number ? ` · p.${comment.page_number}` : ''}
                        </Badge>
                        <Badge
                          variant={isResolved ? 'secondary' : 'outline'}
                          className={cn(
                            'text-[11px]',
                            isResolved
                              ? 'text-signal-emerald'
                              : 'border-signal-amber/50 text-signal-amber',
                          )}
                        >
                          {isResolved ? 'Resolved' : 'Open'}
                        </Badge>
                      </div>
                    </div>

                    <p className="mt-2 whitespace-pre-wrap text-sm text-foreground">
                      {comment.body}
                    </p>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
                      <span className="font-telemetry text-[11px] text-muted-foreground">
                        {new Date(comment.created_at).toLocaleDateString()}
                        {isResolved && comment.resolver
                          ? ` · Resolved by ${comment.resolver.display_name}`
                          : ''}
                      </span>

                      <div className="flex items-center gap-1.5">
                        {canResolve ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            disabled={isPending}
                            onClick={() => handleToggleStatus(comment)}
                          >
                            {isResolved ? (
                              <>
                                <RotateCcw className="mr-1 h-3 w-3" />
                                Reopen
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="mr-1 h-3 w-3 text-signal-emerald" />
                                Resolve
                              </>
                            )}
                          </Button>
                        ) : null}

                        {canDelete ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                            disabled={isPending}
                            onClick={() => handleDeleteComment(comment.id)}
                            aria-label="Delete feedback comment"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
