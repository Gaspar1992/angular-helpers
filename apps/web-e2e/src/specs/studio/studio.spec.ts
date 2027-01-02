import { expect, test } from '@playwright/test';

test.describe('AI Studio (/studio)', () => {
  test('renders multi-pane workbench, opens Field Map and AI Field Report, and resizes sidebar via keyboard', async ({
    page,
  }) => {
    await page.goto('/studio');

    await expect(page.locator('main#main-content')).toBeVisible();
    await expect(page.locator('[data-pane-id]')).toHaveCount(2);
    // Wait for Angular client hydration before sending keyboard events
    await expect(page.locator('footer[aria-label="Workbench status bar"]')).not.toContainText(
      'SSR',
    );

    const sidebarResizer = page.getByTestId('sidebar-resizer');
    await expect(sidebarResizer).toBeVisible();
    const before = Number(await sidebarResizer.getAttribute('aria-valuenow'));
    await sidebarResizer.focus();
    await sidebarResizer.press('ArrowRight');
    await expect(sidebarResizer).toHaveAttribute('aria-valuenow', String(before + 16));

    await page
      .getByRole('button', { name: /Field Map/i })
      .first()
      .click();
    await expect(page.locator('app-studio-map-pane')).toBeVisible();

    await page
      .getByRole('button', { name: /AI Field Report/i })
      .first()
      .click();
    await expect(page.locator('app-studio-form-pane')).toBeVisible();
  });
});
