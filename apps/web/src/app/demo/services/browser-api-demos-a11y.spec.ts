import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import {
  provideBrowserWebApis,
  withIntersectionObserver,
  withNetworkInformation,
  withPageVisibility,
  withResizeObserver,
  withScreenOrientation,
} from '@angular-helpers/browser-web-apis';
import { WebTransportDemoComponent } from './web-transport/web-transport-demo.component';
import { PageVisibilityDemoComponent } from './page-visibility/page-visibility-demo.component';
import { ResizeObserverDemoComponent } from './resize-observer/resize-observer-demo.component';
import { NetworkInformationDemoComponent } from './network-information/network-information-demo.component';
import { IntersectionObserverDemoComponent } from './intersection-observer/intersection-observer-demo.component';
import { ScreenOrientationDemoComponent } from './screen-orientation/screen-orientation-demo.component';

const readDemoFile = (relativePath: string): string =>
  readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');

describe('Demo views WCAG 2.2 Level A accessibility', () => {
  it('links WebTransport URL label[for] to input[id] via DemoFieldComponent', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(WebTransportDemoComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const label = el.querySelector('app-demo-field label');
    const input = el.querySelector<HTMLInputElement>('app-demo-field input');

    expect(label?.getAttribute('for')).toBe('wt-server-url');
    expect(label?.textContent?.trim()).toBe('WebTransport URL');
    expect(input?.id).toBe('wt-server-url');

    if (input) {
      input.value = 'https://example.test/wt';
      input.dispatchEvent(new Event('input'));
    }
    fixture.componentInstance.connect();
    expect(fixture.componentInstance.activeUrl()).toBe('https://example.test/wt');
    expect(fixture.componentInstance.decodedDatagram()).toBe('');
    await fixture.componentInstance.sendTestDatagram();
    fixture.componentInstance.disconnect();
    expect(fixture.componentInstance.activeUrl()).toBe('');

    fixture.componentInstance.inputUrl.set('');
    fixture.componentInstance.connect();
    expect(fixture.componentInstance.activeUrl()).toBe('');
  });

  const segmentedDemos = [
    {
      name: 'PageVisibilityDemoComponent',
      component: PageVisibilityDemoComponent,
      providers: [provideBrowserWebApis(withPageVisibility())],
    },
    {
      name: 'ResizeObserverDemoComponent',
      component: ResizeObserverDemoComponent,
      providers: [provideBrowserWebApis(withResizeObserver())],
    },
    {
      name: 'NetworkInformationDemoComponent',
      component: NetworkInformationDemoComponent,
      providers: [provideBrowserWebApis(withNetworkInformation())],
    },
    {
      name: 'IntersectionObserverDemoComponent',
      component: IntersectionObserverDemoComponent,
      providers: [provideBrowserWebApis(withIntersectionObserver())],
    },
    {
      name: 'ScreenOrientationDemoComponent',
      component: ScreenOrientationDemoComponent,
      providers: [provideBrowserWebApis(withScreenOrientation())],
    },
  ] as const;

  for (const demo of segmentedDemos) {
    it(`toggles aria-pressed and sets type="button" on API mode buttons in ${demo.name}`, () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ providers: [provideRouter([]), ...demo.providers] });
      const fixture = TestBed.createComponent(demo.component);
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const buttons = Array.from(
        el.querySelectorAll<HTMLButtonElement>('.segmented[aria-label="API mode"] button'),
      );

      expect(buttons.length).toBe(2);
      const [serviceBtn, signalFnBtn] = buttons;

      expect(serviceBtn.getAttribute('type')).toBe('button');
      expect(signalFnBtn.getAttribute('type')).toBe('button');
      expect(serviceBtn.getAttribute('aria-pressed')).toBe('true');
      expect(signalFnBtn.getAttribute('aria-pressed')).toBe('false');

      signalFnBtn.click();
      fixture.detectChanges();

      expect(serviceBtn.getAttribute('aria-pressed')).toBe('false');
      expect(signalFnBtn.getAttribute('aria-pressed')).toBe('true');

      serviceBtn.click();
      fixture.detectChanges();

      expect(serviceBtn.getAttribute('aria-pressed')).toBe('true');
      expect(signalFnBtn.getAttribute('aria-pressed')).toBe('false');

      fixture.destroy();
    });
  }

  it('matches .segmented .btn[aria-pressed="true"] alongside .segmented .btn.active in demo.styles.css', () => {
    const css = readDemoFile('./demo.styles.css');
    expect(css).toMatch(/\.segmented \.btn\.active,\s+\.segmented \.btn\[aria-pressed='true'\]/);
  });

  it('wraps security-utilities JWT textarea and security password input in DemoFieldComponent with matching ids', () => {
    const secUtilSrc = readDemoFile('../security-utilities/cards/jwt-card.component.ts');
    expect(secUtilSrc).toContain('<app-demo-field fieldId="sec-util-jwt-input" label="JWT Token">');
    expect(secUtilSrc).toContain('id="sec-util-jwt-input"');
    expect(secUtilSrc).toContain('data-testid="jwt-input"');

    const secSrc = readDemoFile('../security/cards/password-strength-card.component.ts');
    expect(secSrc).toContain('fieldId="sec-password-strength-input"');
    expect(secSrc).toContain('label="Password to Analyze"');
    expect(secSrc).toContain('id="sec-password-strength-input"');
  });

  it('exposes aria-pressed, aria-label, type="button", and aria-hidden SVGs on OpenLayers toolbar controls', () => {
    const olHtml = readDemoFile('../openlayers/openlayers-demo.component.html');
    const olWidgetSrc = readDemoFile('../openlayers/widgets/openlayers-map-widget.component.ts');

    // Primary toolbar toggles rendered from typed config array
    expect(olWidgetSrc).toContain('[attr.aria-pressed]="tool.isActive(ctrl())"');
    expect(olWidgetSrc).toContain('[attr.aria-label]="tool.ariaLabel"');
    const primaryTools = [
      { signalExpr: 'selectActive()', label: 'Select tool' },
      { signalExpr: 'drawActive()', label: 'Draw tool' },
      { signalExpr: 'modifyActive()', label: 'Modify tool' },
      { signalExpr: 'measureActive()', label: 'Measure tool' },
    ];
    for (const tool of primaryTools) {
      expect(olWidgetSrc).toContain(`ctrl.${tool.signalExpr}`);
      expect(olWidgetSrc).toContain(`ariaLabel: '${tool.label}'`);
    }

    // Draw sub-mode icon-only buttons rendered from typed config array
    expect(olWidgetSrc).toContain('[attr.aria-pressed]="ctrl().drawType() === shape.type"');
    expect(olWidgetSrc).toContain('[attr.aria-label]="shape.ariaLabel"');
    const drawButtons = [
      { type: 'Polygon', label: 'Draw polygon' },
      { type: 'LineString', label: 'Draw line' },
      { type: 'Point', label: 'Draw point' },
      { type: 'Circle', label: 'Draw circle' },
      { type: 'Ellipse', label: 'Draw ellipse' },
      { type: 'Donut', label: 'Draw donut' },
    ];
    for (const btn of drawButtons) {
      expect(olWidgetSrc).toContain(`type: '${btn.type}'`);
      expect(olWidgetSrc).toContain(`ariaLabel: '${btn.label}'`);
    }

    // Measure sub-mode toggles
    expect(olWidgetSrc).toContain(`[attr.aria-pressed]="ctrl().measureType() === 'Polygon'"`);
    expect(olWidgetSrc).toContain(`[attr.aria-pressed]="ctrl().measureType() === 'LineString'"`);

    // Clear drawings button
    expect(olWidgetSrc).toContain('title="Clear drawings"');
    expect(olWidgetSrc).toContain('aria-label="Clear drawings"');

    // Heatmap toggle exposes aria-pressed
    expect(olHtml).toContain(`[attr.aria-pressed]="layerVisibility()['heatmap']"`);

    // Status badges expose role="status" without wrapping the Clear drawings button
    expect(olWidgetSrc).toMatch(/<div\s+role="status"[\s\S]*?selectionCount\(\)/);
    expect(olWidgetSrc).toContain('<span role="status">{{ ctrl().drawnCount() }} drawn</span>');

    // Clear all button uses full text-error contrast and GPU Active dot has no animate-pulse
    expect(olHtml).not.toContain('text-error/70');
    expect(olWidgetSrc).not.toContain('text-error/70');
    expect(olHtml).toContain('text-error hover:text-error');
    expect(olHtml).not.toContain('animate-pulse');
    expect(olWidgetSrc).not.toContain('animate-pulse');

    // Every toolbar/draw/measure/clear/section decorative SVG is aria-hidden
    const svgTags = `${olHtml}\n${olWidgetSrc}`.match(/<svg\b[^>]*>/g) ?? [];
    expect(svgTags.length).toBeGreaterThan(0);
    for (const svgTag of svgTags) {
      expect(svgTag).toMatch(/\baria-hidden="true"/);
    }
  });

  it('avoids nested main, header, and footer landmarks inside LibraryServicesHarnessComponent', () => {
    const harnessHtml = readDemoFile(
      '../library-services-harness/library-services-harness.component.html',
    );
    expect(harnessHtml).not.toMatch(/<(main|header|footer)\b/);
    expect(harnessHtml).toContain('<div class="harness-container">');
    expect(harnessHtml).toContain('<div class="harness-header">');
    expect(harnessHtml).toContain('<div class="harness-footer">');
  });

  it('provides a dynamic aria-label and hides the raw ✕ glyph on the Yjs disconnect button', () => {
    const yjsSrc = readDemoFile('../yjs/widgets/yjs-awareness-widget.component.ts');
    expect(yjsSrc).toContain(`[attr.aria-label]="'Disconnect ' + user.state.name"`);
    expect(yjsSrc).toContain('<span aria-hidden="true">✕</span>');
  });

  it('uses full-opacity text-primary and text-error tokens on heading anchors and HIBP breach labels', () => {
    const headingAnchorSrc = readDemoFile(
      '../../docs/shared/heading-anchor/docs-heading-anchor.component.ts',
    );
    expect(headingAnchorSrc).not.toContain('text-primary/70');
    expect(headingAnchorSrc).toContain('text-primary');
    expect(headingAnchorSrc).toContain('hover:bg-primary/10');
    expect(headingAnchorSrc).toContain('focus-visible:outline-primary');

    const hibpSrc = readDemoFile('../security-utilities/cards/hibp-card.component.ts');
    expect(hibpSrc).not.toContain('text-error/60');
    expect(hibpSrc).toContain('<span class="kv-key text-error">Incident Count</span>');
  });

  it('maintains at least 4.5:1 WCAG 2.2 AA contrast for --color-primary and --color-error over base-100 and base-200 in both themes', () => {
    const themeCss = readDemoFile('../../../styles/theme.css');

    const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

    const srgbToLinear = (c: number): number =>
      c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

    const relativeLuminance = (colorValue: string): number => {
      const trimmed = colorValue.trim();

      const hexMatch = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
      if (hexMatch) {
        const hex = hexMatch[1];
        const r = srgbToLinear(parseInt(hex.slice(0, 2), 16) / 255);
        const g = srgbToLinear(parseInt(hex.slice(2, 4), 16) / 255);
        const b = srgbToLinear(parseInt(hex.slice(4, 6), 16) / 255);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }

      const oklchMatch = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(trimmed);
      if (oklchMatch) {
        const lRaw = parseFloat(oklchMatch[1]);
        const L = oklchMatch[2] === '%' ? lRaw / 100 : lRaw;
        const C = parseFloat(oklchMatch[3]);
        const hRad = (parseFloat(oklchMatch[4]) * Math.PI) / 180;
        const a = C * Math.cos(hRad);
        const b = C * Math.sin(hRad);

        const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
        const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
        const s_ = L - 0.0894841775 * a - 1.291485548 * b;

        const l = l_ * l_ * l_;
        const m = m_ * m_ * m_;
        const s = s_ * s_ * s_;

        const rLin = clamp01(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
        const gLin = clamp01(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
        const bLin = clamp01(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
        return 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
      }

      throw new Error(`Unsupported CSS color format in theme.css: "${colorValue}"`);
    };

    const contrastRatio = (fg: string, bg: string): number => {
      const l1 = relativeLuminance(fg);
      const l2 = relativeLuminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const parseThemeTokens = (themeName: string): Record<string, string> => {
      const blockRegex = new RegExp(
        `@plugin\\s+"daisyui/theme"\\s*\\{[^}]*name:\\s*'${themeName}';([\\s\\S]*?)\\}`,
      );
      const blockMatch = blockRegex.exec(themeCss);
      expect(blockMatch, `Missing DaisyUI theme block "${themeName}" in theme.css`).not.toBeNull();

      const tokens: Record<string, string> = {};
      for (const match of blockMatch![1].matchAll(/(--color-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
        tokens[match[1]] = match[2].trim();
      }
      return tokens;
    };

    const themes = ['angular-helpers', 'angular-helpers-light'] as const;
    const foregrounds = ['--color-primary', '--color-error'] as const;
    const backgrounds = ['--color-base-100', '--color-base-200'] as const;

    for (const themeName of themes) {
      const tokens = parseThemeTokens(themeName);
      for (const fg of foregrounds) {
        for (const bg of backgrounds) {
          expect(tokens[fg], `Missing ${fg} in ${themeName}`).toBeDefined();
          expect(tokens[bg], `Missing ${bg} in ${themeName}`).toBeDefined();
          const ratio = contrastRatio(tokens[fg], tokens[bg]);
          expect(
            ratio,
            `${themeName}: ${fg} (${tokens[fg]}) on ${bg} (${tokens[bg]}) contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
