import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DEMO_CARD_HIDE_DOCS_LINK, DemoCardComponent } from './demo-card.component';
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
    });
  });

  it('renders Preview tab by default and switches between TypeScript and HTML while preserving live state', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['Preview', 'TypeScript', 'HTML']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].getAttribute('aria-controls')).toMatch(/-panel-preview$/);
    expect(tabs[1].getAttribute('aria-controls')).toBeNull();
    expect(tabs[2].getAttribute('aria-controls')).toBeNull();

    // Mutate live demo state in Preview
    const counterBtn = el.querySelector<HTMLButtonElement>('[data-testid="counter-btn"]')!;
    counterBtn.click();
    fixture.detectChanges();
    expect(counterBtn.textContent?.trim()).toBe('Count: 1');

    // Switch to TypeScript tab
    tabs[1].click();
    fixture.detectChanges();
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('aria-controls')).toMatch(/-panel-ts$/);
    expect(tabs[2].getAttribute('aria-controls')).toBeNull();
    expect(el.querySelector('app-code-block')).toBeTruthy();
    expect(el.textContent).toContain('PageVisibilityDemoComponent');

    // Switch to HTML tab
    tabs[2].click();
    fixture.detectChanges();
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    expect(tabs[2].getAttribute('aria-controls')).toMatch(/-panel-html$/);
    expect(tabs[1].getAttribute('aria-controls')).toBeNull();
    expect(el.textContent).toContain('<p>Visible</p>');

    // Switch back to Preview and verify live state is preserved
    tabs[0].click();
    fixture.detectChanges();
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(counterBtn.textContent?.trim()).toBe('Count: 1');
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

  it('supports standalone individual inputs without a demo config object and guards tab index bounds', () => {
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
});
