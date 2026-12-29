import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import {
  STATS_CACHE_TTL_MS,
  STATS_ERROR_RETRY_TTL_MS,
  extractGitHubHandle,
  extractLeetCodeHandle,
  getOrRefreshMemberStats,
} from '@/lib/external-stats';
import {
  MAX_RESUME_BYTES,
  hasPdfMagicBytes,
  sanitizePdfFileName,
  validatePdfFile,
  validatePdfUpload,
} from '@/lib/pdf-validation';
import type { Database } from '@/types/database';
import type { ExternalStatsCache } from '@/types/domain';

const SQUAD_ID = '22222222-2222-4222-8222-222222222201';
const USER_ID = '11111111-1111-4111-8111-111111111101';

describe('Quadruple PDF validation (src/lib/pdf-validation.ts)', () => {
  it('accepts tests/fixtures/sample-resume.pdf via validatePdfFile', async () => {
    const samplePath = path.resolve(process.cwd(), 'tests/fixtures/sample-resume.pdf');
    const bytes = fs.readFileSync(samplePath);
    const result = await validatePdfFile({
      name: 'sample-resume.pdf',
      type: 'application/pdf',
      size: bytes.byteLength,
      arrayBuffer: async () =>
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.sanitizedName).toBe('sample-resume.pdf');
      expect(result.sizeBytes).toBe(bytes.byteLength);
    }
    expect(hasPdfMagicBytes(bytes)).toBe(true);
  });

  it('rejects tests/fixtures/invalid-magic.pdf (disguised text file)', async () => {
    const badPath = path.resolve(process.cwd(), 'tests/fixtures/invalid-magic.pdf');
    const bytes = fs.readFileSync(badPath);
    const result = await validatePdfFile({
      name: 'invalid-magic.pdf',
      type: 'application/pdf',
      size: bytes.byteLength,
      arrayBuffer: async () =>
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/%PDF-/);
    }
  });

  it('rejects >10MB, bad extension, bad MIME, empty buffer, and path traversal', () => {
    const validHeader = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);

    expect(sanitizePdfFileName('../secret.pdf')).toBeNull();
    expect(sanitizePdfFileName('nested/resume.pdf')).toBeNull();
    expect(sanitizePdfFileName('resume.docx')).toBeNull();

    expect(
      validatePdfUpload(
        { name: 'oversized.pdf', type: 'application/pdf', size: MAX_RESUME_BYTES + 1 },
        validHeader,
      ).ok,
    ).toBe(false);

    expect(
      validatePdfUpload(
        { name: 'resume.png', type: 'application/pdf', size: validHeader.byteLength },
        validHeader,
      ).ok,
    ).toBe(false);

    expect(
      validatePdfUpload(
        { name: 'resume.pdf', type: 'image/png', size: validHeader.byteLength },
        validHeader,
      ).ok,
    ).toBe(false);

    expect(
      validatePdfUpload(
        { name: 'empty.pdf', type: 'application/pdf', size: 0 },
        new Uint8Array(),
      ).ok,
    ).toBe(false);
  });
});

describe('External stats handle extraction', () => {
  it('extracts valid GitHub and LeetCode handles and rejects reserved/invalid URLs', () => {
    expect(extractGitHubHandle('https://github.com/alexchen-dev')).toBe('alexchen-dev');
    expect(extractGitHubHandle('https://www.github.com/alexchen-dev/')).toBe('alexchen-dev');
    expect(extractGitHubHandle('https://github.com/orgs/seekrs')).toBeNull();
    expect(extractGitHubHandle('https://gitlab.com/alexchen')).toBeNull();
    expect(extractGitHubHandle('javascript:alert(1)')).toBeNull();

    expect(extractLeetCodeHandle('https://leetcode.com/u/alexchen')).toBe('alexchen');
    expect(extractLeetCodeHandle('https://leetcode.com/alexchen/')).toBe('alexchen');
    expect(extractLeetCodeHandle('https://leetcode.com/problems/two-sum')).toBeNull();
    expect(extractLeetCodeHandle('https://example.com/u/alexchen')).toBeNull();
  });
});

function createMockSupabaseForStats(initialRows: ExternalStatsCache[]) {
  const rows = [...initialRows];

  const supabase = {
    from: (table: string) => {
      if (table !== 'external_stats_cache') {
        throw new Error(`Unexpected table: ${table}`);
      }
      return {
        select: () => ({
          eq: () => ({
            eq: async () => ({ data: rows, error: null }),
          }),
        }),
        upsert: (payload: Record<string, unknown>) => ({
          select: () => ({
            single: async () => {
              const existingIdx = rows.findIndex(
                (r) =>
                  r.squad_id === payload.squad_id &&
                  r.user_id === payload.user_id &&
                  r.provider === payload.provider,
              );
              const nextRow = {
                id: existingIdx >= 0 ? rows[existingIdx]!.id : 'new-id',
                squad_id: payload.squad_id as string,
                user_id: payload.user_id as string,
                provider: payload.provider as 'github' | 'leetcode',
                username: payload.username as string,
                stats: payload.stats,
                fetch_status: payload.fetch_status as ExternalStatsCache['fetch_status'],
                error_message: (payload.error_message as string | null) ?? null,
                fetched_at: payload.fetched_at as string,
                expires_at: payload.expires_at as string,
              } as ExternalStatsCache;

              if (existingIdx >= 0) {
                rows[existingIdx] = nextRow;
              } else {
                rows.push(nextRow);
              }
              return { data: nextRow, error: null };
            },
          }),
        }),
      };
    },
  };

  return { supabase: supabase as unknown as SupabaseClient<Database>, rows };
}

