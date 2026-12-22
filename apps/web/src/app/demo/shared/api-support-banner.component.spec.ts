import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiSupportBannerComponent } from './api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from './api-error-normalizer';

@Component({
  imports: [ApiSupportBannerComponent],
  template: `
    <app-api-support-banner
      apiName="Geolocation"
      icon="📍"
      titleId="geo-test-title"
      description="Get device location."
      [supported]="supported()"
      [permissionName]="permissionName()"
      [permissionOverride]="permissionOverride()"
      mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API"
      [error]="error()"
      [retryLabel]="retryLabel()"
      [showReset]="showReset()"
      (retry)="retryCount.set(retryCount() + 1)"
      (resetError)="onReset()"
    >
      <div apiControls>
        <button type="button" data-testid="trigger-btn" [disabled]="!supported()">Trigger</button>
      </div>
    </app-api-support-banner>
  `,
})
class BannerHostComponent {
  readonly supported = signal(true);
  readonly permissionName = signal<string | null>('geolocation');
  readonly permissionOverride = signal<PermissionState | NotificationPermission | null>(null);
  readonly error = signal<NormalizedApiError | null>(null);
  readonly retryLabel = signal('Retry');
  readonly showReset = signal(true);
  readonly retryCount = signal(0);
  readonly resetCount = signal(0);

  onReset(): void {
    this.resetCount.set(this.resetCount() + 1);
    this.error.set(null);
  }
}

describe('ApiSupportBannerComponent', () => {
  const originalPermissions = Object.getOwnPropertyDescriptor(navigator, 'permissions');

  afterEach(() => {
    if (originalPermissions) {
      Object.defineProperty(navigator, 'permissions', originalPermissions);
    } else {
      Reflect.deleteProperty(navigator, 'permissions');
    }
    vi.restoreAllMocks();
  });

  it('renders supported pill, MDN link, and live permission state from navigator.permissions.query', async () => {
    Object.defineProperty(navigator, 'permissions', {
      value: {
        query: vi.fn().mockResolvedValue({
          state: 'denied',
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }),
      },
      configurable: true,
    });

    const fixture = TestBed.createComponent(BannerHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('SUPPORTED');
    expect(el.textContent).toContain('PERMISSION: DENIED');

    const mdnLink = el.querySelector('a.api-mdn-link') as HTMLAnchorElement | null;
    expect(mdnLink?.href).toContain('developer.mozilla.org/en-US/docs/Web/API/Geolocation_API');
    expect(mdnLink?.target).toBe('_blank');

    const alert = el.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain('Geolocation permission denied');
  });

  it('renders unsupported fallback banner above controls and disables controls when unsupported', () => {
    const fixture = TestBed.createComponent(BannerHostComponent);
    fixture.componentInstance.supported.set(false);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('UNSUPPORTED');

    const status = el.querySelector('[role="status"]');
    expect(status).not.toBeNull();
    expect(status?.textContent).toContain('Geolocation is not supported in this browser');
    expect(status?.querySelector('a')?.getAttribute('href')).toContain('developer.mozilla.org');

    const triggerBtn = el.querySelector('[data-testid="trigger-btn"]') as HTMLButtonElement;
    expect(triggerBtn.disabled).toBe(true);
  });

  it('renders inline role="alert" error banner and emits retry and resetError events', () => {
    Object.defineProperty(navigator, 'permissions', {
      value: undefined,
      configurable: true,
    });

    const fixture = TestBed.createComponent(BannerHostComponent);
    fixture.componentInstance.error.set(
      normalizeApiError(new DOMException('No device', 'NotFoundError'), 'Camera'),
    );
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain('No media device found');
    expect(alert?.textContent).toContain('Connect a camera or microphone');

    const buttons = Array.from(alert?.querySelectorAll('button') ?? []);
    const retryBtn = buttons.find((b) => b.textContent?.trim() === 'Retry');
    const resetBtn = buttons.find((b) => b.textContent?.trim() === 'Reset');

    retryBtn?.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.retryCount()).toBe(1);

    resetBtn?.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.resetCount()).toBe(1);
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('respects permissionOverride and custom retryLabel without Reset when showReset is false', () => {
    const fixture = TestBed.createComponent(BannerHostComponent);
    fixture.componentInstance.permissionName.set(null);
    fixture.componentInstance.permissionOverride.set('denied');
    fixture.componentInstance.retryLabel.set('Check Again');
    fixture.componentInstance.showReset.set(false);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('PERMISSION: DENIED');
    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Check Again');
    expect(alert?.textContent).not.toContain('Reset');
  });
});
