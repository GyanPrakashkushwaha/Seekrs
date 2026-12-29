// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();
const mockStorageFrom = vi.fn();
const mockRecordActivityEvent = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
    },
    from: mockFrom,
    storage: {
      from: mockStorageFrom,
    },
  })),
}));

vi.mock('@/lib/activity', () => ({
  recordActivityEvent: (...args: unknown[]) => mockRecordActivityEvent(...args),
}));

import {
  MAX_RESUME_BYTES,
  sanitizePdfFileName,
  validatePdfFile,
  validatePdfUpload,
} from '@/lib/pdf-validation';
import { POST as uploadResumePost } from '@/app/api/resumes/upload/route';
import { GET as signedUrlGet } from '@/app/api/resumes/signed-url/route';
import { POST as statsRefreshPost } from '@/app/api/stats/refresh/route';
import { GET as statsGet } from '@/app/api/stats/[userId]/route';

const SQUAD_ID = '22222222-2222-4222-8222-222222222201';
const USER_ID = '11111111-1111-4111-8111-111111111101';
const TARGET_USER_ID = '11111111-1111-4111-8111-111111111102';

describe('Tier 5 Adversarial Triple PDF Validation Probes', () => {
  it('blocks path traversal filenames, null bytes, and spoofed PNG/ELF/text/truncated payloads', async () => {
    for (const badName of [
      '../../etc/passwd.pdf',
      '..\\..\\etc\\passwd.pdf',
      '..resume.pdf',
      'resume\0.pdf',
      'sub/dir/resume.pdf',
    ]) {
      expect(sanitizePdfFileName(badName), `Expected ${badName} to be rejected`).toBeNull();
    }

    // Spoofed PNG bytes
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(
      validatePdfUpload({ name: 'fake-png.pdf', type: 'application/pdf', size: pngBytes.byteLength }, pngBytes),
    ).toMatchObject({ ok: false });

    // Spoofed ELF binary bytes
    const elfBytes = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);
    expect(
      validatePdfUpload({ name: 'fake-elf.pdf', type: 'application/pdf', size: elfBytes.byteLength }, elfBytes),
    ).toMatchObject({ ok: false });

    // Truncated 4-byte %PDF header (missing '-')
    const partialBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    expect(
      validatePdfUpload(
        { name: 'partial.pdf', type: 'application/pdf', size: partialBytes.byteLength },
        partialBytes,
      ),
    ).toMatchObject({ ok: false });

    // Spoofed file.size claiming 100 bytes when actual buffer exceeds 10MB
    const oversizedActual = new Uint8Array(MAX_RESUME_BYTES + 1);
    oversizedActual.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
    const spoofedSizeRes = await validatePdfFile({
      name: 'spoofed-size.pdf',
      type: 'application/pdf',
      size: 100,
      arrayBuffer: async () => oversizedActual.buffer,
    });
    expect(spoofedSizeRes.ok).toBe(false);

    // Exact 10MB boundary with %PDF- magic bytes succeeds
    const exact10Mb = new Uint8Array(MAX_RESUME_BYTES);
    exact10Mb.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
    const exactRes = await validatePdfFile({
      name: 'exact-10mb.pdf',
      type: 'application/pdf',
      size: MAX_RESUME_BYTES,
      arrayBuffer: async () => exact10Mb.buffer,
    });
    expect(exactRes.ok).toBe(true);
  });
});

