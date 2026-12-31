import { test, expect } from '@playwright/test';

test.describe('Docs navigation, blog, and search modal', () => {
  test('navigates to schematics docs page', async ({ page }) => {
    await page.goto('/docs/schematics/ng-add');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('ng-add');
  });

  test('renders blog index and navigates to a post', async ({ page }) => {
    await page.goto('/blog');
    const firstArticleLink = page.locator('article h2 a').first();
    await expect(firstArticleLink).toBeVisible();
    await firstArticleLink.click();
    await expect(page.locator('article header h1')).toBeVisible();
  });

  test('opens search modal with keyboard shortcut and closes with Escape', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('search-modal-suggestion-chip')).toHaveCount(6);
    await expect(dialog.getByTestId('search-modal-package-card')).toHaveCount(10);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('localizes search modal on /es with vector icons and untruncated package titles', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/es');
    await page.getByRole('button', { name: /Buscar/i }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('lang', 'es');
    await expect(dialog.getByRole('combobox')).toHaveAttribute(
      'placeholder',
      'Buscar funciones, servicios, métodos, demos...',
    );
    await expect(dialog.getByRole('heading', { name: 'Búsquedas sugeridas' })).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Explorar paquetes' })).toBeVisible();
    await expect(dialog.getByTestId('search-modal-suggestion-chip')).toHaveCount(6);

    const packageCards = dialog.getByTestId('search-modal-package-card');
    await expect(packageCards).toHaveCount(10);
    await expect(packageCards.locator('app-package-icon svg')).toHaveCount(10);

    const truncationCheck = await dialog
      .getByTestId('search-modal-package-title')
      .evaluateAll((els) =>
        els.map((el) => ({
          text: el.textContent?.trim() ?? '',
          truncated: el.scrollWidth > el.clientWidth,
        })),
      );
    expect(truncationCheck.length).toBe(10);
    expect(truncationCheck.filter((item) => item.truncated)).toEqual([]);

    const footerOverflows = await dialog
      .getByTestId('search-modal-footer')
      .evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(footerOverflows).toBe(false);
  });
});
