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

      const complementaryNames = await page
        .locator('aside')
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label') ?? ''));
      expect(complementaryNames.length, `Expected 2 <aside> landmarks on ${route}`).toBe(2);
      expect(complementaryNames[0]).toBe('Libraries');
      expect(complementaryNames[1].trim().length).toBeGreaterThan(0);
      expect(new Set(complementaryNames).size).toBe(complementaryNames.length);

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
    for (const route of ['/demo/storage', '/demo/security', '/demo/browser-apis']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);
      await expectSingleBannerAndMain(page, route);

      const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

      expect(scanResults.violations, `Violations on ${route}`).toEqual([]);
    }
  });
});
