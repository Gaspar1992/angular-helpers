import { test, expect } from '@playwright/test';
import { waitForFiniteAnimations } from './a11y-helpers';

const GRADIENT_ROUTES = [
  '/',
  '/demo',
  '/demo/browser-apis',
  '/demo/security',
  '/demo/openlayers',
  '/demo/core',
  '/demo/testing',
  '/demo/schematics',
  '/demo/storage',
  '/demo/worker-http',
  '/demo/yjs',
] as const;

const GRADIENT_THEMES = [
  { preference: 'light', daisyTheme: 'angular-helpers-light' },
  { preference: 'dark', daisyTheme: 'angular-helpers' },
] as const;

test.describe('Gradient-Clipped Display Headings & Forced-Colors Contrast (WCAG 2.2 AA)', () => {
  for (const theme of GRADIENT_THEMES) {
    for (const route of GRADIENT_ROUTES) {
      test(`${route} (${theme.daisyTheme}) gradient-clipped headings and stats maintain WCAG contrast`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.addInitScript((pref) => {
          window.localStorage.setItem('ah-theme-preference', pref);
        }, theme.preference);

        await page.goto(route);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme.daisyTheme);

        if (route === '/') {
          // Scroll through deferred Home sections so #packages-title and #cta-title hydrate
          await page.evaluate(async () => {
            const totalHeight = document.body.scrollHeight;
            for (let y = 0; y <= totalHeight; y += 600) {
              window.scrollTo(0, y);
              await new Promise((r) => setTimeout(r, 80));
            }
            window.scrollTo(0, 0);
          });
          await expect(page.locator('#packages-title')).toBeVisible();
          await expect(page.locator('#cta-title')).toBeVisible();
        }

        await waitForFiniteAnimations(page);

        const gradientAudit = await page.evaluate(() => {
          type Rgba = [number, number, number, number];
          const canvas = document.createElement('canvas');
          canvas.width = 1;
          canvas.height = 1;
          const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

          const toRgba = (colorStr: string): Rgba | null => {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = 'rgba(0, 0, 0, 0)';
            ctx.fillStyle = colorStr.trim();
            ctx.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
            return [r, g, b, a / 255];
          };

          const compositeOver = (
            fg: Rgba,
            bg: [number, number, number],
          ): [number, number, number] => {
            const alpha = fg[3];
            return [
              Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
              Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
              Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
            ];
          };

          const relativeLuminance = ([r, g, b]: [number, number, number]): number => {
            const toLinear = (c: number) => {
              const s = c / 255;
              return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
            };
            return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
          };

          const contrastRatio = (
            a: [number, number, number],
            b: [number, number, number],
          ): number => {
            const l1 = relativeLuminance(a);
            const l2 = relativeLuminance(b);
            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          };

          const resolveBackingRgb = (el: Element): [number, number, number] => {
            const layers: Rgba[] = [];
            let cur: Element | null = el;
            while (cur) {
              const bgStr = getComputedStyle(cur).backgroundColor;
              const parsed = toRgba(bgStr);
              if (parsed && parsed[3] > 0) {
                layers.push(parsed);
                if (parsed[3] >= 0.99) break;
              }
              cur = cur.parentElement;
            }
            const isLight = document.documentElement.dataset['theme'] === 'angular-helpers-light';
            let rgb: [number, number, number] = isLight ? [249, 249, 255] : [9, 9, 11];
            for (let i = layers.length - 1; i >= 0; i--) {
              rgb = compositeOver(layers[i], rgb);
            }
            return rgb;
          };

          const extractGradientStops = (bgImage: string): string[] => {
            const startIdx = bgImage.indexOf('linear-gradient(');
            if (startIdx === -1) return [];
            const contentStart = startIdx + 'linear-gradient('.length;
            let depth = 1;
            let endIdx = contentStart;
            while (endIdx < bgImage.length && depth > 0) {
              if (bgImage[endIdx] === '(') depth++;
              else if (bgImage[endIdx] === ')') depth--;
              endIdx++;
            }
            const inner = bgImage.slice(contentStart, endIdx - 1);
            const parts: string[] = [];
            let current = '';
            let parenDepth = 0;
            for (const ch of inner) {
              if (ch === '(') parenDepth++;
              else if (ch === ')') parenDepth--;
              if (ch === ',' && parenDepth === 0) {
                parts.push(current.trim());
                current = '';
              } else {
                current += ch;
              }
            }
            if (current.trim()) parts.push(current.trim());

            const stops: string[] = [];
            for (let i = 0; i < parts.length; i++) {
              const part = parts[i];
              if (
                i === 0 &&
                (/^(to\s|in\s)/i.test(part) || /^-?\d+(?:\.\d+)?(?:deg|rad|grad|turn)$/i.test(part))
              ) {
                continue;
              }
              // Strip trailing stop position tokens (e.g. "0%", "50%", "100%")
              const colorToken = part.replace(/\s+-?\d+(?:\.\d+)?(?:%|px|rem|em)\b.*$/i, '').trim();
              if (colorToken) stops.push(colorToken);
            }
            return stops;
          };

          const results: Array<{
            selector: string;
            text: string;
            backgroundImage: string;
            backingRgb: [number, number, number];
            startStopRaw: string;
            startStopRgb: [number, number, number];
            startContrast: number;
            minStopContrast: number;
          }> = [];

          for (const el of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
            const style = getComputedStyle(el);
            const clip = style.backgroundClip || style.webkitBackgroundClip;
            if (clip !== 'text' || !style.backgroundImage.includes('linear-gradient(')) {
              continue;
            }
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;

            const stops = extractGradientStops(style.backgroundImage);
            if (stops.length === 0) continue;

            const backingRgb = resolveBackingRgb(el);
            const resolvedStops = stops
              .map((s) => toRgba(s))
              .filter((c): c is Rgba => c !== null)
              .map((c) => compositeOver(c, backingRgb));

            if (resolvedStops.length === 0) continue;

            const startContrast = contrastRatio(resolvedStops[0], backingRgb);
            const minStopContrast = Math.min(
              ...resolvedStops.map((stopRgb) => contrastRatio(stopRgb, backingRgb)),
            );

            const idPart = el.id ? `#${el.id}` : '';
            const clsPart =
              typeof el.className === 'string'
                ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
                : '';

            results.push({
              selector: `${el.tagName.toLowerCase()}${idPart}${clsPart}`,
              text: (el.textContent ?? '').trim().slice(0, 40),
              backgroundImage: style.backgroundImage,
              backingRgb,
              startStopRaw: stops[0],
              startStopRgb: resolvedStops[0],
              startContrast: Number(startContrast.toFixed(2)),
              minStopContrast: Number(minStopContrast.toFixed(2)),
            });
          }

          return results;
        });

        const expectedMinNodes = route === '/' ? 7 : 1;
        expect(
          gradientAudit.length,
          `Expected at least ${expectedMinNodes} gradient-clipped text element(s) on ${route} (${theme.daisyTheme})`,
        ).toBeGreaterThanOrEqual(expectedMinNodes);

        for (const item of gradientAudit) {
          expect(
            item.startContrast,
            `Starting gradient stop contrast too low on ${route} (${theme.daisyTheme}) for ${item.selector} ("${item.text}"): start=${item.startStopRaw} rgb(${item.startStopRgb.join(',')}) on rgb(${item.backingRgb.join(',')})`,
          ).toBeGreaterThanOrEqual(4.5);

          expect(
            item.minStopContrast,
            `Gradient stop contrast too low on ${route} (${theme.daisyTheme}) for ${item.selector} ("${item.text}"): bg=${item.backgroundImage} on rgb(${item.backingRgb.join(',')})`,
          ).toBeGreaterThanOrEqual(3.0);

          if (theme.daisyTheme === 'angular-helpers-light') {
            expect(
              item.startStopRgb,
              `Hardcoded white gradient stop detected in light mode on ${route} for ${item.selector}`,
            ).not.toEqual([255, 255, 255]);
          }
        }
      });
    }
  }

  test('forced-colors fallback resets gradient background-image on .demo-hero__title', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/demo');
    await expect(page.locator('.demo-hero__title')).toBeVisible();
    await page.emulateMedia({ forcedColors: 'active' });
    const forcedTitleBg = await page
      .locator('.demo-hero__title')
      .evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(forcedTitleBg).toBe('none');
    await page.emulateMedia({ forcedColors: 'none' });
  });

  test('forced-colors mode renders .text-gradient-display and .text-gradient-stat in visible CanvasText', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.emulateMedia({ forcedColors: 'active' });

    const gradientStyles = await page.evaluate(() => {
      const title = document.querySelector<HTMLElement>('.text-gradient-display');
      const stat = document.querySelector<HTMLElement>('.text-gradient-stat');
      const read = (el: HTMLElement | null) => {
        if (!el) return null;
        const style = getComputedStyle(el);
        return {
          backgroundImage: style.backgroundImage,
          color: style.color,
          textFill: style.webkitTextFillColor,
        };
      };
      return { title: read(title), stat: read(stat) };
    });

    expect(gradientStyles.title).not.toBeNull();
    expect(gradientStyles.title!.backgroundImage).toBe('none');
    expect(gradientStyles.title!.color).not.toBe('rgba(0, 0, 0, 0)');
    expect(gradientStyles.title!.textFill).not.toBe('rgba(0, 0, 0, 0)');

    expect(gradientStyles.stat).not.toBeNull();
    expect(gradientStyles.stat!.backgroundImage).toBe('none');
    expect(gradientStyles.stat!.color).not.toBe('rgba(0, 0, 0, 0)');
    expect(gradientStyles.stat!.textFill).not.toBe('rgba(0, 0, 0, 0)');

    await page.emulateMedia({ forcedColors: 'none' });
  });
});
