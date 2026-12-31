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
});