describe('6h external_stats_cache hit/miss/rate-limit fallback', () => {
  const now = new Date('2026-05-01T12:00:00.000Z');

  it('returns cached entries without calling fetch when expires_at > now', async () => {
    const freshRow: ExternalStatsCache = {
      id: 'cache-1',
      squad_id: SQUAD_ID,
      user_id: USER_ID,
      provider: 'github',
      username: 'alexchen-dev',
      stats: { publicRepos: 34, followers: 182, topLanguages: ['Go'], recentStars: 415 },
      fetch_status: 'ok',
      error_message: null,
      fetched_at: '2026-05-01T10:00:00.000Z',
      expires_at: '2026-05-01T16:00:00.000Z',
    };

    const { supabase } = createMockSupabaseForStats([freshRow]);
    const fetchMock = vi.fn();

    const bundle = await getOrRefreshMemberStats(supabase, {
      squadId: SQUAD_ID,
      userId: USER_ID,
      profile: {
        github_url: 'https://github.com/alexchen-dev',
        leetcode_url: null,
      },
      force: false,
      fetchImpl: fetchMock as unknown as typeof fetch,
      now,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(bundle.cached).toBe(true);
    expect(bundle.stale).toBe(false);
    expect(bundle.providers.github?.stats).toEqual(freshRow.stats);
  });

  it('fetches live GitHub & LeetCode stats on cache miss and stores 6h TTL', async () => {
    const { supabase, rows } = createMockSupabaseForStats([]);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.github.com/users/alexchen-dev/repos')) {
        return new Response(
          JSON.stringify([
            { language: 'Rust', stargazers_count: 15 },
            { language: 'Go', stargazers_count: 25 },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('api.github.com/users/alexchen-dev')) {
        return new Response(
          JSON.stringify({ public_repos: 18, followers: 90, following: 12 }),
          { status: 200 },
        );
      }
      if (url.includes('leetcode.com/graphql')) {
        return new Response(
          JSON.stringify({
            data: {
              matchedUser: {
                username: 'alexchen',
                profile: { ranking: 12345 },
                submitStatsGlobal: {
                  acSubmissionNum: [
                    { difficulty: 'All', count: 250 },
                    { difficulty: 'Easy', count: 80 },
                    { difficulty: 'Medium', count: 130 },
                    { difficulty: 'Hard', count: 40 },
                  ],
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const bundle = await getOrRefreshMemberStats(supabase, {
      squadId: SQUAD_ID,
      userId: USER_ID,
      profile: {
        github_url: 'https://github.com/alexchen-dev',
        leetcode_url: 'https://leetcode.com/u/alexchen',
      },
      force: false,
      fetchImpl: fetchMock as unknown as typeof fetch,
      now,
    });

    expect(bundle.cached).toBe(false);
    expect(bundle.stale).toBe(false);
    expect(bundle.providers.github?.stats).toEqual({
      publicRepos: 18,
      followers: 90,
      following: 12,
      topLanguages: ['Rust', 'Go'],
      recentStars: 40,
    });
    expect(bundle.providers.leetcode?.stats).toEqual({
      totalSolved: 250,
      easy: 80,
      medium: 130,
      hard: 40,
      ranking: 12345,
    });

    const expectedExpiry = new Date(now.getTime() + STATS_CACHE_TTL_MS).toISOString();
    expect(rows).toHaveLength(2);
    expect(rows[0]?.expires_at).toBe(expectedExpiry);
    expect(rows[1]?.expires_at).toBe(expectedExpiry);
  });

  it('preserves stale stats and sets 15-min retry TTL when GitHub returns 429 rate limit', async () => {
    const expiredRow: ExternalStatsCache = {
      id: 'cache-gh',
      squad_id: SQUAD_ID,
      user_id: USER_ID,
      provider: 'github',
      username: 'alexchen-dev',
      stats: { publicRepos: 34, followers: 182, topLanguages: ['Go'], recentStars: 415 },
      fetch_status: 'ok',
      error_message: null,
      fetched_at: '2026-05-01T00:00:00.000Z',
      expires_at: '2026-05-01T06:00:00.000Z',
    };

    const { supabase, rows } = createMockSupabaseForStats([expiredRow]);
    const fetchMock = vi.fn(async () => new Response('Rate limited', { status: 429 }));

    const bundle = await getOrRefreshMemberStats(supabase, {
      squadId: SQUAD_ID,
      userId: USER_ID,
      profile: {
        github_url: 'https://github.com/alexchen-dev',
        leetcode_url: null,
      },
      force: false,
      fetchImpl: fetchMock as unknown as typeof fetch,
      now,
    });

    expect(bundle.cached).toBe(false);
    expect(bundle.stale).toBe(true);
    expect(bundle.providers.github?.fetchStatus).toBe('rate_limited');
    expect(bundle.providers.github?.stats).toEqual(expiredRow.stats);

    const expectedRetryExpiry = new Date(
      now.getTime() + STATS_ERROR_RETRY_TTL_MS,
    ).toISOString();
    expect(rows[0]?.expires_at).toBe(expectedRetryExpiry);
    expect(rows[0]?.fetch_status).toBe('rate_limited');
  });
});
