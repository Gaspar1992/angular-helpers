import { describe, expect, it } from 'vitest';
import {
  formatInstallCommand,
  formatPackageWithChannel,
  getPackageReleaseChannel,
  isNextChannel,
  resolveReleaseChannel,
} from './release-channel';

describe('release-channel helpers', () => {
  describe('isNextChannel', () => {
    it('returns true for next-channel package IDs, npm packages, sub-entries, and dist-tagged specifiers', () => {
      expect(isNextChannel('ai')).toBe(true);
      expect(isNextChannel('@angular-helpers/ai')).toBe(true);
      expect(isNextChannel('@angular-helpers/ai/tasks')).toBe(true);
      expect(isNextChannel('@angular-helpers/ai@next')).toBe(true);
      expect(isNextChannel('  @angular-helpers/ai  ')).toBe(true);
    });

    it('returns false for latest-channel packages, unknown packages, and empty or nullish inputs', () => {
      expect(isNextChannel('core')).toBe(false);
      expect(isNextChannel('@angular-helpers/core')).toBe(false);
      expect(isNextChannel('@angular-helpers/browser-web-apis')).toBe(false);
      expect(isNextChannel('@angular-helpers/unknown')).toBe(false);
      expect(isNextChannel('')).toBe(false);
      expect(isNextChannel('   ')).toBe(false);
      expect(isNextChannel(null)).toBe(false);
      expect(isNextChannel(undefined)).toBe(false);
    });
  });

  describe('getPackageReleaseChannel & resolveReleaseChannel', () => {
    it('resolves package defaults and prefers explicit overrides', () => {
      expect(getPackageReleaseChannel('@angular-helpers/ai')).toBe('next');
      expect(getPackageReleaseChannel('@angular-helpers/core')).toBe('latest');
      expect(resolveReleaseChannel('next', '@angular-helpers/core')).toBe('next');
      expect(resolveReleaseChannel(undefined, '@angular-helpers/ai')).toBe('next');
    });
  });

  describe('formatPackageWithChannel', () => {
    it('appends @next only for next-channel specifiers without an existing dist-tag', () => {
      expect(formatPackageWithChannel('@angular-helpers/ai', 'next')).toBe(
        '@angular-helpers/ai@next',
      );
      expect(formatPackageWithChannel('@angular-helpers/ai@next', 'next')).toBe(
        '@angular-helpers/ai@next',
      );
      expect(formatPackageWithChannel('@angular-helpers/core', 'latest')).toBe(
        '@angular-helpers/core',
      );
    });
  });

  describe('formatInstallCommand', () => {
    it('derives @next from DISCOVERED_PACKAGES for next-channel packages', () => {
      expect(formatInstallCommand('@angular-helpers/ai', 'ng add')).toBe(
        'ng add @angular-helpers/ai@next',
      );
      expect(formatInstallCommand('@angular-helpers/ai', 'pnpm add')).toBe(
        'pnpm add @angular-helpers/ai@next',
      );
      expect(formatInstallCommand('@angular-helpers/ai')).toBe('pnpm add @angular-helpers/ai@next');
    });

    it('uses bare package names for latest-channel packages and explicit latest overrides', () => {
      expect(formatInstallCommand('@angular-helpers/core', 'ng add')).toBe(
        'ng add @angular-helpers/core',
      );
      expect(formatInstallCommand('@angular-helpers/core', 'pnpm add')).toBe(
        'pnpm add @angular-helpers/core',
      );
      expect(formatInstallCommand('@angular-helpers/ai', 'ng add', 'latest')).toBe(
        'ng add @angular-helpers/ai',
      );
      expect(formatInstallCommand('@angular-helpers/ai', 'pnpm add', 'latest')).toBe(
        'pnpm add @angular-helpers/ai',
      );
    });

    it('supports explicit next overrides and handles already-tagged or empty specifiers', () => {
      expect(formatInstallCommand('@angular-helpers/core', 'ng add', 'next')).toBe(
        'ng add @angular-helpers/core@next',
      );
      expect(formatInstallCommand('@angular-helpers/ai@next', 'pnpm add', 'next')).toBe(
        'pnpm add @angular-helpers/ai@next',
      );
      expect(formatInstallCommand('   ', 'ng add')).toBe('');
    });
  });
});
