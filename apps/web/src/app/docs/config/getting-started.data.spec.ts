import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { DISCOVERED_PACKAGES } from '../../core/config/packages-registry.generated';
import { PACKAGES } from '../../core/config/packages.data';
import { DOCS_NAV_LIBRARIES, getNavLibrariesForVersion } from './docs-nav.data';
import { AngularVersion } from '../models/angular-version.model';
import {
  ANGULAR_VERSION_MATRIX,
  GETTING_STARTED_GUIDE_ITEMS,
  PACKAGE_COMPATIBILITY_MATRIX,
  V21_DOCUMENTED_PACKAGE_COUNT,
  getNpmPackageUrl,
  getV22NewApisByLibrary,
} from './getting-started.data';

function formatAngularPeerRange(peerRange: string | undefined): string {
  const majors = new Set<number>();
  for (const match of (peerRange ?? '').matchAll(/(?:^|[\s|^~>=<])(\d+)\.\d+\.\d+/g)) {
    majors.add(Number(match[1]));
  }
  const sorted = [...majors].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  return min === max ? `v${min}` : `v${min}–v${max}`;
}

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

  it('covers Angular v20, v21, and v22 in the version support matrix and derives v21 counts from getNavLibrariesForVersion', () => {
    const versions = ANGULAR_VERSION_MATRIX.map((row) => row.angular);
    expect(versions).toEqual(['Angular v22', 'Angular v21', 'Angular v20']);

    const v21Libs = getNavLibrariesForVersion(AngularVersion.v21);
    expect(V21_DOCUMENTED_PACKAGE_COUNT).toBe(v21Libs.length);
    expect(V21_DOCUMENTED_PACKAGE_COUNT).toBe(PACKAGE_COMPATIBILITY_MATRIX.length);

    const v21Row = ANGULAR_VERSION_MATRIX.find((row) => row.angular === 'Angular v21');
    expect(v21Row?.packageSupport).toBe(
      `All ${PACKAGE_COMPATIBILITY_MATRIX.length} packages (v21 API docs)`,
    );
    expect(v21Row?.notes).not.toContain('@angular-helpers/yjs');
    expect(v21Row?.notes).not.toContain('@angular-helpers/testing');

    for (const entry of PACKAGE_COMPATIBILITY_MATRIX) {
      expect(entry.angularRange).not.toBe('v22 docs only');
    }
  });

  it('covers every workspace package and stays aligned with libs/*/package.json Angular and external peers', () => {
    expect(PACKAGE_COMPATIBILITY_MATRIX.length).toBe(PACKAGES.length);
    const discoveredById = new Map(DISCOVERED_PACKAGES.map((pkg) => [pkg.id, pkg]));

    const workspaceRoot = resolve(import.meta.dirname, '../../../../../..');
    for (const entry of PACKAGE_COMPATIBILITY_MATRIX) {
      const pkgJsonPath = resolve(workspaceRoot, 'libs', entry.id, 'package.json');
      const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
        name: string;
        peerDependencies?: Record<string, string>;
        peerDependenciesMeta?: Record<string, { optional?: boolean }>;
      };

      expect(pkgJson.name).toBe(entry.npmPackage);

      const angularPeerRange =
        pkgJson.peerDependencies?.['@angular/core'] ??
        pkgJson.peerDependencies?.['@angular-devkit/core'];
      const expectedAngularRange = formatAngularPeerRange(angularPeerRange);
      expect(entry.angularRange).toBe(expectedAngularRange);
      expect(discoveredById.get(entry.id)?.angularRange).toBe(`Angular ${expectedAngularRange}`);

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

  it('collects only APIs introduced in Angular v22 dynamically from DOCS_NAV_LIBRARIES', () => {
    const groups = getV22NewApisByLibrary();
    const groupIds = groups.map((group) => group.libraryId);
    const total = groups.reduce((sum, group) => sum + group.items.length, 0);
    const expectedGroupIds = DOCS_NAV_LIBRARIES.filter((lib) =>
      lib.sections.some((section) =>
        section.items.some((item) => item.since === AngularVersion.v22),
      ),
    ).map((lib) => lib.id);
    const expectedTotal = DOCS_NAV_LIBRARIES.flatMap((lib) => lib.sections)
      .flatMap((section) => section.items)
      .filter((item) => item.since === AngularVersion.v22).length;
    expect(groups.length).toBeGreaterThan(0);
    expect(groupIds).toEqual(expectedGroupIds);
    expect(groupIds).not.toContain('testing');
    expect(groupIds).toContain('ai');
    expect(total).toBe(expectedTotal);
    expect(total).toBeGreaterThan(0);
  });
});
