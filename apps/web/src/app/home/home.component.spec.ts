import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { HomeComponent } from './home.component';
import { PackageManagerService } from '../core/services/package-manager.service';
import { SeoService } from '../core/services/seo.service';

describe('HomeComponent', () => {
  let originalClipboard: PropertyDescriptor | undefined;

  beforeEach(() => {
    localStorage.clear();
    originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideRouter([]),
        PackageManagerService,
        { provide: SeoService, useValue: { updateMetadata: vi.fn() } },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalClipboard) {
      Object.defineProperty(navigator, 'clipboard', originalClipboard);
    } else {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('switches hero install command across npm, pnpm, yarn, and bun and syncs PackageManagerService', () => {
    const fixture = TestBed.createComponent(HomeComponent);
    const pmService = TestBed.inject(PackageManagerService);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const panel = el.querySelector('#hero-pm-panel') as HTMLElement;
    const code = panel.querySelector('code') as HTMLElement;
    const tabs = Array.from(
      el.querySelectorAll('[role="tablist"][aria-label="Package manager"] button[role="tab"]'),
    ) as HTMLButtonElement[];

    expect(tabs.map((t) => t.textContent?.trim())).toEqual(['npm', 'pnpm', 'yarn', 'bun']);
    expect(code.textContent?.trim()).toBe('pnpm add @angular-helpers/browser-web-apis');

    tabs[0].click();
    fixture.detectChanges();
    expect(pmService.current()).toBe('npm');
    expect(code.textContent?.trim()).toBe('npm install @angular-helpers/browser-web-apis');
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');

    tabs[2].click();
    fixture.detectChanges();
    expect(pmService.current()).toBe('yarn');
    expect(code.textContent?.trim()).toBe('yarn add @angular-helpers/browser-web-apis');

    tabs[3].click();
    fixture.detectChanges();
    expect(pmService.current()).toBe('bun');
    expect(code.textContent?.trim()).toBe('bun add @angular-helpers/browser-web-apis');

    // Keyboard roving focus changes selection too
    tabs[3].focus();
    tabs[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(pmService.current()).toBe('npm');
  });

  it('copies the active package manager command to clipboard and resets copied state', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(HomeComponent);
    const pmService = TestBed.inject(PackageManagerService);
    pmService.setPackageManager('yarn');
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector(
      'button[aria-label="Copy command"]',
    ) as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledWith('yarn add @angular-helpers/browser-web-apis');
    expect(copyBtn.getAttribute('aria-label')).toBe('Command copied to clipboard');

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(copyBtn.getAttribute('aria-label')).toBe('Copy command');
  });

  it('safely skips clipboard writes when navigator.clipboard is unavailable', () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });

    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();

    expect(() => fixture.componentInstance.copyInstallCommand()).not.toThrow();
  });
});
