import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mockRunWorkbookSync = vi.fn();
const mockGetUser = vi.fn();
const mockMemberMaybeSingle = vi.fn();
const mockAdminFrom = vi.fn();

vi.mock('@/lib/workbook/engine', () => ({
  runWorkbookSync: (...args: unknown[]) => mockRunWorkbookSync(...args),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    from: (table: string) => {
      if (table === 'squad_members') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: mockMemberMaybeSingle,
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  }),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: mockAdminFrom,
  }),
}));

import {
  decryptCredentials,
  encryptCredentials,
  isCredentialsEncryptionConfigured,
  parseServiceAccountJson,
} from '@/lib/workbook/crypto';
import { POST as postSyncWorkbook } from '@/app/api/sync/workbook/route';
import { POST as postCronSyncWorkbooks } from '@/app/api/cron/sync-workbooks/route';

const SQUAD_ID = '22222222-2222-4222-8222-222222222201';
const SQUAD_ID_2 = '22222222-2222-4222-8222-222222222202';
const USER_ID = '11111111-1111-4111-8111-111111111101';

describe('workbook crypto helpers', () => {
  const originalKey = process.env.WORKBOOK_CREDENTIALS_KEY;

  beforeEach(() => {
    delete process.env.WORKBOOK_CREDENTIALS_KEY;
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.WORKBOOK_CREDENTIALS_KEY;
    } else {
      process.env.WORKBOOK_CREDENTIALS_KEY = originalKey;
    }
  });

  it('roundtrips AES-256-GCM credentials with a 64-char hex key and a 32-byte base64 key', () => {
    const payload = JSON.stringify({
      client_email: 'sync@seekrs.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n',
    });

    process.env.WORKBOOK_CREDENTIALS_KEY = randomBytes(32).toString('hex');
    expect(isCredentialsEncryptionConfigured()).toBe(true);
    const encHex = encryptCredentials(payload);
    expect(encHex.split(':')).toHaveLength(3);
    expect(encHex).not.toContain('BEGIN PRIVATE KEY');
    expect(decryptCredentials(encHex)).toBe(payload);

    process.env.WORKBOOK_CREDENTIALS_KEY = randomBytes(32).toString('base64');
    expect(isCredentialsEncryptionConfigured()).toBe(true);
    const encB64 = encryptCredentials(payload);
    expect(decryptCredentials(encB64)).toBe(payload);
  });

  it('fails decryption with a wrong key or tampered auth tag', () => {
    process.env.WORKBOOK_CREDENTIALS_KEY = randomBytes(32).toString('hex');
    const ciphertext = encryptCredentials('{"secret":"value"}');

    // Wrong key
    process.env.WORKBOOK_CREDENTIALS_KEY = randomBytes(32).toString('hex');
    expect(() => decryptCredentials(ciphertext)).toThrow(/Failed to decrypt/i);

    // Tampered tag
    const key = randomBytes(32).toString('hex');
    process.env.WORKBOOK_CREDENTIALS_KEY = key;
    const valid = encryptCredentials('hello');
    const [iv, tag, data] = valid.split(':');
    const tagBuf = Buffer.from(tag!, 'base64');
    tagBuf[0] = (tagBuf[0] ?? 0) ^ 0xff;
    const tampered = `${iv}:${tagBuf.toString('base64')}:${data}`;
    expect(() => decryptCredentials(tampered)).toThrow(/Failed to decrypt/i);
  });

  it('throws clear errors when WORKBOOK_CREDENTIALS_KEY is missing or has invalid length', () => {
    expect(isCredentialsEncryptionConfigured()).toBe(false);
    expect(() => encryptCredentials('abc')).toThrow(/not configured/i);

    process.env.WORKBOOK_CREDENTIALS_KEY = Buffer.from('short-key').toString('base64');
    expect(isCredentialsEncryptionConfigured()).toBe(false);
    expect(() => encryptCredentials('abc')).toThrow(/32 bytes/i);

    process.env.WORKBOOK_CREDENTIALS_KEY = 'not!valid!base64!chars!';
    expect(isCredentialsEncryptionConfigured()).toBe(false);
    expect(() => encryptCredentials('abc')).toThrow(/64-character hex|32-byte base64/i);
  });

  it('validates service account JSON without leaking private keys in errors', () => {
    const validKey = '-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----\n';
    const parsed = parseServiceAccountJson(
      JSON.stringify({
        type: 'service_account',
        client_email: 'bot@project.iam.gserviceaccount.com',
        private_key: validKey,
      }),
    );
    expect(parsed).toEqual({
      client_email: 'bot@project.iam.gserviceaccount.com',
      private_key: validKey,
    });

    const fakeSecret = 'SUPER_SECRET_PRIVATE_KEY_MATERIAL';
    expect(() => parseServiceAccountJson(`{"private_key":"${fakeSecret}", invalid`)).toThrow(
      /could not be parsed/i,
    );
    try {
      parseServiceAccountJson(`{"private_key":"${fakeSecret}", invalid`);
    } catch (err) {
      expect((err as Error).message).not.toContain(fakeSecret);
    }

    expect(() =>
      parseServiceAccountJson(
        JSON.stringify({
          type: 'user',
          client_email: 'bot@project.iam.gserviceaccount.com',
          private_key: validKey,
        }),
      ),
    ).toThrow(/service_account/i);

    expect(() =>
      parseServiceAccountJson(
        JSON.stringify({
          client_email: 'not-an-email',
          private_key: validKey,
        }),
      ),
    ).toThrow(/client_email/i);

    try {
      parseServiceAccountJson(
        JSON.stringify({
          client_email: 'bot@project.iam.gserviceaccount.com',
          private_key: fakeSecret,
        }),
      );
      expect.unreachable('should have thrown');
    } catch (err) {
      expect((err as Error).message).toMatch(/private_key/i);
      expect((err as Error).message).not.toContain(fakeSecret);
    }
  });
});

