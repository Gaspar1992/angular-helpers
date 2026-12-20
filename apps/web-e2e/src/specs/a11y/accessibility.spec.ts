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
    for (const route of ['/demo/storage', '/demo/security', '/demo/browser-apis']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);

      const scanResults = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

      expect(scanResults.violations, `Violations on ${route}`).toEqual([]);
    }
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
        const demoHeader = document.querySelector<HTMLElement>('.demo-header');
        const mainRect = main?.getBoundingClientRect();
        const headerRect = demoHeader?.getBoundingClientRect();
        const scrollPaddingTop = parseFloat(
          getComputedStyle(document.documentElement).scrollPaddingTop,
        );
        return {
          activeId: active?.id ?? null,
          activeTag: active?.tagName ?? null,
          mainTop: mainRect?.top ?? -1,
          headerBottom: headerRect?.bottom ?? 0,
          scrollPaddingTop,
        };
      });

      expect(focusState.activeId, `Skip link target on ${route}`).toBe('main-content');
      expect(focusState.activeTag).toBe('MAIN');
      expect(focusState.scrollPaddingTop).toBeGreaterThanOrEqual(focusState.headerBottom);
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
    expect(asideCount).toBe(2);

    for (let i = 0; i < asideCount; i++) {
      await expect(asides.nth(i)).toHaveAttribute('inert', '');
    }

    const toggleBtn = page.getByRole('button', { name: 'Toggle sidebar' });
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
    // Tab until we reach #crypto-input
    const tabButton = page.getByRole('button', { name: /Entity Store/i });
    await tabButton.focus();
    await page.keyboard.press('Tab');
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
    await page.keyboard.press('Tab');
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
        const docsHeader = document.querySelector<HTMLElement>('app-docs-layout header');
        const mobileBottomNav = document.querySelector<HTMLElement>(
          'nav[aria-label="Mobile demo navigation"]',
        );

        const topObstruction = Math.max(
          navHeader ? navHeader.getBoundingClientRect().bottom : 0,
          demoHeader ? demoHeader.getBoundingClientRect().bottom : 0,
          docsHeader ? docsHeader.getBoundingClientRect().bottom : 0,
        );
        const bottomObstruction =
          mobileBottomNav && getComputedStyle(mobileBottomNav).display !== 'none'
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
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const codeScrollAfterRight = await codeBlockRegion.evaluate((el) => el.scrollLeft);
    expect(codeScrollAfterRight).toBeGreaterThan(0);

    // 2. Demo benchmark table: overflowing on mobile (375px), non-overflowing on wide desktop (1440px)
    await page.goto('/demo/worker-http-benchmark');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const demoTableContainer = page.locator('app-worker-http-benchmark .overflow-x-auto').first();
    await expect(demoTableContainer).toHaveAttribute('tabindex', '0');
    await expect(demoTableContainer).toHaveAttribute('role', 'region');

    await demoTableContainer.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const demoScrollAfterRight = await demoTableContainer.evaluate((el) => el.scrollLeft);
    expect(demoScrollAfterRight).toBeGreaterThan(0);

    // Resize to wide viewport where the benchmark table no longer overflows horizontally
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect
      .poll(async () => demoTableContainer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      .toBe(true);
    await expect(demoTableContainer).not.toHaveAttribute('tabindex', '0');
  });
});
