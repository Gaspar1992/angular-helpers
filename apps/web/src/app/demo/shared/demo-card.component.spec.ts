import { Component, signal } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DEMO_CARD_HIDE_DOCS_LINK, DemoCardComponent } from './demo-card.component';
import { DemoDeepLinkService } from './demo-deep-link.service';
import { StackBlitzService } from './stackblitz.service';

@Component({
  imports: [DemoCardComponent],
  template: `
    <app-demo-card
      demoId="page-visibility"
      title="Page Visibility"
      icon="👁️"
      docsRoute="/docs/browser-web-apis/page-visibility"
      sourcePath="apps/web/src/app/demo/services/page-visibility/page-visibility-demo.component.ts"
      packageName="@angular-helpers/browser-web-apis"
      [tsCode]="tsCode"
      [htmlCode]="htmlCode"
    >
      <span demo-badges class="badge">SUPPORTED</span>
      <button type="button" data-testid="counter-btn" (click)="count.set(count() + 1)">
        Count: {{ count() }}
      </button>
    </app-demo-card>
  `,
})
class TestHostComponent {
  readonly count = signal(0);
  readonly tsCode = `import { Component } from '@angular/core';\nexport class PageVisibilityDemoComponent {}`;
  readonly htmlCode = '<p>Visible</p>';
}

