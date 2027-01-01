import { expect, type Page } from '@playwright/test';

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

export const DUAL_THEMES = [
  { name: 'angular-helpers', preference: 'dark' },
  { name: 'angular-helpers-light', preference: 'light' },
] as const;

export type DualTheme = (typeof DUAL_THEMES)[number];

export async function waitForFiniteAnimations(page: Page, timeoutMs = 2_000): Promise<void> {
  await page.evaluate(async (maxWaitMs: number) => {
    await Promise.race([
      (async () => {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        const animations = document.getAnimations().filter((anim) => {
          if (anim.playState === 'paused' || anim.playState === 'idle') {
            return false;
          }
          const timing = anim.effect?.getTiming();
          return (
            timing !== undefined &&
            timing.iterations !== Infinity &&
            typeof timing.duration === 'number' &&
            Number.isFinite(timing.duration)
          );
        });
        await Promise.all(animations.map((anim) => anim.finished.catch(() => undefined)));
      })(),
      new Promise<void>((resolve) => setTimeout(resolve, maxWaitMs)),
    ]);
  }, timeoutMs);
}

export async function expectSingleBannerAndMain(page: Page, routeLabel: string): Promise<void> {
  await expect(page.getByRole('banner'), `Expected 1 banner on ${routeLabel}`).toHaveCount(1);
  await expect(page.getByRole('main'), `Expected 1 main on ${routeLabel}`).toHaveCount(1);
  await expect(
    page.getByRole('contentinfo'),
    `Expected 1 contentinfo on ${routeLabel}`,
  ).toHaveCount(1);
  const nestedMainCount = await page.locator('main main').count();
  expect(nestedMainCount, `Expected no nested <main> on ${routeLabel}`).toBe(0);
}

export async function applyThemePreference(page: Page, theme: DualTheme): Promise<void> {
  await page.addInitScript((pref: string) => {
    window.localStorage.setItem('ah-theme-preference', pref);
  }, theme.preference);
}

export async function expectActiveTheme(page: Page, themeName: string): Promise<void> {
  await expect
    .poll(async () => page.evaluate(() => document.documentElement.dataset['theme']))
    .toBe(themeName);
}
