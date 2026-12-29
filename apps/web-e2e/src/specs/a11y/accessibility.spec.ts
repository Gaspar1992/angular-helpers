import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { HomePage } from '../../pages/home.page';
import { DocsPage } from '../../pages/docs.page';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function waitForFiniteAnimations(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const animations = document
      .getAnimations()
      .filter((anim) => anim.effect?.getTiming().iterations !== Infinity);
    await Promise.all(animations.map((anim) => anim.finished.catch(() => undefined)));
  });
}

async function expectSingleBannerAndMain(page: Page, routeLabel: string): Promise<void> {
  await expect(page.getByRole('banner'), `Expected 1 banner on ${routeLabel}`).toHaveCount(1);
  await expect(page.getByRole('main'), `Expected 1 main on ${routeLabel}`).toHaveCount(1);
  const nestedMainCount = await page.locator('main main').count();
  expect(nestedMainCount, `Expected no nested <main> on ${routeLabel}`).toBe(0);
}

test.describe('Accessibility Audits (Axe Core / WCAG 2.2 AA & Best Practices)', () => {
  test('home page should have no detectable a11y violations', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.expectLoaded();
    await waitForFiniteAnimations(page);
    await expectSingleBannerAndMain(page, '/');

    const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

    expect(scanResults.violations).toEqual([]);
  });

  test('docs overview should have no detectable a11y violations', async ({ page }) => {
    const docsPage = new DocsPage(page);
    await docsPage.goto();
    await docsPage.expectLoaded();
    await waitForFiniteAnimations(page);
    await expectSingleBannerAndMain(page, '/docs');

    const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

    expect(scanResults.violations).toEqual([]);
  });

  test('secondary docs pages should have no detectable a11y violations', async ({ page }) => {
    for (const route of ['/docs/storage', '/docs/browser-web-apis/clipboard']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);
      await expectSingleBannerAndMain(page, route);

      const docsAsides = await page
        .locator('app-docs-layout aside')
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label') ?? ''));
      expect(docsAsides.length, `Expected 1 docs <aside> landmark on ${route}`).toBe(1);
      expect(docsAsides[0].trim().length).toBeGreaterThan(0);

      const allAsideNames = await page
        .locator('aside')
        .evaluateAll((nodes) =>
          nodes.map((node) => (node.getAttribute('aria-label') ?? '').trim()),
        );
      expect(allAsideNames.every((name) => name.length > 0)).toBe(true);
      expect(new Set(allAsideNames).size).toBe(allAsideNames.length);

      const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

      expect(scanResults.violations, `Violations on ${route}`).toEqual([]);
    }
  });

  test('blog index should have no detectable a11y violations and one link per card', async ({
    page,
  }) => {
    await page.goto('/blog');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);
    await expectSingleBannerAndMain(page, '/blog');

    const articles = page.locator('main article');
    const articleCount = await articles.count();
    expect(articleCount).toBeGreaterThan(0);

    for (let i = 0; i < Math.min(articleCount, 5); i++) {
      const card = articles.nth(i);
      const links = card.getByRole('link');
      await expect(links).toHaveCount(1);
      const headingText = (await card.locator('h2').innerText()).trim();
      await expect(links.first()).toHaveAccessibleName(headingText);
    }

    const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

    expect(scanResults.violations, 'Violations on /blog').toEqual([]);
  });

  test('blog post with table should preserve table semantics and have no a11y violations', async ({
    page,
  }) => {
    const route = '/blog/worker-http-v1-0';
    await page.goto(route);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);
    await expectSingleBannerAndMain(page, route);

    const table = page.locator('.table-scroll-wrapper table').first();
    await expect(table).toBeVisible();
    const displayValue = await table.evaluate((el) => getComputedStyle(el).display);
    expect(displayValue).toBe('table');
    await expect(table.getByRole('columnheader').first()).toBeVisible();

    const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

    expect(scanResults.violations, `Violations on ${route}`).toEqual([]);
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

    // Escape closes dialog, removes inert from background, and restores focus to Search trigger
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.locator('[data-app-shell]')).not.toHaveAttribute('inert', '');
    await expect(searchBtn).toBeFocused();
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
    await expect(browserTabs.nth(0)).not.toHaveAttribute('jsaction', /.*/);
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
    await expect(storageTabs.nth(0)).not.toHaveAttribute('jsaction', /.*/);
    await storageTabs.nth(0).focus();
    await page.keyboard.press('End');
    await expect(storageTabs.last()).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#storage-panel-entities[role="tabpanel"]')).toBeVisible();

    await page.getByRole('button', { name: /Write 5 Independent Rows/i }).click();
    const toast = page.locator('app-storage-demo [role="status"][aria-live="polite"]');
    await expect(toast).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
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
    await expect(menuTrigger).not.toHaveAttribute('jsaction', /.*/);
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

  test('storage demo should maintain continuous heading hierarchy across all tabs', async ({
    page,
  }) => {
    await page.goto('/demo/storage');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);
    await expectSingleBannerAndMain(page, '/demo/storage');

    const tabButtons = page.locator('.tabs-container button');
    const tabCount = await tabButtons.count();
    expect(tabCount).toBe(5);

    for (let i = 0; i < tabCount; i++) {
      await tabButtons.nth(i).click();
      await waitForFiniteAnimations(page);

      const headingLevels = await page
        .locator('main h1, main h2, main h3, main h4, main h5, main h6')
        .evaluateAll((nodes) => nodes.map((node) => Number(node.tagName.slice(1))));

      expect(headingLevels[0], `Tab ${i} should start with h1`).toBe(1);
      for (let idx = 1; idx < headingLevels.length; idx++) {
        expect(
          headingLevels[idx] - headingLevels[idx - 1],
          `Tab ${i} skipped heading level: ${headingLevels.join(' -> ')}`,
        ).toBeLessThanOrEqual(1);
      }

      const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(scanResults.violations, `Violations on /demo/storage tab ${i}`).toEqual([]);
    }
  });

  test('representative demo routes should have no detectable a11y violations', async ({ page }) => {
    for (const route of [
      '/demo/security-utilities',
      '/demo/worker-http',
      '/demo/security-signal-forms',
      '/demo/storage',
      '/demo/openlayers',
      '/demo/browser-apis',
      '/demo/security',
    ]) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);
      await expectSingleBannerAndMain(page, route);

      const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

      expect(scanResults.violations, `Violations on ${route}`).toEqual([]);
    }
  });

  test('security signal forms links invalid fields to role="alert" errors', async ({ page }) => {
    await page.goto('/demo/security-signal-forms');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

    const emailInput = page.getByTestId('sf-email');
    await emailInput.focus();
    await emailInput.blur();

    await expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    const describedBy = await emailInput.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();

    const alertRegion = page.locator(`#${describedBy}`);
    await expect(alertRegion).toHaveAttribute('role', 'alert');
    await expect(alertRegion).toContainText(/required/i);

    await waitForFiniteAnimations(page);
    const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(scanResults.violations, 'Violations on /demo/security-signal-forms with errors').toEqual(
      [],
    );
  });

  test('decoupled card controls, sliders, and copy button meet accessible name and 24x24 target minimums', async ({
    page,
  }) => {
    // Verify .copy-btn target size on home page
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.expectLoaded();
    const copyBtn = page.locator('app-code-window .copy-btn').first();
    await expect(copyBtn).toBeVisible();
    const copyBox = await copyBtn.boundingBox();
    expect(copyBox?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(copyBox?.height ?? 0).toBeGreaterThanOrEqual(24);

    // Verify Storage Entities tab task cards
    await page.goto('/demo/storage');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.getByRole('tab', { name: /entity store/i }).click();
    await page.getByRole('button', { name: /load sample tasks/i }).click();

    const nestedInStorage = await page
      .locator('[role="button"] button, [role="button"] input')
      .count();
    expect(nestedInStorage).toBe(0);

    const taskCheckbox = page.getByRole('checkbox', { name: /^Mark /i }).first();
    await expect(taskCheckbox).toBeVisible();
    const taskCheckboxBox = await taskCheckbox.boundingBox();
    expect(taskCheckboxBox?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(taskCheckboxBox?.height ?? 0).toBeGreaterThanOrEqual(24);

    const deleteTaskBtn = page.getByRole('button', { name: /^Delete task /i }).first();
    await expect(deleteTaskBtn).toBeVisible();
    const deleteTaskBox = await deleteTaskBtn.boundingBox();
    expect(deleteTaskBox?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(deleteTaskBox?.height ?? 0).toBeGreaterThanOrEqual(24);

    await page.evaluate(() => window.scrollTo(0, 0));
    await waitForFiniteAnimations(page);
    const storageEntitiesScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(storageEntitiesScan.violations, 'Violations on /demo/storage Entities tab').toEqual([]);

    // Verify OpenLayers layer cards and sliders
    await page.goto('/demo/openlayers');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

    const nestedInOpenlayers = await page
      .locator('[role="button"] button, [role="button"] input')
      .count();
    expect(nestedInOpenlayers).toBe(0);

    const citiesCheckbox = page.getByRole('checkbox', { name: 'Toggle Cities layer visibility' });
    await expect(citiesCheckbox).toBeVisible();
    const citiesCheckboxBox = await citiesCheckbox.boundingBox();
    expect(citiesCheckboxBox?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(citiesCheckboxBox?.height ?? 0).toBeGreaterThanOrEqual(24);

    const sketchesCheckbox = page.getByRole('checkbox', {
      name: 'Toggle Sketches layer visibility',
    });
    await expect(sketchesCheckbox).toBeVisible();
    const sketchesCheckboxBox = await sketchesCheckbox.boundingBox();
    expect(sketchesCheckboxBox?.width ?? 0).toBeGreaterThanOrEqual(24);
    expect(sketchesCheckboxBox?.height ?? 0).toBeGreaterThanOrEqual(24);

    const densitySlider = page.getByRole('slider', { name: 'Feature Density' });
    await expect(densitySlider).toBeVisible();
    const densityBox = await densitySlider.boundingBox();
    expect(densityBox?.height ?? 0).toBeGreaterThanOrEqual(24);
  });

  test('demo fields, segmented mode toggles, OpenLayers toolbar, and Yjs disconnect expose WCAG 2.2 A names and states', async ({
    page,
  }) => {
    // 1. Security Utilities: JWT textarea wrapped in DemoFieldComponent
    await page.goto('/demo/security-utilities');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const jwtField = page.getByLabel('JWT Token');
    await expect(jwtField).toBeVisible();
    await expect(jwtField).toHaveAttribute('id', 'sec-util-jwt-input');
    await expect(jwtField).toHaveAttribute('data-testid', 'jwt-input');
    await waitForFiniteAnimations(page);
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag21a']).analyze()).violations,
      'WCAG Level A violations on /demo/security-utilities',
    ).toEqual([]);

    // 2. Security: Password Strength input wrapped in DemoFieldComponent
    await page.goto('/demo/security');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const passwordField = page.getByLabel('Password to Analyze');
    await expect(passwordField).toBeVisible();
    await expect(passwordField).toHaveAttribute('id', 'sec-password-strength-input');

    // 3. Browser APIs: Segmented API mode switches + WebTransport URL DemoField
    await page.goto('/demo/browser-apis');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const observerGroups = page.locator('.segmented[aria-label="API mode"]');
    await expect(observerGroups).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      const group = observerGroups.nth(i);
      const serviceBtn = group.getByRole('button', { name: 'Service' });
      const signalBtn = group.getByRole('button', { name: 'Signal Fn' });
      await expect(serviceBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(signalBtn).toHaveAttribute('aria-pressed', 'false');
      await signalBtn.click();
      await expect(serviceBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(signalBtn).toHaveAttribute('aria-pressed', 'true');
    }

    // System tab -> Screen Orientation segmented switch
    await page.getByRole('tab', { name: /system/i }).click();
    const orientGroup = page.locator(
      'app-screen-orientation-demo .segmented[aria-label="API mode"]',
    );
    await expect(orientGroup.getByRole('button', { name: 'Service' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await orientGroup.getByRole('button', { name: 'Signal Fn' }).click();
    await expect(orientGroup.getByRole('button', { name: 'Signal Fn' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Realtime tab -> WebTransport URL DemoField
    await page.getByRole('tab', { name: /realtime/i }).click();
    const wtInput = page.getByLabel('WebTransport URL');
    await expect(wtInput).toBeVisible();
    await expect(wtInput).toHaveAttribute('id', 'wt-server-url');
    await waitForFiniteAnimations(page);
    expect(
      (await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()).violations,
      'Violations on /demo/browser-apis Realtime tab',
    ).toEqual([]);

    // 4. OpenLayers: Primary toolbar toggles + draw/measure sub-mode buttons
    await page.goto('/demo/openlayers');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const drawToolBtn = page.getByRole('button', { name: 'Draw tool' });
    await expect(drawToolBtn).toHaveAttribute('aria-pressed', 'false');
    await drawToolBtn.click();
    await expect(drawToolBtn).toHaveAttribute('aria-pressed', 'true');

    const drawPolygonBtn = page.getByRole('button', { name: 'Draw polygon' });
    const drawCircleBtn = page.getByRole('button', { name: 'Draw circle' });
    await expect(drawPolygonBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(drawCircleBtn).toHaveAttribute('aria-pressed', 'false');
    await drawCircleBtn.click();
    await expect(drawPolygonBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(drawCircleBtn).toHaveAttribute('aria-pressed', 'true');

    const measureToolBtn = page.getByRole('button', { name: 'Measure tool' });
    await measureToolBtn.click();
    await expect(measureToolBtn).toHaveAttribute('aria-pressed', 'true');
    const areaBtn = page.getByRole('button', { name: 'Area' });
    const distBtn = page.getByRole('button', { name: 'Dist' });
    await expect(distBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(areaBtn).toHaveAttribute('aria-pressed', 'false');
    await areaBtn.click();
    await expect(areaBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(distBtn).toHaveAttribute('aria-pressed', 'false');

    // 5. Yjs: Simulate Join + Disconnect button accessible name
    await page.goto('/demo/yjs');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.getByRole('button', { name: /simulate join/i }).click();
    const disconnectBtn = page.getByRole('button', { name: /^Disconnect / }).first();
    await expect(disconnectBtn).toBeVisible();
    await expect(disconnectBtn.locator('span[aria-hidden="true"]')).toHaveText('✕');
    await waitForFiniteAnimations(page);
    expect(
      (await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()).violations,
      'Violations on /demo/yjs with simulated user',
    ).toEqual([]);
  });
});

test.describe('Keyboard & Focus Foundation (WCAG 2.2 A / AA)', () => {
  test('skip link on demo routes moves focus to #main-content below sticky headers', async ({
    page,
  }) => {
    for (const route of ['/demo', '/demo/storage']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);

      // Scroll down first so skip link must scroll main content back into clear view
      await page.evaluate(() => window.scrollTo(0, 450));
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

      const skipLink = page.locator('a[href="#main-content"]');
      await page.keyboard.press('Tab');
      await expect(skipLink).toBeFocused();
      await expect(skipLink).toBeVisible();

      await page.keyboard.press('Enter');

      const focusState = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        const main = document.getElementById('main-content');
        const navHeader = document.querySelector<HTMLElement>('app-nav header');
        const demoHeader = document.querySelector<HTMLElement>('.demo-header');
        const mainRect = main?.getBoundingClientRect();
        const navRect = navHeader?.getBoundingClientRect();
        const headerRect = demoHeader?.getBoundingClientRect();
        const scrollPaddingTop = parseFloat(
          getComputedStyle(document.documentElement).scrollPaddingTop,
        );
        return {
          activeId: active?.id ?? null,
          activeTag: active?.tagName ?? null,
          mainTop: mainRect?.top ?? -1,
          headerBottom: headerRect?.bottom ?? 0,
          stickyHeadersHeight: (navRect?.height ?? 0) + (headerRect?.height ?? 0),
          scrollPaddingTop,
        };
      });

      expect(focusState.activeId, `Skip link target on ${route}`).toBe('main-content');
      expect(focusState.activeTag).toBe('MAIN');
      expect(focusState.scrollPaddingTop).toBeGreaterThanOrEqual(focusState.stickyHeadersHeight);
      expect(focusState.mainTop).toBeGreaterThanOrEqual(focusState.headerBottom - 2);
    }
  });

  test('mobile docs drawer is inert when closed, moves focus inside on open, and restores focus on Escape', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/docs/storage');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const asides = page.locator('app-docs-layout aside');
    const asideCount = await asides.count();
    expect(asideCount).toBe(1);

    for (let i = 0; i < asideCount; i++) {
      await expect(asides.nth(i)).toHaveAttribute('inert', '');
    }

    const toggleBtn = page.getByRole('button', { name: 'Pages' });
    await expect(toggleBtn).toBeVisible();
    await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');

    // Tabbing forward from the toggle button must skip closed drawer links
    await toggleBtn.focus();
    for (let step = 0; step < 6; step++) {
      await page.keyboard.press('Tab');
      const insideAside = await page.evaluate(() =>
        Boolean(document.activeElement?.closest('aside')),
      );
      expect(insideAside, `Tab step ${step + 1} landed inside closed mobile aside`).toBe(false);
    }

    // Opening the drawer removes inert and moves focus inside it
    await toggleBtn.focus();
    await page.keyboard.press('Enter');
    await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');

    for (let i = 0; i < asideCount; i++) {
      await expect(asides.nth(i)).not.toHaveAttribute('inert', /.*/);
    }

    await expect
      .poll(async () => page.evaluate(() => Boolean(document.activeElement?.closest('aside'))))
      .toBe(true);

    // Pressing Escape closes the drawer, restores inert, and returns focus to toggle button
    await page.keyboard.press('Escape');
    await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(toggleBtn).toBeFocused();

    for (let i = 0; i < asideCount; i++) {
      await expect(asides.nth(i)).toHaveAttribute('inert', '');
    }
  });

  test('focus-visible outline is rendered on inputs, textareas, selects, buttons, and search results', async ({
    page,
  }) => {
    await page.goto('/demo/storage');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const expectVisibleFocusRing = async (label: string) => {
      const styles = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el) return null;
        const computed = getComputedStyle(el);
        return {
          tag: el.tagName,
          id: el.id,
          matchesFocusVisible: el.matches(':focus-visible'),
          outlineStyle: computed.outlineStyle,
          outlineWidth: parseFloat(computed.outlineWidth),
        };
      });
      expect(styles, `Missing active element for ${label}`).not.toBeNull();
      expect(styles!.matchesFocusVisible, `${label} should match :focus-visible`).toBe(true);
      expect(styles!.outlineStyle, `${label} outlineStyle`).not.toBe('none');
      expect(styles!.outlineWidth, `${label} outlineWidth`).toBeGreaterThanOrEqual(2);
    };

    // Keyboard-focus textarea on Crypto tab
    const cryptoInput = page.locator('#crypto-input');
    await expect(cryptoInput).toBeVisible();
    // Tab until we reach #crypto-input (passing through the demo card toolbar controls)
    const tabButton = page.getByRole('tab', { name: /Entity Store/i });
    await tabButton.focus();
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab');
      if (await cryptoInput.evaluate((el) => document.activeElement === el)) {
        break;
      }
    }
    await expect(cryptoInput).toBeFocused();
    await expectVisibleFocusRing('storage crypto textarea');

    // Switch to Entity Store tab and verify enabled text input and select
    await tabButton.click();
    const taskTitleInput = page.locator('#task-title');
    await expect(taskTitleInput).toBeVisible();
    const newIdBtn = page.getByRole('button', { name: /New/i });
    await newIdBtn.focus();
    await page.keyboard.press('Tab');
    await expect(taskTitleInput).toBeFocused();
    await expectVisibleFocusRing('storage entity text input');

    const taskCategory = page.locator('#task-category');
    await taskCategory.focus();
    await page.keyboard.press('Tab');
    const taskPriority = page.locator('#task-priority');
    await expect(taskPriority).toBeFocused();
    await expectVisibleFocusRing('storage entity select');

    // Verify search modal result link focus ring
    await page.getByRole('button', { name: /search/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const combobox = dialog.getByRole('combobox');
    await combobox.fill('storage');
    const firstOption = dialog.getByRole('option').first();
    await expect(firstOption).toBeVisible();
    // Tab past the clear button, category filter chips, and package filter chips to reach the first result option
    for (let step = 0; step < 25; step++) {
      await page.keyboard.press('Tab');
      const isOptionFocused = await firstOption.evaluate((el) => el === document.activeElement);
      if (isOptionFocused) {
        break;
      }
    }
    await expect(firstOption).toBeFocused();
    await expectVisibleFocusRing('search modal result option');
    await page.keyboard.press('Escape');
  });

  test('focused elements are not obscured by sticky headers or fixed mobile bottom nav', async ({
    page,
  }) => {
    const assertFocusedNotObscured = async (contextLabel: string) => {
      const check = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        if (!active || !active.closest('#main-content')) {
          return { inMain: false, obscured: false, detail: '' };
        }
        const rect = active.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
          return { inMain: true, obscured: false, detail: '' };
        }
        const navHeader = document.querySelector<HTMLElement>('app-nav header');
        const demoHeader = document.querySelector<HTMLElement>('.demo-header');
        const docsHeader = document.querySelector<HTMLElement>(
          'app-docs-layout [aria-label="Documentation controls"]',
        );
        const mobileBottomNav = document.querySelector<HTMLElement>(
          'nav[aria-label="Mobile demo navigation"]',
        );

        const topObstruction = Math.max(
          navHeader ? navHeader.getBoundingClientRect().bottom : 0,
          demoHeader ? demoHeader.getBoundingClientRect().bottom : 0,
          docsHeader ? docsHeader.getBoundingClientRect().bottom : 0,
        );
        const bottomObstruction =
          mobileBottomNav &&
          getComputedStyle(mobileBottomNav).display !== 'none' &&
          getComputedStyle(mobileBottomNav).position === 'fixed'
            ? mobileBottomNav.getBoundingClientRect().top
            : window.innerHeight;

        const coveredByTop = rect.bottom <= topObstruction;
        const coveredByBottom = rect.top >= bottomObstruction;
        return {
          inMain: true,
          obscured: coveredByTop || coveredByBottom,
          detail: `${active.tagName}#${active.id} rect=[${Math.round(rect.top)},${Math.round(rect.bottom)}] safe=[${Math.round(topObstruction)},${Math.round(bottomObstruction)}]`,
        };
      });

      if (check.inMain) {
        expect(check.obscured, `${contextLabel}: ${check.detail}`).toBe(false);
      }
    };

    // Mobile demo page with top sticky headers + fixed bottom nav
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/demo/storage');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    await page.locator('#main-content').focus();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      await assertFocusedNotObscured(`mobile /demo/storage Tab #${i + 1}`);
    }
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Shift+Tab');
      await assertFocusedNotObscured(`mobile /demo/storage Shift+Tab #${i + 1}`);
    }

    // Desktop docs page
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/docs/storage');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    await page.locator('#main-content').focus();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      await assertFocusedNotObscured(`desktop /docs/storage Tab #${i + 1}`);
    }
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Shift+Tab');
      await assertFocusedNotObscured(`desktop /docs/storage Shift+Tab #${i + 1}`);
    }
  });

  test('focused docs sidebar links are not obscured by stacked sticky headers on desktop and mobile', async ({
    page,
  }) => {
    const assertSidebarFocusVisible = async (contextLabel: string) => {
      const check = await page.evaluate(() => {
        const aside = document.querySelector<HTMLElement>('app-docs-layout aside');
        const active = document.activeElement as HTMLElement | null;
        if (!aside || !active || !active.closest('aside nav')) {
          return { inSidebarNav: false, obscured: false, detail: '' };
        }
        const rect = active.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
          return { inSidebarNav: true, obscured: false, detail: '' };
        }

        const stickyBottom = Array.from(aside.children).reduce((maxBottom, child) => {
          if (getComputedStyle(child).position === 'sticky') {
            return Math.max(maxBottom, child.getBoundingClientRect().bottom);
          }
          return maxBottom;
        }, aside.getBoundingClientRect().top);

        const obscured = rect.top < stickyBottom - 1 || rect.bottom <= stickyBottom;
        return {
          inSidebarNav: true,
          obscured,
          detail: `${active.textContent?.trim() ?? active.tagName} rect=[${Math.round(rect.top)},${Math.round(rect.bottom)}] stickyBottom=${Math.round(stickyBottom)}`,
        };
      });

      if (check.inSidebarNav) {
        expect(check.obscured, `${contextLabel}: ${check.detail}`).toBe(false);
      }
      return check.inSidebarNav;
    };

    const verifyReverseTabInSidebar = async (viewportLabel: string, steps: number) => {
      const aside = page.locator('app-docs-layout aside');
      const sidebarLinks = aside.locator('nav[aria-label="Documentation sections"] a');
      const linkCount = await sidebarLinks.count();
      expect(linkCount).toBeGreaterThan(10);

      await aside.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await sidebarLinks.last().focus();
      await assertSidebarFocusVisible(`${viewportLabel} initial last link`);

      let checkedLinks = 0;
      for (let i = 0; i < steps; i++) {
        await page.keyboard.press('Shift+Tab');
        const stillInNav = await assertSidebarFocusVisible(`${viewportLabel} Shift+Tab #${i + 1}`);
        if (!stillInNav) {
          break;
        }
        checkedLinks++;
      }
      expect(checkedLinks).toBeGreaterThan(5);
    };

    // Desktop library docs sidebar with all 3 sticky headers
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/docs/browser-web-apis/clipboard');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const desktopScrollPaddingTop = await page
      .locator('app-docs-layout aside')
      .evaluate((el) => parseFloat(getComputedStyle(el).scrollPaddingTop));
    expect(desktopScrollPaddingTop).toBeGreaterThanOrEqual(195);

    await verifyReverseTabInSidebar('desktop /docs/browser-web-apis/clipboard', 25);

    // Mobile drawer sidebar with all 3 sticky headers
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/docs/browser-web-apis/clipboard');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    await page.getByRole('button', { name: /pages/i }).click();
    await expect(page.locator('app-docs-layout aside[role="dialog"]')).toBeVisible();
    await waitForFiniteAnimations(page);

    await verifyReverseTabInSidebar('mobile drawer /docs/browser-web-apis/clipboard', 25);
  });

  test('overflowing tables and code blocks receive tabindex="0" and scroll with arrow keys while non-overflowing omit it', async ({
    page,
  }) => {
    // 1. Narrow viewport on docs page: verify overflowing API table and code block
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/docs/browser-web-apis/clipboard');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const apiTableRegion = page.locator('.api-table-container[tabindex="0"]').first();
    await expect(apiTableRegion).toBeVisible();
    await expect(apiTableRegion).toHaveAttribute('role', 'region');
    await expect(apiTableRegion).toHaveAttribute('aria-label', /.+/);

    await apiTableRegion.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(async () => apiTableRegion.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(20);
    await page.waitForTimeout(250);
    const tableScrollAfterRight = await apiTableRegion.evaluate((el) => el.scrollLeft);

    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect
      .poll(async () => apiTableRegion.evaluate((el) => el.scrollLeft))
      .toBeLessThan(tableScrollAfterRight);

    const codeBlockRegion = page.locator('app-code-block pre[tabindex="0"]').first();
    await expect(codeBlockRegion).toBeVisible();
    await expect(codeBlockRegion).toHaveAttribute('role', 'region');
    await expect(codeBlockRegion).toHaveAttribute('aria-label', /.+/);

    await codeBlockRegion.focus();
    await expect(codeBlockRegion).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(async () => codeBlockRegion.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);

    // 2. Demo benchmark table: overflowing on mobile (375px), non-overflowing on wide desktop (1440px)
    await page.goto('/demo/worker-http-benchmark');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const demoTableContainer = page.locator('app-worker-http-benchmark .overflow-x-auto').first();
    await expect(demoTableContainer).toHaveAttribute('tabindex', '0');
    await expect(demoTableContainer).toHaveAttribute('role', 'region');

    await demoTableContainer.focus();
    await expect(demoTableContainer).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(async () => demoTableContainer.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);

    // Resize to wide viewport where the benchmark table no longer overflows horizontally
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect
      .poll(async () => demoTableContainer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      .toBe(true);
    await expect(demoTableContainer).not.toHaveAttribute('tabindex', '0');
  });

  test('mobile 320px navigation drawer prevents horizontal overflow, exposes 44px+ links, restores focus on Escape, and aligns demo header', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });

    for (const route of ['/', '/docs', '/demo', '/blog']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);

      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth, `Horizontal overflow on ${route} at 320px`).toBeLessThanOrEqual(320);
    }

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

    const menuBtn = page.getByRole('button', { name: 'Open navigation menu' });
    await expect(menuBtn).toBeVisible();
    await expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(menuBtn).not.toHaveAttribute('aria-controls');

    await menuBtn.click();
    const closeMenuBtn = page.getByRole('button', { name: 'Close navigation menu' });
    await expect(closeMenuBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(closeMenuBtn).toHaveAttribute('aria-controls', 'mobile-nav-panel');

    const drawer = page.locator('#mobile-nav-panel');
    await expect(drawer).toBeVisible();

    for (const label of ['Docs', 'Demo', 'Blog', 'GitHub', 'Releases']) {
      const link = drawer.getByRole('link', { name: new RegExp(`^${label}`) });
      await expect(link).toBeVisible();
      const box = await link.boundingBox();
      expect(box?.height ?? 0, `${label} link height`).toBeGreaterThanOrEqual(48);
    }

    await waitForFiniteAnimations(page);
    const drawerScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(drawerScan.violations, 'Violations with open mobile navigation drawer').toEqual([]);

    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('button', { name: 'Open navigation menu' })).toBeFocused();

    // Verify single BrandLinkComponent in app-nav and sticky desktop demo subnav alignment
    await page.goto('/demo');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

    for (const width of [320, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      const brandLinks = page.getByRole('link', { name: 'Angular Helpers home' });
      await expect(brandLinks).toHaveCount(1);

      if (width === 1280) {
        const alignment = await page.evaluate(() => {
          const navRect = document.querySelector('app-nav header')!.getBoundingClientRect();
          const banner = document.querySelector<HTMLElement>(
            'app-release-announcement-banner aside',
          );
          const anchorBottom = banner ? banner.getBoundingClientRect().bottom : navRect.bottom;
          const demoRect = document.querySelector('.demo-header')!.getBoundingClientRect();
          return {
            anchorBottom: Math.round(anchorBottom),
            demoTop: Math.round(demoRect.top),
          };
        });
        expect(alignment.demoTop).toBeGreaterThanOrEqual(alignment.anchorBottom - 1);
        expect(alignment.demoTop).toBeLessThanOrEqual(alignment.anchorBottom + 1);
      }
    }
  });

  test('demo form controls render visible focus-visible outlines, --ah-border-control borders, and forced-colors support', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/demo/security-utilities');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    // Clipboard status span must not pulse (preserves constant 8.29:1 contrast)
    const clipboardStatus = page.getByTestId('clipboard-status');
    await expect(clipboardStatus).toBeVisible();
    await expect(clipboardStatus).not.toHaveClass(/animate-pulse/);

    // Unfocused demo inputs & textarea must use --ah-border-control (dark #73737c or light #777587)
    const expectedBorderColor = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.borderTopColor = 'var(--ah-border-control)';
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).borderTopColor;
      probe.remove();
      return color;
    });
    expect(['rgb(115, 115, 124)', 'rgb(119, 117, 135)']).toContain(expectedBorderColor);

    for (const testId of [
      'validators-password',
      'validators-bio',
      'validators-homepage',
      'jwt-input',
    ]) {
      const control = page.getByTestId(testId);
      const borderColor = await control.evaluate((el) => getComputedStyle(el).borderTopColor);
      expect(borderColor, `Unfocused border color on ${testId}`).toBe(expectedBorderColor);
    }

    // Keyboard tabbing into password input must display 2px :focus-visible outline with 2px offset
    const passwordInput = page.getByTestId('validators-password');
    const bioInput = page.getByTestId('validators-bio');
    await passwordInput.focus();
    await page.keyboard.press('Tab');
    await expect(bioInput).toBeFocused();

    const focusStyles = await bioInput.evaluate((el) => {
      const computed = getComputedStyle(el);
      return {
        matchesFocusVisible: el.matches(':focus-visible'),
        outlineStyle: computed.outlineStyle,
        outlineWidth: parseFloat(computed.outlineWidth),
        outlineOffset: parseFloat(computed.outlineOffset),
      };
    });
    expect(focusStyles.matchesFocusVisible).toBe(true);
    expect(focusStyles.outlineStyle).toBe('solid');
    expect(focusStyles.outlineWidth).toBeGreaterThanOrEqual(2);
    expect(focusStyles.outlineOffset).toBe(2);

    // Forced-colors mode must keep a visible 2px focus outline and non-zero border
    await page.emulateMedia({ forcedColors: 'active' });
    const forcedStyles = await bioInput.evaluate((el) => {
      const computed = getComputedStyle(el);
      return {
        outlineStyle: computed.outlineStyle,
        outlineWidth: parseFloat(computed.outlineWidth),
        borderTopWidth: parseFloat(computed.borderTopWidth),
      };
    });
    expect(forcedStyles.outlineStyle).toBe('solid');
    expect(forcedStyles.outlineWidth).toBeGreaterThanOrEqual(2);
    expect(forcedStyles.borderTopWidth).toBeGreaterThanOrEqual(1);
    await page.emulateMedia({ forcedColors: 'none' });

    // Mobile viewport (320x640) axe-core color-contrast check on /demo/security-utilities and /demo/worker-http
    await page.setViewportSize({ width: 320, height: 640 });
    for (const route of ['/demo/security-utilities', '/demo/worker-http']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);
      const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const contrastViolations = scanResults.violations.filter((v) => v.id === 'color-contrast');
      expect(contrastViolations, `Mobile color-contrast violations on ${route}`).toEqual([]);
    }
  });

  test('mobile 320x640 blog posts reflow without overflow, package manager tabs meet 24x24px minimum, and OpenLayers attribution clears toolbar', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 });

    // 1. Blog posts reflow with zero horizontal overflow and wrapped headings
    for (const route of [
      '/blog/worker-http-v1-0',
      '/blog/angular-helpers-22-4-to-22-12-tree-shaking-di-and-breaking-cleanup',
    ]) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);

      const layout = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        headingOverflow: Array.from(
          document.querySelectorAll<HTMLElement>('.prose-angular h2, .prose-angular h3'),
        )
          .filter((h) => h.getBoundingClientRect().right > window.innerWidth + 1)
          .map((h) => `${h.tagName}:${h.textContent?.trim()}`),
      }));

      expect(layout.scrollWidth, `Horizontal overflow on ${route} at 320px`).toBeLessThanOrEqual(
        layout.innerWidth,
      );
      expect(layout.headingOverflow, `Overflowing headings on ${route}`).toEqual([]);
    }

    // 2. PackageManagerSwitcher tabs meet 24x24px minimum in both compact (/, blog) and default (/docs, blog) modes
    for (const route of ['/', '/docs', '/blog/worker-http-v1-0']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);

      const switchers = page.locator('app-package-manager-switcher:visible');
      const switcherCount = await switchers.count();
      expect(switcherCount, `Visible switchers on ${route}`).toBeGreaterThanOrEqual(1);

      for (let s = 0; s < switcherCount; s++) {
        const tabs = switchers.nth(s).locator('[role="tablist"] [role="tab"]');
        await expect(tabs).toHaveCount(5);

        for (let i = 0; i < 5; i++) {
          const box = await tabs.nth(i).boundingBox();
          expect(
            box?.width ?? 0,
            `Switcher ${s} tab ${i} width on ${route}`,
          ).toBeGreaterThanOrEqual(24);
          expect(
            box?.height ?? 0,
            `Switcher ${s} tab ${i} height on ${route}`,
          ).toBeGreaterThanOrEqual(24);
        }
      }
    }

    // 3. OpenLayers attribution button clears floating toolbar and passes axe target-size at 320x640
    await page.goto('/demo/openlayers');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const attributionBtn = page.locator('button[title="Attributions"]').first();
    const toolbar = page.locator('.ol-demo-toolbar').first();
    await expect(attributionBtn).toBeVisible();
    await expect(toolbar).toBeVisible();
    await waitForFiniteAnimations(page);

    const attrBox = await attributionBtn.boundingBox();
    const toolbarBox = await toolbar.boundingBox();
    expect(attrBox).not.toBeNull();
    expect(toolbarBox).not.toBeNull();
    expect(attrBox!.width).toBeGreaterThanOrEqual(24);
    expect(attrBox!.height).toBeGreaterThanOrEqual(24);

    const intersects =
      attrBox!.x < toolbarBox!.x + toolbarBox!.width &&
      attrBox!.x + attrBox!.width > toolbarBox!.x &&
      attrBox!.y < toolbarBox!.y + toolbarBox!.height &&
      attrBox!.y + attrBox!.height > toolbarBox!.y;
    expect(intersects, 'Attribution button must not intersect .ol-demo-toolbar').toBe(false);

    const olScan = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    const targetSizeViolations = olScan.violations.filter((v) => v.id === 'target-size');
    expect(targetSizeViolations, 'OpenLayers mobile target-size violations at 320x640').toEqual([]);
  });

  test('DaisyUI --border token and interactive controls meet WCAG 2.2 SC 1.4.11 (>= 3:1) contrast in light and dark themes', async ({
    page,
  }) => {
    const controlChecks: ReadonlyArray<{ route: string; selector: string }> = [
      { route: '/', selector: 'app-package-manager-switcher select' },
      { route: '/docs', selector: 'app-package-manager-switcher select' },
      { route: '/blog', selector: '#blog-article-search' },
      { route: '/demo/schematics', selector: '#ng-add-project' },
      { route: '/demo/schematics', selector: 'input[type="checkbox"].checkbox' },
      { route: '/demo/core', selector: '#core-signal-query' },
      { route: '/demo/testing', selector: '#testing-pathname-select' },
      { route: '/demo/storage', selector: '#crypto-input' },
      { route: '/demo/yjs', selector: '#yjs-doc-title' },
      { route: '/demo/yjs', selector: '#yjs-doc-body' },
      { route: '/demo/browser-apis', selector: '#resize-demo-width' },
      { route: '/demo/security', selector: 'button.btn-secondary' },
      { route: '/demo/worker-http', selector: 'button.btn-secondary' },
    ];

    for (const theme of ['angular-helpers-light', 'angular-helpers'] as const) {
      for (const { route, selector } of controlChecks) {
        await page.goto(route);
        await page.evaluate((nextTheme) => {
          document.documentElement.setAttribute('data-theme', nextTheme);
        }, theme);
        await waitForFiniteAnimations(page);

        const target = page.locator(selector).first();
        await expect(target, `Expected ${selector} visible on ${route}`).toBeVisible();

        const metrics = await target.evaluate((el) => {
          const rootBorder = getComputedStyle(document.documentElement)
            .getPropertyValue('--border')
            .trim();
          const style = getComputedStyle(el);

          const canvas = document.createElement('canvas');
          canvas.width = 1;
          canvas.height = 1;
          const ctx = canvas.getContext('2d')!;
          const toRgba = (color: string): [number, number, number, number] => {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = '#000000';
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
            return [r, g, b, a / 255];
          };
          const blend = (
            fg: [number, number, number, number],
            bg: [number, number, number, number],
          ): [number, number, number, number] => [
            fg[0] * fg[3] + bg[0] * (1 - fg[3]),
            fg[1] * fg[3] + bg[1] * (1 - fg[3]),
            fg[2] * fg[3] + bg[2] * (1 - fg[3]),
            1,
          ];
          const luminance = (c: [number, number, number, number]): number => {
            const lin = (v: number) => {
              const s = v / 255;
              return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
            };
            return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
          };

          const layers: Array<[number, number, number, number]> = [];
          let cur = el.parentElement;
          while (cur) {
            const bg = toRgba(getComputedStyle(cur).backgroundColor);
            if (bg[3] > 0) {
              layers.push(bg);
              if (bg[3] >= 1) break;
            }
            cur = cur.parentElement;
          }

          let surface: [number, number, number, number] =
            document.documentElement.getAttribute('data-theme') === 'angular-helpers-light'
              ? [249, 249, 255, 1]
              : [9, 9, 11, 1];
          for (let i = layers.length - 1; i >= 0; i--) {
            surface = blend(layers[i], surface);
          }

          const borderColor = blend(toRgba(style.borderTopColor), surface);
          const l1 = luminance(borderColor);
          const l2 = luminance(surface);
          const contrast = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);

          return {
            rootBorder,
            borderWidth: style.borderTopWidth,
            borderStyle: style.borderTopStyle,
            contrast,
          };
        });

        expect(metrics.rootBorder, `--border token on ${route} (${theme})`).toBe('1px');
        expect(metrics.borderWidth, `border-width on ${selector} at ${route} (${theme})`).toBe(
          '1px',
        );
        expect(metrics.borderStyle, `border-style on ${selector} at ${route} (${theme})`).toBe(
          'solid',
        );
        expect(
          metrics.contrast,
          `contrast on ${selector} at ${route} (${theme})`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });

  test('gradient-clipped display headings and stats maintain WCAG contrast in both light and dark themes across / and all /demo* routes', async ({
    page,
  }) => {
    const routes = [
      '/',
      '/demo',
      '/demo/browser-apis',
      '/demo/security',
      '/demo/openlayers',
      '/demo/core',
      '/demo/testing',
      '/demo/schematics',
      '/demo/storage',
      '/demo/worker-http',
      '/demo/yjs',
    ] as const;

    const themes = [
      { preference: 'light', daisyTheme: 'angular-helpers-light' },
      { preference: 'dark', daisyTheme: 'angular-helpers' },
    ] as const;

    await page.setViewportSize({ width: 1280, height: 800 });

    for (const theme of themes) {
      await page.addInitScript((pref) => {
        window.localStorage.setItem('ah-theme-preference', pref);
      }, theme.preference);

      for (const route of routes) {
        await page.goto(route);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme.daisyTheme);

        if (route === '/') {
          // Scroll through deferred Home sections so #packages-title and #cta-title hydrate
          await page.evaluate(async () => {
            const totalHeight = document.body.scrollHeight;
            for (let y = 0; y <= totalHeight; y += 600) {
              window.scrollTo(0, y);
              await new Promise((r) => setTimeout(r, 80));
            }
            window.scrollTo(0, 0);
          });
          await expect(page.locator('#packages-title')).toBeVisible();
          await expect(page.locator('#cta-title')).toBeVisible();
        }

        await waitForFiniteAnimations(page);

        const gradientAudit = await page.evaluate(() => {
          type Rgba = [number, number, number, number];
          const canvas = document.createElement('canvas');
          canvas.width = 1;
          canvas.height = 1;
          const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

          const toRgba = (colorStr: string): Rgba | null => {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = 'rgba(0, 0, 0, 0)';
            ctx.fillStyle = colorStr.trim();
            ctx.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
            return [r, g, b, a / 255];
          };

          const compositeOver = (
            fg: Rgba,
            bg: [number, number, number],
          ): [number, number, number] => {
            const alpha = fg[3];
            return [
              Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
              Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
              Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
            ];
          };

          const relativeLuminance = ([r, g, b]: [number, number, number]): number => {
            const toLinear = (c: number) => {
              const s = c / 255;
              return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
            };
            return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
          };

          const contrastRatio = (
            a: [number, number, number],
            b: [number, number, number],
          ): number => {
            const l1 = relativeLuminance(a);
            const l2 = relativeLuminance(b);
            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          };

          const resolveBackingRgb = (el: Element): [number, number, number] => {
            const layers: Rgba[] = [];
            let cur: Element | null = el;
            while (cur) {
              const bgStr = getComputedStyle(cur).backgroundColor;
              const parsed = toRgba(bgStr);
              if (parsed && parsed[3] > 0) {
                layers.push(parsed);
                if (parsed[3] >= 0.99) break;
              }
              cur = cur.parentElement;
            }
            const isLight = document.documentElement.dataset['theme'] === 'angular-helpers-light';
            let rgb: [number, number, number] = isLight ? [249, 249, 255] : [9, 9, 11];
            for (let i = layers.length - 1; i >= 0; i--) {
              rgb = compositeOver(layers[i], rgb);
            }
            return rgb;
          };

          const extractGradientStops = (bgImage: string): string[] => {
            const startIdx = bgImage.indexOf('linear-gradient(');
            if (startIdx === -1) return [];
            const contentStart = startIdx + 'linear-gradient('.length;
            let depth = 1;
            let endIdx = contentStart;
            while (endIdx < bgImage.length && depth > 0) {
              if (bgImage[endIdx] === '(') depth++;
              else if (bgImage[endIdx] === ')') depth--;
              endIdx++;
            }
            const inner = bgImage.slice(contentStart, endIdx - 1);
            const parts: string[] = [];
            let current = '';
            let parenDepth = 0;
            for (const ch of inner) {
              if (ch === '(') parenDepth++;
              else if (ch === ')') parenDepth--;
              if (ch === ',' && parenDepth === 0) {
                parts.push(current.trim());
                current = '';
              } else {
                current += ch;
              }
            }
            if (current.trim()) parts.push(current.trim());

            const stops: string[] = [];
            for (let i = 0; i < parts.length; i++) {
              const part = parts[i];
              if (
                i === 0 &&
                (/^(to\s|in\s)/i.test(part) || /^-?\d+(?:\.\d+)?(?:deg|rad|grad|turn)$/i.test(part))
              ) {
                continue;
              }
              // Strip trailing stop position tokens (e.g. "0%", "50%", "100%")
              const colorToken = part.replace(/\s+-?\d+(?:\.\d+)?(?:%|px|rem|em)\b.*$/i, '').trim();
              if (colorToken) stops.push(colorToken);
            }
            return stops;
          };

          const results: Array<{
            selector: string;
            text: string;
            backgroundImage: string;
            backingRgb: [number, number, number];
            startStopRaw: string;
            startStopRgb: [number, number, number];
            startContrast: number;
            minStopContrast: number;
          }> = [];

          for (const el of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
            const style = getComputedStyle(el);
            const clip = style.backgroundClip || style.webkitBackgroundClip;
            if (clip !== 'text' || !style.backgroundImage.includes('linear-gradient(')) {
              continue;
            }
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;

            const stops = extractGradientStops(style.backgroundImage);
            if (stops.length === 0) continue;

            const backingRgb = resolveBackingRgb(el);
            const resolvedStops = stops
              .map((s) => toRgba(s))
              .filter((c): c is Rgba => c !== null)
              .map((c) => compositeOver(c, backingRgb));

            if (resolvedStops.length === 0) continue;

            const startContrast = contrastRatio(resolvedStops[0], backingRgb);
            const minStopContrast = Math.min(
              ...resolvedStops.map((stopRgb) => contrastRatio(stopRgb, backingRgb)),
            );

            const idPart = el.id ? `#${el.id}` : '';
            const clsPart =
              typeof el.className === 'string'
                ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
                : '';

            results.push({
              selector: `${el.tagName.toLowerCase()}${idPart}${clsPart}`,
              text: (el.textContent ?? '').trim().slice(0, 40),
              backgroundImage: style.backgroundImage,
              backingRgb,
              startStopRaw: stops[0],
              startStopRgb: resolvedStops[0],
              startContrast: Number(startContrast.toFixed(2)),
              minStopContrast: Number(minStopContrast.toFixed(2)),
            });
          }

          return results;
        });

        const expectedMinNodes = route === '/' ? 7 : 1;
        expect(
          gradientAudit.length,
          `Expected at least ${expectedMinNodes} gradient-clipped text element(s) on ${route} (${theme.daisyTheme})`,
        ).toBeGreaterThanOrEqual(expectedMinNodes);

        for (const item of gradientAudit) {
          expect(
            item.startContrast,
            `Starting gradient stop contrast too low on ${route} (${theme.daisyTheme}) for ${item.selector} ("${item.text}"): start=${item.startStopRaw} rgb(${item.startStopRgb.join(',')}) on rgb(${item.backingRgb.join(',')})`,
          ).toBeGreaterThanOrEqual(4.5);

          expect(
            item.minStopContrast,
            `Gradient stop contrast too low on ${route} (${theme.daisyTheme}) for ${item.selector} ("${item.text}"): bg=${item.backgroundImage} on rgb(${item.backingRgb.join(',')})`,
          ).toBeGreaterThanOrEqual(3.0);

          if (theme.daisyTheme === 'angular-helpers-light') {
            expect(
              item.startStopRgb,
              `Hardcoded white gradient stop detected in light mode on ${route} for ${item.selector}`,
            ).not.toEqual([255, 255, 255]);
          }
        }
      }
    }

    // Verify forced-colors fallback resets gradient background-image on shared utility classes
    await page.goto('/demo');
    await expect(page.locator('.demo-hero__title')).toBeVisible();
    await page.emulateMedia({ forcedColors: 'active' });
    const forcedTitleBg = await page
      .locator('.demo-hero__title')
      .evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(forcedTitleBg).toBe('none');
    await page.emulateMedia({ forcedColors: 'none' });
  });
});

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

