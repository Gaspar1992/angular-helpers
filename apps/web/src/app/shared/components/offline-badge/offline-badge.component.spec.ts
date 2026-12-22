import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { OfflineBadgeComponent } from './offline-badge.component';

describe('OfflineBadgeComponent', () => {
  const originalOnLineDescriptor = Object.getOwnPropertyDescriptor(navigator, 'onLine');

  beforeEach(() => {
    Object.defineProperty(navigator, 'onLine', {
      value: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      imports: [OfflineBadgeComponent],
    });
  });

  afterEach(() => {
    if (originalOnLineDescriptor) {
      Object.defineProperty(navigator, 'onLine', originalOnLineDescriptor);
    }
  });

  it('persistently mounts the role="status" live region and updates content without remounting', () => {
    const fixture = TestBed.createComponent(OfflineBadgeComponent);
    fixture.detectChanges();

    const statusRegion = fixture.nativeElement.querySelector(
      '[role="status"]',
    ) as HTMLElement | null;
    expect(statusRegion).not.toBeNull();
    expect(statusRegion?.getAttribute('aria-live')).toBe('polite');
    expect(statusRegion?.getAttribute('aria-atomic')).toBe('true');
    expect(statusRegion?.textContent?.trim()).toBe('');

    window.dispatchEvent(new Event('offline'));
    fixture.detectChanges();

    const statusRegionAfterOffline = fixture.nativeElement.querySelector(
      '[role="status"]',
    ) as HTMLElement | null;
    expect(statusRegionAfterOffline).toBe(statusRegion);
    expect(statusRegionAfterOffline?.textContent?.trim()).toBe('Offline');
    expect(fixture.nativeElement.querySelector('.animate-pulse')).toBeNull();

    window.dispatchEvent(new Event('online'));
    fixture.detectChanges();

    const statusRegionAfterOnline = fixture.nativeElement.querySelector(
      '[role="status"]',
    ) as HTMLElement | null;
    expect(statusRegionAfterOnline).toBe(statusRegion);
    expect(statusRegionAfterOnline?.textContent?.trim()).toBe('');
  });
});
