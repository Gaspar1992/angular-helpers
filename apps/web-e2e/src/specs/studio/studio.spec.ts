import { expect, test } from '@playwright/test';

test.describe('AI Studio (/studio)', () => {
  test('renders multi-pane workbench, opens Field Map and AI Field Report, and resizes sidebar via keyboard', async ({
    page,
  }) => {
    await page.goto('/studio');

    await expect(page.locator('main#main-content')).toBeVisible();
    await expect(page.locator('[data-pane-id]')).toHaveCount(2);

    const sidebarResizer = page.getByTestId('sidebar-resizer');
    await expect(sidebarResizer).toBeVisible();
    const before = Number(await sidebarResizer.getAttribute('aria-valuenow'));
    await sidebarResizer.focus();
    await page.keyboard.press('ArrowRight');
    const after = Number(await sidebarResizer.getAttribute('aria-valuenow'));
    expect(after).toBeGreaterThan(before);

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
