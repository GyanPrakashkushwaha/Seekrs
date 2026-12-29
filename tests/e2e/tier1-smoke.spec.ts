import { expect, test } from '@playwright/test';
import {
  createAuthenticatedContext,
  createIsolatedSquad,
} from './helpers/auth';
import { uniqueLabel } from './helpers/fixtures';

test.describe('Tier 1 — Smoke & Shell Health (8 tests)', () => {
  test('T1-01 [F-01] GET /api/health returns 200 OK with ok:true and timestamp', async ({
    request,
  }) => {
    const res = await request.get('/api/health');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { ok?: boolean; timestamp?: string };
    expect(body.ok).toBe(true);
    expect(typeof body.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(body.timestamp ?? ''))).toBe(false);
  });

  test('T1-02 [F-08] /login renders Google OAuth, GitHub OAuth, and Email Magic Link options and preserves ?next=', async ({
    page,
  }) => {
    await page.goto('/login?next=%2Fsquads%2Fnew');
    await expect(
      page.getByRole('button', { name: /google/i }).or(page.getByRole('link', { name: /google/i })).first(),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /github/i }).or(page.getByRole('link', { name: /github/i })).first(),
    ).toBeVisible();
    await expect(page.getByPlaceholder(/you@|email/i).first()).toBeVisible();
    await expect(
      page.getByRole('button', { name: /magic link|send link|continue with email/i }).first(),
    ).toBeVisible();
    expect(page.url()).toContain('next=');
  });

  test('T1-03 [F-08] Unauthenticated access to protected routes redirects to /login', async ({
    page,
  }) => {
    await page.goto('/squads/new');
    await page.waitForURL(/\/login/);
    expect(new URL(page.url()).pathname).toBe('/login');

    await page.goto('/s/00000000-0000-4000-8000-000000000000/jobs');
    await page.waitForURL(/\/login/);
    expect(new URL(page.url()).pathname).toBe('/login');
  });

  test('T1-04 [F-01,F-12] Root / renders Mission Control landing unauthenticated and launches onboarding when authenticated with 0 squads', async ({
    page,
    browser,
  }) => {
    await page.goto('/');
    await expect(page.locator('body')).toContainText(/seekrs|mission control|war room/i);

    const { context, page: authedPage } = await createAuthenticatedContext(
      browser,
      'userC',
    );
    try {
      await authedPage.goto('/');
      await expect(
        authedPage.getByRole('link', { name: /create.*squad|new squad/i }).or(
          authedPage.getByRole('button', { name: /create.*squad/i }),
        ).first(),
      ).toBeVisible({ timeout: 15000 });
    } finally {
      await context.close();
    }
  });

  test('T1-05 [F-02,F-03] Theme toggle switches Obsidian Radar (dark) <-> Warm Paper Studio (light) with typography tokens', async ({
    browser,
  }) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('ThemeSquad'));
      await page.goto(`/s/${squad.id}/jobs`);
      await expect(page.locator('html')).toHaveClass(/dark/);

      const toggle = page.getByRole('button', {
        name: /warm paper studio|obsidian radar|theme/i,
      });
      await expect(toggle).toBeVisible();
      await toggle.click();
      await expect(page.locator('html')).not.toHaveClass(/dark/);

      await toggle.click();
      await expect(page.locator('html')).toHaveClass(/dark/);
    } finally {
      await context.close();
    }
  });

  test('T1-06 [F-04] App shell renders slim left rail on desktop and bottom navigation bar on mobile', async ({
    browser,
  }, testInfo) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
      {
        viewport:
          testInfo.project.name === 'mobile'
            ? { width: 390, height: 844 }
            : { width: 1280, height: 800 },
      },
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('ShellSquad'));
      await page.goto(`/s/${squad.id}/jobs`);

      const navContainer = page.getByRole('navigation', {
        name:
          testInfo.project.name === 'mobile'
            ? 'Mobile workspace navigation'
            : 'Squad workspace navigation',
      });
      const navLinks = navContainer.locator(
        `a[href="/s/${squad.id}/jobs"], a[href="/s/${squad.id}/mocks"], a[href="/s/${squad.id}/questions"], a[href="/s/${squad.id}/roster"]`,
      );
      expect(await navLinks.count()).toBeGreaterThanOrEqual(4);

      const box = await navLinks.first().boundingBox();
      expect(box).not.toBeNull();
      if (testInfo.project.name === 'mobile') {
        expect(box!.y).toBeGreaterThan(700);
      } else {
        expect(box!.x).toBeLessThan(120);
      }
    } finally {
      await context.close();
    }
  });

  test('T1-07 [F-05] Fresh squad renders rich empty states across Jobs, Mocks, Questions, and Roster with zero fake prod data', async ({
    browser,
  }) => {
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('EmptySquad'));

      await page.goto(`/s/${squad.id}/jobs`);
      await expect(
        page.getByRole('button', { name: /post.*job|add.*job|first opportunity/i }).first(),
      ).toBeVisible();
      await expect(page.locator('body')).not.toContainText('Stripe Payment Ledger');

      await page.goto(`/s/${squad.id}/mocks`);
      await expect(
        page.getByRole('button', { name: /propose.*mock|first mock/i }).first(),
      ).toBeVisible();

      await page.goto(`/s/${squad.id}/questions`);
      await expect(
        page.getByRole('button', { name: /add.*question|post.*question|first question/i }).first(),
      ).toBeVisible();

      await page.goto(`/s/${squad.id}/roster`);
      await expect(page.locator('body')).toContainText(/User A Owner/i);
      await expect(
        page.getByRole('button', { name: /upload.*resume/i }).first(),
      ).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('T1-08 [F-41] Cmd+K / Ctrl+K opens and Escape closes the Global Command Palette', async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'Keyboard Cmd+K test runs on desktop');
    const { context, page, accessToken } = await createAuthenticatedContext(
      browser,
      'userA',
    );
    try {
      const squad = await createIsolatedSquad(accessToken, uniqueLabel('CmdKSquad'));
      await page.goto(`/s/${squad.id}/jobs`);

      await page.keyboard.press('Control+k');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText(/job|mock|question|resume/i);

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    } finally {
      await context.close();
    }
  });
});
