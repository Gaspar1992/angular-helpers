import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { FocusHandoffTarget } from '../../shared/directives/focus-handoff.directive';
import { DemoStatusBannerComponent, type DemoBannerTone } from './demo-status-banner.component';

@Component({
  imports: [DemoStatusBannerComponent],
  template: `
    <article class="demo-viewer-card">
      <button type="button" id="card-fallback-btn">Card Action</button>
      <button type="button" id="explicit-target-btn">Explicit Target</button>
      @if (visible()) {
        <app-demo-status-banner
          [tone]="tone()"
          [title]="title()"
          [message]="message()"
          [dismissible]="dismissible()"
          [dismissFocusTarget]="dismissFocusTarget()"
          [retryLabel]="retryLabel()"
          [retryDisabled]="retryDisabled()"
          testId="banner-test"
          (dismiss)="onDismiss()"
          (retry)="retryCount.set(retryCount() + 1)"
        />
      }
    </article>
    <main id="main-content">Main</main>
  `,
})
class HostComponent {
  readonly visible = signal(true);
  readonly unmountOnDismiss = signal(false);
  readonly dismissFocusTarget = signal<FocusHandoffTarget>(null);
  readonly tone = signal<DemoBannerTone>('info');
  readonly title = signal('Heads up');
  readonly message = signal('Informational status');
  readonly dismissible = signal(false);
  readonly retryLabel = signal('');
  readonly retryDisabled = signal(false);
  readonly dismissCount = signal(0);
  readonly retryCount = signal(0);

  protected onDismiss(): void {
    this.dismissCount.set(this.dismissCount() + 1);
    if (this.unmountOnDismiss()) {
      this.visible.set(false);
    }
  }
}

@Component({
  imports: [DemoStatusBannerComponent],
  template: `
    @if (visible()) {
      <app-demo-status-banner
        message="Standalone alert"
        [dismissible]="true"
        (dismiss)="visible.set(false)"
      />
    }
    <main id="main-content">Main</main>
  `,
})
class StandaloneBannerHostComponent {
  readonly visible = signal(true);
}

describe('DemoStatusBannerComponent', () => {
  it('renders role="status" for info/success/warning and role="alert" for error', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const banner = el.querySelector('[data-testid="banner-test"]');

    expect(banner?.getAttribute('role')).toBe('status');
    expect(banner?.getAttribute('aria-live')).toBe('polite');
    expect(banner?.textContent).toContain('Heads up');
    expect(banner?.textContent).toContain('Informational status');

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

  it('hands focus to explicit dismissFocusTarget when provided', () => {
    const fixture = TestBed.createComponent(HostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.componentInstance.dismissible.set(true);
      fixture.componentInstance.unmountOnDismiss.set(true);
      fixture.componentInstance.dismissFocusTarget.set('#explicit-target-btn');
      fixture.detectChanges();

      const dismissBtn = el.querySelector<HTMLButtonElement>(
        'button[aria-label="Dismiss message"]',
      )!;
      const explicitTarget = el.querySelector<HTMLButtonElement>('#explicit-target-btn')!;

      dismissBtn.focus();
      dismissBtn.click();
      fixture.detectChanges();

      expect(el.querySelector('app-demo-status-banner')).toBeNull();
      expect(document.activeElement).toBe(explicitTarget);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('falls back to nearest focusable control in enclosing card when dismissFocusTarget is omitted', () => {
    const fixture = TestBed.createComponent(HostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.componentInstance.dismissible.set(true);
      fixture.componentInstance.unmountOnDismiss.set(true);
      fixture.detectChanges();

      const dismissBtn = el.querySelector<HTMLButtonElement>(
        'button[aria-label="Dismiss message"]',
      )!;
      const cardBtn = el.querySelector<HTMLButtonElement>('#card-fallback-btn')!;

      dismissBtn.focus();
      dismissBtn.click();
      fixture.detectChanges();

      expect(el.querySelector('app-demo-status-banner')).toBeNull();
      expect(document.activeElement).toBe(cardBtn);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('falls back to #main-content when no enclosing card control exists', () => {
    const fixture = TestBed.createComponent(StandaloneBannerHostComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const dismissBtn = el.querySelector<HTMLButtonElement>(
        'button[aria-label="Dismiss message"]',
      )!;
      const main = el.querySelector<HTMLElement>('#main-content')!;

      dismissBtn.focus();
      dismissBtn.click();
      fixture.detectChanges();

      expect(main.getAttribute('tabindex')).toBe('-1');
      expect(document.activeElement).toBe(main);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });
});
