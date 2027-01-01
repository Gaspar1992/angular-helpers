import { DISCOVERED_PACKAGES, type ReleaseChannel } from './packages-registry.generated';

export type { ReleaseChannel };

function normalizeRootPackageName(packageName: string): string {
  const trimmed = packageName.trim();
  if (!trimmed) {
    return '';
  }
  const segments = trimmed.split('/');
  if (trimmed.startsWith('@') && segments.length >= 2) {
    return `${segments[0]}/${segments[1]}`;
  }
  return segments[0];
}

function stripDistTag(packageName: string): string {
  const trimmed = packageName.trim();
  if (!trimmed) {
    return '';
  }
  const tagSeparatorIndex = trimmed.startsWith('@')
    ? trimmed.indexOf('@', 1)
    : trimmed.indexOf('@');
  return tagSeparatorIndex === -1 ? trimmed : trimmed.slice(0, tagSeparatorIndex);
}

/**
 * Returns the default npm release channel for a workspace package ID (e.g. `'ai'`)
 * or npm package / sub-entry import path (e.g. `'@angular-helpers/ai/tasks'`).
 */
export function getPackageReleaseChannel(packageOrId: string | null | undefined): ReleaseChannel {
  if (!packageOrId) {
    return 'latest';
  }
  const cleaned = stripDistTag(packageOrId);
  if (!cleaned) {
    return 'latest';
  }
  const rootPkg = normalizeRootPackageName(cleaned);
  const match = DISCOVERED_PACKAGES.find(
    (entry) => entry.id === cleaned || entry.npmPackage === rootPkg,
  );
  return match?.releaseChannel ?? 'latest';
}

/**
 * Returns `true` when the workspace package ID or npm package targets the `next` release channel.
 */
export function isNextChannel(packageOrId: string | null | undefined): boolean {
  return getPackageReleaseChannel(packageOrId) === 'next';
}

/**
 * Resolves the effective release channel by preferring an explicit per-API or
 * per-demo override and falling back to the package's default channel.
 */
export function resolveReleaseChannel(
  override: ReleaseChannel | undefined,
  packageOrId?: string | null,
): ReleaseChannel {
  return override ?? getPackageReleaseChannel(packageOrId);
}

/**
 * Formats an npm package specifier with `@next` when targeting the `next` channel,
 * without duplicating an existing dist-tag or version suffix.
 */
export function formatPackageWithChannel(
  npmPackage: string,
  releaseChannel: ReleaseChannel = 'latest',
): string {
  const trimmed = npmPackage.trim();
  if (!trimmed || releaseChannel !== 'next') {
    return trimmed;
  }
  const tagSeparatorIndex = trimmed.startsWith('@')
    ? trimmed.indexOf('@', 1)
    : trimmed.indexOf('@');
  return tagSeparatorIndex === -1 ? `${trimmed}@next` : trimmed;
}

export type InstallCommandKind = 'ng add' | 'pnpm add';

/**
 * Formats an `ng add` or `pnpm add` install command for a workspace package,
 * automatically appending `@next` when its effective release channel is `'next'`
 * (derived from `DISCOVERED_PACKAGES` unless explicitly overridden).
 */
export function formatInstallCommand(
  npmPackage: string,
  command: InstallCommandKind = 'pnpm add',
  releaseChannel?: ReleaseChannel,
): string {
  const resolvedChannel = resolveReleaseChannel(releaseChannel, npmPackage);
  const target = formatPackageWithChannel(npmPackage, resolvedChannel);
  return target ? `${command} ${target}` : '';
}
