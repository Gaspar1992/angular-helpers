import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {
  DUAL_THEMES,
  WCAG_TAGS,
  applyThemePreference,
  expectActiveTheme,
  waitForFiniteAnimations,
} from './a11y-helpers';

const DUAL_THEME_ROUTES = [
  '/',
  '/demo/library-services',
  '/demo/storage',
  '/demo/worker-http',
  '/demo/openlayers',
  '/docs/browser-web-apis/clipboard',
] as const;

const DUAL_THEME_VIEWPORTS = [
  { label: 'desktop', width: 1280, height: 800 },
  { label: 'mobile', width: 320, height: 640 },
] as const;

test.describe('Light Theme Interactive Contrast (angular-helpers-light)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('ah-theme-preference', 'light');
    });
  });

  test('/demo/storage passes interactive WCAG AA contrast checks in light mode', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/demo/storage');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset['theme']))
      .toBe('angular-helpers-light');

    // 1. Multi-Tab User Profile Sync tab
    await page.getByRole('tab', { name: /multi-tab sync/i }).click();
    await expect(page.getByText('Reactive Entity Map')).toBeVisible();
    await waitForFiniteAnimations(page);

    const profileScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(profileScan.violations, 'Light-mode violations on /demo/storage Multi-Tab Sync').toEqual(
      [],
    );

    // 2. Entity Store tab with tasks, telemetry panel, and sync toast
    await page.getByRole('tab', { name: /entity store/i }).click();
    await page.getByRole('button', { name: /load sample tasks/i }).click();

    const firstTaskButton = page.locator('#storage-panel-entities button[aria-pressed]').first();
    await expect(firstTaskButton).toBeVisible();
    await firstTaskButton.click();
    await expect(page.getByText(/Live Granular Signal Telemetry/i)).toBeVisible();

    await page.getByRole('button', { name: /Write 5 Independent Rows/i }).click();
    const toast = page.locator('app-storage-demo [role="status"][aria-live="polite"]');
    await expect(toast).toBeVisible();

    await page.evaluate(() => window.scrollTo(0, 0));
    await waitForFiniteAnimations(page);

    const entityScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(
      entityScan.violations,
      'Light-mode violations on /demo/storage Entity Store + telemetry + toast',
    ).toEqual([]);
  });

  test('/demo/worker-http passes interactive WCAG AA contrast checks in light mode', async ({
    page,
  }) => {
    await page.route('https://jsonplaceholder.typicode.com/**', async (route) => {
      const url = route.request().url();
      if (url.includes('/todos/1')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ userId: 1, id: 1, title: 'delectus aut autem', completed: false }),
        });
        return;
      }
      if (url.includes('/users/1')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ id: 1, name: 'Leanne Graham', username: 'Bret' }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          { id: 1, title: 'Sample item 1' },
          { id: 2, title: 'Sample item 2' },
        ]),
      });
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/demo/worker-http');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset['theme']))
      .toBe('angular-helpers-light');

    // Trigger Streams Polyfill (native state first)
    await page.getByRole('button', { name: 'Detect Capabilities' }).click();
    await expect(page.getByText(/Polyfill Required/i)).toBeVisible();
    await waitForFiniteAnimations(page);
    const nativeStreamsScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(
      nativeStreamsScan.violations.filter((v) => v.id === 'color-contrast'),
      'Light-mode contrast violations on /demo/worker-http after Detect Capabilities',
    ).toEqual([]);

    // Trigger remaining interactive cards
    await page.getByRole('button', { name: 'Simulate Safari 17' }).click();
    await expect(page.getByText(/Safari Version/i)).toBeVisible();

    await page.getByRole('button', { name: 'Hash Content' }).click();
    await expect(page.getByText('SHA-256 Hash', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Sign Payload' }).click();
    await expect(page.getByText('Signature', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Verify Signature' }).click();
    await expect(page.getByText(/Valid Signature/i)).toBeVisible();

    await page.getByRole('button', { name: 'Encrypt', exact: true }).click();
    await expect(page.getByText('Encrypted Payload', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Decrypt', exact: true }).click();
    await expect(page.getByText('Decrypted Content', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Send Echo', exact: true }).click();
    await expect(
      page.locator('app-worker-http-transport-card').getByText('Result', { exact: true }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Pre-aborted', exact: true }).click();
    await expect(
      page.locator('app-worker-http-cancellation-card').getByText('Status', { exact: true }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'GET /todos/1', exact: true }).click();
    await expect(
      page.locator('app-worker-http-backend-card').getByText('RESPONSE', { exact: true }),
    ).toBeVisible();

    const serializerBtn = page
      .locator('app-worker-http-serializer-comparison-card button.btn')
      .first();
    await serializerBtn.click();
    await expect(
      page.locator('app-worker-http-serializer-comparison-card table tbody tr').first(),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Fetch with HttpClient', exact: true }).click();
    await expect(
      page.locator('app-worker-http-vs-httpclient-card table tbody tr').first(),
    ).toBeVisible();

    await waitForFiniteAnimations(page);
    const fullScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(
      fullScan.violations.filter((v) => v.id === 'color-contrast'),
      'Light-mode contrast violations on /demo/worker-http after interactive actions',
    ).toEqual([]);
  });

  test('docs routes pass WCAG AA contrast checks in light mode', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const route of ['/docs/storage', '/docs/browser-web-apis/clipboard']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.dataset['theme']))
        .toBe('angular-helpers-light');
      await waitForFiniteAnimations(page);

      const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(scanResults.violations, `Light-mode violations on ${route}`).toEqual([]);
    }
  });
});

test.describe('Dual-Theme Contrast & Interactive Guardrails (WCAG 2.2 AA)', () => {
  for (const theme of DUAL_THEMES) {
    test.describe(`theme=${theme.name}`, () => {
      for (const viewport of DUAL_THEME_VIEWPORTS) {
        for (const route of DUAL_THEME_ROUTES) {
          test(`${route} passes axe-core on ${viewport.label} (${viewport.width}x${viewport.height})`, async ({
            page,
          }) => {
            await applyThemePreference(page, theme);
            await page.setViewportSize({ width: viewport.width, height: viewport.height });
            await page.goto(route);
            await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
            await expectActiveTheme(page, theme.name);
            await waitForFiniteAnimations(page);

            const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
            const contrastViolations = scanResults.violations.filter(
              (v) => v.id === 'color-contrast',
            );
            expect(
              contrastViolations,
              `${theme.name} (${viewport.label}) color-contrast violations on ${route}`,
            ).toEqual([]);
            expect(
              scanResults.violations,
              `${theme.name} (${viewport.label}) WCAG violations on ${route}`,
            ).toEqual([]);
          });
        }
      }

      test('storage interactive states (TOON savings, Entity Store telemetry, status toast) pass axe-core', async ({
        page,
      }) => {
        await applyThemePreference(page, theme);
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto('/demo/storage');
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await expectActiveTheme(page, theme.name);

        // 1. TOON tab savings card
        await page.getByRole('tab', { name: /TOON/i }).click();
        await expect(page.getByTestId('toon-savings-card')).toBeVisible();
        await waitForFiniteAnimations(page);
        const toonScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
        expect(toonScan.violations, `${theme.name} violations on /demo/storage TOON tab`).toEqual(
          [],
        );

        // 2. Entity Store tab: sample tasks, granular telemetry card, and status toast
        await page.getByRole('tab', { name: /Entity Store/i }).click();
        await page.getByRole('button', { name: /Load Sample Tasks/i }).click();
        const firstTaskBtn = page.locator('#storage-panel-entities button[aria-pressed]').first();
        await expect(firstTaskBtn).toBeVisible();
        await firstTaskBtn.click();
        await expect(page.getByText(/Live Granular Signal Telemetry/i)).toBeVisible();

        await page.getByRole('button', { name: /Write 5 Independent Rows/i }).click();
        const toast = page.locator('app-storage-demo [role="status"][aria-live="polite"]');
        await expect(toast).toBeVisible();
        await page.evaluate(() => window.scrollTo(0, 0));
        await waitForFiniteAnimations(page);

        const entityScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
        expect(
          entityScan.violations,
          `${theme.name} violations on /demo/storage Entity Store interactive states`,
        ).toEqual([]);
      });

      test('SearchModalComponent GUIDE and BLOG badges pass axe-core', async ({ page }) => {
        await applyThemePreference(page, theme);
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto('/');
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await expectActiveTheme(page, theme.name);

        await page.getByRole('button', { name: /search/i }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();

        const combobox = dialog.getByRole('combobox');
        await combobox.fill('worker');
        await dialog.getByRole('button', { name: /Guides & Blog/i }).click();
        await expect(dialog.getByRole('option').first()).toBeVisible();
        await waitForFiniteAnimations(page);

        const searchScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
        expect(
          searchScan.violations,
          `${theme.name} violations in SearchModalComponent results`,
        ).toEqual([]);
      });

      test('mobile ThemeSwitcherComponent segmented active pill passes axe-core at 320x640', async ({
        page,
      }) => {
        await applyThemePreference(page, theme);
        await page.setViewportSize({ width: 320, height: 640 });
        await page.goto('/');
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await expectActiveTheme(page, theme.name);

        await page.getByRole('button', { name: 'Open navigation menu' }).click();
        const drawer = page.locator('#mobile-nav-panel');
        await expect(drawer).toBeVisible();
        const radiogroup = drawer.getByRole('radiogroup');
        await expect(radiogroup).toBeVisible();
        await expect(radiogroup.locator('[role="radio"][aria-checked="true"]')).toHaveCount(1);
        await waitForFiniteAnimations(page);

        const drawerScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
        expect(
          drawerScan.violations,
          `${theme.name} violations in mobile ThemeSwitcherComponent`,
        ).toEqual([]);
      });
    });
  }
});
