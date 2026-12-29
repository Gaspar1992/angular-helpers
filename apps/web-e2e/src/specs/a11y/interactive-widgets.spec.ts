import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { HomePage } from '../../pages/home.page';
import { WCAG_TAGS, waitForFiniteAnimations } from './a11y-helpers';

test.describe('Accessibility Audits — Interactive Widgets & ARIA States (WCAG 2.2 AA)', () => {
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

  test('security signal forms links invalid fields to role="alert" errors', async ({ page }) => {
    await page.goto('/demo/security-signal-forms');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const emailInput = page.getByTestId('sf-email');
    await expect(emailInput).toBeVisible();
    await emailInput.click();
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
