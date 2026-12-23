import { describe, it, expect } from 'vitest';
import { isPackageOptOut, resolveRelatedPackage } from './resolve-related-package';

describe('resolveRelatedPackage', () => {
  it('resolves by explicit frontmatter package name or scoped npm package', () => {
    expect(
      resolveRelatedPackage({
        package: 'worker-http',
        tags: ['angular', 'storage'],
      })?.name,
    ).toBe('worker-http');

    expect(
      resolveRelatedPackage({
        package: '@angular-helpers/security',
        tags: ['angular'],
      })?.name,
    ).toBe('security');
  });

  it('returns null without falling back to tags when package is explicitly opted out', () => {
    expect(
      resolveRelatedPackage({
        package: 'none',
        tags: ['browser-web-apis', 'core', 'storage'],
      }),
    ).toBeNull();

    expect(
      resolveRelatedPackage({
        package: '  NONE  ',
        tags: ['yjs', 'angular'],
      }),
    ).toBeNull();
  });

  it('identifies explicit package opt-out values via isPackageOptOut', () => {
    expect(isPackageOptOut('none')).toBe(true);
    expect(isPackageOptOut(' NONE ')).toBe(true);
    expect(isPackageOptOut('core')).toBe(false);
    expect(isPackageOptOut('')).toBe(false);
    expect(isPackageOptOut(undefined)).toBe(false);
    expect(isPackageOptOut(null)).toBe(false);
  });

  it('falls back to matching tags in order against PACKAGES', () => {
    expect(
      resolveRelatedPackage({
        tags: ['angular', 'signals', 'browser-web-apis', 'core'],
      })?.name,
    ).toBe('browser-web-apis');

    expect(
      resolveRelatedPackage({
        tags: ['storage', 'performance'],
      })?.name,
    ).toBe('storage');
  });

  it('returns null when no package matches', () => {
    expect(
      resolveRelatedPackage({
        tags: ['angular', 'v22', 'roadmap'],
      }),
    ).toBeNull();

    expect(resolveRelatedPackage(null)).toBeNull();
  });
});
