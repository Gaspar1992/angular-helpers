/**
 * Canonical list of published @angular-helpers/* package directory IDs under libs/.
 *
 * Shared by release publishing (scripts/publish-packages.mjs), LLM index generation
 * (scripts/generate-llms-txt.mjs), and prerender SEO verification
 * (scripts/verify-prerender-seo.mjs).
 */
export const PUBLISHED_PACKAGES = Object.freeze([
  'core',
  'browser-web-apis',
  'storage',
  'security',
  'worker-http',
  'openlayers',
  'testing',
  'yjs',
  'ai',
  'schematics',
]);

export const PUBLISHED_PACKAGE_SET = new Set(PUBLISHED_PACKAGES);
