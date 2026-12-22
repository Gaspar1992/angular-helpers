import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DemoLayoutComponent } from './demo-layout.component';

@Component({ selector: 'app-dummy-demo', template: '' })
class DummyDemoComponent {}

const TEST_ROUTES = [
  {
    path: 'demo',
    component: DemoLayoutComponent,
    children: [
      { path: '', component: DummyDemoComponent },
      { path: 'browser-apis', component: DummyDemoComponent },
      { path: 'security', component: DummyDemoComponent },
      { path: 'security-utilities', component: DummyDemoComponent },
      { path: 'security-signal-forms', component: DummyDemoComponent },
      { path: 'worker-http', component: DummyDemoComponent },
      { path: 'worker-http-benchmark', component: DummyDemoComponent },
      { path: 'openlayers', component: DummyDemoComponent },
      { path: 'storage', component: DummyDemoComponent },
      { path: 'yjs', component: DummyDemoComponent },
    ],
  },
];

describe('DemoLayoutComponent menu keyboard navigation', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DemoLayoutComponent],
      providers: [provideRouter(TEST_ROUTES)],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens menu on ArrowDown, navigates items with ArrowDown/ArrowUp/Home/End, and restores focus on Escape', () => {
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector(
      'button[aria-haspopup="menu"]',
    ) as HTMLButtonElement;
    expect(trigger).toBeTruthy();

    // Pressing Escape while closed is a no-op
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const menuItems = Array.from(
      fixture.nativeElement.querySelectorAll('[role="menu"] [role="menuitem"]'),
    ) as HTMLAnchorElement[];
    expect(menuItems.length).toBeGreaterThan(1);
    expect(document.activeElement).toBe(menuItems[0]);

    menuItems[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(menuItems[1]);

    menuItems[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(menuItems[menuItems.length - 1]);

    menuItems[menuItems.length - 1].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
    );
    expect(document.activeElement).toBe(menuItems[0]);

    menuItems[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });

  it('handles click toggle, mouseenter/mouseleave scheduled close, and cancelClose', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();

    const trigger = fixture.nativeElement.querySelector(
      'button[aria-haspopup="menu"]',
    ) as HTMLButtonElement;
    const wrapper = trigger.parentElement as HTMLElement;

    // Click toggles open then closed
    trigger.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    trigger.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    // Mouseenter opens, mouseleave schedules close, re-enter cancels close
    wrapper.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    wrapper.dispatchEvent(new MouseEvent('mouseleave'));
    wrapper.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(200);
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    // Mouseleave without re-enter closes after timeout
    wrapper.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(200);
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('renders a contextual docs link matching the active demo suite', async () => {
    const router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();

    await router.navigateByUrl('/demo/browser-apis');
    fixture.detectChanges();

    const docsLink = fixture.nativeElement.querySelector(
      'a[href="/docs/browser-web-apis"]',
    ) as HTMLAnchorElement | null;
    expect(docsLink).toBeTruthy();
    expect(docsLink?.textContent).toContain('Browser APIs Docs');

    await router.navigateByUrl('/demo/security');
    fixture.detectChanges();

    const securityLink = fixture.nativeElement.querySelector(
      'a[href="/docs/security"]',
    ) as HTMLAnchorElement | null;
    expect(securityLink).toBeTruthy();
    expect(securityLink?.textContent).toContain('Security Docs');
  });

  it('renders slim desktop subnav without duplicate logo or Docs link', () => {
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const demoHeader = host.querySelector('.demo-header') as HTMLElement;
    expect(demoHeader).toBeTruthy();
    expect(demoHeader.classList.contains('hidden')).toBe(true);
    expect(demoHeader.classList.contains('lg:block')).toBe(true);
    expect(demoHeader.classList.contains('h-[44px]')).toBe(true);

    expect(demoHeader.querySelector('.demo-logo-link')).toBeNull();
    expect(demoHeader.querySelector('a[href="/docs"]')).toBeNull();
    expect(demoHeader.textContent).not.toContain('Angular Helpers');
    expect(demoHeader.textContent).not.toContain('⚡');

    const desktopItems = demoHeader.querySelectorAll(
      'nav[aria-label="Demo sections"] .demo-nav-item',
    );
    expect(desktopItems.length).toBe(7);
  });

  it('opens mobile All Demos sheet with all 10 routes and closes via Close, backdrop, Escape, and navigation', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/demo/browser-apis');

    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const mobileNav = host.querySelector('nav[aria-label="Mobile demo navigation"]') as HTMLElement;
    expect(mobileNav).toBeTruthy();
    expect(mobileNav.querySelector('[data-testid="mobile-active-demo"]')?.textContent).toContain(
      'Browser APIs',
    );

    const trigger = mobileNav.querySelector('button[aria-haspopup="dialog"]') as HTMLButtonElement;
    expect(trigger).toBeTruthy();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('#mobile-demos-sheet')).toBeNull();

    // Open sheet
    trigger.click();
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const sheet = host.querySelector('#mobile-demos-sheet') as HTMLElement;
    expect(sheet).toBeTruthy();
    expect(sheet.getAttribute('role')).toBe('dialog');
    expect(sheet.getAttribute('aria-modal')).toBe('true');

    const closeBtn = sheet.querySelector(
      'button[aria-label="Close all demos"]',
    ) as HTMLButtonElement;
    expect(document.activeElement).toBe(closeBtn);

    const sheetLinks = Array.from(sheet.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(sheetLinks).toEqual([
      '/demo',
      '/demo/browser-apis',
      '/demo/security',
      '/demo/security-utilities',
      '/demo/security-signal-forms',
      '/demo/worker-http',
      '/demo/worker-http-benchmark',
      '/demo/openlayers',
      '/demo/storage',
      '/demo/yjs',
    ]);

    // Close via Close button restores focus
    closeBtn.click();
    fixture.detectChanges();
    expect(host.querySelector('#mobile-demos-sheet')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Re-open and close via backdrop click
    trigger.click();
    fixture.detectChanges();
    const backdrop = host.querySelector('[data-testid="mobile-sheet-backdrop"]') as HTMLElement;
    backdrop.click();
    fixture.detectChanges();
    expect(host.querySelector('#mobile-demos-sheet')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Re-open and close via Escape key
    trigger.click();
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(host.querySelector('#mobile-demos-sheet')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Re-open and close via route navigation to nested sub-route
    trigger.click();
    fixture.detectChanges();
    await router.navigateByUrl('/demo/security-signal-forms');
    fixture.detectChanges();
    expect(host.querySelector('#mobile-demos-sheet')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(mobileNav.querySelector('[data-testid="mobile-active-demo"]')?.textContent).toContain(
      'Signal Forms',
    );

    // Security desktop dropdown trigger should be active for nested route
    const securityTrigger = Array.from(
      host.querySelectorAll('.demo-header button[aria-haspopup="menu"]'),
    ).find((el) => el.textContent?.includes('Security'));
    expect(securityTrigger?.classList.contains('demo-nav-item--active')).toBe(true);
  });
});