describe('DemoCardComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [provideRouter([])],
      deferBlockBehavior: DeferBlockBehavior.Playthrough,
    });
  });

  it('renders Preview tab by default without loading CodeBlockComponent and switches between TypeScript and HTML while preserving live state', async () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['Preview', 'TypeScript', 'HTML']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].getAttribute('aria-controls')).toMatch(/-panel-preview$/);
    expect(tabs[1].getAttribute('aria-controls')).toBeNull();
    expect(tabs[2].getAttribute('aria-controls')).toBeNull();
    expect(el.querySelector('app-code-block')).toBeNull();

    // Mutate live demo state in Preview
    const counterBtn = el.querySelector<HTMLButtonElement>('[data-testid="counter-btn"]')!;
    counterBtn.click();
    fixture.detectChanges();
    expect(counterBtn.textContent?.trim()).toBe('Count: 1');

    // Switch to TypeScript tab
    tabs[1].click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('aria-controls')).toMatch(/-panel-ts$/);
    expect(tabs[2].getAttribute('aria-controls')).toBeNull();
    expect(el.querySelector('app-code-block')).toBeTruthy();
    expect(el.textContent).toContain('PageVisibilityDemoComponent');

    // Switch to HTML tab
    tabs[2].click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    expect(tabs[2].getAttribute('aria-controls')).toMatch(/-panel-html$/);
    expect(tabs[1].getAttribute('aria-controls')).toBeNull();
    expect(el.querySelector('app-code-block')).toBeTruthy();
    expect(el.textContent).toContain('<p>Visible</p>');

    // Switch back to Preview and verify live state is preserved
    tabs[0].click();
    fixture.detectChanges();
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(counterBtn.textContent?.trim()).toBe('Count: 1');
  });

  it('defers CodeBlockComponent until TypeScript or HTML tab is selected and shows loading placeholder', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [provideRouter([])],
      deferBlockBehavior: DeferBlockBehavior.Manual,
    });

    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(await fixture.getDeferBlocks()).toHaveLength(0);
    expect(el.querySelector('app-code-block')).toBeNull();

    const tabs = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    tabs[1].click();
    fixture.detectChanges();

    const tsDeferBlocks = await fixture.getDeferBlocks();
    expect(tsDeferBlocks).toHaveLength(1);
    expect(el.querySelector('app-code-block')).toBeNull();

    await tsDeferBlocks[0].render(DeferBlockState.Loading);
    expect(el.textContent).toContain('Loading TypeScript source');

    await tsDeferBlocks[0].render(DeferBlockState.Complete);
    expect(el.querySelector('app-code-block')).toBeTruthy();
    expect(el.textContent).toContain('PageVisibilityDemoComponent');
  });

  it('supports roving keyboard navigation on tabs', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    tabs[0].focus();
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();

    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
  });

  it('renders contextual Docs, Source, Report Issue links and triggers StackBlitz lazily on click', () => {
    const stackBlitz = TestBed.inject(StackBlitzService);
    const openSpy = vi.spyOn(stackBlitz, 'openDemo').mockImplementation(() => {});

    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const docsLink = el.querySelector<HTMLAnchorElement>('a[aria-label^="Docs for"]');
    const sourceLink = el.querySelector<HTMLAnchorElement>('a[aria-label^="Source for"]');
    const issueLink = el.querySelector<HTMLAnchorElement>('a[aria-label^="Report Issue for"]');
    const sbBtn = el.querySelector<HTMLButtonElement>('button[aria-label^="Open in StackBlitz:"]');

    expect(docsLink?.getAttribute('href')).toBe('/docs/browser-web-apis/page-visibility');
    expect(sourceLink?.getAttribute('href')).toContain(
      'https://github.com/Gaspar1992/angular-helpers/blob/main/apps/web/src/app/demo/services/page-visibility/page-visibility-demo.component.ts',
    );
    expect(issueLink?.getAttribute('href')).toContain(
      'https://github.com/Gaspar1992/angular-helpers/issues/new?',
    );
    expect(openSpy).not.toHaveBeenCalled();

    sbBtn?.click();
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Page Visibility',
        packageName: '@angular-helpers/browser-web-apis',
      }),
    );
    openSpy.mockRestore();
  });

  it('supports standalone individual inputs without a demo config object and guards tab index bounds', async () => {
    const fixture = TestBed.createComponent(DemoCardComponent);
    fixture.componentRef.setInput('demoId', 'standalone-demo');
    fixture.componentRef.setInput('title', 'Standalone Demo');
    fixture.componentRef.setInput('icon', '⚡');
    fixture.componentRef.setInput('tsCode', 'export class StandaloneComponent {}');
    fixture.componentRef.setInput('htmlCode', '<p>ok</p>');
    fixture.componentRef.setInput('docsRoute', '/docs/core');
    fixture.componentRef.setInput('sourcePath', 'apps/web/src/app/demo/standalone.ts');
    fixture.componentRef.setInput('packageName', '@angular-helpers/core');
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      activeTab: () => string;
      selectTabByIndex: (i: number) => void;
    };
    comp.selectTabByIndex(1);
    expect(comp.activeTab()).toBe('ts');
    comp.selectTabByIndex(99);
    expect(comp.activeTab()).toBe('ts');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Standalone Demo');
    expect(el.textContent).toContain('standalone-demo.component.ts');
  });

  it('forwards providers and extraFiles from DemoCardConfig to StackBlitzService', () => {
    const stackBlitz = TestBed.inject(StackBlitzService);
    const openSpy = vi.spyOn(stackBlitz, 'openDemo').mockImplementation(() => {});

    const fixture = TestBed.createComponent(DemoCardComponent);
    fixture.componentRef.setInput('demo', {
      id: 'configured-demo',
      title: 'Configured Demo',
      sourcePath: 'libs/security/src/services/web-crypto.service.ts',
      packageName: '@angular-helpers/security',
      providers: [
        {
          importFrom: '@angular-helpers/security',
          imports: ['provideSecurity', 'withWebCrypto'],
          expression: 'provideSecurity(withWebCrypto())',
        },
      ],
      extraFiles: {
        'src/app/echo.worker.ts': "addEventListener('message', () => {});",
      },
      tsCode: `import { Component } from '@angular/core';
@Component({ selector: 'app-demo', templateUrl: './app.component.html' })
export class AppComponent {}`,
      htmlCode: '<p>ok</p>',
    });
    fixture.detectChanges();

    const sbBtn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button[aria-label^="Open in StackBlitz:"]',
    );
    sbBtn?.click();

    expect(openSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Configured Demo',
        providers: [
          {
            importFrom: '@angular-helpers/security',
            imports: ['provideSecurity', 'withWebCrypto'],
            expression: 'provideSecurity(withWebCrypto())',
          },
        ],
        extraFiles: {
          'src/app/echo.worker.ts': "addEventListener('message', () => {});",
        },
      }),
    );
    openSpy.mockRestore();
  });

  it('hides the Docs link when hideDocsLink input is true while preserving Source, Report Issue, and StackBlitz', () => {
    const fixture = TestBed.createComponent(DemoCardComponent);
    fixture.componentRef.setInput('demoId', 'clipboard');
    fixture.componentRef.setInput('title', 'Clipboard API');
    fixture.componentRef.setInput('docsRoute', '/docs/browser-web-apis/clipboard');
    fixture.componentRef.setInput(
      'sourcePath',
      'apps/web/src/app/demo/services/clipboard/clipboard-demo.component.ts',
    );
    fixture.componentRef.setInput('packageName', '@angular-helpers/browser-web-apis');
    fixture.componentRef.setInput('tsCode', 'export class ClipboardDemoComponent {}');
    fixture.componentRef.setInput('htmlCode', '<p>ok</p>');
    fixture.componentRef.setInput('hideDocsLink', true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('a[aria-label^="Docs for"]')).toBeNull();
    expect(el.querySelector('a[aria-label^="Source for"]')).toBeTruthy();
    expect(el.querySelector('a[aria-label^="Report Issue for"]')).toBeTruthy();
    expect(el.querySelector('button[aria-label^="Open in StackBlitz:"]')).toBeTruthy();
  });

  it('hides the Docs link when DEMO_CARD_HIDE_DOCS_LINK token is provided as true', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [provideRouter([]), { provide: DEMO_CARD_HIDE_DOCS_LINK, useValue: true }],
    });

    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('a[aria-label^="Docs for"]')).toBeNull();
    expect(el.querySelector('a[aria-label^="Source for"]')).toBeTruthy();
    expect(el.querySelector('button[aria-label^="Open in StackBlitz:"]')).toBeTruthy();
  });

  it('resolves metadata and code from a DemoCardConfig object and falls back cleanly when inputs are omitted', async () => {
    const stackBlitz = TestBed.inject(StackBlitzService);
    const openSpy = vi.spyOn(stackBlitz, 'openDemo').mockImplementation(() => {});

    const configFixture = TestBed.createComponent(DemoCardComponent);
    configFixture.componentRef.setInput('demo', {
      id: 'config-demo',
      title: 'Config Demo',
      description: 'Loaded from config',
      icon: '🧪',
      docsRoute: '/docs/browser-web-apis',
      sourcePath: '/apps/web/src/app/demo/config-demo.ts',
      packageName: '@angular-helpers/browser-web-apis',
      extraDependencies: { rxjs: '^7.8.0' },
      tsCode: 'export class ConfigDemoComponent {}',
      htmlCode: '<section>Config</section>',
    });
    configFixture.detectChanges();

    const configEl = configFixture.nativeElement as HTMLElement;
    expect(configEl.textContent).toContain('Config Demo');
    expect(configEl.textContent).toContain('Loaded from config');

    const configTabs = Array.from(configEl.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    configTabs[1].click();
    configFixture.detectChanges();
    await configFixture.whenStable();
    configFixture.detectChanges();
    expect(configEl.textContent).toContain('ConfigDemoComponent');

    configTabs[2].click();
    configFixture.detectChanges();
    await configFixture.whenStable();
    configFixture.detectChanges();
    expect(configEl.textContent).toContain('<section>Config</section>');

    configEl.querySelector<HTMLButtonElement>('button[aria-label^="Open in StackBlitz:"]')?.click();
    expect(openSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Config Demo',
        extraDependencies: { rxjs: '^7.8.0' },
      }),
    );
    openSpy.mockRestore();

    // Minimal component with omitted inputs covers empty-string fallbacks and title-based slug
    const emptyFixture = TestBed.createComponent(DemoCardComponent);
    emptyFixture.detectChanges();
    const emptyTabs = Array.from(
      (emptyFixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
        '[role="tab"]',
      ),
    );
    emptyTabs[1].click();
    emptyFixture.detectChanges();
    await emptyFixture.whenStable();
    emptyFixture.detectChanges();
    emptyTabs[2].click();
    emptyFixture.detectChanges();
    await emptyFixture.whenStable();
    emptyFixture.detectChanges();

    const emptyEl = emptyFixture.nativeElement as HTMLElement;
    expect(emptyEl.querySelector('a[aria-label^="Docs for"]')).toBeNull();
  });

  it('renders focus ring, Focused from docs badge, Back to Docs link, and dismiss button when targeted by DemoDeepLinkService', () => {
    const deepLink = TestBed.inject(DemoDeepLinkService);
    deepLink.focusedTarget.set({
      anchorId: 'page-visibility',
      serviceId: 'page-visibility',
      docsRoute: '/docs/browser-web-apis/page-visibility',
    });

    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const article = el.querySelector('article');
    expect(article?.classList.contains('demo-viewer-card--focused')).toBe(true);
    expect(article?.getAttribute('data-demo-focused')).toBe('true');
    expect(el.querySelector('[data-testid="demo-focused-badge"]')?.textContent).toContain(
      'Focused from docs',
    );
    const backLink = el.querySelector<HTMLAnchorElement>('[data-testid="demo-back-to-docs"]');
    expect(backLink?.getAttribute('href')).toBe('/docs/browser-web-apis/page-visibility');

    el.querySelector<HTMLButtonElement>('[data-testid="demo-focused-dismiss"]')?.click();
    fixture.detectChanges();
    expect(article?.classList.contains('demo-viewer-card--focused')).toBe(false);
    expect(el.querySelector('[data-testid="demo-focused-badge"]')).toBeNull();
  });

  it('suppresses deep-link focus UI when embedded inside docs via DEMO_CARD_HIDE_DOCS_LINK', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [TestHostComponent],
      providers: [provideRouter([]), { provide: DEMO_CARD_HIDE_DOCS_LINK, useValue: true }],
    });

    const deepLink = TestBed.inject(DemoDeepLinkService);
    deepLink.focusedTarget.set({
      anchorId: 'page-visibility',
      serviceId: 'page-visibility',
      docsRoute: '/docs/browser-web-apis/page-visibility',
    });

    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('article')?.classList.contains('demo-viewer-card--focused')).toBe(
      false,
    );
    expect(el.querySelector('[data-testid="demo-focused-badge"]')).toBeNull();
    expect(el.querySelector('[data-testid="demo-back-to-docs"]')).toBeNull();
  });
});