describe('POST /api/resumes/upload adversarial route checks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRecordActivityEvent.mockResolvedValue({ error: null });
  });

  it('rejects unauthenticated requests (401), oversized content-length (413), and non-members (403)', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    const unauthRes = await uploadResumePost(
      new Request('http://localhost/api/resumes/upload', { method: 'POST' }),
    );
    expect(unauthRes.status).toBe(401);

    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    const tooBigRes = await uploadResumePost(
      new Request('http://localhost/api/resumes/upload', {
        method: 'POST',
        headers: { 'content-length': String(MAX_RESUME_BYTES + 200 * 1024) },
      }),
    );
    expect(tooBigRes.status).toBe(413);

    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    }));

    const fd = new FormData();
    fd.append('squadId', SQUAD_ID);
    fd.append(
      'file',
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], 'resume.pdf', {
        type: 'application/pdf',
      }),
    );
    const nonMemberRes = await uploadResumePost(
      new Request('http://localhost/api/resumes/upload', { method: 'POST', body: fd }),
    );
    expect(nonMemberRes.status).toBe(403);
  });

  it('rejects traversal filenames, PNG/ELF disguised PDFs, and 0-byte PDFs with 400', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: 'mem-1', resume_path: null }, error: null }),
          }),
        }),
      }),
    }));

    const badFiles = [
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], '../../etc/passwd.pdf', {
        type: 'application/pdf',
      }),
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])], 'png-spoof.pdf', {
        type: 'application/pdf',
      }),
      new File([new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02])], 'elf-spoof.pdf', {
        type: 'application/pdf',
      }),
      new File([new Uint8Array(0)], 'empty.pdf', {
        type: 'application/pdf',
      }),
    ];

    for (const file of badFiles) {
      const fd = new FormData();
      fd.append('squadId', SQUAD_ID);
      fd.append('file', file);
      const res = await uploadResumePost(
        new Request('http://localhost/api/resumes/upload', { method: 'POST', body: fd }),
      );
      expect(res.status, `Expected 400 for ${file.name}`).toBe(400);
    }
    expect(mockStorageFrom).not.toHaveBeenCalled();
  });

  it('rolls back newly uploaded storage object if squad_members metadata update fails, and deletes old object on success', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    const removeSpy = vi.fn().mockResolvedValue({ error: null });
    const uploadSpy = vi.fn().mockResolvedValue({ error: null });
    mockStorageFrom.mockReturnValue({
      upload: uploadSpy,
      remove: removeSpy,
    });

    // Case 1: DB update fails -> must remove the newly uploaded file
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: 'mem-1', resume_path: `${SQUAD_ID}/${USER_ID}/old.pdf` },
              error: null,
            }),
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          eq: async () => ({ error: { message: 'DB failure' } }),
        }),
      }),
    }));

    const fdFail = new FormData();
    fdFail.append('squadId', SQUAD_ID);
    fdFail.append(
      'file',
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], 'cv.pdf', {
        type: 'application/pdf',
      }),
    );

    const failRes = await uploadResumePost(
      new Request('http://localhost/api/resumes/upload', { method: 'POST', body: fdFail }),
    );
    expect(failRes.status).toBe(500);
    expect(removeSpy).toHaveBeenCalledTimes(1);
    const rolledBackPath = (removeSpy.mock.calls[0]?.[0] as string[])[0];
    expect(rolledBackPath).toMatch(new RegExp(`^${SQUAD_ID}/${USER_ID}/resume-\\d+\\.pdf$`));

    // Case 2: DB update succeeds -> must remove previousPath and return 200
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockStorageFrom.mockReturnValue({
      upload: uploadSpy,
      remove: removeSpy,
    });
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: 'mem-1', resume_path: `${SQUAD_ID}/${USER_ID}/old.pdf` },
              error: null,
            }),
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          eq: async () => ({ error: null }),
        }),
      }),
    }));

    const fdOk = new FormData();
    fdOk.append('squadId', SQUAD_ID);
    fdOk.append(
      'file',
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], 'cv.pdf', {
        type: 'application/pdf',
      }),
    );

    const okRes = await uploadResumePost(
      new Request('http://localhost/api/resumes/upload', { method: 'POST', body: fdOk }),
    );
    expect(okRes.status).toBe(200);
    expect(removeSpy).toHaveBeenCalledWith([`${SQUAD_ID}/${USER_ID}/old.pdf`]);
    expect(mockRecordActivityEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ eventType: 'RESUME_UPLOADED', squadId: SQUAD_ID }),
    );
  });
});

describe('GET /api/resumes/signed-url & /api/stats cross-squad isolation checks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('denies cross-squad /api/resumes/signed-url requests with 403 and Cache-Control: no-store', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    }));

    const res = await signedUrlGet(
      new Request(
        `http://localhost/api/resumes/signed-url?squadId=${SQUAD_ID}&targetUserId=${TARGET_USER_ID}`,
      ),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('rejects tampered or path-traversal resume_path keys with 403', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    let callCount = 0;
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => {
              callCount += 1;
              if (callCount === 1) return { data: { id: 'viewer-mem' }, error: null };
              return {
                data: {
                  resume_path: `${SQUAD_ID}/${TARGET_USER_ID}/../../other-squad/secret.pdf`,
                  resume_file_name: 'secret.pdf',
                  resume_size_bytes: 123,
                  resume_updated_at: '2026-05-01T00:00:00Z',
                },
                error: null,
              };
            },
          }),
        }),
      }),
    }));

    const res = await signedUrlGet(
      new Request(
        `http://localhost/api/resumes/signed-url?squadId=${SQUAD_ID}&targetUserId=${TARGET_USER_ID}`,
      ),
    );
    expect(res.status).toBe(403);
    expect(mockStorageFrom).not.toHaveBeenCalled();
  });

  it('returns 200 with 120s signedUrl and Cache-Control: no-store for valid squad member', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    let callCount = 0;
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => {
              callCount += 1;
              if (callCount === 1) return { data: { id: 'viewer-mem' }, error: null };
              return {
                data: {
                  resume_path: `${SQUAD_ID}/${TARGET_USER_ID}/resume.pdf`,
                  resume_file_name: 'resume.pdf',
                  resume_size_bytes: 1024,
                  resume_updated_at: '2026-05-01T00:00:00Z',
                },
                error: null,
              };
            },
          }),
        }),
      }),
    }));
    mockStorageFrom.mockReturnValue({
      createSignedUrl: vi.fn().mockResolvedValue({
        data: { signedUrl: 'https://storage.local/signed/resume.pdf?token=xyz' },
        error: null,
      }),
    });

    const res = await signedUrlGet(
      new Request(
        `http://localhost/api/resumes/signed-url?squadId=${SQUAD_ID}&targetUserId=${TARGET_USER_ID}`,
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const json = (await res.json()) as {
      ok: boolean;
      signedUrl: string;
      expiresInSeconds: number;
    };
    expect(json.ok).toBe(true);
    expect(json.expiresInSeconds).toBe(120);
    expect(json.signedUrl).toContain('token=xyz');
  });

  it('denies cross-squad viewer access (403) on /api/stats/refresh and /api/stats/[userId]', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    }));

    const postRes = await statsRefreshPost(
      new Request('http://localhost/api/stats/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ squadId: SQUAD_ID, userId: TARGET_USER_ID }),
      }),
    );
    expect(postRes.status).toBe(403);

    const getRes = await statsGet(
      new Request(`http://localhost/api/stats/${TARGET_USER_ID}?squadId=${SQUAD_ID}`),
      { params: Promise.resolve({ userId: TARGET_USER_ID }) },
    );
    expect(getRes.status).toBe(403);
  });
});
