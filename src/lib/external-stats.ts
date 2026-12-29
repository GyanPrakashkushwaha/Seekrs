import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/types/database';
import type {
  ExternalStatsCache,
  Profile,
  StatsFetchStatus,
  StatsProvider,
} from '@/types/domain';

export const STATS_CACHE_TTL_SECONDS = 6 * 60 * 60; // 21,600 seconds (6 hours)
export const STATS_CACHE_TTL_MS = STATS_CACHE_TTL_SECONDS * 1000;
export const STATS_ERROR_RETRY_TTL_SECONDS = 15 * 60; // 900 seconds (15 minutes)
export const STATS_ERROR_RETRY_TTL_MS = STATS_ERROR_RETRY_TTL_SECONDS * 1000;
export const STATS_FETCH_TIMEOUT_MS = 5000;

export interface GitHubStats {
  publicRepos: number;
  followers: number;
  following?: number;
  topLanguages: string[];
  recentStars: number;
}

export interface LeetCodeStats {
  totalSolved: number;
  easy: number;
  medium: number;
  hard: number;
  ranking: number | null;
}

export interface ExternalStatsEntry {
  provider: StatsProvider;
  username: string;
  stats: GitHubStats | LeetCodeStats | Record<string, unknown>;
  fetchStatus: StatsFetchStatus;
  errorMessage: string | null;
  fetchedAt: string;
  expiresAt: string;
  stale: boolean;
}

export interface ExternalStatsBundle {
  cached: boolean;
  stale: boolean;
  providers: {
    github?: ExternalStatsEntry;
    leetcode?: ExternalStatsEntry;
  };
}

const RESERVED_GITHUB_SEGMENTS = new Set([
  'about',
  'account',
  'collections',
  'contact',
  'customer-stories',
  'enterprise',
  'events',
  'explore',
  'features',
  'gist',
  'issues',
  'join',
  'login',
  'marketplace',
  'new',
  'notifications',
  'orgs',
  'pricing',
  'pulls',
  'search',
  'security',
  'settings',
  'signup',
  'sponsors',
  'teams',
  'topics',
  'trending',
]);

const RESERVED_LEETCODE_SEGMENTS = new Set([
  'accounts',
  'contest',
  'discuss',
  'explore',
  'interview',
  'list',
  'playground',
  'problemset',
  'problems',
  'profile',
  'progress',
  'store',
  'studyplan',
  'submissions',
  'subscribe',
  'u',
]);

const GITHUB_HANDLE_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;
const LEETCODE_HANDLE_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

export function extractGitHubHandle(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== 'github.com' && host !== 'www.github.com') {
      return null;
    }

    const segments = parsed.pathname.split('/').filter(Boolean);
    const first = segments[0];
    if (!first) return null;
    if (RESERVED_GITHUB_SEGMENTS.has(first.toLowerCase())) {
      return null;
    }
    if (!GITHUB_HANDLE_REGEX.test(first)) {
      return null;
    }
    return first;
  } catch {
    return null;
  }
}

