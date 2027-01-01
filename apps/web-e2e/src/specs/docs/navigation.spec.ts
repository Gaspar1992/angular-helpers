import { expect, test } from '@playwright/test';
import { DocsPage } from '../../pages/docs.page';

test.describe('Documentation Navigation', () => {
  test('should load docs overview section', async ({ page }) => {
    const docsPage = new DocsPage(page);
    await docsPage.goto();
    await docsPage.expectLoaded();
  });

  test('should not allow document scroll below the docs shell when scrolling sidebar or main content', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 950 });
    await page.goto('/docs/ai');
    await page.waitForSelector('main#main-content');
    await page.waitForSelector('a[data-testid="heading-permalink"]');

    const initialMetrics = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      scrollY: window.scrollY,
    }));
    expect(initialMetrics.scrollHeight).toBeLessThanOrEqual(initialMetrics.innerHeight);
    expect(initialMetrics.scrollY).toBe(0);

    // Scroll both sidebar and main content to the bottom
    await page.evaluate(() => {
      const aside = document.querySelector('app-docs-layout aside');
      const scrollContainer = document.querySelector('[data-testid="docs-scroll-container"]');
      if (aside) aside.scrollTop = aside.scrollHeight;
      if (scrollContainer) scrollContainer.scrollTop = scrollContainer.scrollHeight;
    });

    // Attempt to scroll the window further down
    await page.mouse.move(700, 500);
    await page.mouse.wheel(0, 1200);
    await page.waitForTimeout(100);

    const afterScrollMetrics = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
      scrollY: window.scrollY,
    }));
    expect(afterScrollMetrics.scrollHeight).toBeLessThanOrEqual(afterScrollMetrics.innerHeight);
    expect(afterScrollMetrics.scrollY).toBe(0);
  });
});
