import { effect, inject, type Signal } from '@angular/core';
import type { ReleaseChannel } from '../../core/config/release-channel';
import { AnalyticsService } from '../../core/services/analytics.service';
import {
  PackageManagerService,
  type PackageManager,
} from '../../core/services/package-manager.service';
import { injectClipboardCopy } from './clipboard-copy';

export interface PackageInstallCopyOptions {
  readonly resetMs: number | (() => number);
  readonly analyticsSource?: string | (() => string | undefined);
  readonly legacy?: boolean;
  readonly resetOnPackageManagerChange?: boolean;
}

export type AnnouncementMessage = string | ((pm: PackageManager) => string);

export interface PackageInstallCopyRequest {
  readonly key: string;
  readonly npmPackage: string;
  readonly releaseChannel?: ReleaseChannel;
  readonly successAnnouncement?: AnnouncementMessage;
  readonly failureAnnouncement?: AnnouncementMessage;
}

export interface PackageInstallCopyState {
  readonly copied: Signal<boolean>;
  readonly copyFailed: Signal<boolean>;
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
  const clipboardCopy = injectClipboardCopy({
    resetMs: options.resetMs,
    legacy: options.legacy,
  });
  const pmService = inject(PackageManagerService);
  const analytics = inject(AnalyticsService);

  if (options.resetOnPackageManagerChange) {
    effect(() => {
      pmService.current();
      clipboardCopy.reset();
    });
  }

  const resolveAnalyticsSource = (): string | undefined =>
    typeof options.analyticsSource === 'function'
      ? options.analyticsSource()
      : options.analyticsSource;

  const copy = (request: PackageInstallCopyRequest): Promise<boolean> => {
    const pm = pmService.current();
    const command = pmService.getInstallCommand(request.npmPackage, request.releaseChannel);

    return clipboardCopy.copy({
      key: request.key,
      text: command,
      successAnnouncement: resolveAnnouncement(request.successAnnouncement, pm),
      failureAnnouncement: resolveAnnouncement(request.failureAnnouncement, pm),
      onSuccess: () => {
        const source = resolveAnalyticsSource();
        if (source) {
          analytics.trackEvent('copy_install_command', {
            package: request.npmPackage,
            package_manager: pm,
            source,
          });
        }
      },
    });
  };

  return {
    copied: clipboardCopy.copied,
    copyFailed: clipboardCopy.copyFailed,
    copiedKey: clipboardCopy.copiedKey,
    failedKey: clipboardCopy.failedKey,
    copy,
    reset: clipboardCopy.reset,
  };
}