export function extractLeetCodeHandle(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== 'leetcode.com' && host !== 'www.leetcode.com' && host !== 'leetcode.cn') {
      return null;
    }

    const segments = parsed.pathname.split('/').filter(Boolean);
    const first = segments[0];
    if (!first) return null;

    let candidate: string | undefined;
    if (first === 'u' || first === 'profile') {
      candidate = segments[1];
    } else if (!RESERVED_LEETCODE_SEGMENTS.has(first.toLowerCase())) {
      candidate = first;
    }

    if (!candidate || !LEETCODE_HANDLE_REGEX.test(candidate)) {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

export function isStatsCacheFresh(
  row: Pick<ExternalStatsCache, 'expires_at'>,
  now: Date = new Date(),
): boolean {
  const expiresMs = new Date(row.expires_at).getTime();
  return Number.isFinite(expiresMs) && expiresMs > now.getTime();
}

export function mapCacheRowToEntry(
  row: ExternalStatsCache,
  now: Date = new Date(),
): ExternalStatsEntry {
  const statsObj =
    row.stats && typeof row.stats === 'object' && !Array.isArray(row.stats)
      ? (row.stats as Record<string, unknown>)
      : {};
  const fresh = isStatsCacheFresh(row, now);
  return {
    provider: row.provider,
    username: row.username,
    stats: statsObj,
    fetchStatus: row.fetch_status,
    errorMessage: row.error_message,
    fetchedAt: row.fetched_at,
    expiresAt: row.expires_at,
    stale: !fresh || row.fetch_status !== 'ok',
  };
}

export type ProviderFetchOutcome =
  | {
      ok: true;
      stats: GitHubStats | LeetCodeStats;
    }
  | {
      ok: false;
      fetchStatus: Exclude<StatsFetchStatus, 'ok'>;
      errorMessage: string;
    };

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  timeoutMs: number = STATS_FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchGitHubStats(
  handle: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderFetchOutcome> {
  try {
    const userRes = await fetchWithTimeout(
      `https://api.github.com/users/${encodeURIComponent(handle)}`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'Seekrs-WarRoom/1.0',
        },
        cache: 'no-store',
      },
      fetchImpl,
    );

    if (userRes.status === 403 || userRes.status === 429) {
      return {
        ok: false,
        fetchStatus: 'rate_limited',
        errorMessage: 'GitHub API rate limit exceeded',
      };
    }
    if (userRes.status === 404) {
      return {
        ok: false,
        fetchStatus: 'not_found',
        errorMessage: `GitHub user "${handle}" not found`,
      };
    }
    if (!userRes.ok) {
      return {
        ok: false,
        fetchStatus: 'error',
        errorMessage: `GitHub API returned HTTP ${userRes.status}`,
      };
    }

    const userJson = (await userRes.json()) as {
      public_repos?: unknown;
      followers?: unknown;
      following?: unknown;
    };

    let topLanguages: string[] = [];
    let recentStars = 0;

    try {
      const reposRes = await fetchWithTimeout(
        `https://api.github.com/users/${encodeURIComponent(handle)}/repos?per_page=10&sort=updated`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'Seekrs-WarRoom/1.0',
          },
          cache: 'no-store',
        },
        fetchImpl,
      );

      if (reposRes.ok) {
        const reposJson = (await reposRes.json()) as Array<{
          language?: unknown;
          stargazers_count?: unknown;
        }>;
        if (Array.isArray(reposJson)) {
          const langCounts = new Map<string, number>();
          for (const repo of reposJson) {
            if (typeof repo.stargazers_count === 'number') {
              recentStars += repo.stargazers_count;
            }
            if (typeof repo.language === 'string' && repo.language.trim()) {
              langCounts.set(repo.language, (langCounts.get(repo.language) ?? 0) + 1);
            }
          }
          topLanguages = Array.from(langCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([lang]) => lang);
        }
      }
    } catch {
      // Non-fatal: basic profile stats still succeed
    }

    return {
      ok: true,
      stats: {
        publicRepos: typeof userJson.public_repos === 'number' ? userJson.public_repos : 0,
        followers: typeof userJson.followers === 'number' ? userJson.followers : 0,
        following: typeof userJson.following === 'number' ? userJson.following : 0,
        topLanguages,
        recentStars,
      },
    };
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? 'GitHub API request timed out'
        : err instanceof Error
          ? err.message
          : 'Failed to fetch GitHub stats';
    return {
      ok: false,
      fetchStatus: 'error',
      errorMessage: message,
    };
  }
}

const LEETCODE_GRAPHQL_QUERY = `
  query getUserProfile($username: String!) {
    matchedUser(username: $username) {
      username
      profile {
        ranking
      }
      submitStatsGlobal {
        acSubmissionNum {
          difficulty
          count
        }
      }
    }
  }
`;

export async function fetchLeetCodeStats(
  handle: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderFetchOutcome> {
  try {
    const res = await fetchWithTimeout(
      'https://leetcode.com/graphql',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Referer: 'https://leetcode.com',
        },
        body: JSON.stringify({
          query: LEETCODE_GRAPHQL_QUERY,
          variables: { username: handle },
        }),
        cache: 'no-store',
      },
      fetchImpl,
    );

    if (res.status === 403 || res.status === 429) {
      return {
        ok: false,
        fetchStatus: 'rate_limited',
        errorMessage: 'LeetCode rate limit reached',
      };
    }
    if (res.status === 404) {
      return {
        ok: false,
        fetchStatus: 'not_found',
        errorMessage: `LeetCode user "${handle}" not found`,
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        fetchStatus: 'error',
        errorMessage: `LeetCode API returned HTTP ${res.status}`,
      };
    }

    const json = (await res.json()) as {
      data?: {
        matchedUser?: {
          username?: string;
          profile?: { ranking?: number | null } | null;
          submitStatsGlobal?: {
            acSubmissionNum?: Array<{ difficulty?: string; count?: number }>;
          } | null;
        } | null;
      };
    };

    const matchedUser = json.data?.matchedUser;
    if (!matchedUser) {
      return {
        ok: false,
        fetchStatus: 'not_found',
        errorMessage: `LeetCode user "${handle}" not found or private`,
      };
    }

    const counts = matchedUser.submitStatsGlobal?.acSubmissionNum ?? [];
    let totalSolved = 0;
    let easy = 0;
    let medium = 0;
    let hard = 0;

    for (const item of counts) {
      const diff = item.difficulty?.toLowerCase();
      const count = typeof item.count === 'number' ? item.count : 0;
      if (diff === 'all') totalSolved = count;
      else if (diff === 'easy') easy = count;
      else if (diff === 'medium') medium = count;
      else if (diff === 'hard') hard = count;
    }

    if (totalSolved === 0 && (easy > 0 || medium > 0 || hard > 0)) {
      totalSolved = easy + medium + hard;
    }

    const ranking =
      typeof matchedUser.profile?.ranking === 'number' ? matchedUser.profile.ranking : null;

    return {
      ok: true,
      stats: {
        totalSolved,
        easy,
        medium,
        hard,
        ranking,
      },
    };
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? 'LeetCode API request timed out'
        : err instanceof Error
          ? err.message
          : 'Failed to fetch LeetCode stats';
    return {
      ok: false,
      fetchStatus: 'error',
      errorMessage: message,
    };
  }
}

