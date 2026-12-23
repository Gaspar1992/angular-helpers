import { test, expect, type Locator } from '@playwright/test';

interface BadgeStyleSnapshot {
  backgroundColor: string;
  backgroundImage: string;
  color: string;
  gap: string;
  beforeContent: string;
  beforeBackgroundColor: string;
  beforeWidth: string;
  beforeHeight: string;
}

async function readBadgeStyles(locator: Locator): Promise<BadgeStyleSnapshot> {
  return locator.evaluate((el) => {
    const style = getComputedStyle(el);
    const beforeStyle = getComputedStyle(el, '::before');
    return {
      backgroundColor: style.backgroundColor,
      backgroundImage: style.backgroundImage,
      color: style.color,
      gap: style.gap,
      beforeContent: beforeStyle.content,
      beforeBackgroundColor: beforeStyle.backgroundColor,
      beforeWidth: beforeStyle.width,
      beforeHeight: beforeStyle.height,
    };
  });
}

function expectTranslucentSemanticBadge(styles: BadgeStyleSnapshot, label: string): void {
  expect(styles.backgroundColor, `${label} should not have a solid background-color fill`).toBe(
    'rgba(0, 0, 0, 0)',
  );
  expect(styles.backgroundImage, `${label} should use translucent linear-gradient fill`).toContain(
    'linear-gradient',
  );
  expect(
    Math.abs(Number.parseFloat(styles.gap) - 5.6),
    `${label} should use 0.35rem (5.6px) flex gap, got ${styles.gap}`,
  ).toBeLessThan(0.25);
  expect(styles.beforeContent, `${label} should render ::before status dot`).not.toBe('none');
  expect(styles.beforeWidth, `${label} ::before dot should be 4px wide`).toBe('4px');
  expect(styles.beforeHeight, `${label} ::before dot should be 4px tall`).toBe('4px');
  expect(
    styles.beforeBackgroundColor,
    `${label} ::before dot color should be distinct from pill background-color`,
  ).not.toBe(styles.backgroundColor);
  expect(
    styles.beforeBackgroundColor,
    `${label} ::before dot should have a visible non-transparent color`,
  ).not.toBe('rgba(0, 0, 0, 0)');
}

test.describe('Semantic Badge Visual Styles', () => {
  test('renders translucent pill and visible status dot on /docs/browser-web-apis', async ({
    page,
  }) => {
    await page.goto('/docs/browser-web-apis');
    const primaryBadge = page.locator('.badge.badge-primary').first();
    await expect(primaryBadge).toBeVisible();

    const styles = await readBadgeStyles(primaryBadge);
    expectTranslucentSemanticBadge(styles, '.badge.badge-primary on /docs/browser-web-apis');
  });

  test('renders translucent pills and visible status dots on /demo/browser-apis', async ({
    page,
  }) => {
    await page.goto('/demo/browser-apis');

    const infoBadge = page.locator('.badge.badge-info').first();
    const successBadge = page.locator('.badge.badge-success').first();
    await expect(infoBadge).toBeVisible();
    await expect(successBadge).toBeVisible();

    const infoStyles = await readBadgeStyles(infoBadge);
    const successStyles = await readBadgeStyles(successBadge);

    expectTranslucentSemanticBadge(infoStyles, '.badge.badge-info on /demo/browser-apis');
    expectTranslucentSemanticBadge(successStyles, '.badge.badge-success on /demo/browser-apis');
  });

  test('preserves compact badge-sm and badge-xs sizing on /demo/yjs', async ({ page }) => {
    await page.goto('/demo/yjs');

    const smBadge = page.locator('.badge.badge-sm').first();
    const xsBadge = page.locator('.badge.badge-xs').first();

    await expect(smBadge).toBeVisible();
    await expect(xsBadge).toBeVisible();

    const [smMetrics, xsMetrics] = await Promise.all([
      smBadge.evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          fontSize: Number.parseFloat(style.fontSize),
          paddingLeft: Number.parseFloat(style.paddingLeft),
        };
      }),
      xsBadge.evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          fontSize: Number.parseFloat(style.fontSize),
          paddingLeft: Number.parseFloat(style.paddingLeft),
        };
      }),
    ]);

    // Default .badge uses 0.65rem (10.4px) font-size and 0.75rem (12px) inline padding
    expect(smMetrics.fontSize).toBeLessThan(10.4);
    expect(smMetrics.paddingLeft).toBeLessThan(12);
    expect(xsMetrics.fontSize).toBeLessThan(smMetrics.fontSize);
    expect(xsMetrics.paddingLeft).toBeLessThan(smMetrics.paddingLeft);
  });

  test('preserves badge-outline utility overrides without status dot on /demo/security', async ({
    page,
  }) => {
    await page.goto('/demo/security');

    const outlineBadge = page.locator('.badge.badge-outline.text-primary').first();
    await expect(outlineBadge).toBeVisible();

    const styles = await outlineBadge.evaluate((el) => {
      const style = getComputedStyle(el);
      const beforeStyle = getComputedStyle(el, '::before');
      return {
        beforeDisplay: beforeStyle.display,
        color: style.color,
        borderColor: style.borderColor,
      };
    });

    expect(styles.beforeDisplay).toBe('none');
    expect(styles.color).not.toBe('rgba(0, 0, 0, 0)');
    expect(styles.borderColor).not.toBe('rgba(0, 0, 0, 0)');
  });
});
