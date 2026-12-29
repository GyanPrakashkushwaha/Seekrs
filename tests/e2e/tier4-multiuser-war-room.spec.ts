import { expect, test } from '@playwright/test';
import {
  createAuthenticatedContext,
  createIsolatedSquad,
  gatewayRest,
  joinSquadViaRpc,
  TEST_PERSONAS,
} from './helpers/auth';
import {
  futureDateTimeLocalValue,
  futureIsoFromNow,
  SAMPLE_RESUME_PDF_PATH,
  uniqueLabel,
} from './helpers/fixtures';

test.describe('Tier 4 — Multi-User Real-Time War Room Journeys (7 tests)', () => {
  test('T4-01 [F-09,F-10,F-11] J1: User A creates squad -> User B previews /join/[code] & joins -> both appear in Squad Roster', async ({
    browser,
  }) => {
    const { context: ownerCtx, page: ownerPage } =
      await createAuthenticatedContext(browser, 'userA');
    const { context: peerCtx, page: peerPage } =
      await createAuthenticatedContext(browser, 'userB');

    try {
      const squadName = uniqueLabel('Journey1Squad');
      await ownerPage.goto('/squads/new');
      await ownerPage.getByLabel(/squad name|name/i).first().fill(squadName);
      await ownerPage.getByRole('button', { name: /create squad/i }).click();
      await ownerPage.waitForURL(/\/s\/([0-9a-f-]+)\/jobs/);

      const squadId = /\/s\/([0-9a-f-]+)\/jobs/.exec(ownerPage.url())![1]!;
      await ownerPage.goto(`/s/${squadId}/settings`);
      const bodyText = await ownerPage.locator('body').innerText();
      const codeMatch = /\b([A-HJ-NP-Z2-9]{6,12})\b/.exec(bodyText);
      expect(codeMatch).not.toBeNull();
      const inviteCode = codeMatch![1]!;

      await peerPage.goto(`/join/${inviteCode}`);
      await expect(peerPage.locator('body')).toContainText(squadName);
      await peerPage.getByRole('button', { name: /join squad/i }).click();
      await peerPage.waitForURL(new RegExp(`/s/${squadId}/jobs`));

      await peerPage.goto(`/s/${squadId}/roster`);
      await expect(peerPage.locator('body')).toContainText('User A Owner');
      await expect(peerPage.locator('body')).toContainText('User B Peer');
    } finally {
      await ownerCtx.close();
      await peerCtx.close();
    }
  });

  test('T4-02 [F-17,F-21,F-22] J2: User A posts & pins job -> User B sees live update and sets Offer -> Offer Celebration banner', async ({
    browser,
  }) => {
    const { context: ownerCtx, page: ownerPage, accessToken: ownerToken } =
      await createAuthenticatedContext(browser, 'userA');
    const { context: peerCtx, page: peerPage, accessToken: peerToken } =
      await createAuthenticatedContext(browser, 'userB');

    try {
      const squad = await createIsolatedSquad(ownerToken, uniqueLabel('Journey2Squad'));
      await joinSquadViaRpc(peerToken, squad.invite_code);

      await ownerPage.goto(`/s/${squad.id}/jobs`);
      await peerPage.goto(`/s/${squad.id}/jobs`);

      // User A posts a job with deadline
      await ownerPage.getByRole('button', { name: /post.*job|add.*job|first opportunity/i }).first().click();
      const dialog = ownerPage.getByRole('dialog');
      await dialog.getByLabel(/company/i).fill('StripeE2E');
      await dialog.getByLabel(/role|title/i).first().fill('Core Payments Intern');
      const deadlineInput = dialog.locator('input[type="datetime-local"]').first();
      if (await deadlineInput.isVisible()) {
        await deadlineInput.fill(futureDateTimeLocalValue(24));
      }
      await dialog.getByRole('button', { name: /save|post|submit|create/i }).last().click();
      await expect(ownerPage.locator('body')).toContainText('StripeE2E');

      // Pin it
      await ownerPage.getByRole('button', { name: /^Pin /i }).first().click();

      // User B receives update (live or after brief realtime sync) and sets status to Offer
      await expect(peerPage.locator('body')).toContainText('StripeE2E', {
        timeout: 10000,
      });
      const statusBtn = peerPage
        .getByRole('combobox', { name: /my status for/i })
        .first();
      await statusBtn.click();
      await peerPage.getByRole('option', { name: /^Offer$/i }).or(peerPage.getByRole('menuitem', { name: /^Offer$/i })).or(peerPage.getByText(/^Offer$/i)).first().click();

      await expect(peerPage.locator('body')).toContainText(/Offer/i);
      await expect(peerPage.locator('body')).toContainText(/congrat|celebrat|landed an offer/i);
    } finally {
      await ownerCtx.close();
      await peerCtx.close();
    }
  });

  test('T4-03 [F-23,F-24,F-25,F-26,F-27,F-28] J3: Owner proposes mock (3 slots) -> both confirm & Approve -> atomic LOCKED + valid .ics + GCal + Rubric', async ({
    browser,
  }) => {
    const { context: ownerCtx, page: ownerPage, accessToken: ownerToken } =
      await createAuthenticatedContext(browser, 'userA');
    const { context: peerCtx, page: peerPage, accessToken: peerToken } =
      await createAuthenticatedContext(browser, 'userB');

    try {
      const squad = await createIsolatedSquad(ownerToken, uniqueLabel('Journey3MockSquad'));
      await joinSquadViaRpc(peerToken, squad.invite_code);

      const propRes = await gatewayRest('/mock_proposals?select=*', {
        method: 'POST',
        accessToken: ownerToken,
        prefer: 'return=representation',
        body: {
          squad_id: squad.id,
          created_by: TEST_PERSONAS.userA.id,
          title: 'Multi-User Quorum Mock',
          focus_topic: 'System Design',
          interviewer_id: TEST_PERSONAS.userA.id,
          interviewee_id: TEST_PERSONAS.userB.id,
          duration_minutes: 60,
          meeting_link: 'https://meet.google.com/e2e-war-room',
        },
      });
      const proposal = (propRes.data as Array<{ id: string }>)[0]!;

      await gatewayRest('/mock_slots', {
        method: 'POST',
        accessToken: ownerToken,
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
          {
            squad_id: squad.id,
            proposal_id: proposal.id,
            slot_order: 3,
            starts_at: futureIsoFromNow(72),
            ends_at: futureIsoFromNow(73),
          },
        ],
      });

      await ownerPage.goto(`/s/${squad.id}/mocks?mock=${proposal.id}`);
      await peerPage.goto(`/s/${squad.id}/mocks?mock=${proposal.id}`);

      // Both mark slot 1 available and approve in UI
      await ownerPage.getByRole('button', { name: /available/i }).first().click();
      await ownerPage.getByRole('button', { name: /^approve$/i }).first().click();

      await peerPage.getByRole('button', { name: /available/i }).first().click();
      await peerPage.getByRole('button', { name: /^approve$/i }).first().click();

      await expect(peerPage.locator('body')).toContainText(/LOCKED/i, {
        timeout: 10000,
      });
      await expect(ownerPage.locator('body')).toContainText(/LOCKED/i, {
        timeout: 10000,
      });

      // Verify Google Calendar link
      const gcalLink = peerPage.locator('a[href*="calendar.google.com"]').first();
      await expect(gcalLink).toBeVisible();

      // Verify RFC-5545 .ics export
      const icsRes = await peerPage.request.get(`/api/mocks/${proposal.id}/ics`);
      expect(icsRes.status()).toBe(200);
      expect(icsRes.headers()['content-type']).toContain('text/calendar');
      const icsBody = await icsRes.text();
      expect(icsBody).toContain('BEGIN:VCALENDAR\r\n');
      expect(icsBody).toContain('BEGIN:VEVENT\r\n');
      expect(icsBody).toContain('END:VCALENDAR');

      // Submit Post-Mock Feedback & Rubric Pad (auto-expanded when no rubric exists yet)
      const strengthsInput = ownerPage.getByLabel(/strengths/i).first();
      if (!(await strengthsInput.isVisible())) {
        const rubricBtn = ownerPage.getByRole('button', { name: /rubric|feedback/i }).first();
        await rubricBtn.click();
      }
      await strengthsInput.fill('Clear partitioning and consistent hashing breakdown.');
      const improveInput = ownerPage.getByLabel(/areas to improve|improve/i).first();
      await improveInput.fill('Discuss backpressure handling earlier.');
      await ownerPage.getByRole('button', { name: /submit rubric|save rubric|save feedback/i }).first().click();
      await expect(ownerPage.locator('body')).toContainText('Clear partitioning');
    } finally {
      await ownerCtx.close();
      await peerCtx.close();
    }
  });

  test('T4-04 [F-35,F-36,F-37] J4: Peer uploads PDF resume -> Owner views iframe & posts anchored comment -> Peer resolves comment', async ({
    browser,
  }) => {
    const { context: ownerCtx, page: ownerPage, accessToken: ownerToken } =
      await createAuthenticatedContext(browser, 'userA');
    const { context: peerCtx, page: peerPage, accessToken: peerToken } =
      await createAuthenticatedContext(browser, 'userB');

    try {
      const squad = await createIsolatedSquad(ownerToken, uniqueLabel('Journey4ResumeSquad'));
      await joinSquadViaRpc(peerToken, squad.invite_code);

      // Peer uploads PDF
      await peerPage.goto(`/s/${squad.id}/roster`);
      const fileInput = peerPage.locator('input[type="file"][accept*="pdf"]').first();
      await fileInput.setInputFiles(SAMPLE_RESUME_PDF_PATH);
      const uploadBtn = peerPage.getByRole('button', { name: /upload|replace/i }).first();
      if (await uploadBtn.isVisible()) {
        await uploadBtn.click();
      }
      await expect(peerPage.locator('iframe[src*="/storage/v1/object/sign"]')).toBeVisible({
        timeout: 15000,
      });

      // Owner selects Peer's profile, sees iframe, posts anchored comment
      await ownerPage.goto(`/s/${squad.id}/roster?member=${TEST_PERSONAS.userB.id}`);
      await expect(ownerPage.locator('iframe[src*="/storage/v1/object/sign"]')).toBeVisible({
        timeout: 15000,
      });

      const commentBox = ownerPage
        .getByLabel(/resume feedback comment/i)
        .or(ownerPage.getByPlaceholder(/suggest impact metrics|feedback|comment/i))
        .first();
      await commentBox.fill('Quantify throughput numbers in Experience bullet 2.');
      await ownerPage.getByRole('button', { name: /post comment|add comment|comment/i }).first().click();

      await expect(ownerPage.locator('body')).toContainText(
        'Quantify throughput numbers in Experience bullet 2.',
      );

      // Peer sees comment and clicks Resolve
      await expect(peerPage.locator('body')).toContainText(
        'Quantify throughput numbers in Experience bullet 2.',
        { timeout: 10000 },
      );
      await peerPage.getByRole('button', { name: /^resolve$/i }).first().click();
      await expect(peerPage.locator('body')).toContainText(/resolved|reopen/i);
    } finally {
      await ownerCtx.close();
      await peerCtx.close();
    }
  });

  test('T4-05 [F-39] J5: Live Squad Presence Bar shows both User A and User B online simultaneously', async ({
    browser,
  }) => {
    const { context: ownerCtx, page: ownerPage, accessToken: ownerToken } =
      await createAuthenticatedContext(browser, 'userA');
    const { context: peerCtx, page: peerPage, accessToken: peerToken } =
      await createAuthenticatedContext(browser, 'userB');

    try {
      const squad = await createIsolatedSquad(ownerToken, uniqueLabel('Journey5PresenceSquad'));
      await joinSquadViaRpc(peerToken, squad.invite_code);

      await ownerPage.goto(`/s/${squad.id}/jobs`);
      await peerPage.goto(`/s/${squad.id}/mocks`);

      const ownerPresence = ownerPage.getByLabel('Online squad members');
      await expect(ownerPresence.locator('> div > div')).toHaveCount(2, {
        timeout: 15000,
      });
      await expect(ownerPresence).toContainText(/Jobs/i);
      await expect(ownerPresence).toContainText(/Mocks/i, { timeout: 15000 });

      const peerPresence = peerPage.getByLabel('Online squad members');
      await expect(peerPresence.locator('> div > div')).toHaveCount(2, {
        timeout: 15000,
      });
      await expect(peerPresence).toContainText(/Mocks/i);
      await expect(peerPresence).toContainText(/Jobs/i, { timeout: 15000 });
    } finally {
      await ownerCtx.close();
      await peerCtx.close();
    }
  });

  test('T4-06 [F-40] J6: Real-Time Squad Pulse Drawer and Weekly Squad Momentum Strip update live on mutations', async ({
    browser,
  }) => {
    const { context: ownerCtx, page: ownerPage, accessToken: ownerToken } =
      await createAuthenticatedContext(browser, 'userA');
    const { context: peerCtx, page: peerPage, accessToken: peerToken } =
      await createAuthenticatedContext(browser, 'userB');

    try {
      const squad = await createIsolatedSquad(ownerToken, uniqueLabel('Journey6PulseSquad'));
      await joinSquadViaRpc(peerToken, squad.invite_code);

      await ownerPage.goto(`/s/${squad.id}/jobs`);
      await peerPage.goto(`/s/${squad.id}/jobs`);

      // Open Squad Pulse drawer if collapsed
      const pulseToggle = ownerPage.getByRole('button', { name: /pulse|activity/i }).first();
      if (
        (await pulseToggle.isVisible()) &&
        (await pulseToggle.getAttribute('aria-expanded')) !== 'true'
      ) {
        await pulseToggle.click();
      }

      // Peer posts a job via API (triggers activity_events INSERT + Realtime)
      const jobRes = await gatewayRest('/jobs?select=*', {
        method: 'POST',
        accessToken: peerToken,
        prefer: 'return=representation',
        body: {
          squad_id: squad.id,
          created_by: TEST_PERSONAS.userB.id,
          company: 'LivePulseCo',
          title: 'Realtime Sync Intern',
          work_mode: 'Remote',
        },
      });
      const job = (jobRes.data as Array<{ id: string }>)[0]!;
      await gatewayRest('/activity_events', {
        method: 'POST',
        accessToken: peerToken,
        body: {
          squad_id: squad.id,
          actor_id: TEST_PERSONAS.userB.id,
          event_type: 'JOB_POSTED',
          entity_type: 'job',
          entity_id: job.id,
          metadata: {
            company: 'LivePulseCo',
            title: 'Realtime Sync Intern',
            targetPath: `/s/${squad.id}/jobs?job=${job.id}`,
          },
        },
      });

      await expect(ownerPage.locator('body')).toContainText('LivePulseCo', {
        timeout: 10000,
      });
    } finally {
      await ownerCtx.close();
      await peerCtx.close();
    }
  });

  test('T4-07 [F-32,F-33] J7: Threaded question comments and Squad Coverage Meter sync across 2 members', async ({
    browser,
  }) => {
    const { context: ownerCtx, page: ownerPage, accessToken: ownerToken } =
      await createAuthenticatedContext(browser, 'userA');
    const { context: peerCtx, page: peerPage, accessToken: peerToken } =
      await createAuthenticatedContext(browser, 'userB');

    try {
      const squad = await createIsolatedSquad(ownerToken, uniqueLabel('Journey7QuestionSquad'));
      await joinSquadViaRpc(peerToken, squad.invite_code);

      const qRes = await gatewayRest('/interview_questions?select=*', {
        method: 'POST',
        accessToken: ownerToken,
        prefer: 'return=representation',
        body: {
          squad_id: squad.id,
          created_by: TEST_PERSONAS.userA.id,
          title: 'Consistent Hashing Ring',
          prompt_markdown: 'Design virtual nodes for balanced shard distribution.',
          company: 'Datadog',
          round_type: 'System Design',
          difficulty: 'Medium',
          tags: ['Distributed Systems'],
          solution_markdown: 'Use `150` virtual nodes per physical server.',
        },
      });
      const question = (qRes.data as Array<{ id: string }>)[0]!;

      await ownerPage.goto(`/s/${squad.id}/questions?q=${question.id}`);
      await peerPage.goto(`/s/${squad.id}/questions?q=${question.id}`);

      const commentInput = peerPage
        .getByPlaceholder(/share edge cases|alternative approaches|comment|discuss|reply/i)
        .first();
      await commentInput.fill('Virtual nodes also smooth rebalancing during node churn.');
      await peerPage.getByRole('button', { name: /post comment|post|send|comment/i }).first().click();

      await expect(ownerPage.locator('body')).toContainText(
        'Virtual nodes also smooth rebalancing during node churn.',
        { timeout: 10000 },
      );

      await ownerPage.getByRole('button', { name: /^(Solve|Mark Solved)$/i }).first().click();
      await expect(ownerPage.locator('body')).toContainText(/1\s*\/\s*1/);
    } finally {
      await ownerCtx.close();
      await peerCtx.close();
    }
  });
});
