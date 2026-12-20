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

  test('open search modal should have no detectable a11y violations', async ({ page }) => {
    const homePage = new HomePage(page);
    await homePage.goto();
    await homePage.expectLoaded();

    await page.getByRole('button', { name: /search/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await waitForFiniteAnimations(page);

    const emptyStateResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(emptyStateResults.violations, 'Violations in empty Search Modal').toEqual([]);

    const combobox = dialog.getByRole('combobox');
    await combobox.fill('storage');
    await expect(dialog.getByRole('option').first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const queryResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(queryResults.violations, 'Violations in populated Search Modal').toEqual([]);
  });

  test('representative demo routes should have no detectable a11y violations', async ({ page }) => {
    for (const route of [
      '/demo/security-signal-forms',
      '/demo/storage',
      '/demo/openlayers',
      '/demo/browser-apis',
      '/demo/security',
    ]) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);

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
    await page.getByRole('button', { name: /entity store/i }).click();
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
});
