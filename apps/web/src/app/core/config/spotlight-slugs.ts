export const PACKAGE_SPOTLIGHT_SLUGS = new Set([
  'core',
  'browser-web-apis',
  'security',
  'worker-http',
  'storage',
  'openlayers',
  'yjs',
  'ai',
  'testing',
  'schematics',
]);

export const FEATURE_SPOTLIGHT_SLUGS = new Set([
  'core-forms',
  'core-router',
  'core-rxjs-interop',
  'core-state',
  'openlayers-webgl',
  'schematics-lts-migrations',
]);

export const ALL_SPOTLIGHT_SLUGS = new Set([
  ...PACKAGE_SPOTLIGHT_SLUGS,
  ...FEATURE_SPOTLIGHT_SLUGS,
]);
