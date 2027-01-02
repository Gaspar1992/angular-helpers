import { Component, InjectionToken, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { DEMO_CARD_HIDE_DOCS_LINK } from '../../../demo/shared/demo-card.component';
import { DOCS_DEMO_RESOLVER, type DocsDemoEntry } from '../../../docs/services/docs-demo-registry';
import { DemoHostComponent } from './demo-host.component';

const MOCK_DEMO_VALUE = new InjectionToken<string>('MOCK_DEMO_VALUE');

@Component({
  template: `<div data-testid="mock-demo">{{ value }} · hideDocs={{ hideDocs }}</div>`,
})
class MockDemoComponent {
  readonly value = inject(MOCK_DEMO_VALUE);
  readonly hideDocs = inject(DEMO_CARD_HIDE_DOCS_LINK);
}

describe('DemoHostComponent', () => {
  it('loads and mounts a resolved demo with child providers and cleans up injector on destroy', async () => {
    const entry: DocsDemoEntry = {
      id: 'clipboard',
      section: 'browser-web-apis',
      demoRoute: '/demo/browser-apis',
      anchorId: 'clipboard',
      load: async () => ({
        component: MockDemoComponent,
        providers: [{ provide: MOCK_DEMO_VALUE, useValue: 'ready' }],
      }),
    };

    TestBed.configureTestingModule({
      providers: [{ provide: DOCS_DEMO_RESOLVER, useValue: () => entry }],
    });

    const fixture = TestBed.createComponent(DemoHostComponent);
    fixture.componentRef.setInput('section', 'browser-web-apis');
    fixture.componentRef.setInput('serviceId', 'clipboard');
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixture.detectChanges();

    expect(fixture.componentInstance.state()).toBe('loaded');
    expect(fixture.nativeElement.querySelector('[data-testid="mock-demo"]')?.textContent).toContain(
      'ready · hideDocs=true',
    );

    const injector = fixture.componentInstance.loadedInjector();
    expect(injector).not.toBeNull();
    const destroySpy = vi.spyOn(injector!, 'destroy');
    fixture.destroy();
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it('renders unavailable state when no demo loader is registered', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: DOCS_DEMO_RESOLVER, useValue: () => null }],
    });

    const fixture = TestBed.createComponent(DemoHostComponent);
    fixture.componentRef.setInput('section', 'core');
    fixture.componentRef.setInput('serviceId', 'missing-demo');
    fixture.detectChanges();

    expect(fixture.componentInstance.state()).toBe('unavailable');
    expect(
      fixture.nativeElement.querySelector('[data-testid="demo-host-unavailable"]')?.textContent,
    ).toContain('core/missing-demo');
  });

  it('renders WidgetErrorFallbackComponent on load error and recovers on reload()', async () => {
    let shouldFail = true;
    const entry: DocsDemoEntry = {
      id: 'flaky-demo',
      section: 'ai',
      demoRoute: '/demo/ai',
      anchorId: 'flaky-demo',
      load: async () => {
        if (shouldFail) {
          throw new Error('Chunk load failed');
        }
        return {
          component: MockDemoComponent,
          providers: [{ provide: MOCK_DEMO_VALUE, useValue: 'recovered' }],
        };
      },
    };

    TestBed.configureTestingModule({
      providers: [{ provide: DOCS_DEMO_RESOLVER, useValue: () => entry }],
    });

    const fixture = TestBed.createComponent(DemoHostComponent);
    fixture.componentRef.setInput('section', 'ai');
    fixture.componentRef.setInput('serviceId', 'flaky-demo');
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixture.detectChanges();

    expect(fixture.componentInstance.state()).toBe('error');
    expect(fixture.nativeElement.querySelector('app-widget-error-fallback')).not.toBeNull();

    shouldFail = false;
    fixture.componentInstance.reload();
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixture.detectChanges();

    expect(fixture.componentInstance.state()).toBe('loaded');
    expect(fixture.nativeElement.querySelector('[data-testid="mock-demo"]')?.textContent).toContain(
      'recovered',
    );
  });
});