const DUAL_THEMES = [
  { name: 'angular-helpers', preference: 'dark' },
  { name: 'angular-helpers-light', preference: 'light' },
] as const;

async function applyThemePreference(
  page: Page,
  theme: (typeof DUAL_THEMES)[number],
): Promise<void> {
  await page.addInitScript((pref: string) => {
    window.localStorage.setItem('ah-theme-preference', pref);
  }, theme.preference);
}

async function expectActiveTheme(page: Page, themeName: string): Promise<void> {
  await expect
    .poll(async () => page.evaluate(() => document.documentElement.dataset['theme']))
    .toBe(themeName);
}

test.describe('Dual-Theme Contrast & Forced-Colors Guardrails (WCAG 2.2 AA)', () => {
  for (const theme of DUAL_THEMES) {
    test.describe(`theme=${theme.name}`, () => {
      test('core, docs, and demo routes pass axe-core on desktop (1280x800) and mobile (320x640)', async ({
        page,
      }) => {
        await applyThemePreference(page, theme);

        const routes = [
          '/',
          '/demo/library-services',
          '/demo/storage',
          '/demo/worker-http',
          '/demo/openlayers',
          '/docs/browser-web-apis/clipboard',
        ];

        for (const viewport of [
          { label: 'desktop', width: 1280, height: 800 },
          { label: 'mobile', width: 320, height: 640 },
        ]) {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          for (const route of routes) {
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
          }
        }
      });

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

  test('forced-colors mode renders .text-gradient-display and .text-gradient-stat in visible CanvasText', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.emulateMedia({ forcedColors: 'active' });

    const gradientStyles = await page.evaluate(() => {
      const title = document.querySelector<HTMLElement>('.text-gradient-display');
      const stat = document.querySelector<HTMLElement>('.text-gradient-stat');
      const read = (el: HTMLElement | null) => {
        if (!el) return null;
        const style = getComputedStyle(el);
        return {
          backgroundImage: style.backgroundImage,
          color: style.color,
          textFill: style.webkitTextFillColor,
        };
      };
      return { title: read(title), stat: read(stat) };
    });

    expect(gradientStyles.title).not.toBeNull();
    expect(gradientStyles.title!.backgroundImage).toBe('none');
    expect(gradientStyles.title!.color).not.toBe('rgba(0, 0, 0, 0)');
    expect(gradientStyles.title!.textFill).not.toBe('rgba(0, 0, 0, 0)');

    expect(gradientStyles.stat).not.toBeNull();
    expect(gradientStyles.stat!.backgroundImage).toBe('none');
    expect(gradientStyles.stat!.color).not.toBe('rgba(0, 0, 0, 0)');
    expect(gradientStyles.stat!.textFill).not.toBe('rgba(0, 0, 0, 0)');

    await page.emulateMedia({ forcedColors: 'none' });
  });
});
