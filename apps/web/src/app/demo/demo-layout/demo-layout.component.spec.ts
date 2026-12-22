import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DemoLayoutComponent } from './demo-layout.component';

@Component({ template: '' })
class DummyRouteComponent {}

describe('DemoLayoutComponent menu keyboard navigation', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DemoLayoutComponent],
      providers: [
        provideRouter([
          { path: 'demo/browser-apis', component: DummyRouteComponent },
          { path: 'demo/security', component: DummyRouteComponent },
          { path: 'demo/worker-http', component: DummyRouteComponent },
          { path: 'demo/openlayers', component: DummyRouteComponent },
          { path: 'demo/storage', component: DummyRouteComponent },
          { path: 'demo/yjs', component: DummyRouteComponent },
        ]),
      ],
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

  it('renders BrandLinkComponent with accessible name and aria-hidden icon', () => {
    const fixture = TestBed.createComponent(DemoLayoutComponent);
    fixture.detectChanges();

    const brandLink = fixture.nativeElement.querySelector('app-brand-link a') as HTMLAnchorElement;
    expect(brandLink).toBeTruthy();
    expect(brandLink.getAttribute('aria-label')).toBe('Angular Helpers home');
    expect(brandLink.getAttribute('href')).toBe('/');

    const icon = brandLink.querySelector('.demo-logo-icon') as HTMLElement;
    expect(icon).toBeTruthy();
    expect(icon.getAttribute('aria-hidden')).toBe('true');
  });
});
