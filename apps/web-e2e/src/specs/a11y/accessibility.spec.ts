import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { HomePage } from '../../pages/home.page';
import { DocsPage } from '../../pages/docs.page';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function waitForFiniteAnimations(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const animations = document
      .getAnimations()
      .filter((anim) => anim.effect?.getTiming().iterations !== Infinity);
    await Promise.all(animations.map((anim) => anim.finished.catch(() => undefined)));
  });
}

test.describe('Accessibility Audits (Axe Core / WCAG 2.2 AA)', () => {
  test('home page should have no detectable a11y violations', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.expectLoaded();
    await waitForFiniteAnimations(page);

    const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

    expect(scanResults.violations).toEqual([]);
  });

  test('docs overview should have no detectable a11y violations', async ({ page }) => {
    const docsPage = new DocsPage(page);
    await docsPage.goto();
    await docsPage.expectLoaded();
    await waitForFiniteAnimations(page);

    const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

    expect(scanResults.violations).toEqual([]);
  });

  test('secondary docs pages should have no detectable a11y violations', async ({ page }) => {
    for (const route of ['/docs/storage', '/docs/browser-web-apis/clipboard']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);

      const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

      expect(scanResults.violations, `Violations on ${route}`).toEqual([]);
    }
  });

  test('open search modal should trap focus, set background inert, announce counts, and have no a11y violations', async ({
    page,
  }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.expectLoaded();

    const searchBtn = page.getByRole('button', { name: /search/i });
    await searchBtn.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await waitForFiniteAnimations(page);

    // Background app shell must be inert while dialog is open
    await expect(page.locator('[data-app-shell]')).toHaveAttribute('inert', '');

    const emptyStateResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(emptyStateResults.violations, 'Violations in empty Search Modal').toEqual([]);

    const combobox = dialog.getByRole('combobox');
    await combobox.fill('storage');
    await expect(dialog.getByRole('option').first()).toBeVisible();
    await waitForFiniteAnimations(page);

    // Listbox must contain only role="option" direct children
    const nonOptionChildren = await dialog
      .locator('[role="listbox"] > :not([role="option"])')
      .count();
    expect(nonOptionChildren).toBe(0);

    // Live announcer status region announces match count
    await expect(page.locator('[data-live-announcer][role="status"]')).toContainText(
      /Found \d+ results? for storage/i,
    );

    // ArrowDown updates aria-activedescendant
    await combobox.focus();
    await expect(combobox).toHaveAttribute('aria-activedescendant', 'result-0');
    await page.keyboard.press('ArrowDown');
    await expect(combobox).toHaveAttribute('aria-activedescendant', 'result-1');

    // Tab stays trapped inside the dialog
    await page.keyboard.press('Shift+Tab');
    const focusInsideDialog = await dialog.evaluate((el) => el.contains(document.activeElement));
    expect(focusInsideDialog).toBe(true);

    const queryResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(queryResults.violations, 'Violations in populated Search Modal').toEqual([]);

    // Escape closes dialog and removes inert from background
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.locator('[data-app-shell]')).not.toHaveAttribute('inert', '');
  });

  test('tab bars across home, docs, and demos support roving tabindex, arrow keys, and pass axe', async ({
    page,
  }) => {
    // 1. CodeWindow on Home page
    await page.goto('/');
    const codeWindowTablist = page.locator('app-code-window [role="tablist"]').first();
    await expect(codeWindowTablist).toBeVisible();
    const cwTabs = codeWindowTablist.locator('[role="tab"]');
    await expect(cwTabs.nth(0)).toHaveAttribute('tabindex', '0');
    await expect(cwTabs.nth(1)).toHaveAttribute('tabindex', '-1');
    await cwTabs.nth(0).focus();
    await page.keyboard.press('ArrowRight');
    await expect(cwTabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(cwTabs.nth(1)).toHaveAttribute('tabindex', '0');
    await expect(page.locator('app-code-window [role="tabpanel"]').first()).toBeVisible();

    // 2. PackageManagerSwitcher on Docs page
    await page.goto('/docs/storage');
    const pmTablist = page.locator('app-package-manager-switcher [role="tablist"]').first();
    await expect(pmTablist).toBeVisible();
    const pmTabs = pmTablist.locator('[role="tab"]');
    const pmCount = await pmTabs.count();
    await pmTabs.nth(0).click();
    await expect(pmTabs.nth(0)).toHaveAttribute('tabindex', '0');
    await page.keyboard.press('End');
    await expect(pmTabs.nth(pmCount - 1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await expect(pmTabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.locator('app-package-manager-switcher [role="tabpanel"]').first(),
    ).toBeVisible();

    // 3. Browser APIs demo tab bar
    await page.goto('/demo/browser-apis');
    const browserTablist = page.locator('app-browser-apis [role="tablist"]').first();
    await expect(browserTablist).toBeVisible();
    const browserTabs = browserTablist.locator('[role="tab"]');
    await browserTabs.nth(0).focus();
    await page.keyboard.press('ArrowRight');
    await expect(browserTabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(browserTabs.nth(1)).toHaveAttribute('tabindex', '0');
    await waitForFiniteAnimations(page);
    const browserTabResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(browserTabResults.violations, 'Violations after switching browser-apis tab').toEqual([]);

    // 4. Storage demo tab bar + status toast
    await page.goto('/demo/storage');
    const storageTablist = page.locator('app-storage-demo [role="tablist"]').first();
    await expect(storageTablist).toBeVisible();
    const storageTabs = storageTablist.locator('[role="tab"]');
    await storageTabs.nth(0).focus();
    await page.keyboard.press('End');
    await expect(storageTabs.last()).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#storage-panel-entities[role="tabpanel"]')).toBeVisible();

    await page.getByRole('button', { name: /Write 5 Independent Rows/i }).click();
    const toast = page.locator('app-storage-demo [role="status"][aria-live="polite"]');
    await expect(toast).toBeVisible();
    await waitForFiniteAnimations(page);
    const storageResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(storageResults.violations, 'Violations on storage-demo with active toast').toEqual([]);
  });

  test('docs version combobox exposes aria-activedescendant and copy buttons announce status', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async () => undefined },
        configurable: true,
      });
    });

    await page.goto('/docs/storage');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

    // Version combobox keyboard flow
    const combobox = page.locator('#version-combobox-trigger');
    await expect(combobox).toBeVisible();
    await combobox.focus();
    await page.keyboard.press('ArrowDown');
    await expect(combobox).toHaveAttribute('aria-expanded', 'true');
    await expect(combobox).toHaveAttribute('aria-activedescendant', /version-option-v/);

    await page.keyboard.press('End');
    await expect(combobox).toHaveAttribute('aria-activedescendant', 'version-option-v21');

    await page.keyboard.press('Home');
    await expect(combobox).toHaveAttribute('aria-activedescendant', 'version-option-v22');

    await waitForFiniteAnimations(page);
    const openComboboxScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(openComboboxScan.violations, 'Violations with open version combobox').toEqual([]);

    await page.keyboard.press('Escape');
    await expect(combobox).toHaveAttribute('aria-expanded', 'false');

    // Code block copy button updates accessible name and announces via role="status"
    const copyBtn = page.locator('app-code-block .copy-btn').first();
    await expect(copyBtn).toBeVisible();
    await copyBtn.click();
    await expect(copyBtn).toHaveAttribute('aria-label', /^Copied! /);
    await expect(page.locator('[data-live-announcer][role="status"]')).toContainText(
      /code copied to clipboard/i,
    );
  });

  test('demo layout navigation menu supports vertical arrow keys, Escape focus restoration, and passes axe', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/demo/browser-apis');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

    const menuTrigger = page.locator('app-demo-layout button[aria-haspopup="menu"]').first();
    await expect(menuTrigger).toBeVisible();
    await menuTrigger.focus();
    await page.keyboard.press('ArrowDown');

    await expect(menuTrigger).toHaveAttribute('aria-expanded', 'true');
    const menuItems = page.locator('app-demo-layout [role="menu"] [role="menuitem"]');
    await expect(menuItems.first()).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await expect(menuItems.nth(1)).toBeFocused();

    await page.keyboard.press('Home');
    await expect(menuItems.first()).toBeFocused();

    await waitForFiniteAnimations(page);
    const openMenuScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(openMenuScan.violations, 'Violations with open demo menu').toEqual([]);

    await page.keyboard.press('Escape');
    await expect(menuTrigger).toHaveAttribute('aria-expanded', 'false');
    await expect(menuTrigger).toBeFocused();
  });

  test('representative demo routes should have no detectable a11y violations', async ({ page }) => {
    for (const route of ['/demo/storage', '/demo/security', '/demo/browser-apis']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);

      const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

      expect(scanResults.violations, `Violations on ${route}`).toEqual([]);
    }
  });
});
