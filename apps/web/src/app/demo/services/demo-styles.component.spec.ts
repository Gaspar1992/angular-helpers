import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { DemoLayoutComponent } from '../demo-layout/demo-layout.component';
import { DemoStylesComponent } from './demo-styles.component';

const DEMO_ROOT = resolve(import.meta.dirname, '..');
const STYLES_CSS_PATH = join(import.meta.dirname, 'demo.styles.css');

function collectTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTsFiles(fullPath, out);
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      out.push(fullPath);
    }
  }
  return out;
}

describe('DemoStylesComponent & shared demo stylesheet scoping', () => {
  it('ensures only DemoStylesComponent under apps/web/src/app/demo/ references demo.styles.css', () => {
    const referencingFiles = collectTsFiles(DEMO_ROOT)
      .filter((filePath) => readFileSync(filePath, 'utf8').includes('demo.styles.css'))
      .map((filePath) => relative(DEMO_ROOT, filePath).replaceAll('\\', '/'));

    expect(referencingFiles).toEqual(['services/demo-styles.component.ts']);
  });

  it('scopes demo.styles.css under .demo-surface instead of :host', () => {
    const css = readFileSync(STYLES_CSS_PATH, 'utf8');
    expect(css).toContain('.demo-surface {');
    expect(css).not.toContain(':host');
  });

  it('layers .demo-surface rules and defines semantic .btn-outline styles', () => {
    const css = readFileSync(STYLES_CSS_PATH, 'utf8');

    expect(css).toMatch(/@layer\s+utilities\s*\{[\s\S]*@layer\s+daisyui,\s*demo-surface;/);
    expect(css).toMatch(/@layer\s+demo-surface\s*\{[\s\S]*\.demo-surface\s*\{/);
    expect(css).not.toContain('!important');

    const outlineBlock = css.match(/\.btn-outline\s*\{[^}]*\}/);
    expect(outlineBlock).not.toBeNull();
    expect(outlineBlock?.[0]).toContain('background-color: transparent;');
    expect(outlineBlock?.[0]).toContain('color: var(--ah-text-main);');
    expect(outlineBlock?.[0]).toContain('border: 1px solid var(--ah-border-control);');

    const outlineHoverBlock = css.match(/\.btn-outline:hover:not\(:disabled\)\s*\{[^}]*\}/);
    expect(outlineHoverBlock).not.toBeNull();
    expect(outlineHoverBlock?.[0]).toContain('background-color: var(--ah-surface-control);');
    expect(outlineHoverBlock?.[0]).toContain('border-color: var(--ah-primary);');

    const forcedColorsBlock = css.match(
      /@media\s*\(forced-colors:\s*active\)\s*\{[\s\S]*?\n\s*\}\s*\n/,
    );
    expect(forcedColorsBlock).not.toBeNull();
    expect(forcedColorsBlock?.[0]).toContain('.btn-outline');
    expect(forcedColorsBlock?.[0]).toContain('border: 1px solid CanvasText;');
  });

  it('renders DemoStylesComponent once inside DemoLayoutComponent', () => {
    TestBed.configureTestingModule({
      imports: [DemoLayoutComponent],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();

    const styleHosts = (fixture.nativeElement as HTMLElement).querySelectorAll('app-demo-styles');
    expect(styleHosts.length).toBe(1);
    expect(styleHosts[0].getAttribute('aria-hidden')).toBe('true');

    fixture.destroy();
  });

  it('mounts DemoStylesComponent cleanly in isolation', () => {
    TestBed.configureTestingModule({
      imports: [DemoStylesComponent],
    });
    const fixture = TestBed.createComponent(DemoStylesComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.getAttribute('aria-hidden')).toBe('true');
    expect(host.textContent?.trim()).toBe('');

    fixture.destroy();
  });

  it('uses semantic theme tokens instead of hardcoded white chrome in demo.styles.css', () => {
    const css = readFileSync(STYLES_CSS_PATH, 'utf8');
    const themeCss = readFileSync(resolve(DEMO_ROOT, '../../styles/theme.css'), 'utf8');

    for (const selector of [
      /\.svc-card-head\s*\{[^}]*\}/,
      /\.control-group\s*\{[^}]*\}/,
      /\.btn-secondary\s*\{[^}]*\}/,
      /\.btn-secondary:hover:not\(:disabled\)\s*\{[^}]*\}/,
      /\.btn-outline\s*\{[^}]*\}/,
      /\.btn-outline:hover:not\(:disabled\)\s*\{[^}]*\}/,
      /\.kv-row\s*\{[^}]*\}/,
      /\.segmented\s*\{[^}]*\}/,
      /\.segmented \.btn:hover\s*\{[^}]*\}/,
    ]) {
      const match = css.match(selector);
      expect(match, `Expected selector ${selector} to exist`).not.toBeNull();
      expect(match?.[0]).not.toContain('color-mix(in oklab, white');
    }

    const selectBlock = css.match(/\.demo-select\s*\{[^}]*\}/);
    expect(selectBlock).not.toBeNull();
    expect(selectBlock?.[0]).toContain('var(--ah-select-chevron)');
    expect(selectBlock?.[0]).not.toContain("stroke='white'");

    const lightThemeStart = themeCss.indexOf("[data-theme='angular-helpers-light']");
    expect(lightThemeStart).toBeGreaterThan(-1);
    const darkThemeSection = themeCss.slice(0, lightThemeStart);
    const lightThemeSection = themeCss.slice(lightThemeStart);

    for (const token of [
      '--ah-surface-control:',
      '--ah-surface-control-hover:',
      '--ah-border-control-subtle:',
      '--ah-border-control-hover:',
      '--ah-btn-disabled-bg:',
      '--ah-btn-disabled-text:',
      '--ah-btn-disabled-border:',
      '--ah-select-chevron:',
    ]) {
      expect(darkThemeSection).toContain(token);
      expect(lightThemeSection).toContain(token);
    }

    expect(css).toContain('var(--ah-btn-disabled-bg)');
    expect(css).toContain('var(--ah-btn-disabled-text)');
    expect(css).toContain('var(--ah-btn-disabled-border)');
    expect(css).not.toContain('opacity: 0.35');
  });

  it('uses semantic divider and hover utilities in Worker HTTP cards', () => {
    for (const relPath of [
      'worker-http/cards/serializer-comparison-card.component.ts',
      'worker-http/cards/worker-vs-httpclient-card.component.ts',
      'worker-http/cards/backend-card.component.ts',
    ]) {
      const src = readFileSync(join(DEMO_ROOT, relPath), 'utf8');
      expect(src, relPath).not.toContain('divide-white/5');
      expect(src, relPath).not.toContain('hover:bg-white/5');
    }
  });

  it('defines theme-aware --ah-error-text and --ah-link-hover tokens and maintains >= 4.5:1 WCAG 2.2 AA contrast', () => {
    const demoCss = readFileSync(STYLES_CSS_PATH, 'utf8');
    const themeCss = readFileSync(resolve(DEMO_ROOT, '../../styles/theme.css'), 'utf8');
    const globalStylesCss = readFileSync(resolve(DEMO_ROOT, '../../styles.css'), 'utf8');
    const cancellationCardSrc = readFileSync(
      join(DEMO_ROOT, 'worker-http/cards/cancellation-card.component.ts'),
      'utf8',
    );

    const themeInlineBlock = globalStylesCss.match(/@theme\s+inline\s*\{[\s\S]*?\n\}/);
    expect(themeInlineBlock).not.toBeNull();
    expect(themeInlineBlock?.[0]).toContain('--color-error-text: var(--ah-error-text);');
    expect(themeInlineBlock?.[0]).toContain('--color-link-hover: var(--ah-link-hover);');

    const dangerRestBlock = demoCss.match(/:is\(\.btn-danger,\s*\.btn-error\)\s*\{[^}]*\}/);
    expect(dangerRestBlock).not.toBeNull();
    expect(dangerRestBlock?.[0]).toMatch(/(?<![a-zA-Z-])color:\s*var\(--ah-error-text\);/);
    expect(dangerRestBlock?.[0]).not.toMatch(/(?<![a-zA-Z-])color:\s*var\(--ah-error\);/);

    const dangerHoverBlock = demoCss.match(
      /:is\(\.btn-danger,\s*\.btn-error\):hover:not\(:disabled\)\s*\{[^}]*\}/,
    );
    expect(dangerHoverBlock).not.toBeNull();
    expect(dangerHoverBlock?.[0]).toMatch(/(?<![a-zA-Z-])color:\s*var\(--ah-error-text\);/);
    expect(dangerHoverBlock?.[0]).not.toMatch(/(?<![a-zA-Z-])color:\s*var\(--ah-error\);/);

    const feedbackErrorBlock = demoCss.match(/\.feedback-error\s*\{[^}]*\}/);
    expect(feedbackErrorBlock).not.toBeNull();
    expect(feedbackErrorBlock?.[0]).toContain('color: var(--ah-error-text);');
    expect(feedbackErrorBlock?.[0]).not.toContain(
      'color-mix(in oklab, var(--ah-error) 75%, white)',
    );

    expect(cancellationCardSrc).not.toMatch(/opacity-70[^>]*>\s*Status\b/);

    interface Rgba {
      r: number;
      g: number;
      b: number;
      a: number;
    }

    const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
    const srgbToLinear = (c: number): number =>
      c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    const linearToSrgb = (c: number): number =>
      c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;

    const oklabToRgba = (L: number, a: number, b: number, alpha = 1): Rgba => {
      const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
      const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
      const s_ = L - 0.0894841775 * a - 1.291485548 * b;
      const l = l_ * l_ * l_;
      const m = m_ * m_ * m_;
      const s = s_ * s_ * s_;
      const rLin = clamp01(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
      const gLin = clamp01(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
      const bLin = clamp01(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
      return {
        r: linearToSrgb(rLin),
        g: linearToSrgb(gLin),
        b: linearToSrgb(bLin),
        a: alpha,
      };
    };

    const rgbaToOklab = (color: Rgba): { L: number; a: number; b: number } => {
      const r = srgbToLinear(color.r);
      const g = srgbToLinear(color.g);
      const b = srgbToLinear(color.b);
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
      const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
      const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
      return {
        L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
      };
    };

    const resolveColor = (value: string, tokens: Record<string, string>): Rgba => {
      const trimmed = value.trim();
      if (trimmed === 'black') return { r: 0, g: 0, b: 0, a: 1 };
      if (trimmed === 'white') return { r: 1, g: 1, b: 1, a: 1 };
      if (trimmed === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };

      const varMatch = /^var\((--[a-z0-9-]+)\)$/.exec(trimmed);
      if (varMatch) {
        const referenced = tokens[varMatch[1]];
        if (!referenced) {
          throw new Error(`Unresolved CSS custom property: ${varMatch[1]}`);
        }
        return resolveColor(referenced, tokens);
      }

      const hexMatch = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
      if (hexMatch) {
        const hex = hexMatch[1];
        return {
          r: parseInt(hex.slice(0, 2), 16) / 255,
          g: parseInt(hex.slice(2, 4), 16) / 255,
          b: parseInt(hex.slice(4, 6), 16) / 255,
          a: 1,
        };
      }

      const oklchMatch = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(trimmed);
      if (oklchMatch) {
        const lRaw = parseFloat(oklchMatch[1]);
        const L = oklchMatch[2] === '%' ? lRaw / 100 : lRaw;
        const C = parseFloat(oklchMatch[3]);
        const hRad = (parseFloat(oklchMatch[4]) * Math.PI) / 180;
        return oklabToRgba(L, C * Math.cos(hRad), C * Math.sin(hRad), 1);
      }

      const mixMatch = /^color-mix\(\s*in\s+oklab\s*,\s*(.+?)\s+([\d.]+)%\s*,\s*(.+)\s*\)$/.exec(
        trimmed,
      );
      if (mixMatch) {
        const c1 = resolveColor(mixMatch[1], tokens);
        const w1 = parseFloat(mixMatch[2]) / 100;
        const c2 = resolveColor(mixMatch[3], tokens);
        const w2 = 1 - w1;
        const alpha = c1.a * w1 + c2.a * w2;
        if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
        if (c2.a === 0) return { r: c1.r, g: c1.g, b: c1.b, a: alpha };
        const lab1 = rgbaToOklab(c1);
        const lab2 = rgbaToOklab(c2);
        return oklabToRgba(
          (lab1.L * c1.a * w1 + lab2.L * c2.a * w2) / alpha,
          (lab1.a * c1.a * w1 + lab2.a * c2.a * w2) / alpha,
          (lab1.b * c1.a * w1 + lab2.b * c2.a * w2) / alpha,
          alpha,
        );
      }

      throw new Error(`Unsupported CSS color expression: "${value}"`);
    };

    const compositeOver = (fg: Rgba, bg: Rgba): Rgba => ({
      r: fg.r * fg.a + bg.r * (1 - fg.a),
      g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a),
      a: 1,
    });

    const relativeLuminance = (color: Rgba): number =>
      0.2126 * srgbToLinear(color.r) +
      0.7152 * srgbToLinear(color.g) +
      0.0722 * srgbToLinear(color.b);

    const contrastRatio = (fg: Rgba, bg: Rgba): number => {
      const l1 = relativeLuminance(fg);
      const l2 = relativeLuminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const parseThemeBlock = (selectorPattern: RegExp): Record<string, string> => {
      const match = selectorPattern.exec(themeCss);
      expect(match, `Missing theme block matching ${selectorPattern}`).not.toBeNull();
      const tokens: Record<string, string> = {};
      for (const decl of match![1].matchAll(/(--ah-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
        tokens[decl[1]] = decl[2].trim();
      }
      return tokens;
    };

    const themes = [
      {
        name: 'angular-helpers (dark)',
        tokens: parseThemeBlock(/:root,\s*\[data-theme='angular-helpers'\]\s*\{([\s\S]*?)\n\}/),
      },
      {
        name: 'angular-helpers-light (light)',
        tokens: parseThemeBlock(/\[data-theme='angular-helpers-light'\]\s*\{([\s\S]*?)\n\}/),
      },
    ] as const;

    const surfaces = [
      { name: 'base-100', token: '--ah-bg-main' },
      { name: 'base-200', token: '--ah-bg-surface' },
      { name: 'elevated', token: '--ah-bg-elevated' },
    ] as const;

    const errorTints = [
      {
        label: '.feedback-error (10% tint)',
        bgExpr: 'color-mix(in oklab, var(--ah-error) 10%, transparent)',
      },
      {
        label: '.btn-danger/.btn-error rest (12% tint)',
        bgExpr: 'color-mix(in oklab, var(--ah-error) 12%, transparent)',
      },
      {
        label: '.btn-danger/.btn-error hover (22% tint)',
        bgExpr: 'color-mix(in oklab, var(--ah-error) 22%, transparent)',
      },
    ] as const;

    for (const { name, tokens } of themes) {
      expect(tokens['--ah-error-text'], `${name} must define --ah-error-text`).toBeDefined();
      expect(tokens['--ah-link-hover'], `${name} must define --ah-link-hover`).toBeDefined();

      const errorText = resolveColor(tokens['--ah-error-text'], tokens);
      const linkHover = resolveColor(tokens['--ah-link-hover'], tokens);
      const primaryDim = resolveColor(tokens['--ah-primary-dim'], tokens);

      for (const surface of surfaces) {
        const surfaceBg = resolveColor(tokens[surface.token], tokens);

        for (const tint of errorTints) {
          const effectiveBg = compositeOver(resolveColor(tint.bgExpr, tokens), surfaceBg);
          const ratio = contrastRatio(errorText, effectiveBg);
          expect(
            ratio,
            `${name}: ${tint.label} on ${surface.name} contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`,
          ).toBeGreaterThanOrEqual(4.5);
        }

        const linkHoverBg = compositeOver(primaryDim, surfaceBg);
        const linkRatio = contrastRatio(linkHover, linkHoverBg);
        expect(
          linkRatio,
          `${name}: --ah-link-hover over --ah-primary-dim on ${surface.name} contrast ${linkRatio.toFixed(2)}:1 must be >= 4.5:1`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
