import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DemoStatusBannerComponent, type DemoBannerTone } from './demo-status-banner.component';

@Component({
  imports: [DemoStatusBannerComponent],
  template: `
    <app-demo-status-banner
      [tone]="tone()"
      [title]="title()"
      [message]="message()"
      [meta]="meta()"
      [dismissible]="dismissible()"
      [retryLabel]="retryLabel()"
      [retryDisabled]="retryDisabled()"
      testId="banner-test"
      (dismiss)="dismissCount.set(dismissCount() + 1)"
      (retry)="retryCount.set(retryCount() + 1)"
    />
  `,
})
class HostComponent {
  readonly tone = signal<DemoBannerTone>('info');
  readonly title = signal('Heads up');
  readonly message = signal('Informational status');
  readonly meta = signal('');
  readonly dismissible = signal(false);
  readonly retryLabel = signal('');
  readonly retryDisabled = signal(false);
  readonly dismissCount = signal(0);
  readonly retryCount = signal(0);
}

describe('DemoStatusBannerComponent', () => {
  it('renders role="status" for info/success/warning and role="alert" for error', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const banner = el.querySelector('[data-testid="banner-test"]');

    expect(banner?.getAttribute('role')).toBe('status');
    expect(banner?.getAttribute('aria-live')).toBe('polite');
    expect(banner?.getAttribute('aria-atomic')).toBe('true');
    expect(banner?.textContent).toContain('Heads up');
    expect(banner?.textContent).toContain('Informational status');
    expect(banner?.querySelector('[aria-hidden="true"]')).toBeTruthy();

    for (const tone of ['success', 'warning'] as const) {
      fixture.componentInstance.tone.set(tone);
      fixture.detectChanges();
      expect(banner?.getAttribute('role')).toBe('status');
      expect(banner?.getAttribute('aria-live')).toBe('polite');
    }

    fixture.componentInstance.tone.set('error');
    fixture.detectChanges();
    expect(banner?.getAttribute('role')).toBe('alert');
    expect(banner?.getAttribute('aria-live')).toBe('assertive');
  });

  it('renders optional meta text when provided and hides it when empty', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="demo-status-banner-meta"]')).toBeNull();

    fixture.componentInstance.meta.set('12.5ms');
    fixture.detectChanges();

    const metaEl = el.querySelector('[data-testid="demo-status-banner-meta"]');
    expect(metaEl?.textContent?.trim()).toBe('12.5ms');
  });

  it('keeps the live-region element persistently mounted when message is empty and announces on first update', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.message.set('');
    fixture.componentInstance.title.set('');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const host = el.querySelector('app-demo-status-banner') as HTMLElement;
    const liveRegion = host.querySelector('[aria-live]') as HTMLElement;

    expect(host.classList.contains('sr-only')).toBe(true);
    expect(liveRegion).toBeTruthy();
    expect(liveRegion.getAttribute('role')).toBe('status');
    expect(liveRegion.getAttribute('aria-live')).toBe('polite');
    expect(el.querySelector('[data-testid="banner-test"]')).toBeNull();

    fixture.componentInstance.tone.set('error');
    fixture.componentInstance.message.set('Operation failed');
    fixture.detectChanges();

    expect(host.classList.contains('sr-only')).toBe(false);
    expect(liveRegion.getAttribute('role')).toBe('alert');
    expect(liveRegion.getAttribute('aria-live')).toBe('assertive');
    expect(liveRegion.getAttribute('data-testid')).toBe('banner-test');
    expect(liveRegion.textContent).toContain('Operation failed');
  });

  it('emits retry and dismiss outputs when buttons are enabled and clicked', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.dismissible.set(true);
    fixture.componentInstance.retryLabel.set('Retry');
    fixture.componentInstance.title.set('');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const retryBtn = Array.from(el.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'Retry',
    );
    const dismissBtn = el.querySelector(
      'button[aria-label="Dismiss message"]',
    ) as HTMLButtonElement;

    expect(retryBtn).toBeTruthy();
    expect(dismissBtn).toBeTruthy();

    retryBtn?.click();
    dismissBtn.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.retryCount()).toBe(1);
    expect(fixture.componentInstance.dismissCount()).toBe(1);

    fixture.componentInstance.retryDisabled.set(true);
    fixture.detectChanges();
    expect(retryBtn?.disabled).toBe(true);
  });
});
