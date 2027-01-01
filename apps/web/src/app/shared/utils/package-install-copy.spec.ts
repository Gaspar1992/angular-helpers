import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import { AnalyticsService } from '../../core/services/analytics.service';
import { PackageManagerService } from '../../core/services/package-manager.service';
import { injectPackageInstallCopy, type PackageInstallCopyOptions } from './package-install-copy';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

function createHostComponent(options: PackageInstallCopyOptions) {
  @Component({
    template: '',
  })
  class TestInstallCopyHostComponent {
    readonly installCopy = injectPackageInstallCopy(options);
  }

  return TestBed.createComponent(TestInstallCopyHostComponent);
}

describe('injectPackageInstallCopy', () => {
  let writeTextMock: ReturnType<typeof vi.fn>;
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    writeTextMock = vi.fn().mockResolvedValue(true);
    announceMock = vi.fn();
    vi.mocked(injectClipboard).mockReturnValue({
      writeText: writeTextMock,
    } as never);

    TestBed.configureTestingModule({
      providers: [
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
    vi.clearAllMocks();
    TestBed.resetTestingModule();
    window.localStorage.clear();
  });

  it('copies install command, sets copiedKey, announces, tracks analytics, and resets after resetMs', async () => {
    const analytics = TestBed.inject(AnalyticsService);
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');
    const fixture = createHostComponent({
      resetMs: 2000,
      analyticsSource: 'docs-landing',
    });
    const { installCopy } = fixture.componentInstance;

    const ok = await installCopy.copy({
      key: '@angular-helpers/core',
      npmPackage: '@angular-helpers/core',
      successAnnouncement: 'Install command copied',
    });

    expect(ok).toBe(true);
    expect(writeTextMock).toHaveBeenCalledWith('pnpm add @angular-helpers/core');
    expect(installCopy.copiedKey()).toBe('@angular-helpers/core');
    expect(installCopy.failedKey()).toBeNull();
    expect(announceMock).toHaveBeenCalledWith('Install command copied');
    expect(trackEventSpy).toHaveBeenCalledWith('copy_install_command', {
      package: '@angular-helpers/core',
      package_manager: 'pnpm',
      source: 'docs-landing',
    });

    vi.advanceTimersByTime(1999);
    expect(installCopy.copiedKey()).toBe('@angular-helpers/core');

    vi.advanceTimersByTime(1);
    expect(installCopy.copiedKey()).toBeNull();
  });

  it('omits analytics tracking when analyticsSource is not configured', async () => {
    const analytics = TestBed.inject(AnalyticsService);
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');
    const fixture = createHostComponent({ resetMs: 2000 });
    const { installCopy } = fixture.componentInstance;

    await installCopy.copy({
      key: '@angular-helpers/core',
      npmPackage: '@angular-helpers/core',
      successAnnouncement: 'Copied',
    });

    expect(trackEventSpy).not.toHaveBeenCalled();
  });

  it('passes legacy: true to injectClipboard when legacy option is enabled', () => {
    createHostComponent({ resetMs: 1800, legacy: true });
    expect(injectClipboard).toHaveBeenCalledWith({ legacy: true });
  });

  it('sets failedKey, clears prior copiedKey, announces failure, and resets after resetMs', async () => {
    writeTextMock.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const fixture = createHostComponent({ resetMs: 1800, analyticsSource: 'demo-home' });
    const { installCopy } = fixture.componentInstance;

    await installCopy.copy({
      key: '/demo/core',
      npmPackage: '@angular-helpers/core',
      successAnnouncement: (pm) => `${pm} copied`,
    });
    expect(installCopy.copiedKey()).toBe('/demo/core');

    const ok = await installCopy.copy({
      key: '/demo/security',
      npmPackage: '@angular-helpers/security',
      failureAnnouncement: (pm) => `Failed to copy ${pm} command`,
    });

    expect(ok).toBe(false);
    expect(installCopy.copiedKey()).toBeNull();
    expect(installCopy.failedKey()).toBe('/demo/security');
    expect(announceMock).toHaveBeenCalledWith('Failed to copy pnpm command');

    vi.advanceTimersByTime(1799);
    expect(installCopy.failedKey()).toBe('/demo/security');

    vi.advanceTimersByTime(1);
    expect(installCopy.failedKey()).toBeNull();
  });

  it('cancels prior reset timer on repeated clicks before starting a new timer', async () => {
    const fixture = createHostComponent({ resetMs: 1800 });
    const { installCopy } = fixture.componentInstance;

    await installCopy.copy({
      key: '@angular-helpers/core',
      npmPackage: '@angular-helpers/core',
    });

    vi.advanceTimersByTime(1000);
    await installCopy.copy({
      key: '@angular-helpers/core',
      npmPackage: '@angular-helpers/core',
    });

    vi.advanceTimersByTime(1000);
    expect(installCopy.copiedKey()).toBe('@angular-helpers/core');

    vi.advanceTimersByTime(800);
    expect(installCopy.copiedKey()).toBeNull();
  });

  it('resets copied state when package manager changes if resetOnPackageManagerChange is true', async () => {
    const pmService = TestBed.inject(PackageManagerService);
    const fixture = createHostComponent({
      resetMs: 1800,
      resetOnPackageManagerChange: true,
    });
    fixture.detectChanges();
    const { installCopy } = fixture.componentInstance;

    await installCopy.copy({
      key: '@angular-helpers/core',
      npmPackage: '@angular-helpers/core',
    });
    expect(installCopy.copiedKey()).toBe('@angular-helpers/core');

    pmService.setPackageManager('npm');
    fixture.detectChanges();

    expect(installCopy.copiedKey()).toBeNull();
  });

  it('routes unsupported clipboard through failedKey and failureAnnouncement when isSupported() is false', async () => {
    vi.mocked(injectClipboard).mockReturnValue({
      isSupported: signal(false).asReadonly(),
      writeText: writeTextMock,
    } as never);

    const fixture = createHostComponent({ resetMs: 1800 });
    const { installCopy } = fixture.componentInstance;

    const ok = await installCopy.copy({
      key: '@angular-helpers/core',
      npmPackage: '@angular-helpers/core',
      failureAnnouncement: (pm) => `Failed to copy ${pm} command`,
    });

    expect(ok).toBe(false);
    expect(writeTextMock).not.toHaveBeenCalled();
    expect(installCopy.copiedKey()).toBeNull();
    expect(installCopy.failedKey()).toBe('@angular-helpers/core');
    expect(installCopy.copyFailed()).toBe(true);
    expect(announceMock).toHaveBeenCalledWith('Failed to copy pnpm command');

    vi.advanceTimersByTime(1800);
    expect(installCopy.failedKey()).toBeNull();
    expect(installCopy.copyFailed()).toBe(false);
  });

  it('clears pending timers on destroy and ignores late-resolving writeText promises', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    let resolveWrite!: (value: boolean) => void;
    writeTextMock.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveWrite = resolve;
        }),
    );

    const fixture = createHostComponent({ resetMs: 2000 });
    const { installCopy } = fixture.componentInstance;

    const pendingCopy = installCopy.copy({
      key: '@angular-helpers/core',
      npmPackage: '@angular-helpers/core',
      successAnnouncement: 'Copied',
    });

    fixture.destroy();
    resolveWrite(true);
    const result = await pendingCopy;

    expect(result).toBe(false);
    expect(installCopy.copiedKey()).toBeNull();
    expect(announceMock).not.toHaveBeenCalled();

    // Also verify active timer is cleared on destroy
    writeTextMock.mockResolvedValueOnce(true);
    const fixture2 = createHostComponent({ resetMs: 2000 });
    await fixture2.componentInstance.installCopy.copy({
      key: '@angular-helpers/core',
      npmPackage: '@angular-helpers/core',
    });
    clearTimeoutSpy.mockClear();
    fixture2.destroy();
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it('supports releaseChannel and reactive resetMs and analyticsSource inputs', async () => {
    const analytics = TestBed.inject(AnalyticsService);
    const trackEventSpy = vi.spyOn(analytics, 'trackEvent');
    const resetMs = signal(1500);
    const analyticsSource = signal<string | undefined>('pkg-card');

    const fixture = createHostComponent({
      resetMs,
      analyticsSource,
    });
    const { installCopy } = fixture.componentInstance;

    const ok = await installCopy.copy({
      key: '@angular-helpers/ai',
      npmPackage: '@angular-helpers/ai',
      releaseChannel: 'next',
    });

    expect(ok).toBe(true);
    expect(writeTextMock).toHaveBeenCalledWith('pnpm add @angular-helpers/ai@next');
    expect(installCopy.copied()).toBe(true);
    expect(installCopy.copiedKey()).toBe('@angular-helpers/ai');
    expect(trackEventSpy).toHaveBeenCalledWith('copy_install_command', {
      package: '@angular-helpers/ai',
      package_manager: 'pnpm',
      source: 'pkg-card',
    });

    vi.advanceTimersByTime(1499);
    expect(installCopy.copied()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(installCopy.copied()).toBe(false);

    // Update reactive inputs and verify updated behavior
    trackEventSpy.mockClear();
    resetMs.set(600);
    analyticsSource.set(undefined);

    await installCopy.copy({
      key: '@angular-helpers/core',
      npmPackage: '@angular-helpers/core',
      releaseChannel: 'stable',
    });

    expect(writeTextMock).toHaveBeenCalledWith('pnpm add @angular-helpers/core');
    expect(trackEventSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(600);
    expect(installCopy.copied()).toBe(false);
  });
});
