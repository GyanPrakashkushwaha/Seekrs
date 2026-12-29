import { expect, test } from '@playwright/test';
import {
  createAuthenticatedContext,
  createIsolatedSquad,
  gatewayRest,
} from './helpers/auth';
import { uniqueLabel } from './helpers/fixtures';
import {
  startMockSheetsServer,
  type MockSheetsServer,
} from './helpers/mock-sheets-server';

let mockSheets: MockSheetsServer;

test.describe('Tier 5: Workbook Sync & Company Radar', () => {
  test.beforeAll(async () => {
    mockSheets = await startMockSheetsServer();
  });

  test.afterAll(async () => {
    if (mockSheets) {
      await mockSheets.close();
    }
  });

  test('T5-01 Mock Sheets server supports metadata, gridData hyperlinks, batchUpdate, reorder lookup, and xlsx export', async () => {
    const metaRes = await fetch(
      `${mockSheets.baseUrl}/v4/spreadsheets/${mockSheets.spreadsheetId}?fields=sheets.properties`,
    );
    expect(metaRes.ok).toBe(true);
    const meta = (await metaRes.json()) as {
      sheets: Array<{ properties: { title: string } }>;
    };
    expect(meta.sheets.map((s) => s.properties.title)).toEqual([
      'Internships',
      'Radar',
    ]);

    const gridRes = await fetch(
      `${mockSheets.baseUrl}/v4/spreadsheets/${mockSheets.spreadsheetId}?ranges=${encodeURIComponent("'Radar'!A1:ZZ50")}&includeGridData=true`,
    );
    expect(gridRes.ok).toBe(true);
    const grid = (await gridRes.json()) as {
      sheets: Array<{
        properties: { title: string };
        data: Array<{
          rowData: Array<{ values: Array<{ formattedValue?: string; hyperlink?: string }> }>;
        }>;
      }>;
    };
    expect(grid.sheets[0]?.properties.title).toBe('Radar');
    const radarLinkCell = grid.sheets[0]?.data[0]?.rowData[1]?.values[5];
    expect(radarLinkCell?.hyperlink).toBe('https://neon.tech/careers');

    // Append Seekrs ID header and update after reordering rows
    mockSheets.reorderTabDataRows('Internships', [1, 0]);
    const reordered = mockSheets.getTabRows('Internships');
    expect(reordered[1]?.[2]?.value).toBe('Modal');
    expect(reordered[2]?.[2]?.value).toBe('Stripe');

    const batchRes = await fetch(
      `${mockSheets.baseUrl}/v4/spreadsheets/${mockSheets.spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: [
            { range: "'Internships'!N1", values: [['Seekrs ID']] },
            { range: "'Internships'!N3", values: [['job-stripe-uuid']] },
          ],
        }),
      },
    );
    expect(batchRes.ok).toBe(true);
    expect(mockSheets.getRecordedWrites().length).toBeGreaterThan(0);
    expect(mockSheets.getTabRows('Internships')[2]?.[13]?.value).toBe('job-stripe-uuid');

    const xlsxRes = await fetch(
      `${mockSheets.baseUrl}/spreadsheets/d/${mockSheets.spreadsheetId}/export?format=xlsx`,
    );
    expect(xlsxRes.ok).toBe(true);
    const buf = Buffer.from(await xlsxRes.arrayBuffer());
    expect(buf.byteLength).toBeGreaterThan(100);
    // XLSX files are zip archives starting with PK
    expect(buf.subarray(0, 2).toString('utf8')).toBe('PK');
  });

  test('T5-02 Configure Workbook Sync, inspect logs/outbox, and resolve conflict in Settings UI', async ({
    browser,
  }) => {
    const { context, page, accessToken, userId } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('WorkbookSquad'));
      const workbookUrl = `https://docs.google.com/spreadsheets/d/${mockSheets.spreadsheetId}/edit`;

      // Seed a job & conflict & outbox & sync log for full UI verification
      const jobRes = await gatewayRest('/jobs', {
        method: 'POST',
        accessToken,
        prefer: 'return=representation',
        body: {
          squad_id: squad.id,
          created_by: userId,
          company: 'Stripe',
          title: 'SWE Intern',
          url: 'https://stripe.com/jobs/swe-intern-e2e',
          location: 'Seattle, WA',
          work_mode: 'Hybrid',
          bucket: 'Systems',
          stage: 'Public',
          fit_score: 9.2,
          action_note: 'Ask Maya for referral before Friday',
          source_tab: 'Internships',
          external_key: 'e2e-stripe-swe',
        },
      });
      expect(jobRes.ok).toBe(true);
      const seededJob = (jobRes.data as Array<{ id: string }>)[0]!;

      const conflictRes = await gatewayRest('/workbook_sync_conflicts', {
        method: 'POST',
        accessToken,
        prefer: 'return=representation',
        body: {
          squad_id: squad.id,
          entity_type: 'job',
          entity_id: seededJob.id,
          tab_name: 'Internships',
          sheet_snapshot: {
            company: 'Stripe',
            title: 'SWE Intern',
            action_note: 'Sheet says apply via university portal',
            fit_score: 8.8,
          },
          app_snapshot: {
            company: 'Stripe',
            title: 'SWE Intern',
            action_note: 'Ask Maya for referral before Friday',
            fit_score: 9.2,
          },
          resolved_choice: 'PENDING',
        },
      });
      expect(conflictRes.ok).toBe(true);
      const conflict = (conflictRes.data as Array<{ id: string }>)[0]!;

      const outboxRes = await gatewayRest('/sheet_write_outbox', {
        method: 'POST',
        accessToken,
        body: {
          squad_id: squad.id,
          entity_type: 'job',
          entity_id: seededJob.id,
          operation: 'UPDATE_ROW',
          target_tab: 'Internships',
          payload: { sheet_status: 'Applied' },
          status: 'PENDING',
          attempts: 0,
        },
      });
      expect(outboxRes.ok).toBe(true);

      const logRes = await gatewayRest('/workbook_sync_logs', {
        method: 'POST',
        accessToken,
        body: {
          squad_id: squad.id,
          direction: 'TWO_WAY',
          status: 'SUCCEEDED',
          tabs_processed: ['Internships', 'Radar'],
          inserted_count: 2,
          updated_count: 1,
          pushed_count: 1,
          archived_count: 0,
          conflict_count: 1,
          finished_at: new Date().toISOString(),
        },
      });
      expect(logRes.ok).toBe(true);

      // Navigate to Settings and verify General tab stays default
      await page.goto(`/s/${squad.id}/settings`);
      await expect(page.getByLabel(/squad name/i)).toBeVisible();

      // Switch to Workbook Sync tab
      await page.getByRole('tab', { name: /workbook sync/i }).click();

      // Configure and save connection
      await page.locator('#workbook-url-input').fill(workbookUrl);
      await page.locator('#workbook-auth-mode').selectOption('service_account');
      await page.locator('#workbook-sync-interval').fill('30');
      await page.locator('#workbook-auto-pin').fill('8.5');
      await page.locator('#workbook-status-mode').selectOption('squad_summary');
      await page.locator('#workbook-conflict-policy').selectOption('app_wins');
      await page.getByRole('button', { name: /save connection/i }).click();
      await expect(page.getByText(/workbook connection saved/i)).toBeVisible();

      // If GOOGLE_SHEETS_API_BASE_URL is configured on the app server, also run Dry-Run Preview & Pull Now
      if (process.env.GOOGLE_SHEETS_API_BASE_URL) {
        await page.getByRole('button', { name: /dry-run preview/i }).click();
        await expect(page.getByTestId('sync-preview-panel')).toBeVisible();
        await page.getByRole('button', { name: /pull now/i }).click();
        await expect(page.getByText(/sync complete/i)).toBeVisible();
      }

      // Verify reload persistence
      await page.reload();
      await page.getByRole('tab', { name: /workbook sync/i }).click();
      await expect(page.locator('#workbook-url-input')).toHaveValue(workbookUrl);
      await expect(page.locator('#workbook-auth-mode')).toHaveValue('service_account');

      // Verify conflict resolver card and resolve via Keep App
      const conflictCard = page.getByTestId(`sync-conflict-${conflict.id}`);
      await expect(conflictCard).toBeVisible();
      await expect(conflictCard).toContainText('Sheet says apply via university portal');
      await expect(conflictCard).toContainText('Ask Maya for referral before Friday');
      await conflictCard.getByRole('button', { name: /keep app/i }).click();
      await expect(page.getByText(/kept app values/i)).toBeVisible();

      // Verify Outbox Queue & Sync Logs render cleanly
      await expect(page.getByText('Pending: 1')).toBeVisible();
      await expect(page.getByText('UPDATE_ROW')).toBeVisible();
      await expect(page.getByText('TWO_WAY')).toBeVisible();
      await expect(page.getByText('SUCCEEDED')).toBeVisible();
      await expect(page.getByText('Internships, Radar')).toBeVisible();

      expect(consoleErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('T5-03 Imported Jobs metadata & filters + Company Radar claim, status update, and Promote to Job Board', async ({
    browser,
  }) => {
    const { context, page, accessToken, userId } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('RadarJobsSquad'));

      // Seed two imported jobs with distinct source tabs, buckets, and fit scores
      const jobsRes = await gatewayRest('/jobs', {
        method: 'POST',
        accessToken,
        body: [
          {
            squad_id: squad.id,
            created_by: userId,
            company: 'Stripe',
            title: 'SWE Intern',
            url: 'https://stripe.com/jobs/swe-intern-e2e',
            location: 'Seattle, WA',
            work_mode: 'Hybrid',
            bucket: 'Systems',
            stage: 'Public',
            fit_score: 9.2,
            action_note: 'Ask Maya for referral before Friday',
            source_tab: 'Internships',
          },
          {
            squad_id: squad.id,
            created_by: userId,
            company: 'AcmeStartup',
            title: 'Product Intern',
            url: 'https://acme.example.com/intern',
            location: 'Remote',
            work_mode: 'Remote',
            bucket: 'Consumer',
            stage: 'Seed',
            fit_score: 6.4,
            action_note: 'Low fit backup',
            source_tab: 'Backups',
          },
        ],
      });
      expect(jobsRes.ok).toBe(true);

      // Seed imported Radar startup
      const radarRes = await gatewayRest('/company_radar', {
        method: 'POST',
        accessToken,
        body: {
          squad_id: squad.id,
          created_by: userId,
          bucket: 'Developer Tools',
          startup: 'Neon',
          stage: 'Series B',
          why_watch: 'Fast-growing serverless Postgres team hiring systems interns',
          careers_url: 'https://neon.tech/careers',
          outreach_status: 'To Reach Out',
          notes: 'Check eng blog for founding team emails',
          source_tab: 'Radar',
        },
      });
      expect(radarRes.ok).toBe(true);

      // 1. Jobs Board metadata + filters
      await page.goto(`/s/${squad.id}/jobs`);
      await expect(page.locator('body')).toContainText('Stripe');
      await expect(page.locator('body')).toContainText('Systems');
      await expect(page.locator('body')).toContainText('Public');
      await expect(page.locator('body')).toContainText('9.2');
      await page.getByRole('button', { name: /Action Note/i }).first().click();
      await expect(page.locator('body')).toContainText('Ask Maya for referral before Friday');

      // Filter by Min Fit 8+
      await page.getByLabel('Filter by minimum fit score').click();
      await page.getByRole('option', { name: 'Fit 8+' }).click();
      await expect(page.locator('body')).toContainText('Stripe');
      await expect(page.locator('body')).not.toContainText('AcmeStartup');

      // Reset & filter by Bucket
      await page.getByLabel('Filter by minimum fit score').click();
      await page.getByRole('option', { name: 'Any Fit' }).click();
      await page.getByLabel('Filter by bucket').click();
      await page.getByRole('option', { name: 'Consumer' }).click();
      await expect(page.locator('body')).toContainText('AcmeStartup');
      await expect(page.locator('body')).not.toContainText('Stripe');

      // Reset & filter by Source Tab
      await page.getByLabel('Filter by bucket').click();
      await page.getByRole('option', { name: 'All Buckets' }).click();
      await page.getByLabel('Filter by source tab').click();
      await page.getByRole('option', { name: 'Internships' }).click();
      await expect(page.locator('body')).toContainText('Stripe');
      await expect(page.locator('body')).not.toContainText('AcmeStartup');

      // 2. Company Radar flow: claim owner, update status, promote to job board
      await page.goto(`/s/${squad.id}/radar`);
      await expect(page.locator('body')).toContainText('Neon');
      await expect(page.locator('body')).toContainText('Developer Tools');
      await expect(page.locator('body')).toContainText('Series B');

      // Claim outreach owner
      await page.getByLabel('Claim outreach for Neon').click();
      await page.getByRole('option', { name: /User A Owner/i }).click();
      await expect(page.getByText(/claimed outreach for Neon/i)).toBeVisible();

      // Update outreach status -> Contacted
      const statusTrigger = page.getByRole('combobox').filter({ hasText: 'To Reach Out' }).first();
      await statusTrigger.click();
      await page.getByRole('option', { name: 'Contacted' }).click();
      await expect(page.locator('body')).toContainText('Contacted');

      // Promote to Job Board
      await page.getByRole('button', { name: /promote to job board/i }).first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.locator('#promote-role-title').fill('Database Systems Intern');
      await dialog.locator('#promote-location').fill('San Francisco, CA');
      await dialog.getByRole('button', { name: /create job opportunity/i }).click();
      await expect(
        page.getByText(/promoted neon — database systems intern to jobs board/i),
      ).toBeVisible();

      // Confirm promoted job appears on Jobs Board
      await page.goto(`/s/${squad.id}/jobs`);
      await expect(page.locator('body')).toContainText('Neon');
      await expect(page.locator('body')).toContainText('Database Systems Intern');

      expect(consoleErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
