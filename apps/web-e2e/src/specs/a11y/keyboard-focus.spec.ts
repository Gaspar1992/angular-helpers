import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { WCAG_TAGS, waitForFiniteAnimations } from './a11y-helpers';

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

  test('overflowing AI chat transcript is keyboard-focusable and scrollable on /demo/ai and /docs/ai/inject-chat', async ({
    page,
  }) => {
    for (const route of ['/demo/ai', '/docs/ai/inject-chat']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await waitForFiniteAnimations(page);

      if (route.startsWith('/docs/')) {
        const liveDemoTab = page.getByRole('tab', { name: /Live Demo/i }).first();
        if (await liveDemoTab.count()) {
          await liveDemoTab.click();
        }
      }

      const chatContainer = page.locator('[data-testid="ai-chat-messages"]').first();
      await expect(chatContainer).toBeVisible();
      await expect(chatContainer).not.toHaveAttribute('aria-live', /.+/);

      // Initially short seeded thread should not create an empty tab stop
      const initialOverflow = await chatContainer.evaluate(
        (el) => el.scrollHeight > el.clientHeight + 1,
      );
      if (!initialOverflow) {
        await expect(chatContainer).not.toHaveAttribute('tabindex', /.*/);
        await expect(chatContainer).not.toHaveAttribute('role', /.*/);
      }

      // Send presets until the chat transcript overflows max-h-[420px]
      const presetButtons = page.locator('[data-testid="ai-chat-presets"] button');
      const stopBtn = page.locator('[data-testid="ai-chat-stop-btn"]').first();
      const userMessages = page.locator('[data-testid="ai-chat-user-message"]');
      const presetCount = await presetButtons.count();
      expect(presetCount).toBeGreaterThanOrEqual(2);

      for (let round = 0; round < 5; round++) {
        const isOverflowing = await chatContainer.evaluate(
          (el) => el.scrollHeight > el.clientHeight + 1,
        );
        if (isOverflowing) {
          break;
        }
        const prevCount = await userMessages.count();
        const btn = presetButtons.nth(round % presetCount);
        await expect(btn).toBeEnabled();
        await btn.click();
        await expect.poll(() => userMessages.count()).toBeGreaterThan(prevCount);
        await expect(stopBtn).toBeDisabled({ timeout: 15_000 });
      }

      await expect
        .poll(() => chatContainer.evaluate((el) => el.scrollHeight > el.clientHeight + 1))
        .toBe(true);
      await expect(chatContainer).toHaveAttribute('tabindex', '0');
      await expect(chatContainer).toHaveAttribute('role', 'region');
      await expect(chatContainer).toHaveAttribute('aria-label', 'Streaming chat conversation');

      // Tab from the last preset button to focus the chat transcript with visible focus ring
      const lastPreset = presetButtons.last();
      await lastPreset.focus();
      await page.keyboard.press('Tab');
      await expect(chatContainer).toBeFocused();

      const focusStyles = await chatContainer.evaluate((el) => {
        const computed = getComputedStyle(el);
        return {
          matchesFocusVisible: el.matches(':focus-visible'),
          outlineStyle: computed.outlineStyle,
          outlineWidth: parseFloat(computed.outlineWidth),
        };
      });
      expect(focusStyles.matchesFocusVisible, `focus-visible on ${route}`).toBe(true);
      expect(focusStyles.outlineStyle, `outlineStyle on ${route}`).not.toBe('none');
      expect(focusStyles.outlineWidth, `outlineWidth on ${route}`).toBeGreaterThanOrEqual(2);

      // Scroll up with PageUp and back down with ArrowDown
      const bottomScrollTop = await chatContainer.evaluate((el) => el.scrollTop);
      expect(bottomScrollTop).toBeGreaterThan(0);

      await page.keyboard.press('PageUp');
      await expect
        .poll(() => chatContainer.evaluate((el) => el.scrollTop))
        .toBeLessThan(bottomScrollTop);

      const midScrollTop = await chatContainer.evaluate((el) => el.scrollTop);
      await page.keyboard.press('ArrowDown');
      await expect
        .poll(() => chatContainer.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(midScrollTop);

      // Clearing the chat removes tabindex, role, and aria-label
      const clearBtn = page.locator('[data-testid="ai-chat-clear-btn"]').first();
      await clearBtn.click();
      await expect(chatContainer).not.toHaveAttribute('tabindex', /.*/);
      await expect(chatContainer).not.toHaveAttribute('role', /.*/);
      await expect(chatContainer).not.toHaveAttribute('aria-label', /.*/);
    }
  });

  async function assertKeyboardScrollableRegion(
    page: import('@playwright/test').Page,
    container: import('@playwright/test').Locator,
    expectedLabel: string,
    previousFocusable: import('@playwright/test').Locator,
  ): Promise<void> {
    await expect(container).toBeVisible();
    await expect
      .poll(() => container.evaluate((el) => el.scrollHeight > el.clientHeight + 1))
      .toBe(true);
    await expect(container).toHaveAttribute('tabindex', '0');
    await expect(container).toHaveAttribute('role', 'region');
    await expect(container).toHaveAttribute('aria-label', expectedLabel);

    // Tab from the preceding interactive control into the overflowing pane
    await previousFocusable.focus();
    await page.keyboard.press('Tab');
    await expect(container).toBeFocused();

    const focusStyles = await container.evaluate((el) => {
      const computed = getComputedStyle(el);
      return {
        matchesFocusVisible: el.matches(':focus-visible'),
        outlineStyle: computed.outlineStyle,
        outlineWidth: parseFloat(computed.outlineWidth),
      };
    });
    expect(focusStyles.matchesFocusVisible, `focus-visible on "${expectedLabel}"`).toBe(true);
    expect(focusStyles.outlineStyle, `outlineStyle on "${expectedLabel}"`).not.toBe('none');
    expect(focusStyles.outlineWidth, `outlineWidth on "${expectedLabel}"`).toBeGreaterThanOrEqual(
      2,
    );

    const waitForScrollSettle = async (): Promise<number> => {
      let prev = await container.evaluate((el) => el.scrollTop);
      let stableChecks = 0;
      for (let i = 0; i < 25; i++) {
        await page.waitForTimeout(80);
        const next = await container.evaluate((el) => el.scrollTop);
        if (next === prev) {
          stableChecks++;
          if (stableChecks >= 2) {
            return next;
          }
        } else {
          stableChecks = 0;
          prev = next;
        }
      }
      return prev;
    };

    // Reset to top, then verify ArrowDown, PageDown, ArrowUp, and PageUp keyboard scrolling
    await container.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect.poll(() => container.evaluate((el) => el.scrollTop)).toBe(0);

    await page.keyboard.press('ArrowDown');
    await expect.poll(() => container.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    const afterArrowDown = await waitForScrollSettle();

    await page.keyboard.press('PageDown');
    await expect
      .poll(() => container.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(afterArrowDown);
    const afterPageDown = await waitForScrollSettle();

    await page.keyboard.press('ArrowUp');
    await expect.poll(() => container.evaluate((el) => el.scrollTop)).toBeLessThan(afterPageDown);
    const afterArrowUp = await waitForScrollSettle();

    await page.keyboard.press('PageUp');
    await expect.poll(() => container.evaluate((el) => el.scrollTop)).toBeLessThan(afterArrowUp);
  }

  test('overflowing security demo logs and WebAuthn output are keyboard-focusable and scrollable', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const longPayload = new Uint8Array(640).fill(65).buffer;
      const mockCredential = {
        id: 'cred-' + 'x'.repeat(120),
        rawId: longPayload,
        type: 'public-key',
        authenticatorAttachment: 'platform',
        response: {
          clientDataJSON: longPayload,
          attestationObject: longPayload,
          getTransports: () => ['internal', 'hybrid'],
        },
        getClientExtensionResults: () => ({}),
      };
      class MockPublicKeyCredential {
        static isUserVerifyingPlatformAuthenticatorAvailable(): Promise<boolean> {
          return Promise.resolve(true);
        }
      }
      Object.defineProperty(window, 'PublicKeyCredential', {
        configurable: true,
        value: MockPublicKeyCredential,
      });
      Object.defineProperty(navigator, 'credentials', {
        configurable: true,
        value: {
          create: () => Promise.resolve(mockCredential),
          get: () => Promise.resolve(mockCredential),
        },
      });
    });

    await page.goto('/demo/security');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const registerBtn = page.locator('[data-testid="webauthn-register-btn"]');
    const authBtn = page.locator('[data-testid="webauthn-authenticate-btn"]');
    await registerBtn.click();

    const webAuthnPre = page.locator('[data-testid="webauthn-result"] pre');
    await assertKeyboardScrollableRegion(page, webAuthnPre, 'WebAuthn credential output', authBtn);

    // Initially short Security Activity Log should omit tabindex, role, and aria-label
    const logContainer = page.locator('section .svc-result.overflow-y-auto').last();
    await expect(logContainer).toBeVisible();
    const initialOverflow = await logContainer.evaluate(
      (el) => el.scrollHeight > el.clientHeight + 1,
    );
    if (!initialOverflow) {
      await expect(logContainer).not.toHaveAttribute('tabindex', /.*/);
      await expect(logContainer).not.toHaveAttribute('role', /.*/);
      await expect(logContainer).not.toHaveAttribute('aria-label', /.*/);
    }

    // Trigger additional WebAuthn registrations so the Security Activity Log overflows max-h-[500px]
    for (let i = 0; i < 6; i++) {
      await registerBtn.click();
      await expect(registerBtn).toBeEnabled();
    }

    const clearHistoryBtn = page.getByRole('button', { name: 'Clear History' });
    await assertKeyboardScrollableRegion(
      page,
      logContainer,
      'Security activity log',
      clearHistoryBtn,
    );
  });

  test('overflowing security-utilities audit log is keyboard-focusable and scrollable', async ({
    page,
  }) => {
    await page.goto('/demo/security-utilities');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const generateBtn = page.locator('[data-testid="csrf-generate"]');
    await generateBtn.click();

    const auditLog = page.locator('[data-testid="log-card"] .svc-result');
    await expect(auditLog).toBeVisible();
    await expect(auditLog).not.toHaveAttribute('tabindex', /.*/);
    await expect(auditLog).not.toHaveAttribute('role', /.*/);
    await expect(auditLog).not.toHaveAttribute('aria-label', /.*/);

    for (let i = 0; i < 12; i++) {
      await generateBtn.click();
    }

    const wipeLogsBtn = page.locator('[data-testid="log-clear"]');
    await assertKeyboardScrollableRegion(page, auditLog, 'System event audit log', wipeLogsBtn);
  });

  test('overflowing worker-http response payload and activity log are keyboard-focusable and scrollable', async ({
    page,
  }) => {
    const largePayload = Object.fromEntries(
      Array.from({ length: 40 }, (_, index) => [
        `field_${index + 1}`,
        `Worker HTTP serialized payload entry ${index + 1}`,
      ]),
    );

    await page.route('https://jsonplaceholder.typicode.com/users/1', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(largePayload),
      });
    });
    await page.route('https://jsonplaceholder.typicode.com/todos/1', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: 1, title: 'Sample todo', completed: false }),
      });
    });

    await page.goto('/demo/worker-http');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const getUsersBtn = page.getByRole('button', { name: 'GET /users/1' });
    await getUsersBtn.click();

    const responsePane = page.locator('app-worker-http-backend-card .mono-block.overflow-auto');
    await assertKeyboardScrollableRegion(
      page,
      responsePane,
      'Worker HTTP response payload',
      getUsersBtn,
    );

    // Populate the Worker HTTP Activity Log until it overflows max-h-80
    const getTodosBtn = page.getByRole('button', { name: 'GET /todos/1' });
    for (let i = 0; i < 9; i++) {
      await (i % 2 === 0 ? getTodosBtn : getUsersBtn).click();
      await expect(getUsersBtn).toBeEnabled({ timeout: 15_000 });
    }

    const activityLog = page.locator('section[aria-label="Activity log"] .max-h-80');
    const clearLogsBtn = page.getByRole('button', { name: 'Clear Logs' });
    await assertKeyboardScrollableRegion(
      page,
      activityLog,
      'Worker HTTP activity log',
      clearLogsBtn,
    );
  });

  test('overflowing browser-apis media device lists, broadcast channel, and SSE logs are keyboard-focusable and scrollable', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const makeDevices = (kind: 'audioinput' | 'videoinput', prefix: string) =>
        Array.from({ length: 10 }, (_, idx) => ({
          deviceId: `${kind}-${idx + 1}`,
          groupId: `group-${idx + 1}`,
          kind,
          label: `${prefix} Device ${idx + 1}`,
          toJSON: () => ({}),
        }));

      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          enumerateDevices: () =>
            Promise.resolve([
              ...makeDevices('audioinput', 'Studio Microphone'),
              ...makeDevices('videoinput', '4K Camera'),
            ]),
        },
      });

      const win = window as unknown as {
        __emitSseMessage?: (data: string) => void;
      };
      class MockEventSource extends EventTarget {
        onmessage: ((event: MessageEvent) => void) | null = null;
        onerror: ((event: Event) => void) | null = null;
        onopen: ((event: Event) => void) | null = null;
        readyState = 1;
        readonly url: string;
        constructor(url: string) {
          super();
          this.url = url;
          win.__emitSseMessage = (data: string) => {
            const evt = new MessageEvent('message', { data });
            this.onmessage?.(evt);
            this.dispatchEvent(evt);
          };
        }
        close(): void {
          this.readyState = 2;
        }
      }
      Object.defineProperty(window, 'EventSource', {
        configurable: true,
        writable: true,
        value: MockEventSource,
      });
    });

    await page.goto('/demo/browser-apis');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    // Media tab: Audio input devices & Video input devices
    await page.locator('#tab-media').click();
    const scanDevicesBtn = page.getByRole('button', { name: 'Scan Devices' });
    await expect(scanDevicesBtn).toBeVisible();
    await scanDevicesBtn.click();

    const mediaLists = page.locator('app-media-devices-demo .svc-result.max-h-48');
    await expect(mediaLists).toHaveCount(2);
    const audioList = mediaLists.nth(0);
    const videoList = mediaLists.nth(1);

    await assertKeyboardScrollableRegion(page, audioList, 'Audio input devices', scanDevicesBtn);
    await assertKeyboardScrollableRegion(page, videoList, 'Video input devices', audioList);

    // Realtime tab: Broadcast Channel & Server-Sent Events
    await page.locator('#tab-realtime').click();
    const broadcastClearBtn = page
      .locator('app-broadcast-channel-demo')
      .getByRole('button', { name: 'Clear' });
    await expect(broadcastClearBtn).toBeVisible();

    await page.evaluate(async () => {
      const sender = new BroadcastChannel('demo-channel');
      for (let i = 1; i <= 10; i++) {
        sender.postMessage(`Broadcast payload message #${i}`);
        await new Promise((resolve) => setTimeout(resolve, 4));
      }
      sender.close();
    });

    const broadcastLog = page.locator('app-broadcast-channel-demo .svc-result.max-h-48');
    await assertKeyboardScrollableRegion(
      page,
      broadcastLog,
      'Broadcast Channel inbound messages',
      broadcastClearBtn,
    );

    const sseCard = page.locator('app-server-sent-events-demo');
    const sseInput = sseCard.locator('#sse-endpoint-url');
    await sseInput.fill('https://example.test/events');
    const connectBtn = sseCard.getByRole('button', { name: 'Connect to Stream' });
    const disconnectBtn = sseCard.getByRole('button', { name: 'Disconnect' });
    await connectBtn.click();

    await page.evaluate(async () => {
      const win = window as unknown as { __emitSseMessage?: (data: string) => void };
      for (let i = 1; i <= 10; i++) {
        win.__emitSseMessage?.(`Server-Sent Event payload #${i}`);
        await new Promise((resolve) => setTimeout(resolve, 4));
      }
    });

    const sseLog = page.locator('app-server-sent-events-demo .svc-result.max-h-48');
    await assertKeyboardScrollableRegion(
      page,
      sseLog,
      'Server-Sent Events inbound log',
      disconnectBtn,
    );
  });

  test('dismissing global announcement and Spanish orientation banners hands focus to the next banner or #main-content', async ({
    page,
  }) => {
    // 1. With ?utm_content=es, dismissing the release banner reveals the Spanish orientation banner and focuses inside it
    await page.goto('/?utm_content=es');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const releaseDismissBtn = page.locator('app-release-announcement-banner button').first();
    await expect(releaseDismissBtn).toBeVisible();
    await releaseDismissBtn.focus();
    await expect(releaseDismissBtn).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(releaseDismissBtn).toBeHidden();

    const spanishBanner = page.locator('[data-testid="spanish-orientation-banner"]');
    await expect(spanishBanner).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() =>
          Boolean(document.activeElement?.closest('[data-testid="spanish-orientation-banner"]')),
        ),
      )
      .toBe(true);

    // Dismissing the Spanish orientation banner moves focus to #main-content (never document.body)
    const spanishDismissBtn = spanishBanner.locator('button[aria-label="Cerrar aviso en español"]');
    await spanishDismissBtn.focus();
    await page.keyboard.press('Enter');
    await expect(spanishBanner).toBeHidden();

    await expect
      .poll(() =>
        page.evaluate(() => ({
          id: document.activeElement?.id ?? null,
          tag: document.activeElement?.tagName ?? null,
        })),
      )
      .toEqual({ id: 'main-content', tag: 'MAIN' });

    // 2. When no secondary banner is queued, dismissing the release banner moves focus straight to #main-content
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    await expect(releaseDismissBtn).toBeVisible();
    await releaseDismissBtn.focus();
    await page.keyboard.press('Enter');
    await expect(releaseDismissBtn).toBeHidden();

    await expect
      .poll(() =>
        page.evaluate(() => ({
          id: document.activeElement?.id ?? null,
          tag: document.activeElement?.tagName ?? null,
        })),
      )
      .toEqual({ id: 'main-content', tag: 'MAIN' });
  });

  test('AI playground buttons preserve keyboard focus via aria-disabled and hand focus off when unmounting', async ({
    page,
  }) => {
    // Ensure deterministic fallback provider execution regardless of Chromium built-in AI flags
    await page.addInitScript(() => {
      for (const api of [
        'LanguageModel',
        'Summarizer',
        'Translator',
        'LanguageDetector',
        'Writer',
        'Rewriter',
      ]) {
        Object.defineProperty(window, api, {
          value: undefined,
          configurable: true,
          writable: true,
        });
      }
    });

    await page.goto('/demo/ai');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    // Clearing the streaming chat keeps focus on Clear with aria-disabled="true" (never native disabled)
    const clearBtn = page.locator('[data-testid="ai-chat-clear-btn"]').first();
    await expect(clearBtn).toBeVisible();
    await clearBtn.focus();
    await page.keyboard.press('Enter');

    await expect(clearBtn).toHaveAttribute('aria-disabled', 'true');
    await expect(clearBtn).not.toHaveAttribute('disabled', /.*/);
    await expect(clearBtn).toBeFocused();

    // Forms tab: streaming autofill preview and discarding/reverting hands focus off without dropping to body
    await page.locator('#ai-tab-forms').click();
    const autofillBtn = page.locator('[data-testid="ai-forms-autofill-btn"]');
    await expect(autofillBtn).toBeVisible();
    await autofillBtn.focus();
    await page.keyboard.press('Enter');

    const applyBtn = page.locator('[data-testid="ai-forms-apply-btn"]');
    await expect(applyBtn).toBeVisible({ timeout: 15_000 });
    await applyBtn.focus();
    await page.keyboard.press('Enter');

    const revertBtn = page.locator('[data-testid="ai-forms-revert-btn"]');
    await expect(revertBtn).toBeVisible();
    await revertBtn.focus();
    await page.keyboard.press('Enter');
    await expect(revertBtn).toBeHidden();
    await expect(autofillBtn).toBeFocused();

    const discardBtn = page.locator('[data-testid="ai-forms-discard-btn"]');
    await expect(discardBtn).toBeVisible();
    await discardBtn.focus();
    await page.keyboard.press('Enter');
    await expect(discardBtn).toBeHidden();
    await expect(autofillBtn).toBeFocused();
  });

  test('disconnecting Yjs awareness peers hands focus to the next peer Disconnect button and then Simulate Join', async ({
    page,
  }) => {
    await page.goto('/demo/yjs');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await waitForFiniteAnimations(page);

    const simulateJoinBtn = page.locator('[data-testid="yjs-simulate-join-btn"]');
    await expect(simulateJoinBtn).toBeVisible();
    await simulateJoinBtn.click();
    await simulateJoinBtn.click();

    const disconnectBtns = page.locator('[data-testid="yjs-disconnect-peer-btn"]');
    await expect(disconnectBtns).toHaveCount(2);

    // Disconnecting peer 1 via Enter moves focus to the remaining peer's Disconnect button
    await disconnectBtns.first().focus();
    await page.keyboard.press('Enter');
    await expect(disconnectBtns).toHaveCount(1);
    await expect(disconnectBtns.first()).toBeFocused();

    // Disconnecting the final peer via Enter moves focus to Simulate Join
    await page.keyboard.press('Enter');
    await expect(disconnectBtns).toHaveCount(0);
    await expect(simulateJoinBtn).toBeFocused();
  });
});
