import { describe, it, expect } from 'vitest';
import { resolveRelatedPackage } from './resolve-related-package';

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
