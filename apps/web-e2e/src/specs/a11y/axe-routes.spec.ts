import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { HomePage } from '../../pages/home.page';
import { DocsPage } from '../../pages/docs.page';
import { WCAG_TAGS, expectSingleBannerAndMain, waitForFiniteAnimations } from './a11y-helpers';

const SECONDARY_DOCS_ROUTES = ['/docs/storage', '/docs/browser-web-apis/clipboard'] as const;

const REPRESENTATIVE_DEMO_ROUTES = [
  '/demo/security-utilities',
  '/demo/worker-http',
  '/demo/security-signal-forms',
  '/demo/storage',
  '/demo/openlayers',
  '/demo/browser-apis',
  '/demo/security',
] as const;

test.describe('Accessibility Audits — Core, Docs, Blog & Demo Routes (WCAG 2.2 AA)', () => {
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

  for (const route of SECONDARY_DOCS_ROUTES) {
    test(`secondary docs page ${route} should have no detectable a11y violations`, async ({
      page,
    }) => {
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
    });
  }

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

  for (const route of REPRESENTATIVE_DEMO_ROUTES) {
    test(`representative demo route ${route} should have no detectable a11y violations`, async ({
      page,
    }) => {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);
      await expectSingleBannerAndMain(page, route);

      const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

      expect(scanResults.violations, `Violations on ${route}`).toEqual([]);
    });
  }
});
