import { DestroyRef, effect, inject, signal, type Signal } from '@angular/core';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import { AnalyticsService } from '../../core/services/analytics.service';
import {
  PackageManagerService,
  type PackageManager,
} from '../../core/services/package-manager.service';

export interface PackageInstallCopyOptions {
  readonly resetMs: number;
  readonly analyticsSource?: string;
  readonly legacy?: boolean;
  readonly resetOnPackageManagerChange?: boolean;
}

export type AnnouncementMessage = string | ((pm: PackageManager) => string);

export interface PackageInstallCopyRequest {
  readonly key: string;
  readonly npmPackage: string;
  readonly successAnnouncement?: AnnouncementMessage;
  readonly failureAnnouncement?: AnnouncementMessage;
}

export interface PackageInstallCopyState {
  readonly copiedKey: Signal<string | null>;
  readonly failedKey: Signal<string | null>;
  copy(request: PackageInstallCopyRequest): Promise<boolean>;
  reset(): void;
}

function resolveAnnouncement(
  message: AnnouncementMessage | undefined,
  pm: PackageManager,
): string | null {
  if (!message) {
    return null;
  }
  return typeof message === 'function' ? message(pm) : message;
}

/**
 * Injection-context helper that manages package install-command clipboard copy state,
 * timeout resets, live-region announcements, optional analytics, and destroy cleanup.
 */
export function injectPackageInstallCopy(
  options: PackageInstallCopyOptions,
): PackageInstallCopyState {
  const clipboard = options.legacy ? injectClipboard({ legacy: true }) : injectClipboard();
  const pmService = inject(PackageManagerService);
  const liveAnnouncer = inject(LiveAnnouncerService);
  const analytics = inject(AnalyticsService);
  const destroyRef = inject(DestroyRef);

  const copiedKey = signal<string | null>(null);
  const failedKey = signal<string | null>(null);
  let copyResetTimer: ReturnType<typeof setTimeout> | null = null;
  let failureResetTimer: ReturnType<typeof setTimeout> | null = null;
  let isDestroyed = false;

  const clearCopyResetTimer = (): void => {
    if (copyResetTimer !== null) {
      clearTimeout(copyResetTimer);
      copyResetTimer = null;
    }
  };

  const clearFailureResetTimer = (): void => {
    if (failureResetTimer !== null) {
      clearTimeout(failureResetTimer);
      failureResetTimer = null;
    }
  };

  const reset = (): void => {
    clearCopyResetTimer();
    clearFailureResetTimer();
    copiedKey.set(null);
    failedKey.set(null);
  };

  if (options.resetOnPackageManagerChange) {
    effect(() => {
      pmService.current();
      reset();
    });
  }

  destroyRef.onDestroy(() => {
    isDestroyed = true;
    clearCopyResetTimer();
    clearFailureResetTimer();
  });

  const copy = async (request: PackageInstallCopyRequest): Promise<boolean> => {
    if (isDestroyed) {
      return false;
    }
    if (typeof clipboard.isSupported === 'function' && !clipboard.isSupported()) {
      return false;
    }

    const command = pmService.getInstallCommand(request.npmPackage);
    let ok = false;
    try {
      ok = await clipboard.writeText(command);
    } catch {
      ok = false;
    }

    if (isDestroyed) {
      return false;
    }

    const pm = pmService.current();

    if (ok) {
      clearFailureResetTimer();
      failedKey.set(null);
      clearCopyResetTimer();
      copiedKey.set(request.key);

      if (options.analyticsSource) {
        analytics.trackEvent('copy_install_command', {
          package: request.npmPackage,
          package_manager: pm,
          source: options.analyticsSource,
        });
      }

      const announcement = resolveAnnouncement(request.successAnnouncement, pm);
      if (announcement) {
        liveAnnouncer.announce(announcement);
      }

      copyResetTimer = setTimeout(() => {
        copyResetTimer = null;
        if (!isDestroyed) {
          copiedKey.set(null);
        }
      }, options.resetMs);

      return true;
    }

    clearCopyResetTimer();
    copiedKey.set(null);
    clearFailureResetTimer();
    failedKey.set(request.key);

    const failureAnnouncement = resolveAnnouncement(request.failureAnnouncement, pm);
    if (failureAnnouncement) {
      liveAnnouncer.announce(failureAnnouncement);
    }

    failureResetTimer = setTimeout(() => {
      failureResetTimer = null;
      if (!isDestroyed) {
        failedKey.set(null);
      }
    }, options.resetMs);

    return false;
  };

  return {
    copiedKey: copiedKey.asReadonly(),
    failedKey: failedKey.asReadonly(),
    copy,
    reset,
  };
}
