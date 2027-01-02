import { TestBed } from '@angular/core/testing';
import { describe, it, expect, afterEach } from 'vitest';
import { PackageManagerService } from './package-manager.service';

describe('PackageManagerService', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    window.localStorage.clear();
  });

  it('defaults to pnpm and generates install commands for all supported managers', () => {
    TestBed.configureTestingModule({});

    const service = TestBed.inject(PackageManagerService);
    expect(service.current()).toBe('pnpm');
    expect(service.getInstallCommand('@angular-helpers/core')).toBe(
      'pnpm add @angular-helpers/core',
    );

    service.setPackageManager('ng add');
    expect(service.getInstallCommand('@angular-helpers/core')).toBe('ng add @angular-helpers/core');
    expect(window.localStorage.getItem('ah-preferred-pm')).toBe('ng add');

    service.setPackageManager('npm');
    expect(service.getInstallCommand('@angular-helpers/core')).toBe(
      'npm install @angular-helpers/core',
    );

    service.setPackageManager('yarn');
    expect(service.getInstallCommand('@angular-helpers/core')).toBe(
      'yarn add @angular-helpers/core',
    );

    service.setPackageManager('bun');
    expect(service.getInstallCommand('@angular-helpers/core')).toBe(
      'bun add @angular-helpers/core',
    );
  });

  it('restores persisted ng add preference from localStorage after initial render', () => {
    window.localStorage.setItem('ah-preferred-pm', 'ng add');
    TestBed.configureTestingModule({});

    const service = TestBed.inject(PackageManagerService);
    expect(service.current()).toBe('pnpm');

    TestBed.tick();
    expect(service.current()).toBe('ng add');
    expect(service.getInstallCommand('@angular-helpers/browser-web-apis')).toBe(
      'ng add @angular-helpers/browser-web-apis',
    );
  });

  it('appends @next cleanly across all five package managers without duplicating tags', () => {
    TestBed.configureTestingModule({});
    const service = TestBed.inject(PackageManagerService);

    service.setPackageManager('ng add');
    expect(service.getInstallCommand('@angular-helpers/ai', 'next')).toBe(
      'ng add @angular-helpers/ai@next',
    );
    expect(service.getInstallCommand('@angular-helpers/ai@next', 'next')).toBe(
      'ng add @angular-helpers/ai@next',
    );

    service.setPackageManager('pnpm');
    expect(service.getInstallCommand('@angular-helpers/ai', 'next')).toBe(
      'pnpm add @angular-helpers/ai@next',
    );

    service.setPackageManager('npm');
    expect(service.getInstallCommand('@angular-helpers/ai', 'next')).toBe(
      'npm install @angular-helpers/ai@next',
    );

    service.setPackageManager('yarn');
    expect(service.getInstallCommand('@angular-helpers/ai', 'next')).toBe(
      'yarn add @angular-helpers/ai@next',
    );

    service.setPackageManager('bun');
    expect(service.getInstallCommand('@angular-helpers/ai', 'next')).toBe(
      'bun add @angular-helpers/ai@next',
    );

    // latest and unpublished preserve bare package names
    expect(service.getInstallCommand('@angular-helpers/core', 'latest')).toBe(
      'bun add @angular-helpers/core',
    );
    expect(service.getInstallCommand('@angular-helpers/core', 'unpublished')).toBe(
      'bun add @angular-helpers/core',
    );
  });

  it('resolves @next by default for next-channel packages across all five package managers without duplicating tags', () => {
    TestBed.configureTestingModule({});
    const service = TestBed.inject(PackageManagerService);

    service.setPackageManager('pnpm');
    expect(service.getInstallCommand('@angular-helpers/ai')).toBe(
      'pnpm add @angular-helpers/ai@next',
    );
    expect(service.getInstallCommand('@angular-helpers/ai@next')).toBe(
      'pnpm add @angular-helpers/ai@next',
    );

    service.setPackageManager('npm');
    expect(service.getInstallCommand('@angular-helpers/ai')).toBe(
      'npm install @angular-helpers/ai@next',
    );

    service.setPackageManager('yarn');
    expect(service.getInstallCommand('@angular-helpers/ai')).toBe(
      'yarn add @angular-helpers/ai@next',
    );

    service.setPackageManager('bun');
    expect(service.getInstallCommand('@angular-helpers/ai')).toBe(
      'bun add @angular-helpers/ai@next',
    );

    service.setPackageManager('ng add');
    expect(service.getInstallCommand('@angular-helpers/ai')).toBe(
      'ng add @angular-helpers/ai@next',
    );
  });

  it('keeps latest packages untagged by default and honors explicit releaseChannel overrides', () => {
    TestBed.configureTestingModule({});
    const service = TestBed.inject(PackageManagerService);

    // Latest-channel package stays untagged by default
    expect(service.getInstallCommand('@angular-helpers/core')).toBe(
      'pnpm add @angular-helpers/core',
    );

    // Explicit 'latest' or 'unpublished' overrides take precedence over registry 'next' default
    expect(service.getInstallCommand('@angular-helpers/ai', 'latest')).toBe(
      'pnpm add @angular-helpers/ai',
    );
    expect(service.getInstallCommand('@angular-helpers/ai', 'unpublished')).toBe(
      'pnpm add @angular-helpers/ai',
    );

    // Explicit 'next' override takes precedence over registry 'latest' default
    expect(service.getInstallCommand('@angular-helpers/core', 'next')).toBe(
      'pnpm add @angular-helpers/core@next',
    );
  });
});
