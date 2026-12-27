import * as fs from 'node:fs';
import * as path from 'node:path';

export const BROWSER_WEB_APIS_PKG = '@angular-helpers/browser-web-apis';
export const CORE_PKG = '@angular-helpers/core';

export type ManagedPackageName = typeof BROWSER_WEB_APIS_PKG | typeof CORE_PKG;

type VersionManifest = Record<ManagedPackageName, string>;

let cachedManifest: VersionManifest | null = null;

function loadVersionManifest(): VersionManifest {
  if (cachedManifest) {
    return cachedManifest;
  }

  const manifestPath = path.join(__dirname, 'versions.json');
  const raw = fs.readFileSync(manifestPath, 'utf8');
  cachedManifest = JSON.parse(raw) as VersionManifest;
  return cachedManifest;
}

/**
 * Returns the generated caret version range for a workspace @angular-helpers package.
 */
export function getPackageVersion(packageName: ManagedPackageName): string {
  const manifest = loadVersionManifest();
  const version = manifest[packageName];
  if (typeof version !== 'string' || version.trim().length === 0) {
    throw new Error(`Missing version entry for "${packageName}" in generated versions.json.`);
  }
  return version;
}
