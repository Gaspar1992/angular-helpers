import { test, expect, type Locator } from '@playwright/test';
import { waitForFiniteAnimations } from './a11y-helpers';

const BORDER_THEMES = ['angular-helpers-light', 'angular-helpers'] as const;

const ROUTE_CONTROL_CHECKS: ReadonlyArray<{
  route: string;
  selectors: readonly string[];
}> = [
  {
    route: '/',
    selectors: ['app-package-manager-switcher select', '[data-testid="package-copy-install"]'],
  },
  { route: '/es', selectors: ['[data-testid="es-package-copy-btn"]'] },
  { route: '/docs', selectors: ['app-package-manager-switcher select'] },
  {
    route: '/docs/ai',
    selectors: [
      '[data-testid="sidebar-quick-filter"]',
      '[data-testid="sidebar-toggle-fn"]',
      'button[title="Copy page as Markdown"]',
      '[data-testid="entry-point-filter-bar"] button[aria-pressed="false"]',
      'app-code-block .copy-btn',
    ],
  },
  {
    route: '/docs/api',
    selectors: [
      '[data-testid="api-explorer-search"]',
      '[data-testid="api-toggle-fn"]',
      '[data-testid="api-toggle-ssr"]',
      'label:has([data-testid="api-explorer-sort"])',
      '[data-testid="api-status-stable"]',
      '[role="group"][aria-label="Filter APIs by package"] button[aria-pressed="false"]',
      '[role="group"][aria-label="Filter APIs by symbol kind"] button[aria-pressed="false"]',
    ],
  },
  {
    route: '/docs/browser-web-apis',
    selectors: ['[data-testid="sidebar-toggle-exp"]'],
  },
  { route: '/blog', selectors: ['#blog-article-search'] },
  {
    route: '/demo/schematics',
    selectors: ['#ng-add-project', 'input[type="checkbox"].checkbox'],
  },
  { route: '/demo/core', selectors: ['#core-signal-query'] },
  { route: '/demo/testing', selectors: ['#testing-pathname-select'] },
  { route: '/demo/storage', selectors: ['#crypto-input'] },
  { route: '/demo/yjs', selectors: ['#yjs-doc-title', '#yjs-doc-body'] },
  { route: '/demo/browser-apis', selectors: ['#resize-demo-width'] },
  { route: '/demo/security', selectors: ['button.btn-secondary'] },
  { route: '/demo/worker-http', selectors: ['button.btn-secondary'] },
  {
    route: '/demo/ai',
    selectors: [
      '[data-testid="ai-chat-presets"] button',
      '[data-testid="ai-chat-input"]',
      '[data-testid="ai-schema-select"]',
    ],
  },
];

async function clickStopIfEnabled(button: Locator): Promise<void> {
  await button.evaluate((el) => {
    if (el instanceof HTMLButtonElement && !el.disabled) {
      el.click();
    }
  });
  await expect(button).toBeDisabled();
}

