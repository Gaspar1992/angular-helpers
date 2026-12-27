import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { PACKAGES } from '../../core/config/packages.data';
import { DOCS_NAV_LIBRARIES } from './docs-nav.data';
import { AngularVersion } from '../models/angular-version.model';
import {
  ANGULAR_VERSION_MATRIX,
  GETTING_STARTED_GUIDE_ITEMS,
  PACKAGE_COMPATIBILITY_MATRIX,
  getNpmPackageUrl,
  getV22NewApisByLibrary,
} from './getting-started.data';

describe('getting-started.data', () => {
  it('builds valid npmjs.com URLs for scoped packages', () => {
    expect(getNpmPackageUrl('@angular-helpers/browser-web-apis')).toBe(
      'https://www.npmjs.com/package/@angular-helpers/browser-web-apis',
    );
  });

  it('defines all four Guide navigation sections targeting /docs/getting-started', () => {
    expect(GETTING_STARTED_GUIDE_ITEMS.map((item) => item.id)).toEqual([
      'installation',
      'compatibility',
      'ssr-zoneless',
      'migration',
    ]);
    for (const item of GETTING_STARTED_GUIDE_ITEMS) {
      expect(item.route).toBe('/docs/getting-started');
    }
  });

  it('covers Angular v20, v21, and v22 in the version support matrix', () => {
    const versions = ANGULAR_VERSION_MATRIX.map((row) => row.angular);
    expect(versions).toEqual(['Angular v22', 'Angular v21', 'Angular v20']);
  });

  it('covers every workspace package and stays aligned with libs/*/package.json external peers', () => {
    expect(PACKAGE_COMPATIBILITY_MATRIX.length).toBe(PACKAGES.length);

    const workspaceRoot = resolve(import.meta.dirname, '../../../../../..');
    for (const entry of PACKAGE_COMPATIBILITY_MATRIX) {
      const pkgJsonPath = resolve(workspaceRoot, 'libs', entry.id, 'package.json');
      const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
        name: string;
        peerDependencies?: Record<string, string>;
        peerDependenciesMeta?: Record<string, { optional?: boolean }>;
      };

      expect(pkgJson.name).toBe(entry.npmPackage);

      const expectedExternalPeers = Object.entries(pkgJson.peerDependencies ?? {})
        .filter(
          ([dep]) =>
            !dep.startsWith('@angular/') &&
            !dep.startsWith('@angular-devkit/') &&
            !dep.startsWith('@angular-helpers/') &&
            !dep.startsWith('@schematics/') &&
            dep !== 'rxjs',
        )
        .map(([name, range]) => ({
          name,
          range,
          optional: pkgJson.peerDependenciesMeta?.[name]?.optional === true,
        }));

      const sortByName = <T extends { name: string }>(items: readonly T[]) =>
        [...items].sort((a, b) => a.name.localeCompare(b.name));

      expect(sortByName(entry.externalPeers)).toEqual(sortByName(expectedExternalPeers));
    }
  });

  it('collects all APIs introduced in Angular v22 dynamically from DOCS_NAV_LIBRARIES', () => {
    const groups = getV22NewApisByLibrary();
    const total = groups.reduce((sum, group) => sum + group.items.length, 0);
    const expectedTotal = DOCS_NAV_LIBRARIES.flatMap((lib) => lib.sections)
      .flatMap((section) => section.items)
      .filter((item) => item.since === AngularVersion.v22).length;
    expect(groups.length).toBeGreaterThan(0);
    expect(total).toBe(expectedTotal);
    expect(total).toBeGreaterThanOrEqual(34);
  });
});
