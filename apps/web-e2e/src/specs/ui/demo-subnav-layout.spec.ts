import { test, expect } from '@playwright/test';

test.describe('Demo Subnav Desktop Layout', () => {
  test('renders all nav items and compact action pills without overlap at 1024x768', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/demo/browser-apis');

    const demoHeader = page.locator('.demo-header');
    await expect(demoHeader).toBeVisible();

    const nav = demoHeader.locator('nav[aria-label="Demo sections"]');
    await expect(nav).toBeVisible();

    const navItems = nav.locator('.demo-nav-item');
    await expect(navItems).toHaveCount(8);

    const toolingButton = nav.getByRole('button', { name: 'Tooling' });
    const actionsStrip = demoHeader.locator('[data-install-popover-root]');
    await expect(toolingButton).toBeVisible();
    await expect(actionsStrip).toBeVisible();

    const [navOverflow, toolingBox, actionsBox] = await Promise.all([
      nav.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      })),
      toolingButton.boundingBox(),
      actionsStrip.boundingBox(),
    ]);

    expect(
      navOverflow.scrollWidth,
      `Demo nav should not overflow horizontally (scrollWidth=${navOverflow.scrollWidth}, clientWidth=${navOverflow.clientWidth})`,
    ).toBeLessThanOrEqual(navOverflow.clientWidth + 1);

    expect(toolingBox).not.toBeNull();
    expect(actionsBox).not.toBeNull();
    if (toolingBox && actionsBox) {
      expect(
        toolingBox.x + toolingBox.width,
        `Tooling button right edge (${toolingBox.x + toolingBox.width}) should sit clear of actions strip left edge (${actionsBox.x})`,
      ).toBeLessThanOrEqual(actionsBox.x);
    }

    // Secondary actions render icon-only below xl while Install keeps its text label
    const shareLink = actionsStrip.locator('[data-testid="share-linkedin"]');
    const copyBtn = actionsStrip.locator('[data-testid="share-copy-link"]');
    const docsLink = actionsStrip.locator('[data-testid="demo-contextual-docs"]');
    const installBtn = actionsStrip.locator('[data-testid="demo-contextual-install"]');

    await expect(shareLink.locator('[data-testid="share-linkedin-icon"]')).toBeVisible();
    await expect(shareLink.locator('span').first()).toBeHidden();
    await expect(copyBtn.locator('[data-testid="share-copy-icon"]')).toBeVisible();
    await expect(copyBtn.locator('span')).toBeHidden();
    await expect(docsLink.locator('svg')).toBeVisible();
    await expect(docsLink.locator('span')).toBeHidden();
    await expect(installBtn.locator('span')).toBeVisible();

    // Opening Tooling dropdown menu stays within viewport and its items are clickable
    await toolingButton.hover();
    const toolingMenu = demoHeader.locator('[role="menu"][aria-label="Tooling"]');
    await expect(toolingMenu).toBeVisible();

    const menuBox = await toolingMenu.boundingBox();
    expect(menuBox).not.toBeNull();
    if (menuBox) {
      expect(menuBox.x).toBeGreaterThanOrEqual(0);
      expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(1024);
    }

    const coreMenuItem = toolingMenu.getByRole('menuitem', { name: 'Core' });
    await expect(coreMenuItem).toBeVisible();
    await coreMenuItem.click();
    await expect(page).toHaveURL(/\/demo\/core$/);
  });

  test('renders full action labels without overlap at 1280x800', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/demo/browser-apis');

    const demoHeader = page.locator('.demo-header');
    await expect(demoHeader).toBeVisible();

    const nav = demoHeader.locator('nav[aria-label="Demo sections"]');
    const toolingButton = nav.getByRole('button', { name: 'Tooling' });
    const actionsStrip = demoHeader.locator('[data-install-popover-root]');

    const [navOverflow, toolingBox, actionsBox] = await Promise.all([
      nav.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      })),
      toolingButton.boundingBox(),
      actionsStrip.boundingBox(),
    ]);

    expect(navOverflow.scrollWidth).toBeLessThanOrEqual(navOverflow.clientWidth + 1);
    expect(toolingBox).not.toBeNull();
    expect(actionsBox).not.toBeNull();
    if (toolingBox && actionsBox) {
      expect(toolingBox.x + toolingBox.width).toBeLessThanOrEqual(actionsBox.x);
    }

    // All four action labels are visible at xl (1280px)
    await expect(actionsStrip.locator('[data-testid="share-linkedin"] span').first()).toBeVisible();
    await expect(actionsStrip.locator('[data-testid="share-copy-link"] span')).toBeVisible();
    await expect(actionsStrip.locator('[data-testid="demo-contextual-docs"] span')).toBeVisible();
    await expect(
      actionsStrip.locator('[data-testid="demo-contextual-install"] span'),
    ).toBeVisible();
  });
});
