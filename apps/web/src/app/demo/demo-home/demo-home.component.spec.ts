import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { DemoHomeComponent } from './demo-home.component';
import { PUBLIC_DEMO_SECTIONS } from '../config/demo.config';
import { PACKAGES } from '../../core/config/packages.data';
import { AnalyticsService } from '../../core/services/analytics.service';
import { PackageManagerService } from '../../core/services/package-manager.service';
import {
  formatPackageWithChannel,
  getPackageReleaseChannel,
} from '../../core/config/release-channel';

describe('DemoHomeComponent', () => {
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    announceMock = vi.fn();
    TestBed.configureTestingModule({
      imports: [DemoHomeComponent],
      providers: [
        provideRouter([]),
        PackageManagerService,
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders all demo cards with accurate Browser Web APIs count, Open demo, Docs, and quick-install strips', () => {
    const fixture = TestBed.createComponent(DemoHomeComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const cards = host.querySelectorAll('article.demo-card');
    expect(cards.length).toBe(PUBLIC_DEMO_SECTIONS.length);

    const browserApisCard = host.querySelector(
      '[data-testid="demo-card-browser-apis"]',
    ) as HTMLElement;
    expect(browserApisCard).toBeTruthy();
    expect(browserApisCard.textContent).toContain('43 more typed Angular services');
    expect(browserApisCard.textContent).toContain('pnpm add @angular-helpers/browser-web-apis');

    const links = Array.from(browserApisCard.querySelectorAll('a'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/demo/browser-apis',
      '/docs/browser-web-apis',
    ]);
  });

  it('renders 9 unique package cards covering 100% of packages with demos, zero duplicate install commands, and grouped sub-demo links', () => {
    const packagesWithDemos = PACKAGES.filter((pkg) => pkg.demoLink !== null);
    const fixture = TestBed.createComponent(DemoHomeComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const cards = Array.from(host.querySelectorAll('article.demo-card'));
    expect(cards).toHaveLength(packagesWithDemos.length);

    const installCommands = cards.map((card) =>
      card.querySelector('[data-testid="demo-card-install-strip"] code')?.textContent?.trim(),
    );
    expect(new Set(installCommands).size).toBe(packagesWithDemos.length);

    for (const pkg of packagesWithDemos) {
      const expectedTarget = formatPackageWithChannel(
        pkg.npmPackage,
        getPackageReleaseChannel(pkg.npmPackage),
      );
      expect(installCommands).toContain(`pnpm add ${expectedTarget}`);
    }

    const channelBadges = host.querySelectorAll<HTMLElement>(
      '[data-testid="demo-package-channel-badge"]',
    );
    expect(channelBadges).toHaveLength(1);
    expect(channelBadges[0].textContent?.trim()).toBe('@next');
    expect(
      host
        .querySelector('[data-testid="demo-card-ai"] [data-testid="demo-card-install-strip"] code')
        ?.textContent?.trim(),
    ).toBe('pnpm add @angular-helpers/ai@next');

    const securitySubLinks = Array.from(
      host.querySelectorAll(
        '[data-testid="demo-card-security"] [data-testid="demo-card-subdemos"] a',
      ),
    ).map((a) => a.getAttribute('href'));
    expect(securitySubLinks).toEqual([
      '/demo/security',
      '/demo/security-utilities',
      '/demo/security-signal-forms',
    ]);

    const workerHttpSubLinks = Array.from(
      host.querySelectorAll(
        '[data-testid="demo-card-worker-http"] [data-testid="demo-card-subdemos"] a',
      ),
    ).map((a) => a.getAttribute('href'));
    expect(workerHttpSubLinks).toEqual(['/demo/worker-http', '/demo/worker-http-benchmark']);
  });

  it('copies install command to clipboard, announces via LiveAnnouncerService, and resets feedback', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(DemoHomeComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const copyBtn = host.querySelector(
      'button[aria-label="Copy install command for Browser Web APIs"]',
    ) as HTMLButtonElement;
    expect(copyBtn).toBeTruthy();

    const analytics = TestBed.inject(AnalyticsService);
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');

    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledWith('pnpm add @angular-helpers/browser-web-apis');
    expect(copyBtn.textContent?.trim()).toBe('Copied');
    expect(announceMock).toHaveBeenCalledWith(
      'pnpm install command for Browser Web APIs copied to clipboard',
    );
    expect(trackEventSpy).toHaveBeenCalledWith('copy_install_command', {
      package: '@angular-helpers/browser-web-apis',
      package_manager: 'pnpm',
      source: 'demo-home',
    });

    // Clicking again before timeout clears previous timer cleanly
    vi.advanceTimersByTime(1000);
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    vi.advanceTimersByTime(1000);
    fixture.detectChanges();
    expect(copyBtn.textContent?.trim()).toBe('Copied');

    vi.advanceTimersByTime(800);
    fixture.detectChanges();
    expect(copyBtn.textContent?.trim()).toBe('Copy');
  });

  it('shows per-card failure feedback, clears prior copied card, announces failure, and cleans up timers on destroy', async () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Clipboard denied'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(DemoHomeComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const firstCopyBtn = host.querySelector(
      'button[aria-label="Copy install command for Browser Web APIs"]',
    ) as HTMLButtonElement;
    const secondCopyBtn = host.querySelector(
      'button[aria-label="Copy install command for Core Foundation"]',
    ) as HTMLButtonElement;

    firstCopyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(firstCopyBtn.textContent?.trim()).toBe('Copied');

    secondCopyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(firstCopyBtn.textContent?.trim()).toBe('Copy');
    expect(secondCopyBtn.textContent?.trim()).toBe('Copy failed');
    expect(secondCopyBtn.getAttribute('aria-label')).toBe(
      'Copy failed for Core Foundation install command',
    );
    expect(announceMock).toHaveBeenCalledWith(
      'Failed to copy pnpm install command for Core Foundation to clipboard',
    );

    clearTimeoutSpy.mockClear();
    fixture.destroy();
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it('falls back to document.execCommand("copy") when navigator.clipboard is missing', async () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });
    const execCommandMock = vi.fn().mockReturnValue(true);
    const originalExecCommand = document.execCommand;
    Object.defineProperty(document, 'execCommand', {
      value: execCommandMock,
      configurable: true,
      writable: true,
    });

    try {
      const fixture = TestBed.createComponent(DemoHomeComponent);
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;

      const copyBtn = host.querySelector(
        'button[aria-label="Copy install command for Browser Web APIs"]',
      ) as HTMLButtonElement;
      copyBtn.click();
      await Promise.resolve();
      await Promise.resolve();
      fixture.detectChanges();

      expect(execCommandMock).toHaveBeenCalledWith('copy');
      expect(copyBtn.textContent?.trim()).toBe('Copied');
      expect(announceMock).toHaveBeenCalledWith(
        'pnpm install command for Browser Web APIs copied to clipboard',
      );
    } finally {
      Object.defineProperty(document, 'execCommand', {
        value: originalExecCommand,
        configurable: true,
        writable: true,
      });
    }
  });

  it('handles missing clipboard API and unavailable legacy fallback with failure feedback', async () => {
    vi.useFakeTimers();
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });

    const fixture = TestBed.createComponent(DemoHomeComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const copyBtn = host.querySelector(
      'button[aria-label="Copy install command for Browser Web APIs"]',
    ) as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(copyBtn.textContent?.trim()).toBe('Copy failed');
    expect(announceMock).toHaveBeenCalledWith(
      'Failed to copy pnpm install command for Browser Web APIs to clipboard',
    );

    vi.advanceTimersByTime(1800);
    fixture.detectChanges();
    expect(copyBtn.textContent?.trim()).toBe('Copy');
  });

  it('switches package manager via an accessible radiogroup across all 9 demo cards and wraps install commands without truncate', () => {
    const fixture = TestBed.createComponent(DemoHomeComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    const switcher = host.querySelector('[data-testid="demo-home-pm-switcher"]') as HTMLElement;
    expect(switcher).toBeTruthy();

    const radiogroup = switcher.querySelector(
      '[role="radiogroup"][aria-label="Package manager"]',
    ) as HTMLElement;
    expect(radiogroup).toBeTruthy();
    expect(switcher.querySelector('[role="tablist"]')).toBeNull();
    expect(switcher.querySelector('[role="tab"]')).toBeNull();

    const radios = Array.from(
      radiogroup.querySelectorAll('button[role="radio"]'),
    ) as HTMLButtonElement[];
    expect(radios.map((r) => r.textContent?.trim())).toEqual([
      'ng add',
      'pnpm',
      'npm',
      'yarn',
      'bun',
    ]);

    // Default selection is pnpm (index 1)
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
      'false',
      'false',
    ]);
    expect(radios.map((r) => r.getAttribute('tabindex'))).toEqual(['-1', '0', '-1', '-1', '-1']);

    const strips = Array.from(
      host.querySelectorAll('[data-testid="demo-card-install-strip"] code'),
    ) as HTMLElement[];
    expect(strips.length).toBe(PUBLIC_DEMO_SECTIONS.length);

    // Click through all five package managers and verify aria-checked, tabindex, and install commands
    const expectedPrefixes = [
      /^ng add @angular-helpers\//,
      /^pnpm add @angular-helpers\//,
      /^npm install @angular-helpers\//,
      /^yarn add @angular-helpers\//,
      /^bun add @angular-helpers\//,
    ];

    for (let i = 0; i < radios.length; i++) {
      radios[i].click();
      fixture.detectChanges();

      expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(
        radios.map((_, idx) => String(idx === i)),
      );
      expect(radios.map((r) => r.getAttribute('tabindex'))).toEqual(
        radios.map((_, idx) => (idx === i ? '0' : '-1')),
      );

      for (const code of strips) {
        expect(code.textContent?.trim()).toMatch(expectedPrefixes[i]);
        expect(code.classList.contains('truncate')).toBe(false);
        expect(code.classList.contains('whitespace-normal')).toBe(true);
        expect(code.classList.contains('break-words')).toBe(true);
      }
    }

    // Verify exact command for ng add
    radios[0].click();
    fixture.detectChanges();
    expect(strips[0].textContent?.trim()).toBe('ng add @angular-helpers/browser-web-apis');

    // Verify roving focus with ArrowRight, ArrowDown, End, ArrowLeft, ArrowUp, Home
    const pmService = TestBed.inject(PackageManagerService);
    radios[0].focus();
    expect(document.activeElement).toBe(radios[0]);

    radios[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(document.activeElement).toBe(radios[1]);
    expect(pmService.current()).toBe('pnpm');
    expect(radios[1].getAttribute('aria-checked')).toBe('true');
    expect(radios[1].getAttribute('tabindex')).toBe('0');
    expect(strips[0].textContent?.trim()).toBe('pnpm add @angular-helpers/browser-web-apis');

    radios[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();
    expect(document.activeElement).toBe(radios[2]);
    expect(pmService.current()).toBe('npm');
    expect(radios[2].getAttribute('aria-checked')).toBe('true');
    expect(radios[2].getAttribute('tabindex')).toBe('0');
    expect(strips[0].textContent?.trim()).toBe('npm install @angular-helpers/browser-web-apis');

    radios[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    fixture.detectChanges();
    expect(document.activeElement).toBe(radios[4]);
    expect(pmService.current()).toBe('bun');
    expect(radios[4].getAttribute('aria-checked')).toBe('true');
    expect(radios[4].getAttribute('tabindex')).toBe('0');
    expect(strips[0].textContent?.trim()).toBe('bun add @angular-helpers/browser-web-apis');

    radios[4].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    fixture.detectChanges();
    expect(document.activeElement).toBe(radios[3]);
    expect(pmService.current()).toBe('yarn');
    expect(radios[3].getAttribute('aria-checked')).toBe('true');
    expect(radios[3].getAttribute('tabindex')).toBe('0');
    expect(strips[0].textContent?.trim()).toBe('yarn add @angular-helpers/browser-web-apis');

    radios[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    fixture.detectChanges();
    expect(document.activeElement).toBe(radios[2]);
    expect(pmService.current()).toBe('npm');
    expect(radios[2].getAttribute('aria-checked')).toBe('true');

    radios[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    fixture.detectChanges();
    expect(document.activeElement).toBe(radios[0]);
    expect(pmService.current()).toBe('ng add');
    expect(radios[0].getAttribute('aria-checked')).toBe('true');
    expect(radios[0].getAttribute('tabindex')).toBe('0');
    expect(strips[0].textContent?.trim()).toBe('ng add @angular-helpers/browser-web-apis');
  });
});