describe('POST /api/sync/workbook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 400 for invalid body', async () => {
    const req = new Request('http://localhost/api/sync/workbook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ squadId: 'not-a-uuid', mode: 'two_way' }),
    });
    const res = await postSyncWorkbook(req);
    expect(res.status).toBe(400);
    const json = (await res.json()) as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
    expect(mockRunWorkbookSync).not.toHaveBeenCalled();
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: new Error('No session') });
    const req = new Request('http://localhost/api/sync/workbook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ squadId: SQUAD_ID, mode: 'pull' }),
    });
    const res = await postSyncWorkbook(req);
    expect(res.status).toBe(401);
    const json = (await res.json()) as { ok: boolean };
    expect(json.ok).toBe(false);
    expect(mockRunWorkbookSync).not.toHaveBeenCalled();
  });

  it('returns 403 when user is not a member of the squad', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockMemberMaybeSingle.mockResolvedValue({ data: null, error: null });

    const req = new Request('http://localhost/api/sync/workbook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ squadId: SQUAD_ID, mode: 'two_way' }),
    });
    const res = await postSyncWorkbook(req);
    expect(res.status).toBe(403);
    const json = (await res.json()) as { ok: boolean };
    expect(json.ok).toBe(false);
    expect(mockRunWorkbookSync).not.toHaveBeenCalled();
  });

  it('returns 200 with sync result for an authorized squad member', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockMemberMaybeSingle.mockResolvedValue({ data: { id: 'member-1' }, error: null });

    const syncResult = {
      ok: true,
      logId: 'log-1',
      status: 'SUCCEEDED' as const,
      tabsProcessed: ['Opportunities', 'Radar'],
      insertedCount: 3,
      updatedCount: 1,
      pushedCount: 2,
      archivedCount: 0,
      conflictCount: 0,
      warnings: [],
    };
    mockRunWorkbookSync.mockResolvedValue(syncResult);

    const req = new Request('http://localhost/api/sync/workbook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ squadId: SQUAD_ID, mode: 'two_way', tabs: ['Opportunities', 'Radar'] }),
    });
    const res = await postSyncWorkbook(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; result: typeof syncResult };
    expect(json).toEqual({ ok: true, result: syncResult });
    expect(mockRunWorkbookSync).toHaveBeenCalledWith({
      squadId: SQUAD_ID,
      mode: 'two_way',
      tabs: ['Opportunities', 'Radar'],
      triggeredByUserId: USER_ID,
    });
  });

  it('sanitizes thrown errors and does not leak secrets on 500', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockMemberMaybeSingle.mockResolvedValue({ data: { id: 'member-1' }, error: null });
    mockRunWorkbookSync.mockRejectedValue(
      new Error('Failed with Bearer secret-token-123 and -----BEGIN PRIVATE KEY-----AAAA-----END PRIVATE KEY-----'),
    );

    const req = new Request('http://localhost/api/sync/workbook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ squadId: SQUAD_ID, mode: 'two_way' }),
    });
    const res = await postSyncWorkbook(req);
    expect(res.status).toBe(500);
    const json = (await res.json()) as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
    expect(json.error).not.toContain('secret-token-123');
    expect(json.error).not.toContain('BEGIN PRIVATE KEY');
    expect(json.error).toContain('[REDACTED]');
    expect(json.error).toContain('[REDACTED_KEY]');
  });
});

