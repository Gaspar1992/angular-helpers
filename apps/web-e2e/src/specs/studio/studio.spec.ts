import { expect, test } from '@playwright/test';

test.describe('AI Studio (/studio)', () => {
  test('renders multi-pane workbench, switches Activity Bar to AI Chats, opens views, and resizes sidebar via keyboard', async ({
    page,
  }) => {
    await page.goto('/studio');

    await expect(page.locator('main#main-content')).toBeVisible();
    await expect(page.locator('[data-pane-id]')).toHaveCount(2);
    // Wait for Angular client hydration before sending keyboard events
    await expect(page.locator('footer[aria-label="Workbench status bar"]')).not.toContainText(
      'SSR',
    );

    // Resize sidebar via keyboard
    const sidebarResizer = page.getByTestId('sidebar-resizer');
    await expect(sidebarResizer).toBeVisible();
    const before = Number(await sidebarResizer.getAttribute('aria-valuenow'));
    await sidebarResizer.focus();
    await sidebarResizer.press('ArrowRight');
    await expect(sidebarResizer).toHaveAttribute('aria-valuenow', String(before + 16));

    // Switch Activity Bar: Chats -> Docs -> Items
    await page.getByTestId('activity-chats').click();
    await expect(page.locator('#studio-explorer-sidebar app-studio-ai-pane')).toBeVisible();
    await page.getByTestId('new-chat-thread').click();
    await expect(page.getByRole('button', { name: 'Chat 2', exact: true })).toBeVisible();

    await page.getByTestId('activity-docs').click();
    await expect(page.locator('#studio-docs-filter')).toBeVisible();
    await page.locator('#studio-docs-filter').fill('clipboard');
    await expect(page.locator('#studio-explorer-sidebar [data-doc-section]').first()).toBeVisible();
    await page.getByRole('button', { name: 'Overview', exact: true }).first().click();
    await expect(page.locator('app-studio-docs-viewer-pane')).toBeVisible();
    await page.locator('#studio-explorer-sidebar button[title="Run live demo"]').first().click();
    await expect(page.locator('app-studio-demo-pane')).toBeVisible();

    await page.getByTestId('activity-explorer').click();
    await expect(page.getByRole('button', { name: /Field Map/i }).first()).toBeVisible();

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

    // Quick Open command palette: Escape and outside click dismiss
    await page.getByTestId('studio-quick-open-trigger').click();
    await expect(page.getByTestId('studio-quick-open-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('studio-quick-open-dialog')).toBeHidden();

    await page.getByTestId('studio-quick-open-trigger').click();
    await expect(page.getByTestId('studio-quick-open-dialog')).toBeVisible();
    await page.mouse.click(10, 10);
    await expect(page.getByTestId('studio-quick-open-dialog')).toBeHidden();

    await page.getByTestId('studio-quick-open-trigger').click();
    await expect(page.getByTestId('studio-quick-open-dialog')).toBeVisible();
    await page.getByTestId('studio-quick-open-input').fill('openlayers overview');
    await page.getByTestId('studio-quick-open-input').press('Enter');
    await expect(page.getByTestId('studio-quick-open-dialog')).toBeHidden();
    await expect(
      page
        .locator('app-studio-docs-viewer-pane')
        .filter({ hasText: '@angular-helpers/openlayers' }),
    ).toBeVisible();
  });
});