async function measureBorderContrast(target: Locator) {
  return target.evaluate((el) => {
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
}

async function measureTextContrast(target: Locator): Promise<number> {
  return target.evaluate((el) => {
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
    let cur: Element | null = el;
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

    const textColor = blend(toRgba(style.color), surface);
    const l1 = luminance(textColor);
    const l2 = luminance(surface);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  });
}

async function expectBorderContrast(target: Locator, label: string): Promise<void> {
  await expect(target, `Expected ${label} visible`).toBeVisible();
  await expect
    .poll(
      async () => {
        const metrics = await measureBorderContrast(target);
        return metrics.borderWidth === '1px' && metrics.borderStyle === 'solid'
          ? metrics.contrast
          : 0;
      },
      { message: `1px solid border contrast >= 3:1 on ${label}` },
    )
    .toBeGreaterThanOrEqual(3);
}

test.describe('Control Border Contrast — WCAG 2.2 SC 1.4.11 (>= 3:1)', () => {
  for (const theme of BORDER_THEMES) {
    for (const { route, selectors } of ROUTE_CONTROL_CHECKS) {
      test(`${route} (${theme}) interactive controls meet >= 3:1 border contrast`, async ({
        page,
      }) => {
        await page.goto(route);
        await page.evaluate((nextTheme) => {
          document.documentElement.setAttribute('data-theme', nextTheme);
        }, theme);
        await waitForFiniteAnimations(page);

        for (const selector of selectors) {
          const target = page.locator(selector).first();
          await expect(target, `Expected ${selector} visible on ${route}`).toBeVisible();

          const metrics = await measureBorderContrast(target);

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
      });
    }

    test(`/docs/ai (${theme}) mobile Pages button meets >= 3:1 border contrast`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/docs/ai');
      await page.evaluate((nextTheme) => {
        document.documentElement.setAttribute('data-theme', nextTheme);
      }, theme);
      await waitForFiniteAnimations(page);

      const pagesBtn = page.getByRole('button', { name: 'Pages' });
      await expect(pagesBtn, `Expected mobile Pages button visible on /docs/ai`).toBeVisible();

      const metrics = await measureBorderContrast(pagesBtn);

      expect(metrics.rootBorder, `--border token on /docs/ai (${theme})`).toBe('1px');
      expect(metrics.borderWidth, `border-width on mobile Pages button (${theme})`).toBe('1px');
      expect(metrics.borderStyle, `border-style on mobile Pages button (${theme})`).toBe('solid');
      expect(metrics.contrast, `contrast on mobile Pages button (${theme})`).toBeGreaterThanOrEqual(
        3,
      );
    });

    test(`/demo/ai (${theme}) active Stop buttons and context progressbar meet >= 3:1 border contrast`, async ({
      page,
    }) => {
      await page.goto('/demo/ai');
      await page.evaluate((nextTheme) => {
        document.documentElement.setAttribute('data-theme', nextTheme);
      }, theme);
      await waitForFiniteAnimations(page);

      // Trigger streaming chat so Stop button becomes enabled and context progressbar renders
      await page.locator('[data-testid="ai-chat-presets"] button').first().click();
      const chatStopBtn = page.locator('[data-testid="ai-chat-stop-btn"]');
      await expect(chatStopBtn).toBeEnabled();
      await expect
        .poll(
          async () => {
            const metrics = await measureBorderContrast(chatStopBtn);
            return metrics.borderWidth === '1px' && metrics.borderStyle === 'solid'
              ? metrics.contrast
              : 0;
          },
          { message: `contrast on active ai-chat-stop-btn (${theme})` },
        )
        .toBeGreaterThanOrEqual(3);
      const progressbar = page.locator(
        '[data-testid="ai-chat-context-meter"] [role="progressbar"]',
      );
      await expect(progressbar).toBeVisible();
      await clickStopIfEnabled(chatStopBtn);
      const progressMetrics = await measureBorderContrast(progressbar);
      expect(progressMetrics.borderWidth).toBe('1px');
      expect(progressMetrics.borderStyle).toBe('solid');
      expect(
        progressMetrics.contrast,
        `contrast on context progressbar track (${theme})`,
      ).toBeGreaterThanOrEqual(3);

      // Trigger structured JSON extraction so Stop button becomes enabled
      await page.locator('[data-testid="ai-structured-extract-btn"]').click();
      const structuredStopBtn = page.locator('[data-testid="ai-structured-stop-btn"]');
      await expect(structuredStopBtn).toBeEnabled();
      await expect
        .poll(
          async () => {
            const metrics = await measureBorderContrast(structuredStopBtn);
            return metrics.borderWidth === '1px' && metrics.borderStyle === 'solid'
              ? metrics.contrast
              : 0;
          },
          { message: `contrast on active ai-structured-stop-btn (${theme})` },
        )
        .toBeGreaterThanOrEqual(3);
      await clickStopIfEnabled(structuredStopBtn);
    });

    test(`/docs/ai (${theme}) code block copy button keeps >= 3:1 border contrast on hover`, async ({
      page,
    }) => {
      await page.goto('/docs/ai');
      await page.evaluate((nextTheme) => {
        document.documentElement.setAttribute('data-theme', nextTheme);
      }, theme);
      await waitForFiniteAnimations(page);

      const copyBtn = page.locator('app-code-block .copy-btn').first();
      await expectBorderContrast(copyBtn, `code-block .copy-btn resting (${theme})`);
      await copyBtn.hover();
      await waitForFiniteAnimations(page);
      await expectBorderContrast(copyBtn, `code-block .copy-btn hover (${theme})`);
    });

    test(`/docs/api (${theme}) error badges, active deprecated chip, and hover borders meet contrast`, async ({
      page,
    }) => {
      await page.goto('/docs/api?status=stable,experimental,deprecated');
      await page.evaluate((nextTheme) => {
        document.documentElement.setAttribute('data-theme', nextTheme);
      }, theme);
      await waitForFiniteAnimations(page);

      // Hovering an inactive toggle/chip should not drop below 3:1 border contrast
      const fnToggle = page.locator('[data-testid="api-toggle-fn"]');
      await fnToggle.hover();
      await waitForFiniteAnimations(page);
      await expectBorderContrast(fnToggle, `api-toggle-fn hover (${theme})`);

      // Deep-linked Deprecated status chip is active and meets SC 1.4.3 (>= 4.5:1) text contrast
      const deprecatedChip = page.locator('[data-testid="api-status-deprecated"]');
      await expect(deprecatedChip).toHaveAttribute('aria-pressed', 'true');
      await waitForFiniteAnimations(page);

      const deprecatedChipContrast = await measureTextContrast(deprecatedChip);
      expect(
        deprecatedChipContrast,
        `active Deprecated chip text contrast on /docs/api (${theme})`,
      ).toBeGreaterThanOrEqual(4.5);

      const depBadge = page.locator('[data-testid="api-card-deprecated-badge"]').first();
      if ((await depBadge.count()) > 0) {
        await expect(depBadge).toBeVisible();
        const depBadgeContrast = await measureTextContrast(depBadge);
        expect(
          depBadgeContrast,
          `DEP badge text contrast on /docs/api (${theme})`,
        ).toBeGreaterThanOrEqual(4.5);
      }

      // Filter to Directives so a directive badge is guaranteed visible on screen
      const directiveChip = page.locator('[data-testid="api-type-directive"]');
      if ((await directiveChip.count()) > 0) {
        await directiveChip.click();
        await waitForFiniteAnimations(page);
      }
      const directiveBadge = page
        .locator('[data-testid="api-card-symbol-kind"][data-symbol-kind="directive"]')
        .first();
      await expect(directiveBadge).toBeVisible();
      const directiveRestingContrast = await measureTextContrast(directiveBadge);
      expect(
        directiveRestingContrast,
        `directive badge resting text contrast on /docs/api (${theme})`,
      ).toBeGreaterThanOrEqual(4.5);

      // Hover parent API card and verify directive badge stays >= 4.5:1
      const directiveCard = directiveBadge.locator('xpath=ancestor::a[1]');
      await directiveCard.hover();
      await waitForFiniteAnimations(page);
      const directiveHoverContrast = await measureTextContrast(directiveBadge);
      expect(
        directiveHoverContrast,
        `directive badge card-hover text contrast on /docs/api (${theme})`,
      ).toBeGreaterThanOrEqual(4.5);
    });

    test(`search modal (${theme}) chips and enabled scroll buttons meet >= 3:1 border contrast`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/');
      await page.evaluate((nextTheme) => {
        document.documentElement.setAttribute('data-theme', nextTheme);
      }, theme);
      await waitForFiniteAnimations(page);

      await page.keyboard.press('Control+k');
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();

      const suggestionChip = dialog.getByTestId('search-modal-suggestion-chip').first();
      await expectBorderContrast(suggestionChip, `search suggestion chip (${theme})`);

      const input = dialog.getByRole('combobox');
      await input.fill('a');
      await waitForFiniteAnimations(page);

      const inactiveCategoryChip = dialog
        .locator('[data-testid="search-category-filters"] button[aria-pressed="false"]')
        .first();
      await expectBorderContrast(inactiveCategoryChip, `search category chip (${theme})`);

      const inactivePackageChip = dialog
        .locator('[data-testid="search-package-filters"] button[aria-pressed="false"]')
        .first();
      await expectBorderContrast(inactivePackageChip, `search package chip (${theme})`);

      const enabledScrollBtn = dialog
        .locator(
          '[data-testid="search-package-scroll-right"]:not([aria-disabled="true"]), [data-testid="search-category-scroll-right"]:not([aria-disabled="true"])',
        )
        .first();
      await expectBorderContrast(enabledScrollBtn, `search horizontal scroll button (${theme})`);
    });

    test(`/demo/ai (${theme}) desktop and mobile layout controls meet >= 3:1 border contrast`, async ({
      page,
    }) => {
      // Desktop controls
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto('/demo/ai');
      await page.evaluate((nextTheme) => {
        document.documentElement.setAttribute('data-theme', nextTheme);
      }, theme);
      await waitForFiniteAnimations(page);

      const docsLink = page.locator('[data-testid="demo-contextual-docs"]');
      await expectBorderContrast(docsLink, `.demo-action-link resting (${theme})`);
      await docsLink.hover();
      await waitForFiniteAnimations(page);
      await expectBorderContrast(docsLink, `.demo-action-link hover (${theme})`);

      const installBtn = page.locator('[data-testid="demo-contextual-install"]');
      await expectBorderContrast(installBtn, `.demo-action-install resting (${theme})`);
      await installBtn.hover();
      await waitForFiniteAnimations(page);
      await expectBorderContrast(installBtn, `.demo-action-install hover (${theme})`);

      await installBtn.click();
      const popoverClose = page.locator('.demo-install-popover__close');
      await expectBorderContrast(popoverClose, `.demo-install-popover__close (${theme})`);
      await popoverClose.click();

      // Mobile controls
      await page.setViewportSize({ width: 390, height: 844 });
      await waitForFiniteAnimations(page);

      const mobileSwitcher = page.locator('[data-testid="mobile-active-demo"]');
      await expectBorderContrast(mobileSwitcher, `.mobile-switcher__pill resting (${theme})`);
      await mobileSwitcher.hover();
      await waitForFiniteAnimations(page);
      await expectBorderContrast(mobileSwitcher, `.mobile-switcher__pill hover (${theme})`);

      const mobileInstall = page.locator('[data-testid="mobile-contextual-install"]');
      await expectBorderContrast(mobileInstall, `.mobile-utility__install resting (${theme})`);
      await mobileInstall.hover();
      await waitForFiniteAnimations(page);
      await expectBorderContrast(mobileInstall, `.mobile-utility__install hover (${theme})`);

      const mobileOverflow = page.locator('[data-testid="mobile-overflow-trigger"]');
      await expectBorderContrast(mobileOverflow, `.mobile-utility__overflow resting (${theme})`);
      await mobileOverflow.hover();
      await waitForFiniteAnimations(page);
      await expectBorderContrast(mobileOverflow, `.mobile-utility__overflow hover (${theme})`);

      await mobileSwitcher.click();
      const mobileSheetClose = page.locator('.mobile-sheet__close');
      await expectBorderContrast(mobileSheetClose, `.mobile-sheet__close (${theme})`);
      await mobileSheetClose.click();
    });
  }
});