describe('POST /api/cron/sync-workbooks', () => {
  const originalCronSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.CRON_SECRET;
  });

  afterEach(() => {
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalCronSecret;
    }
  });

  it('returns 503 when CRON_SECRET is unset', async () => {
    const req = new Request('http://localhost/api/cron/sync-workbooks', {
      method: 'POST',
      headers: { Authorization: 'Bearer anything' },
    });
    const res = await postCronSyncWorkbooks(req);
    expect(res.status).toBe(503);
    expect(mockRunWorkbookSync).not.toHaveBeenCalled();
  });

  it('returns 401 when bearer token is missing or mismatched', async () => {
    process.env.CRON_SECRET = 'super-secret-cron-token';

    const missingRes = await postCronSyncWorkbooks(
      new Request('http://localhost/api/cron/sync-workbooks', { method: 'POST' }),
    );
    expect(missingRes.status).toBe(401);

    const wrongRes = await postCronSyncWorkbooks(
      new Request('http://localhost/api/cron/sync-workbooks', {
        method: 'POST',
        headers: { Authorization: 'Bearer wrong-token' },
      }),
    );
    expect(wrongRes.status).toBe(401);
    expect(mockRunWorkbookSync).not.toHaveBeenCalled();
  });

  it('returns 200 and runs pull for public_readonly and two_way for authenticated connections', async () => {
    process.env.CRON_SECRET = 'super-secret-cron-token';

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === 'workbook_connections') {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                { squad_id: SQUAD_ID, auth_mode: 'service_account' },
                { squad_id: SQUAD_ID_2, auth_mode: 'public_readonly' },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === 'sheet_write_outbox') {
        return {
          select: () => ({
            in: () => ({
              lte: async () => ({
                data: [{ squad_id: SQUAD_ID }],
                count: 1,
                error: null,
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    mockRunWorkbookSync
      .mockResolvedValueOnce({
        ok: true,
        status: 'SUCCEEDED',
        tabsProcessed: ['Opportunities'],
        insertedCount: 2,
        updatedCount: 0,
        pushedCount: 1,
        archivedCount: 0,
        conflictCount: 0,
        warnings: [],
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 'FAILED',
        tabsProcessed: [],
        insertedCount: 0,
        updatedCount: 0,
        pushedCount: 0,
        archivedCount: 0,
        conflictCount: 0,
        warnings: [],
        error: 'Sheet returned 403',
      });

    const req = new Request('http://localhost/api/cron/sync-workbooks', {
      method: 'POST',
      headers: { Authorization: 'Bearer super-secret-cron-token' },
    });
    const res = await postCronSyncWorkbooks(req);
    expect(res.status).toBe(200);

    const json = (await res.json()) as {
      ok: boolean;
      totalConnections: number;
      pendingOutboxCount: number;
      syncedCount: number;
      failedCount: number;
    };
    expect(json.ok).toBe(true);
    expect(json.totalConnections).toBe(2);
    expect(json.pendingOutboxCount).toBe(1);
    expect(json.syncedCount).toBe(1);
    expect(json.failedCount).toBe(1);

    expect(mockRunWorkbookSync).toHaveBeenNthCalledWith(1, {
      squadId: SQUAD_ID,
      mode: 'two_way',
      useAdmin: true,
    });
    expect(mockRunWorkbookSync).toHaveBeenNthCalledWith(2, {
      squadId: SQUAD_ID_2,
      mode: 'pull',
      useAdmin: true,
    });
  });
});
