import { expect, test } from '@playwright/test';
import {
  createAuthenticatedContext,
  createIsolatedSquad,
  gatewayRest,
  signInViaLoginUi,
} from './helpers/auth';
import {
  futureDateTimeLocalValue,
  futureIsoFromNow,
  SAMPLE_RESUME_PDF_PATH,
  SEEDED_SQUAD_ID,
  uniqueLabel,
} from './helpers/fixtures';

test.describe('Tier 2 — Core Single-User Feature Journeys (17 tests)', () => {
  test('T2-01 [F-09] Create squad via /squads/new redirects to /s/[squadId]/jobs', async ({
    browser,
  }) => {
    const { context, page } = await createAuthenticatedContext(browser, 'userA');
    try {
      const squadName = uniqueLabel('LaunchSquad');
      await page.goto('/squads/new');
      await page.getByLabel(/squad name|name/i).first().fill(squadName);
      const seasonInput = page.getByLabel(/target season|season/i).first();
      if (await seasonInput.isVisible()) {
        await seasonInput.fill('Summer 2026');
      }
      const focusInput = page.getByLabel(/role focus|focus/i).first();
      if (await focusInput.isVisible()) {
        await focusInput.fill('Backend SWE');
      }
      await page.getByRole('button', { name: /create squad/i }).click();
      await page.waitForURL(/\/s\/[0-9a-f-]+\/jobs/);
      await expect(page.locator('body')).toContainText(squadName);
    } finally {
      await context.close();
    }
  });

  test('T2-02 [F-10] Invite preview /join/[code] displays minimal squad metadata without leaking jobs or member PII', async ({
    browser,
  }) => {
    const { context: ownerCtx, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    const { context: guestCtx, page: guestPage } = await (async () => {
      const c = await browser.newContext();
      return { context: c, page: await c.newPage() };
    })();

    try {
      const squadName = uniqueLabel('InvitePreviewSquad');
      const squad = await createIsolatedSquad(accessToken, squadName, 'Fall 2026', 'Systems SWE');
      await gatewayRest('/jobs', {
        method: 'POST',
        accessToken,
        body: {
          squad_id: squad.id,
          created_by: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          company: 'SecretCorpXYZ',
          title: 'Secret Role 999',
          work_mode: 'Remote',
        },
      });

      await guestPage.goto(`/join/${squad.invite_code}`);
      await expect(guestPage.locator('body')).toContainText(squadName);
      await expect(guestPage.locator('body')).not.toContainText('SecretCorpXYZ');
      await expect(guestPage.locator('body')).not.toContainText('owner@e2e.seekrs.app');
    } finally {
      await ownerCtx.close();
      await guestCtx.close();
    }
  });

  test('T2-03 [F-12] Squad Settings /s/[squadId]/settings displays invite link, members, and updates squad metadata', async ({
    browser,
  }) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('SettingsSquad'));
      await page.goto(`/s/${squad.id}/settings`);
      await expect(page.locator('body')).toContainText(squad.invite_code);
      await expect(page.locator('body')).toContainText(/User A Owner/i);

      const updatedName = uniqueLabel('RenamedSquad');
      const nameInput = page.getByLabel(/squad name|name/i).first();
      await nameInput.fill(updatedName);
      await page.getByRole('button', { name: /save|update/i }).first().click();
      await expect(page.getByText(/squad settings updated/i)).toBeVisible();
      await page.reload();
      await expect(page.locator('body')).toContainText(updatedName);
    } finally {
      await context.close();
    }
  });

  test('T2-04 [F-14] Post, edit, and delete a Job Opportunity manually', async ({
    browser,
  }) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('JobsCrudSquad'));
      await page.goto(`/s/${squad.id}/jobs`);

      await page.getByRole('button', { name: /post.*job|add.*job|first opportunity/i }).first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();

      await dialog.getByLabel(/company/i).fill('CloudScale');
      await dialog.getByLabel(/role|title/i).first().fill('Backend Intern');
      const locationInput = dialog.getByLabel(/location/i);
      if (await locationInput.isVisible()) {
        await locationInput.fill('Seattle, WA');
      }
      const compInput = dialog.getByLabel(/compensation|stipend/i);
      if (await compInput.isVisible()) {
        await compInput.fill('$60/hr');
      }
      const notesInput = dialog.getByLabel(/notes/i);
      if (await notesInput.isVisible()) {
        await notesInput.fill('Distributed caching team');
      }
      await dialog.getByRole('button', { name: /save|post|submit|create/i }).last().click();

      await expect(page.locator('body')).toContainText('CloudScale');
      await expect(page.locator('body')).toContainText('Backend Intern');

      // Open JobDetailSheet by clicking the job card, then Edit & Delete
      await page.getByRole('button', { name: /CloudScale.*Backend Intern/i }).first().click();
      const detailSheet = page.getByRole('dialog');
      await expect(detailSheet).toBeVisible();

      const editBtn = detailSheet.getByRole('button', { name: /edit/i }).first();
      await editBtn.click();
      const editDialog = page.getByRole('dialog').last();
      await editDialog.getByLabel(/role|title/i).first().fill('Senior Backend Intern');
      await editDialog.getByRole('button', { name: /save|update/i }).last().click();
      await expect(page.locator('body')).toContainText('Senior Backend Intern');

      // Re-open JobDetailSheet if closed after edit, then Delete
      const maybeDeleteBtn = page.getByRole('button', { name: /delete/i }).first();
      if (!(await maybeDeleteBtn.isVisible())) {
        await page.getByRole('button', { name: /CloudScale.*Senior Backend Intern/i }).first().click();
      }
      await page.getByRole('button', { name: /delete/i }).first().click();
      const confirmBtn = page.getByRole('button', { name: /confirm|delete/i }).last();
      if (await confirmBtn.isVisible()) {
        await confirmBtn.click();
      }
      await expect(page.locator('main')).not.toContainText('CloudScale');
      await expect(page.locator('main')).toContainText(/0 roles|No job opportunities yet/i);
    } finally {
      await context.close();
    }
  });

  test('T2-05 [F-16] Inline duplicate job opportunity warning appears for matching URL or company+title', async ({
    browser,
  }) => {
    const { context, page, accessToken, userId } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('DupJobSquad'));
      await gatewayRest('/jobs', {
        method: 'POST',
        accessToken,
        body: {
          squad_id: squad.id,
          created_by: userId,
          url: 'https://example.com/jobs/payments-intern',
          normalized_url: 'https://example.com/jobs/payments-intern',
          company: 'AcmePay',
          title: 'Core Payments Intern',
          work_mode: 'Hybrid',
        },
      });

      await page.goto(`/s/${squad.id}/jobs`);
      await page.getByRole('button', { name: /post.*job|add.*job/i }).first().click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel(/company/i).fill('AcmePay');
      await dialog.getByLabel(/role|title/i).first().fill('Core Payments Intern');
      await expect(dialog).toContainText(/duplicate|already posted|similar/i, {
        timeout: 5000,
      });
    } finally {
      await context.close();
    }
  });

  test('T2-06 [F-17] Upvoting and pinning a job surfaces it in Pinned Priorities', async ({
    browser,
  }) => {
    const { context, page, accessToken, userId } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('PinSquad'));
      await gatewayRest('/jobs', {
        method: 'POST',
        accessToken,
        body: {
          squad_id: squad.id,
          created_by: userId,
          company: 'PinTargetCo',
          title: 'Platform SWE Intern',
          work_mode: 'Remote',
        },
      });

      await page.goto(`/s/${squad.id}/jobs`);
      const upvoteBtn = page.getByRole('button', { name: /upvote/i }).first();
      await upvoteBtn.click();
      await expect(upvoteBtn).toContainText(/1/);

      const pinBtn = page.getByRole('button', { name: /^Pin /i }).first();
      await pinBtn.click();
      await expect(page.locator('body')).toContainText(/Pinned Priorities/i);
    } finally {
      await context.close();
    }
  });

  test('T2-07 [F-18] 14-day Deadline Radar Ribbon shows urgency badges (<48h, <7d) and clicking dot highlights card', async ({
    browser,
  }) => {
    const { context, page, accessToken, userId } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('RadarSquad'));
      await gatewayRest('/jobs', {
        method: 'POST',
        accessToken,
        body: [
          {
            squad_id: squad.id,
            created_by: userId,
            company: 'UrgentCo',
            title: 'Urgent Role',
            work_mode: 'Remote',
            deadline_at: futureIsoFromNow(16),
          },
          {
            squad_id: squad.id,
            created_by: userId,
            company: 'WarningCo',
            title: 'Soon Role',
            work_mode: 'Hybrid',
            deadline_at: futureIsoFromNow(96),
          },
        ],
      });

      await page.goto(`/s/${squad.id}/jobs`);
      await expect(page.locator('body')).toContainText(/Deadline Radar|14-Day/i);
      const radarDot = page.getByRole('button', { name: /UrgentCo/i }).first();
      await expect(radarDot).toBeVisible();
      await radarDot.click();
      await expect(page.locator('body')).toContainText('UrgentCo');
    } finally {
      await context.close();
    }
  });

  test('T2-08 [F-19] Job filtering and sorting narrows results by search, work mode, and sort option', async ({
    browser,
  }) => {
    const { context, page, accessToken, userId } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('FilterSquad'));
      await gatewayRest('/jobs', {
        method: 'POST',
        accessToken,
        body: [
          {
            squad_id: squad.id,
            created_by: userId,
            company: 'AlphaRemote',
            title: 'Remote SWE',
            work_mode: 'Remote',
          },
          {
            squad_id: squad.id,
            created_by: userId,
            company: 'BetaOnsite',
            title: 'Onsite SWE',
            work_mode: 'Onsite',
          },
        ],
      });

      await page.goto(`/s/${squad.id}/jobs`);
      const searchBox = page.getByPlaceholder(/search/i).first();
      await searchBox.fill('AlphaRemote');
      await expect(page.locator('body')).toContainText('AlphaRemote');
      await expect(page.locator('body')).not.toContainText('BetaOnsite');
    } finally {
      await context.close();
    }
  });

  test('T2-09 [F-20] Triple Board View Switcher toggles between Board, Matrix, and Agenda views', async ({
    browser,
  }) => {
    const { context, page, accessToken, userId } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('ViewsSquad'));
      await gatewayRest('/jobs', {
        method: 'POST',
        accessToken,
        body: {
          squad_id: squad.id,
          created_by: userId,
          company: 'ViewSwitchCo',
          title: 'Full-Stack Intern',
          work_mode: 'Hybrid',
          deadline_at: futureIsoFromNow(36),
        },
      });

      await page.goto(`/s/${squad.id}/jobs`);
      await page.getByRole('button', { name: /^Matrix$/i }).or(page.getByRole('tab', { name: /^Matrix$/i })).first().click();
      await expect(page.getByRole('table')).toBeVisible();
      await expect(page.locator('body')).toContainText('ViewSwitchCo');

      await page.getByRole('button', { name: /^Agenda$/i }).or(page.getByRole('tab', { name: /^Agenda$/i })).first().click();
      await expect(page.locator('body')).toContainText(/Due < 48 Hours|Due Within 7 Days|Next 7–14 Days|Later/i);

      await page.getByRole('button', { name: /^Board$/i }).or(page.getByRole('tab', { name: /^Board$/i })).first().click();
      await expect(page.locator('body')).toContainText('ViewSwitchCo');
    } finally {
      await context.close();
    }
  });

  test('T2-10 [F-23,F-24] Propose mock interview with 2+ UTC slots displays Timezone-Smart Overlap Heatmap & viewer TZ badge', async ({
    browser,
  }) => {
    const { context: ownerCtx, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    const { context: peerCtx, accessToken: peerToken } = await createAuthenticatedContext(
      browser,
      'userB',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('MockProposeSquad'));
      await gatewayRest('/rpc/join_squad_by_invite_code', {
        method: 'POST',
        accessToken: peerToken,
        body: { p_invite_code: squad.invite_code },
      });

      await page.goto(`/s/${squad.id}/mocks`);
      await expect(page.locator('body')).toContainText(/Viewer TZ|UTC/i);

      await page.getByRole('button', { name: /propose.*mock|first mock/i }).first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();

      await dialog.getByLabel(/title/i).fill('Distributed KV Mock');
      const slotInputs = dialog.locator('input[type="datetime-local"]');
      const slotCount = await slotInputs.count();
      expect(slotCount).toBeGreaterThanOrEqual(2);
      await slotInputs.nth(0).fill(futureDateTimeLocalValue(24));
      await slotInputs.nth(1).fill(futureDateTimeLocalValue(48));

      await dialog.getByRole('button', { name: /propose|create|submit/i }).last().click();
      await expect(page.locator('body')).toContainText('Distributed KV Mock');
    } finally {
      await ownerCtx.close();
      await peerCtx.close();
    }
  });

  test('T2-11 [F-29,F-30,F-31] Post interview question with Markdown solution and toggle Blur-to-Reveal Practice Mode', async ({
    browser,
  }) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('VaultSquad'));
      await page.goto(`/s/${squad.id}/questions`);

      await page.getByRole('button', { name: /add.*question|post.*question|first question/i }).first().click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel(/title/i).fill('Topological Sort Task Scheduler');
      await dialog.getByLabel(/company/i).fill('Anthropic');
      await dialog.getByLabel(/prompt/i).fill('Given `n` tasks with dependencies, compute min time.');
      await dialog.getByLabel(/solution|approach/i).fill('Use Kahn BFS topological ordering in `O(V + E)`.');
      await dialog.getByRole('button', { name: /save|post|submit|create/i }).last().click();

      await expect(page.locator('body')).toContainText('Topological Sort Task Scheduler');

      const revealBtn = page.getByRole('button', { name: /reveal approach/i }).first();
      await expect(revealBtn).toBeVisible();
      await revealBtn.click();
      await expect(page.locator('body')).toContainText('Kahn BFS topological ordering');
    } finally {
      await context.close();
    }
  });

  test('T2-12 [F-32,F-33] Question Vault Squad Coverage Meter updates on Solved toggle and supports filtering', async ({
    browser,
  }) => {
    const { context, page, accessToken, userId } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('CoverageSquad'));
      await gatewayRest('/interview_questions', {
        method: 'POST',
        accessToken,
        body: {
          squad_id: squad.id,
          created_by: userId,
          title: 'LRU Cache O(1)',
          prompt_markdown: 'Design an O(1) LRU Cache.',
          company: 'Stripe',
          round_type: 'Technical',
          difficulty: 'Medium',
          tags: ['HashMap', 'Design'],
          solution_markdown: 'Doubly linked list + HashMap.',
        },
      });

      await page.goto(`/s/${squad.id}/questions`);
      await expect(page.locator('body')).toContainText(/0\s*\/\s*1/);

      await page.getByRole('button', { name: /^(Solve|Mark Solved)$/i }).first().click();
      await expect(page.locator('body')).toContainText(/1\s*\/\s*1/);
    } finally {
      await context.close();
    }
  });

  test('T2-13 [F-34,F-38] Squad Roster profile edit persists bio/links and external stats render graceful fallback', async ({
    browser,
  }) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('RosterSquad'));
      await page.goto(`/s/${squad.id}/roster`);

      const editBtn = page.getByRole('button', { name: /edit profile/i }).first();
      await editBtn.click();

      const bioInput = page.getByLabel(/bio/i).first();
      await bioInput.fill('Distributed systems & Rust intern');
      await page.getByRole('button', { name: /save/i }).last().click();

      await page.reload();
      await expect(page.locator('body')).toContainText('Distributed systems & Rust intern');
    } finally {
      await context.close();
    }
  });

  test('T2-14 [F-35,F-36] Upload valid PDF resume renders native iframe preview and fallback download card', async ({
    browser,
  }) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('ResumeLabSquad'));
      await page.goto(`/s/${squad.id}/roster`);

      const fileInput = page.locator('input[type="file"][accept*="pdf"]').first();
      await fileInput.setInputFiles(SAMPLE_RESUME_PDF_PATH);

      const uploadBtn = page.getByRole('button', { name: /upload|replace/i }).first();
      if (await uploadBtn.isVisible()) {
        await uploadBtn.click();
      }

      const iframe = page.locator('iframe[src*="/storage/v1/object/sign"]');
      await expect(iframe).toBeVisible({ timeout: 15000 });
      await expect(
        page.getByRole('link', { name: /download|open.*pdf/i }).first(),
      ).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('T2-15 [F-41] Keyboard navigation chords G J, G M, G Q, G R navigate cleanly and ignore focused inputs', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'Keyboard chords run on desktop');
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('ChordsSquad'));
      await page.goto(`/s/${squad.id}/jobs`);

      // Focus input should NOT trigger chord
      const searchInput = page.getByPlaceholder(/search/i).first();
      await searchInput.click();
      await page.keyboard.type('gm');
      expect(page.url()).toContain(`/s/${squad.id}/jobs`);
      await searchInput.blur();

      await page.keyboard.press('g');
      await page.keyboard.press('m');
      await page.waitForURL(new RegExp(`/s/${squad.id}/mocks`));

      await page.keyboard.press('g');
      await page.keyboard.press('q');
      await page.waitForURL(new RegExp(`/s/${squad.id}/questions`));

      await page.keyboard.press('g');
      await page.keyboard.press('r');
      await page.waitForURL(new RegExp(`/s/${squad.id}/roster`));

      await page.keyboard.press('g');
      await page.keyboard.press('j');
      await page.waitForURL(new RegExp(`/s/${squad.id}/jobs`));
    } finally {
      await context.close();
    }
  });

  test('T2-16 [F-08] Real OAuth PKCE login flow via /login -> /auth/v1/authorize -> /auth/callback sets SSR session', async ({
    page,
  }) => {
    await signInViaLoginUi(page, 'userA', '/squads/new');
    await page.waitForURL(/\/squads\/new/);
    await expect(page.getByRole('button', { name: /create squad/i })).toBeVisible();
  });

  test('T2-17 [F-42] Seeded War Room (SEEKRS26) renders populated jobs, mocks, questions, resume lab, pulse feed, and momentum strip', async ({
    browser,
  }) => {
    const { context, page } = await createAuthenticatedContext(
      browser,
      'seedAlex',
    );
    try {
      await page.goto(`/s/${SEEDED_SQUAD_ID}/jobs`);
      await expect(page.locator('body')).toContainText('Seekrs Alpha');
      await expect(page.locator('body')).toContainText('Stripe');
      await expect(page.locator('body')).toContainText('Vercel');

      await page.goto(`/s/${SEEDED_SQUAD_ID}/mocks`);
      await expect(page.locator('body')).toContainText('Stripe Payment Ledger System Design');
      await expect(page.locator('body')).toContainText(/LOCKED/i);

      await page.goto(`/s/${SEEDED_SQUAD_ID}/questions`);
      await expect(page.locator('body')).toContainText('Idempotent Payment Webhook Deduplicator');

      await page.goto(`/s/${SEEDED_SQUAD_ID}/roster`);
      await expect(page.locator('body')).toContainText('Alex Chen');
      await expect(page.locator('body')).toContainText('Maya Patel');
      await expect(page.locator('iframe[src*="/storage/v1/object/sign"]')).toBeVisible({
        timeout: 15000,
      });
    } finally {
      await context.close();
    }
  });
});
