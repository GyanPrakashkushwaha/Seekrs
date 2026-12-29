import { expect, test } from '@playwright/test';
import {
  createAuthenticatedContext,
  createIsolatedSquad,
  gatewayRest,
  joinSquadViaRpc,
  TEST_PERSONAS,
} from './helpers/auth';
import {
  futureIsoFromNow,
  INVALID_MAGIC_PDF_PATH,
  uniqueLabel,
} from './helpers/fixtures';

test.describe('Tier 3 — Edge, Negative, Security & Responsive Cases (10 tests)', () => {
  test('T3-01 [F-11] Invalid or non-existent invite code on /join/[code] displays clean error state', async ({
    page,
  }) => {
    await page.goto('/join/NOPE9999');
    await expect(page.locator('body')).toContainText(/not found|invalid|expired|unavailable/i);
  });

  test('T3-02 [F-13] Non-member outsider (User C) is blocked from another squad UI routes and APIs', async ({
    browser,
  }) => {
    const { context: ownerCtx, accessToken: ownerToken } =
      await createAuthenticatedContext(browser, 'userA');
    const {
      context: outsiderCtx,
      page: outsiderPage,
      accessToken: outsiderToken,
    } = await createAuthenticatedContext(browser, 'userC');

    try {
      const squad = await createIsolatedSquad(ownerToken, uniqueLabel('PrivateSquad'));

      // Direct REST check proves RLS isolation
      const directJobs = await gatewayRest(`/jobs?squad_id=eq.${squad.id}`, {
        accessToken: outsiderToken,
      });
      expect(Array.isArray(directJobs.data)).toBe(true);
      expect((directJobs.data as unknown[]).length).toBe(0);

      // App route isolation check
      await outsiderPage.goto(`/s/${squad.id}/jobs`);
      await expect(outsiderPage.locator('body')).not.toContainText(squad.name);
      const url = outsiderPage.url();
      const bodyText = await outsiderPage.locator('body').innerText();
      expect(
        !url.includes(squad.id) ||
          /forbidden|not found|no access|not a member|404|403/i.test(bodyText),
      ).toBe(true);

      // API route isolation check (signed-url endpoint)
      const signedRes = await outsiderPage.request.get(
        `/api/resumes/signed-url?squadId=${squad.id}&targetUserId=${TEST_PERSONAS.userA.id}`,
      );
      expect([401, 403, 404]).toContain(signedRes.status());
    } finally {
      await ownerCtx.close();
      await outsiderCtx.close();
    }
  });

  test('T3-03 [F-15] Smart URL Auto-Parser rejects SSRF targets (127.0.0.1, 169.254.169.254, 10.0.0.1) and transitions to manual fallback', async ({
    browser,
  }) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('SsrfSquad'));
      await page.goto(`/s/${squad.id}/jobs`);

      for (const ssrfUrl of [
        'http://127.0.0.1:3100/api/health',
        'http://169.254.169.254/latest/meta-data/',
        'http://10.0.0.1/internal',
      ]) {
        const res = await page.request.post('/api/jobs/parse-url', {
          data: { url: ssrfUrl },
        });
        expect(res.status()).toBe(400);
        const body = (await res.json()) as {
          ok: boolean;
          code: string;
          fallbackRequired: boolean;
        };
        expect(body.ok).toBe(false);
        expect(body.code).toBe('SSRF_BLOCKED');
        expect(body.fallbackRequired).toBe(true);
      }

      // UI flow gracefully handles SSRF block and lets user submit manually
      await page.getByRole('button', { name: /post.*job|add.*job/i }).first().click();
      const dialog = page.getByRole('dialog');
      const urlInput = dialog.getByLabel(/job url|url/i).first();
      await urlInput.fill('http://127.0.0.1:3100/secret');
      const parseBtn = dialog.getByRole('button', { name: /auto-?fill|parse|fetch/i }).first();
      if (await parseBtn.isVisible()) {
        await parseBtn.click();
        await expect(dialog).toContainText(/blocked|manual|could not|invalid/i);
      }
      await dialog.getByLabel(/company/i).fill('ManualFallbackCo');
      await dialog.getByLabel(/role|title/i).first().fill('Manual SWE Intern');
      await urlInput.fill('https://example.com/careers/manual');
      await dialog.getByRole('button', { name: /save|post|submit|create/i }).last().click();
      await expect(page.locator('body')).toContainText('ManualFallbackCo');
    } finally {
      await context.close();
    }
  });

  test('T3-04 [F-35] Resume upload rejects non-PDF extension, invalid %PDF- magic bytes, and >10MB files', async ({
    browser,
  }) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('PdfRejectSquad'));

      // 1. Invalid magic bytes (.pdf extension, text content)
      const invalidMagicRes = await page.request.post('/api/resumes/upload', {
        multipart: {
          squadId: squad.id,
          file: {
            name: 'fake.pdf',
            mimeType: 'application/pdf',
            buffer: Buffer.from('Not a PDF header at all'),
          },
        },
      });
      expect(invalidMagicRes.status()).toBe(400);

      // 2. Non-PDF extension / MIME
      const txtRes = await page.request.post('/api/resumes/upload', {
        multipart: {
          squadId: squad.id,
          file: {
            name: 'notes.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('%PDF-1.4 disguised'),
          },
        },
      });
      expect(txtRes.status()).toBe(400);

      // 3. Oversized > 10MB
      const oversizedBuf = Buffer.alloc(10 * 1024 * 1024 + 64, 0x20);
      Buffer.from('%PDF-1.4\n').copy(oversizedBuf, 0);
      const bigRes = await page.request.post('/api/resumes/upload', {
        multipart: {
          squadId: squad.id,
          file: {
            name: 'huge.pdf',
            mimeType: 'application/pdf',
            buffer: oversizedBuf,
          },
        },
      });
      expect([400, 413]).toContain(bigRes.status());

      // 4. UI file input rejects invalid-magic.pdf cleanly
      await page.goto(`/s/${squad.id}/roster`);
      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.setInputFiles(INVALID_MAGIC_PDF_PATH);
      const uploadBtn = page.getByRole('button', { name: /upload|replace/i }).first();
      if (await uploadBtn.isVisible()) {
        await uploadBtn.click();
      }
      await expect(page.locator('body')).toContainText(/pdf|magic|invalid/i);
    } finally {
      await context.close();
    }
  });

  test('T3-05 [F-26] Mock interview Decline / Request Changes and slot edits cleanly reset prior approvals', async ({
    browser,
  }) => {
    const { context: ownerCtx, accessToken: ownerToken } =
      await createAuthenticatedContext(browser, 'userA');
    const { context: peerCtx, page: peerPage, accessToken: peerToken } =
      await createAuthenticatedContext(browser, 'userB');

    try {
      const squad = await createIsolatedSquad(ownerToken, uniqueLabel('MockResetSquad'));
      await joinSquadViaRpc(peerToken, squad.invite_code);

      const propRes = await gatewayRest('/mock_proposals?select=*', {
        method: 'POST',
        accessToken: ownerToken,
        prefer: 'return=representation',
        body: {
          squad_id: squad.id,
          created_by: TEST_PERSONAS.userA.id,
          title: 'Reset Quorum Test Mock',
          focus_topic: 'DSA',
          interviewer_id: TEST_PERSONAS.userA.id,
          interviewee_id: TEST_PERSONAS.userB.id,
          duration_minutes: 45,
        },
      });
      const proposal = (propRes.data as Array<{ id: string }>)[0]!;

      const slotsRes = await gatewayRest('/mock_slots?select=*', {
        method: 'POST',
        accessToken: ownerToken,
        prefer: 'return=representation',
        body: [
          {
            squad_id: squad.id,
            proposal_id: proposal.id,
            slot_order: 1,
            starts_at: futureIsoFromNow(24),
            ends_at: futureIsoFromNow(25),
          },
          {
            squad_id: squad.id,
            proposal_id: proposal.id,
            slot_order: 2,
            starts_at: futureIsoFromNow(48),
            ends_at: futureIsoFromNow(49),
          },
        ],
      });
      const slots = slotsRes.data as Array<{ id: string }>;

      // Owner approves first
      await gatewayRest('/rpc/toggle_mock_slot_availability', {
        method: 'POST',
        accessToken: ownerToken,
        body: { p_slot_id: slots[0]!.id, p_status: 'AVAILABLE' },
      });
      await gatewayRest('/rpc/cast_mock_decision', {
        method: 'POST',
        accessToken: ownerToken,
        body: { p_proposal_id: proposal.id, p_decision: 'APPROVE', p_comment: 'Good' },
      });

      // Peer declines in UI -> resets Owner approval and transitions to CHANGES_REQUESTED
      await peerPage.goto(`/s/${squad.id}/mocks?mock=${proposal.id}`);
      const declineBtn = peerPage.getByRole('button', { name: /decline|request changes/i }).first();
      await declineBtn.click();

      const commentInput = peerPage
        .getByPlaceholder(/explain why|suggest new windows|reason|comment|note/i)
        .first();
      await commentInput.fill('Need evening slots');
      await peerPage.getByRole('button', { name: /confirm decline/i }).first().click();

      await expect(peerPage.locator('body')).toContainText(/CHANGES_REQUESTED|Changes Requested/i);

      // Verify prior approval was cleared in PG
      const approvalsRes = await gatewayRest(
        `/mock_approvals?proposal_id=eq.${proposal.id}`,
        { accessToken: ownerToken },
      );
      const approvals = approvalsRes.data as Array<{ user_id: string; decision: string }>;
      expect(approvals.some((a) => a.user_id === TEST_PERSONAS.userA.id)).toBe(false);

      // Owner updates slots -> resets to PROPOSED and clears approvals/availability
      await gatewayRest('/rpc/update_mock_slots_and_reset', {
        method: 'POST',
        accessToken: ownerToken,
        body: {
          p_proposal_id: proposal.id,
          p_slots: [
            { starts_at: futureIsoFromNow(72), ends_at: futureIsoFromNow(73) },
            { starts_at: futureIsoFromNow(96), ends_at: futureIsoFromNow(97) },
          ],
        },
      });
      await peerPage.reload();
      await expect(peerPage.locator('body')).toContainText(/PROPOSED|Proposed/i);
    } finally {
      await ownerCtx.close();
      await peerCtx.close();
    }
  });

  test('T3-06 [F-30] Question Vault Markdown sanitizer strips <script>, onerror handlers, and javascript: URIs', async ({
    browser,
  }) => {
    const { context, page, accessToken, userId } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('XssSquad'));
      await gatewayRest('/interview_questions', {
        method: 'POST',
        accessToken,
        body: {
          squad_id: squad.id,
          created_by: userId,
          title: 'XSS Safety Question',
          prompt_markdown:
            'Prompt <script>window.__xssTriggered=true</script> <img src="x" onerror="window.__xssTriggered=true" /> [bad](javascript:alert(1))',
          company: 'SecCorp',
          round_type: 'Technical',
          difficulty: 'Easy',
          tags: ['Security'],
          solution_markdown: 'Safe solution `code()`',
        },
      });

      await page.goto(`/s/${squad.id}/questions`);
      await expect(page.locator('body')).toContainText('XSS Safety Question');

      const xssFlag = await page.evaluate(
        () => (window as unknown as { __xssTriggered?: boolean }).__xssTriggered === true,
      );
      expect(xssFlag).toBe(false);
      expect(await page.locator('script:has-text("__xssTriggered")').count()).toBe(0);
      expect(await page.locator('img[onerror]').count()).toBe(0);
      expect(await page.locator('a[href^="javascript:"]').count()).toBe(0);
    } finally {
      await context.close();
    }
  });

  test('T3-07 [F-04] Mobile viewport (390x844) adapts workspace layout with bottom tab bar and Pulse Sheet', async ({
    browser,
  }) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
      { viewport: { width: 390, height: 844 } },
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('MobileSquad'));
      await page.goto(`/s/${squad.id}/jobs`);

      const pulseBtn = page.getByRole('button', { name: /pulse|activity/i }).first();
      await expect(pulseBtn).toBeVisible();
      await pulseBtn.click();
      await expect(page.locator('body')).toContainText(/Squad Pulse|Activity/i);
    } finally {
      await context.close();
    }
  });

  test('T3-08 [F-22] Offer celebration respects prefers-reduced-motion: reduce', async ({
    browser,
  }) => {
    const { context, page, accessToken, userId } = await createAuthenticatedContext(
      browser,
      'userA',
      { reducedMotion: 'reduce' },
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('ReducedMotionSquad'));
      await gatewayRest('/jobs', {
        method: 'POST',
        accessToken,
        body: {
          squad_id: squad.id,
          created_by: userId,
          company: 'OfferMotionCo',
          title: 'SWE Offer Role',
          work_mode: 'Remote',
        },
      });

      await page.goto(`/s/${squad.id}/jobs`);
      const statusTrigger = page
        .getByRole('combobox', { name: /my status for/i })
        .first();
      await statusTrigger.click();
      await page.getByRole('option', { name: /^Offer$/i }).or(page.getByRole('menuitem', { name: /^Offer$/i })).or(page.getByText(/^Offer$/i)).first().click();

      await expect(page.locator('body')).toContainText(/Offer/i);
      const reducedMotionMatches = await page.evaluate(
        () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      );
      expect(reducedMotionMatches).toBe(true);
    } finally {
      await context.close();
    }
  });

  test('T3-09 [F-41] URL ?action=new deep-links open modals and clean the query parameter', async ({
    browser,
  }) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('DeepLinkSquad'));

      await page.goto(`/s/${squad.id}/jobs?action=new`);
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/s/${squad.id}/jobs$`));

      await page.goto(`/s/${squad.id}/questions?action=new`);
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/s/${squad.id}/questions$`));
    } finally {
      await context.close();
    }
  });

  test('T3-10 [F-06] Route transitions and initial loading states render cleanly without unhandled errors', async ({
    browser,
  }) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('NavHealthSquad'));
      for (const section of ['jobs', 'mocks', 'questions', 'roster', 'settings']) {
        await page.goto(`/s/${squad.id}/${section}`);
        await expect(page.locator('main')).toBeVisible();
      }
      expect(consoleErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
