'use client';

import { useState } from 'react';
import { AlertCircle, Code2, GitBranch, Loader2, RefreshCw, Trophy } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ExternalStatsEntry } from '@/lib/external-stats';

export interface ExternalStatsPanelProps {
  squadId: string;
  userId: string;
  githubUrl: string | null;
  leetcodeUrl: string | null;
  initialStats: {
    github?: ExternalStatsEntry;
    leetcode?: ExternalStatsEntry;
  };
  onRefreshed?: () => void;
}

function readNum(obj: Record<string, unknown>, key: string): number | null {
  const val = obj[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function readStrArray(obj: Record<string, unknown>, key: string): string[] {
  const val = obj[key];
  if (!Array.isArray(val)) return [];
  return val.filter((item): item is string => typeof item === 'string');
}

function statusBadgeLabel(entry: ExternalStatsEntry): string | null {
  if (entry.fetchStatus === 'rate_limited') return 'Rate-limited (fallback)';
  if (entry.fetchStatus === 'not_found') return 'Handle not found';
  if (entry.fetchStatus === 'private') return 'Private profile';
  if (entry.fetchStatus === 'error') return 'Fetch error (stale)';
  if (entry.stale) return 'Cache expired';
  return null;
}

export function ExternalStatsPanel({
  squadId,
  userId,
  githubUrl,
  leetcodeUrl,
  initialStats,
  onRefreshed,
}: ExternalStatsPanelProps) {
  const [overrideState, setOverrideState] = useState<{
    userId: string;
    stats: ExternalStatsPanelProps['initialStats'];
  } | null>(null);
  const [prevInitialStats, setPrevInitialStats] = useState(initialStats);
  if (prevInitialStats !== initialStats) {
    setPrevInitialStats(initialStats);
    setOverrideState(null);
  }
  const stats =
    overrideState && overrideState.userId === userId ? overrideState.stats : initialStats;
  const [isRefreshing, setIsRefreshing] = useState(false);

  async function handleRefresh() {
    setIsRefreshing(true);
    try {
      const res = await fetch('/api/stats/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ squadId, userId, force: true }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        stale?: boolean;
        providers?: { github?: ExternalStatsEntry; leetcode?: ExternalStatsEntry };
      };

      if (!res.ok || !json.ok) {
        toast.error(json.error ?? 'Failed to refresh stats');
        return;
      }

      if (json.providers) {
        setOverrideState({ userId, stats: json.providers });
      }

      if (json.stale) {
        toast.warning('Upstream API limited or unavailable — showing preserved telemetry.');
      } else {
        toast.success('External telemetry refreshed (cached for 6h)');
      }
      onRefreshed?.();
    } catch {
      toast.error('Network error refreshing external stats');
    } finally {
      setIsRefreshing(false);
    }
  }

  const gh = stats.github;
  const lc = stats.leetcode;
  const hasLinks = Boolean(githubUrl || leetcodeUrl);

  const ghObj = (gh?.stats ?? {}) as Record<string, unknown>;
  const lcObj = (lc?.stats ?? {}) as Record<string, unknown>;

  const ghRepos = readNum(ghObj, 'publicRepos');
  const ghFollowers = readNum(ghObj, 'followers');
  const ghStars = readNum(ghObj, 'recentStars');
  const ghLangs = readStrArray(ghObj, 'topLanguages');

  const lcTotal = readNum(lcObj, 'totalSolved');
  const lcEasy = readNum(lcObj, 'easy');
  const lcMedium = readNum(lcObj, 'medium');
  const lcHard = readNum(lcObj, 'hard');
  const lcRanking = readNum(lcObj, 'ranking');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            External Coding Telemetry
          </h3>
          <p className="text-xs text-muted-foreground">
            6-hour cached GitHub & LeetCode signals with graceful rate-limit fallback.
          </p>
        </div>

        {hasLinks ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isRefreshing}
            onClick={handleRefresh}
          >
            {isRefreshing ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            )}
            Refresh Stats
          </Button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {/* GitHub Card */}
        <Card className="border-border bg-card">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <GitBranch className="h-4 w-4 text-primary" aria-hidden="true" />
              GitHub
              {gh?.username ? (
                <span className="font-telemetry text-xs text-muted-foreground">
                  @{gh.username}
                </span>
              ) : null}
            </CardTitle>
            {gh ? (
              statusBadgeLabel(gh) ? (
                <Badge variant="outline" className="border-signal-amber/50 text-signal-amber text-[11px]">
                  <AlertCircle className="mr-1 h-3 w-3" />
                  {statusBadgeLabel(gh)}
                </Badge>
              ) : (
                <Badge variant="outline" className="border-signal-emerald/50 text-signal-emerald text-[11px]">
                  6h Cached
                </Badge>
              )
            ) : null}
          </CardHeader>
          <CardContent>
            {!githubUrl ? (
              <p className="text-xs text-muted-foreground">No GitHub URL linked in profile.</p>
            ) : !gh || (ghRepos === null && ghFollowers === null) ? (
              <p className="text-xs text-muted-foreground">
                {gh?.errorMessage ?? 'Click Refresh Stats to fetch GitHub telemetry.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-border bg-secondary/40 p-2">
                    <p className="text-[11px] text-muted-foreground">Repos</p>
                    <p className="font-telemetry text-base font-semibold text-foreground">
                      {ghRepos ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-secondary/40 p-2">
                    <p className="text-[11px] text-muted-foreground">Followers</p>
                    <p className="font-telemetry text-base font-semibold text-foreground">
                      {ghFollowers ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-secondary/40 p-2">
                    <p className="text-[11px] text-muted-foreground">Stars</p>
                    <p className="font-telemetry text-base font-semibold text-foreground">
                      {ghStars ?? 0}
                    </p>
                  </div>
                </div>
                {ghLangs.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {ghLangs.map((lang) => (
                      <Badge key={lang} variant="secondary" className="text-[11px]">
                        <Code2 className="mr-1 h-3 w-3" />
                        {lang}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>

        {/* LeetCode Card */}
        <Card className="border-border bg-card">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <Trophy className="h-4 w-4 text-signal-amber" aria-hidden="true" />
              LeetCode
              {lc?.username ? (
                <span className="font-telemetry text-xs text-muted-foreground">
                  @{lc.username}
                </span>
              ) : null}
            </CardTitle>
            {lc ? (
              statusBadgeLabel(lc) ? (
                <Badge variant="outline" className="border-signal-amber/50 text-signal-amber text-[11px]">
                  <AlertCircle className="mr-1 h-3 w-3" />
                  {statusBadgeLabel(lc)}
                </Badge>
              ) : (
                <Badge variant="outline" className="border-signal-emerald/50 text-signal-emerald text-[11px]">
                  6h Cached
                </Badge>
              )
            ) : null}
          </CardHeader>
          <CardContent>
            {!leetcodeUrl ? (
              <p className="text-xs text-muted-foreground">No LeetCode URL linked in profile.</p>
            ) : !lc || lcTotal === null ? (
              <p className="text-xs text-muted-foreground">
                {lc?.errorMessage ?? 'Click Refresh Stats to fetch LeetCode telemetry.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-4 gap-2">
                  <div className="rounded-lg border border-border bg-secondary/40 p-2">
                    <p className="text-[11px] text-muted-foreground">Solved</p>
                    <p className="font-telemetry text-base font-semibold text-foreground">
                      {lcTotal}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-secondary/40 p-2">
                    <p className="text-[11px] text-signal-emerald">Easy</p>
                    <p className="font-telemetry text-base font-semibold text-foreground">
                      {lcEasy ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-secondary/40 p-2">
                    <p className="text-[11px] text-signal-amber">Med</p>
                    <p className="font-telemetry text-base font-semibold text-foreground">
                      {lcMedium ?? 0}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-secondary/40 p-2">
                    <p className="text-[11px] text-signal-rose">Hard</p>
                    <p className="font-telemetry text-base font-semibold text-foreground">
                      {lcHard ?? 0}
                    </p>
                  </div>
                </div>
                {lcRanking !== null ? (
                  <p className="font-telemetry text-xs text-muted-foreground">
                    Global Ranking: #{lcRanking.toLocaleString()}
                  </p>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
