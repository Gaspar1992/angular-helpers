import { Injectable, PLATFORM_ID, afterNextRender, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  formatPackageWithChannel,
  resolveReleaseChannel,
  type ReleaseChannel,
} from '../config/release-channel';

export type PackageManager = 'ng add' | 'pnpm' | 'npm' | 'yarn' | 'bun';

const STORAGE_KEY = 'ah-preferred-pm';
export const PACKAGE_MANAGERS: readonly PackageManager[] = ['ng add', 'pnpm', 'npm', 'yarn', 'bun'];
const VALID_PMS: readonly PackageManager[] = PACKAGE_MANAGERS;

@Injectable({
  providedIn: 'root',
})
export class PackageManagerService {
  private readonly platformId = inject(PLATFORM_ID);
  private hasUserSelection = false;
  readonly current = signal<PackageManager>('pnpm');

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      afterNextRender(() => {
        if (this.hasUserSelection) {
          return;
        }
        const saved = this.readSavedPreference();
        if (saved) {
          this.current.set(saved);
        }
      });
    }
  }

  private readSavedPreference(): PackageManager | null {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY) as PackageManager | null;
      return saved && VALID_PMS.includes(saved) ? saved : null;
    } catch {
      return null;
    }
  }

  setPackageManager(pm: PackageManager): void {
    this.hasUserSelection = true;
    this.current.set(pm);
    if (isPlatformBrowser(this.platformId)) {
      try {
        window.localStorage.setItem(STORAGE_KEY, pm);
      } catch {
        // Ignore storage errors in restricted environments
      }
    }
  }

  getInstallCommand(npmPackage: string, releaseChannel?: ReleaseChannel): string {
    const resolvedChannel = resolveReleaseChannel(releaseChannel, npmPackage);
    const target = formatPackageWithChannel(npmPackage, resolvedChannel);
    switch (this.current()) {
      case 'ng add':
        return `ng add ${target}`;
      case 'npm':
        return `npm install ${target}`;
      case 'yarn':
        return `yarn add ${target}`;
      case 'bun':
        return `bun add ${target}`;
      case 'pnpm':
      default:
        return `pnpm add ${target}`;
    }
  }
}
