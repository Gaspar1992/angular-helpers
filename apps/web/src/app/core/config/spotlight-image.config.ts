export interface SpotlightImageMetadata {
  readonly image: string;
  readonly imageWidth: string;
  readonly imageHeight: string;
  readonly imageAlt: string;
}

const PACKAGE_SPOTLIGHT_SLUGS = new Set([
  'core',
  'browser-web-apis',
  'security',
  'worker-http',
  'storage',
  'openlayers',
  'yjs',
  'testing',
  'schematics',
]);

const SPOTLIGHT_IMAGE_WIDTH = '2400';
const SPOTLIGHT_IMAGE_HEIGHT = '1350';

/**
 * Resolves a package slug or scoped npm name (`@angular-helpers/<pkg>`) to its
 * pre-generated spotlight Open Graph image metadata (`2400x1350`).
 * Returns `null` when the identifier does not map to one of the 9 packages so
 * callers fall back to the default `/og-card.png` (`1200x627`).
 */
export function getPackageSpotlightImage(
  packageIdentifier: string | null | undefined,
  imageAlt?: string,
): SpotlightImageMetadata | null {
  if (!packageIdentifier) return null;
  const normalized = packageIdentifier
    .trim()
    .toLowerCase()
    .replace(/^@angular-helpers\//, '')
    .split('/')[0];

  if (!PACKAGE_SPOTLIGHT_SLUGS.has(normalized)) {
    return null;
  }

  return {
    image: `/assets/social/spotlights/${normalized}.png`,
    imageWidth: SPOTLIGHT_IMAGE_WIDTH,
    imageHeight: SPOTLIGHT_IMAGE_HEIGHT,
    imageAlt: imageAlt?.trim() || `@angular-helpers/${normalized} — Angular Helpers`,
  };
}