export interface RefreshMemberStatsOptions {
  squadId: string;
  userId: string;
  profile: Pick<Profile, 'github_url' | 'leetcode_url'>;
  force?: boolean;
  fetchImpl?: typeof fetch;
  now?: Date;
}

function hasNonEmptyStats(stats: Json | undefined): boolean {
  if (!stats || typeof stats !== 'object' || Array.isArray(stats)) {
    return false;
  }
  return Object.keys(stats).length > 0;
}

export async function getOrRefreshMemberStats(
  supabase: SupabaseClient<Database>,
  options: RefreshMemberStatsOptions,
): Promise<ExternalStatsBundle> {
  const { squadId, userId, profile, force = false, fetchImpl = fetch, now = new Date() } = options;

  const { data: cachedRows } = await supabase
    .from('external_stats_cache')
    .select('*')
    .eq('squad_id', squadId)
    .eq('user_id', userId);

  const existingByProvider = new Map<StatsProvider, ExternalStatsCache>();
  for (const row of cachedRows ?? []) {
    existingByProvider.set(row.provider, row);
  }

  const handles: Array<{ provider: StatsProvider; handle: string }> = [];
  const githubHandle = extractGitHubHandle(profile.github_url);
  if (githubHandle) {
    handles.push({ provider: 'github', handle: githubHandle });
  }
  const leetcodeHandle = extractLeetCodeHandle(profile.leetcode_url);
  if (leetcodeHandle) {
    handles.push({ provider: 'leetcode', handle: leetcodeHandle });
  }

  const providers: ExternalStatsBundle['providers'] = {};
  let anyLiveFetch = false;
  let anyStale = false;

  for (const { provider, handle } of handles) {
    const existing = existingByProvider.get(provider);
    const sameHandle =
      existing !== undefined && existing.username.toLowerCase() === handle.toLowerCase();

    if (!force && existing && sameHandle && isStatsCacheFresh(existing, now)) {
      const entry = mapCacheRowToEntry(existing, now);
      if (entry.stale) anyStale = true;
      providers[provider] = entry;
      continue;
    }

    anyLiveFetch = true;
    const outcome =
      provider === 'github'
        ? await fetchGitHubStats(handle, fetchImpl)
        : await fetchLeetCodeStats(handle, fetchImpl);

    const fetchedAt = now.toISOString();

    if (outcome.ok) {
      const expiresAt = new Date(now.getTime() + STATS_CACHE_TTL_MS).toISOString();
      const { data: upserted } = await supabase
        .from('external_stats_cache')
        .upsert(
          {
            squad_id: squadId,
            user_id: userId,
            provider,
            username: handle,
            stats: outcome.stats as unknown as Json,
            fetch_status: 'ok',
            error_message: null,
            fetched_at: fetchedAt,
            expires_at: expiresAt,
          },
          { onConflict: 'squad_id,user_id,provider' },
        )
        .select('*')
        .single();

      providers[provider] = upserted
        ? mapCacheRowToEntry(upserted, now)
        : {
            provider,
            username: handle,
            stats: outcome.stats,
            fetchStatus: 'ok',
            errorMessage: null,
            fetchedAt,
            expiresAt,
            stale: false,
          };
    } else {
      anyStale = true;
      const expiresAt = new Date(now.getTime() + STATS_ERROR_RETRY_TTL_MS).toISOString();
      const preservedStats: Json =
        sameHandle && existing && hasNonEmptyStats(existing.stats) ? existing.stats : {};

      const { data: upserted } = await supabase
        .from('external_stats_cache')
        .upsert(
          {
            squad_id: squadId,
            user_id: userId,
            provider,
            username: handle,
            stats: preservedStats,
            fetch_status: outcome.fetchStatus,
            error_message: outcome.errorMessage,
            fetched_at: fetchedAt,
            expires_at: expiresAt,
          },
          { onConflict: 'squad_id,user_id,provider' },
        )
        .select('*')
        .single();

      providers[provider] = upserted
        ? mapCacheRowToEntry(upserted, now)
        : {
            provider,
            username: handle,
            stats:
              preservedStats && typeof preservedStats === 'object' && !Array.isArray(preservedStats)
                ? (preservedStats as Record<string, unknown>)
                : {},
            fetchStatus: outcome.fetchStatus,
            errorMessage: outcome.errorMessage,
            fetchedAt,
            expiresAt,
            stale: true,
          };
    }
  }

  return {
    cached: !anyLiveFetch,
    stale: anyStale,
    providers,
  };
}
