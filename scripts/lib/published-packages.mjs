import { CANONICAL_PACKAGE_ORDER } from './workspace-packages.mjs';

/**
 * Canonical list of published @angular-helpers/* package directory IDs under libs/.
 *
 * Re-exported from `scripts/lib/workspace-packages.mjs` so there is a single
 * authoritative package order list across build, release, and documentation scripts.
 */
export const PUBLISHED_PACKAGES = CANONICAL_PACKAGE_ORDER;

export const PUBLISHED_PACKAGE_SET = new Set(PUBLISHED_PACKAGES);
