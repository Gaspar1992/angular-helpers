#!/usr/bin/env node
/**
 * Documentation Consistency Check Script
 *
 * Run with: pnpm exec tsx scripts/verify-docs-consistency.ts
 *
 * This script validates that documentation matches the actual library state:
 * - Service counts match exported services
 * - Inject function counts match exports
 * - Bi-directional nav-to-data parity across all workspace libraries
 * - Public runtime export coverage across all primary & secondary entry points
 * - Inject function consistency, experimental flags, and overview categories
 */

/* oxlint-disable no-console */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
  PACKAGES,
  TOTAL_SERVICE_COUNT,
  SERVICE_COUNT,
  INJECT_FN_COUNT,
} from '../apps/web/src/app/core/config/packages.data';
import { HOME_STATS } from '../apps/web/src/app/home/config/home.config';
import { DOCS_NAV_LIBRARIES } from '../apps/web/src/app/docs/config/docs-nav.data';
import type { ServiceDoc } from '../apps/web/src/app/docs/models/doc-meta.model';
import { STORAGE_INTERFACES } from '../apps/web/src/app/docs/data/storage.data';
import { SECURITY_INTERFACES } from '../apps/web/src/app/docs/data/security.data';
import { BLOG_POSTS } from '../apps/web/src/app/blog/config/posts.data';
import { BLOG_POST_PACKAGE_OPT_OUT } from '../apps/web/src/app/blog/models/blog-post.model';
import {
  isPackageOptOut,
  resolveRelatedPackage,
} from '../apps/web/src/app/blog/utils/resolve-related-package';
import { parseBlogFrontmatter } from './lib/blog-frontmatter.mjs';
import { PACKAGE_DOC_DATASETS } from './lib/docs-datasets.ts';
import { findNgPackages, isRuntimeSymbol, resolveAliasedSymbol } from './lib/ts-package-helpers.ts';
import {
  checkBilingualBlogCoverage,
  checkLibraryExportCoverage,
  checkTypeMemberCoverage,
  type LibraryDocsRegistration,
  type TrackedTypeMemberSpec,
} from './lib/docs-consistency-coverage.ts';
import {
  API_EXPLORER_META_OUTPUT_PATH,
  API_EXPLORER_META_PACKAGE_IDS,
  API_EXPLORER_META_REL_PATH,
  API_EXPLORER_META_SHARDS_OUTPUT_DIR,
  API_EXPLORER_META_SHARDS_REL_DIR,
  buildApiExplorerMeta,
  buildApiExplorerMetaByPackage,
  getApiExplorerMetaShardOutputPath,
  getApiExplorerMetaShardRelPath,
  type ApiExplorerDocMeta,
} from './generate-api-explorer-meta.ts';
import {
  DOCS_SOURCE_MAP_OUTPUT_PATH,
  DOCS_SOURCE_MAP_PACKAGE_IDS,
  DOCS_SOURCE_MAP_REL_PATH,
  DOCS_SOURCE_MAP_SHARDS_OUTPUT_DIR,
  DOCS_SOURCE_MAP_SHARDS_REL_DIR,
  buildDocsSourceMap,
  buildDocsSourceMapByPackage,
  getDocsSourceMapShardOutputPath,
  getDocsSourceMapShardRelPath,
  type DocsSourceEntry,
} from './generate-docs-source-map.ts';
import {
  PACKAGE_METADATA_OUTPUT_PATH,
  PACKAGE_METADATA_REL_PATH,
  buildPackageMetadata,
  type PackageMetadata,
} from './generate-package-metadata.ts';

interface ConsistencyError {
  type: 'error' | 'warning';
  message: string;
  file?: string;
}

const errors: ConsistencyError[] = [];

function assert(condition: boolean, message: string, file?: string): void {
  if (!condition) {
    errors.push({ type: 'error', message, file });
  }
}

const DOCS_BY_LIBRARY: Record<string, { file: string; docs: readonly ServiceDoc[] }> =
  Object.fromEntries(
    PACKAGE_DOC_DATASETS.map(({ packageId, dataFilePath, docs }) => [
      packageId,
      { file: dataFilePath, docs },
    ]),
  );

function getRequiredLibraryDocs(packageId: string): readonly ServiceDoc[] {
  const dataset = DOCS_BY_LIBRARY[packageId];
  if (!dataset) {
    throw new Error(`Missing required package docs dataset for "${packageId}"`);
  }
  return dataset.docs;
}

const CORE_SERVICES = getRequiredLibraryDocs('core');
const BROWSER_WEB_APIS_SERVICES = getRequiredLibraryDocs('browser-web-apis');
const STORAGE_SERVICES = getRequiredLibraryDocs('storage');

/**
 * Optional allowlist of private or intentionally undocumented workspace libraries under `libs/`.
 * Defaults to empty so any new library discovered via `ng-package.json` fails CI unless
 * registered in `DOCS_BY_LIBRARY` or explicitly opted out here.
 */
const UNDOCUMENTED_LIBRARIES: ReadonlySet<string> = new Set();

/**
 * Explicit allowlist of internal tokens, low-level plumbing helpers, companion provider
 * factories, and legacy secondary exports that do not require standalone ServiceDoc pages.
 *
 * Adding a new public runtime export in any workspace library without documenting it in
 * `apps/web/src/app/docs/data/*.data.ts` (or explicitly allowlisting it here with justification)
 * will fail CI.
 */
const ALLOWLISTED_EXPORTS: Record<string, ReadonlySet<string>> = {
  // Low-level internal utilities re-exported from @angular-helpers/core/utils
  core: new Set([
    'isPlatformBrowser',
    'isPlatformServer',
    'getGlobalWindow',
    'detectTransferables',
  ]),
  // Internal state token linking SignalState -> WritableSignal
  'core/state': new Set(['STATE_SOURCE']),
  // New @angular-helpers/core/router helpers whose apps/web docs are tracked separately
  'core/router': new Set(['injectNavigationState', 'injectRouteTitle']),
  // Pure low-level binary/id/websocket protocol utilities shared internally across packages
  'core/utils': new Set([
    'detectTransferables',
    'isPlatformBrowser',
    'isPlatformServer',
    'getGlobalWindow',
    'toArrayBuffer',
    'bufferToHex',
    'hexToBytes',
    'bytesToBase64',
    'base64ToBytes',
    'bytesToBase64Url',
    'base64UrlToBytes',
    'generateId',
    'generateWebSocketId',
    'parseWebSocketMessage',
    'computeBackoffDelay',
    'WebSocketCorrelationManager',
    'WebSocketReconnectController',
    'WebSocketHeartbeatScheduler',
    'WebSocketSendBuffer',
  ]),
  // Low-level base classes, internal guards/directives, and companion inject*/provide* wrappers
  'browser-web-apis': new Set([
    'WebTransportService',
    'VoiceInputDirective',
    'warnExperimental',
    'createBrowserSignal',
    'injectIsBrowser',
    'BrowserApiBaseService',
    'BrowserApiError',
    'ConnectionRegistryBaseService',
    'injectGeolocationResource',
    'injectEyeDropper',
    'injectBarcodeDetector',
    'injectSpeechRecognition',
    'injectSpeechSynthesis',
    'injectBroadcastChannel',
    'injectServerSentEvents',
    'injectWebSocket',
    'injectDeviceOrientation',
    'injectDeviceMotion',
    'injectWebTransport',
    'injectBluetooth',
    'injectSerial',
    'injectHid',
    'VibrateFeedbackDirective',
    'FullscreenFocusDirective',
    'injectIdleBatterySaver',
    'injectBreakpoints',
    'BREAKPOINTS_TAILWIND',
    'BREAKPOINTS_BOOTSTRAP',
    'BREAKPOINTS_MATERIAL',
    'injectPreferredColorScheme',
    'injectReducedMotion',
    'injectFullscreen',
    'injectNotifications',
    'injectWebShare',
    'injectWebStorage',
    'injectStorageManager',
    'injectFileSystemAccess',
    'injectVibration',
    'injectWebLocks',
    'injectCompression',
    'version',
    'BrowserSupportUtil',
  ]),
  'browser-web-apis/common': new Set([
    'BrowserApiBaseService',
    'BrowserApiError',
    'ConnectionRegistryBaseService',
    'injectPermissionState',
    'warnExperimental',
    'createBrowserSignal',
    'injectIsBrowser',
    'BrowserSupportUtil',
  ]),
  'browser-web-apis/clipboard': new Set([
    // Deprecated re-exports kept for v22 backwards compatibility (removed in v23)
    'FileSystemAccessService',
    'StorageManagerService',
    'WebStorageService',
    'WebShareService',
    'NotificationService',
    'FullscreenService',
    'VibrationService',
    'WebLocksService',
    'CompressionService',
    'VibrateFeedbackDirective',
    'FullscreenFocusDirective',
    'injectWebShare',
    'injectNotifications',
    'injectFullscreen',
  ]),
  'browser-web-apis/storage': new Set([
    'injectWebStorage',
    'injectStorageManager',
    'injectFileSystemAccess',
  ]),
  'browser-web-apis/system': new Set([
    'VibrateFeedbackDirective',
    'FullscreenFocusDirective',
    'injectWebShare',
    'injectNotifications',
    'injectFullscreen',
    'injectVibration',
    'injectWebLocks',
    'injectCompression',
  ]),
  'browser-web-apis/dom': new Set([
    'injectClickOutside',
    'injectActiveElement',
    'injectWindowSize',
    'injectElementBounding',
    'injectEventListener',
    'injectMediaQuery',
    'injectBreakpoints',
    'injectPreferredColorScheme',
    'injectReducedMotion',
    'injectDocumentTitle',
    'injectMousePosition',
    'injectWindowScroll',
  ]),
  'browser-web-apis/hardware': new Set(['injectBluetooth', 'injectSerial', 'injectHid']),
  'browser-web-apis/media': new Set([
    'VoiceInputDirective',
    'injectSpeechRecognition',
    'injectSpeechSynthesis',
  ]),
  'browser-web-apis/realtime': new Set([
    'WebTransportService',
    'injectWebTransport',
    'injectBroadcastChannel',
    'injectServerSentEvents',
    'injectWebSocket',
  ]),
  'browser-web-apis/sensors': new Set([
    'injectGeolocationResource',
    'injectDeviceOrientation',
    'injectDeviceMotion',
    'injectIdleBatterySaver',
  ]),
  'browser-web-apis/experimental': new Set([
    'defaultExperimentalWebApisConfig',
    'injectEyeDropper',
    'injectBarcodeDetector',
  ]),
  // Internal OpenLayers plumbing, companion services, and secondary interaction/layer components
  'openlayers/controls': new Set([
    'OlRotateControlComponent',
    'OlGeolocationControlComponent',
    'OlControlService',
  ]),
  'openlayers/core': new Set([
    'OlMapService',
    'OlZoneHelper',
    'createVectorResource',
    'olFeatureToFeature',
    'featureToOlFeature',
    'clearFeatureSyncCache',
    'syncVectorSourceFeatures',
    'resolveVectorSourceConfig',
    'getMapViewProjection',
  ]),
  'openlayers/interactions': new Set([
    'OlInteractionService',
    'InteractionStateService',
    'OlAccessibleInteractionBridge',
    'SelectInteractionService',
    'DrawInteractionService',
    'ModifyInteractionService',
    'MeasurementInteractionService',
    'loadMeasurementInteractionService',
    'OlDrawInteractionComponent',
    'OlModifyInteractionComponent',
  ]),
  'openlayers/layers': new Set([
    'OlImageLayerComponent',
    'OlLayerService',
    'DEFAULT_WEBGL_FLAT_STYLE',
    'clearFeatureSyncCache',
    'syncVectorSourceFeatures',
    'resolveVectorSourceConfig',
  ]),
  'openlayers/overlays': new Set(['OlPopupService']),
  // Security low-level helpers, error classes, and secondary services
  security: new Set([
    'assessPasswordStrength',
    'containsScriptInjection',
    'containsSqlInjectionHints',
    'isHtmlSafe',
    'isUrlSafe',
    'ClipboardUnsupportedError',
    'InvalidJwtError',
    'RateLimitExceededError',
    'SecureMessageService',
    'defaultSecurityConfig',
    'injectRateLimiter',
    'injectJwt',
    'injectPasswordStrength',
    'injectSensitiveClipboard',
    'injectWebAuthn',
    'injectHibp',
    'RegexAnalyzerService',
    'RegexWorkerPoolService',
    'serializeCsp',
    'parseCsp',
    'CspPolicyBuilder',
    'CspService',
    'SafeHtmlDirective',
    'WebAuthnService',
  ]),
  'security/auth': new Set([
    'InvalidJwtError',
    'WebAuthnService',
    'injectJwt',
    'injectWebAuthn',
    'injectPasswordStrength',
    'injectHibp',
  ]),
  'security/crypto': new Set([
    'SecureMessageService',
    'ClipboardUnsupportedError',
    'injectSensitiveClipboard',
  ]),
  'security/regex': new Set(['RegexAnalyzerService', 'RegexWorkerPoolService']),
  'security/sanitization': new Set([
    'assessPasswordStrength',
    'containsScriptInjection',
    'containsSqlInjectionHints',
    'isHtmlSafe',
    'isUrlSafe',
    'SafeHtmlDirective',
    'serializeCsp',
    'parseCsp',
    'CspPolicyBuilder',
    'CspService',
  ]),
  'security/session': new Set(['RateLimitExceededError', 'injectRateLimiter']),
  // Storage internal resolvers, transport plumbing, and worker-side RPC helpers
  storage: new Set([
    'DefaultStorageTransport',
    'InMemoryStorageTransport',
    'persistedResource',
    'resolveStorageTransport',
    'resolveStorageLogger',
    'detectTransferables',
    'StorageSerializers',
    'applyStorageKeyPrefix',
    'resolveStoragePayload',
    'resolveStoragePayloadSyncOrAsync',
    'shouldEnableCrossTabSync',
    'toTransportOptions',
  ]),
  'storage/entity-store': new Set(['EntityStore']),
  'storage/transports': new Set([
    'DefaultStorageTransport',
    'InMemoryStorageTransport',
    'resolveStorageLogger',
    'isPlaceholderPassphrase',
    'missingCryptoError',
    'missingSerializerError',
    'missingToonError',
    'missingStorageTypeError',
    'findSerializer',
    'serializeWithStrategies',
    'deserializeWithStrategies',
    'IndexedDBTransport',
    'WebStorageTransport',
    'CacheApiTransport',
    'StorageTransportRouter',
  ]),
  'storage/worker': new Set([
    'attachStorageWorker',
    'IndexedDBTransport',
    'detectTransferables',
    'encrypt',
    'decrypt',
    'serializeData',
    'deserializeData',
    'createStorageWorkerHandler',
  ]),
  // Testing utility class/helper re-exports covered alongside render(), renderWithRouter(), and flushEffects()
  testing: new Set(['RenderResult', 'withFlushedEffects']),
  'testing/router': new Set(['RoutedRenderResult']),
  // Worker-HTTP internal backend adapters, worker-side interceptor builders, and error classes
  'worker-http/backend': new Set([
    'WorkerHttpBackend',
    'toSerializableRequest',
    'toHttpResponse',
    'matchWorkerRoute',
  ]),
  'worker-http/interceptors': new Set([
    'createConfigurableWorkerPipeline',
    'registerInterceptor',
    'resolveSpec',
    'attachRequestLoop',
    'attachPortLoop',
    'createWorkerCacheRegistry',
    'getWorkerCacheRegistry',
    'runWithCacheRegistry',
    'invalidateWorkerCaches',
    'compileCacheInvalidationFilter',
    'matchesCacheInvalidationFilter',
    'extractCacheTags',
    'buildCanonicalRequestUrl',
    'workerLogging',
    'workerRetry',
    'workerCache',
    'workerHmacSigning',
    'workerRateLimit',
    'workerContentIntegrity',
    'workerCustom',
    'IndexedDBQueueStore',
    'InMemoryQueueStore',
  ]),
  'worker-http/serializer': new Set(['createToonSerializer', 'isUniformObjectArray']),
  'worker-http/streams-polyfill': new Set(['serializeStreamToPort', 'deserializePortToStream']),
  'worker-http/transport': new Set([
    'WorkerHttpTimeoutError',
    'WorkerHttpAbortError',
    'detectTransferables',
    'wrapWorker',
  ]),
  // Yjs internal snapshot helper
  yjs: new Set(['getSnapshot']),
  // AI schema validation error class, low-level Standard Schema / JSON Schema helpers,
  // and shared provider routing utilities consumed by @angular-helpers/ai/tasks
  ai: new Set([
    'AiSchemaValidationError',
    'aiAvailabilityRank',
    'buildAiProbeAvailabilityOptions',
    'collectRegisteredAiProviders',
    'createAiProviderProbeManager',
    'createAiSessionWithFailover',
    'createAiTelemetryMiddleware',
    'executeAiTool',
    'isReadyFirstRouting',
    'isStandardSchema',
    'orderAiProviderCandidates',
    'resolveAiProviderFromCandidates',
    'resolveJsonSchemaConstraint',
    'validateAiSchema',
    'validateJsonSchema',
    'wrapAiProvider',
    'wrapValidatedToolExecutor',
  ]),
  // Low-level ADK SSE formatting, request validation, and schema conversion helpers
  'ai/adk': new Set([
    'ADK_SSE_DONE_FRAME',
    'AdkRequestValidationError',
    'buildAdkUserContent',
    'createAdkStreamTranslationState',
    'formatSseDataFrame',
    'geminiSchemaToJsonSchema',
    'jsonSchemaToGeminiSchema',
    'sanitizeSessionId',
    'translateAdkEventToFrames',
    'validateAdkRequest',
  ]),
};

/**
 * Returns true if a symbol should be excluded from public docs coverage checks because it is:
 * - An UPPER_SNAKE_CASE DI token or internal constant (e.g., `STATE_SOURCE`, `ERROR_BOUNDARY`, `WINDOW`)
 * - A mock fixture / universal browser mock factory (e.g., `Mock*`, `mock*`, `createMock*`, `createUniversal*`)
 * - A composable `provide*` or `with*` provider factory (except documented primitives like `withStorageSync`)
 */
function isExcludedInternalOrFixture(entryPoint: string, symbolName: string): boolean {
  if (entryPoint.endsWith('/testing') && entryPoint !== 'ai/testing') {
    return true;
  }
  if (symbolName.startsWith('ɵ')) {
    return true;
  }
  if (/^[A-Z][A-Z0-9_]+$/.test(symbolName)) {
    return true;
  }
  if (
    symbolName.startsWith('Mock') ||
    symbolName.startsWith('mock') ||
    (entryPoint !== 'ai/testing' && symbolName.startsWith('createMock')) ||
    symbolName.startsWith('createUniversal') ||
    symbolName === 'provideUniversalBrowserMocks' ||
    symbolName === 'provideBrowserApiMocks'
  ) {
    return true;
  }
  // Composable Angular DI provider/feature factories (e.g., provideCamera, withWebCrypto)
  // Note: core/state's `withStorageSync` / `withAsyncStorageSync` and `@angular-helpers/ai`'s
  // `withProvider`, `withRoutingPolicy`, and `provideAiTesting` are NOT excluded so removing
  // their docs fails CI.
  if (
    (symbolName.startsWith('provide') || symbolName.startsWith('with')) &&
    symbolName !== 'withStorageSync' &&
    symbolName !== 'withAsyncStorageSync' &&
    symbolName !== 'withProvider' &&
    symbolName !== 'withRoutingPolicy' &&
    symbolName !== 'provideAiTesting' &&
    symbolName !== 'provideWorkerHttpClient' &&
    symbolName !== 'provideMockService' &&
    symbolName !== 'provideMockRouter' &&
    symbolName !== 'provideMockActivatedRoute' &&
    symbolName !== 'provideMockHttp' &&
    symbolName !== 'providePermissionGuardConfig'
  ) {
    return true;
  }
  return ALLOWLISTED_EXPORTS[entryPoint]?.has(symbolName) ?? false;
}

interface StructuredInterfaceTable {
  readonly name: string;
  readonly properties?: ReadonlyArray<{ readonly name: string; readonly type: string }>;
  readonly fields?: ReadonlyArray<{ readonly name: string; readonly type: string }>;
}

/**
 * Collects primary API identifiers from ServiceDoc entries (id, name, apiName, fnVersion name/fields,
 * structured method names/signatures, and optional interface property tables). Intentionally excludes
 * free-form prose (`notes`, `description`, `example`) so casual mentions cannot satisfy coverage checks.
 */
function collectDocumentedCorpus(
  docs: readonly ServiceDoc[],
  interfaces: readonly StructuredInterfaceTable[] = [],
): string {
  const docTokens = docs.map((d) =>
    [
      d.id,
      d.name,
      d.apiName ?? '',
      d.fnVersion?.name ?? '',
      ...(d.fnVersion?.fields ?? []).map((f) => `${f.name} ${f.type}`),
      ...(d.methods ?? []).map((m) => `${m.name} ${m.signature}`),
    ].join('\n'),
  );
  const interfaceTokens = interfaces.map((iface) =>
    [
      iface.name,
      ...(iface.properties ?? []).map((p) => `${p.name} ${p.type}`),
      ...(iface.fields ?? []).map((f) => `${f.name} ${f.type}`),
    ].join('\n'),
  );
  return [...docTokens, ...interfaceTokens].join('\n');
}

console.log('🔍 Checking documentation consistency...\n');

// 1. Check package metadata
console.log('📦 Checking package metadata...');
const browserPackage = PACKAGES.find((p) => p.name === 'browser-web-apis');
for (const dataset of PACKAGE_DOC_DATASETS) {
  const pkg = PACKAGES.find((p) => p.name === dataset.packageId);
  assert(
    pkg?.serviceCount === dataset.docs.length,
    `${dataset.packageId} serviceCount should be ${dataset.docs.length}, got ${pkg?.serviceCount ?? 'undefined'}`,
    'apps/web/src/app/core/config/packages.data.ts',
  );
}

const signalStats = HOME_STATS.find((s) => s.label === 'Signal primitives');
assert(
  signalStats?.value === String(INJECT_FN_COUNT),
  `Signal primitives count should be ${INJECT_FN_COUNT}, got ${signalStats?.value ?? 'undefined'}`,
  'apps/web/src/app/home/config/home.config.ts',
);

const expectedTotal = PACKAGES.reduce((sum, pkg) => sum + (pkg.serviceCount ?? 0), 0);
assert(
  TOTAL_SERVICE_COUNT === expectedTotal,
  `TOTAL_SERVICE_COUNT (${TOTAL_SERVICE_COUNT}) doesn't match sum of package counts (${expectedTotal})`,
  'apps/web/src/app/core/config/packages.data.ts',
);

// Check descriptions have correct counts
assert(
  browserPackage?.tagline?.includes(String(SERVICE_COUNT)) ?? false,
  `browser-web-apis tagline should mention "${SERVICE_COUNT} services"`,
  'apps/web/src/app/core/config/packages.data.ts',
);
assert(
  browserPackage?.description?.includes(String(INJECT_FN_COUNT)) ?? false,
  `browser-web-apis description should mention "${INJECT_FN_COUNT} inject() primitives"`,
  'apps/web/src/app/core/config/packages.data.ts',
);

console.log('✅ Package metadata checks passed\n');

// 2. Check bi-directional nav-to-data parity across ALL workspace libraries
console.log('📚 Checking nav-to-data parity across all libraries...');
for (const lib of DOCS_NAV_LIBRARIES) {
  const dataset = DOCS_BY_LIBRARY[lib.id];
  assert(
    Boolean(dataset),
    `Library "${lib.id}" in DOCS_NAV_LIBRARIES has no registered docs dataset in verify-docs-consistency.ts`,
    'scripts/verify-docs-consistency.ts',
  );
  if (!dataset) continue;

  const navIds = new Set(
    lib.sections.flatMap((section) =>
      section.items.map((item) => {
        const parts = item.route.split('/');
        return parts[parts.length - 1];
      }),
    ),
  );
  const docIds = new Set(dataset.docs.map((d) => d.id));

  for (const navId of navIds) {
    assert(
      docIds.has(navId),
      `Navigation entry "${navId}" in "${lib.id}" is missing from ${dataset.file}`,
      dataset.file,
    );
  }

  for (const doc of dataset.docs) {
    assert(
      navIds.has(doc.id),
      `Documented entry "${doc.id}" in "${lib.id}" is missing from docs-nav.data.ts`,
      'apps/web/src/app/docs/config/docs-nav.data.ts',
    );
  }
}

console.log(`✅ Nav-to-data parity checked across ${DOCS_NAV_LIBRARIES.length} libraries\n`);

// 3. Check inject function consistency (browser-web-apis)
console.log('⚡ Checking inject function consistency...');
const browserLib = DOCS_NAV_LIBRARIES.find((lib) => lib.id === 'browser-web-apis');
const navItems = browserLib?.sections.flatMap((section) => section.items) ?? [];

for (const doc of BROWSER_WEB_APIS_SERVICES) {
  if (doc.fnVersion) {
    const navItem = navItems.find((item) => {
      const parts = item.route.split('/');
      return parts[parts.length - 1] === doc.id;
    });

    assert(
      navItem?.hasFn === true,
      `Service "${doc.id}" has fnVersion but missing hasFn: true in navigation`,
      'apps/web/src/app/docs/config/docs-nav.data.ts',
    );
  }
}

const v2111Functions = ['injectBattery', 'injectClipboard', 'injectGeolocation', 'injectWakeLock'];
const documentedFns = BROWSER_WEB_APIS_SERVICES.filter((s) => s.fnVersion).map(
  (s) => s.fnVersion?.name,
);

for (const fn of v2111Functions) {
  assert(
    documentedFns.includes(fn),
    `v21.11 inject function "${fn}" should be documented`,
    'apps/web/src/app/docs/data/browser-web-apis.data.ts',
  );
}

console.log('✅ Inject function consistency passed\n');

// 4. Check experimental services (browser-web-apis only)
console.log('🧪 Checking experimental services...');
const expectedExperimental = [
  'barcode-detector',
  'eye-dropper',
  'idle-detector',
  'payment-request',
  'web-bluetooth',
  'web-nfc',
  'web-usb',
  'credential-management',
];

for (const expId of expectedExperimental) {
  const navItem = navItems.find((item) => {
    const parts = item.route.split('/');
    return parts[parts.length - 1] === expId;
  });

  if (navItem) {
    assert(
      navItem.experimental === true,
      `Experimental service "${expId}" should have experimental: true`,
      'apps/web/src/app/docs/config/docs-nav.data.ts',
    );
  }
}

console.log('✅ Experimental services checks passed\n');

// 5. Check service categories for overview grouping
console.log('📁 Checking service categories...');
const servicesWithoutCategory = BROWSER_WEB_APIS_SERVICES.filter((s) => !s.category);

if (servicesWithoutCategory.length > 0) {
  for (const service of servicesWithoutCategory) {
    assert(
      false,
      `Service "${service.id}" (${service.name}) is missing category field needed for overview grouping`,
      'apps/web/src/app/docs/data/browser-web-apis.data.ts',
    );
  }
} else {
  console.log(`✅ All ${BROWSER_WEB_APIS_SERVICES.length} services have categories assigned`);
}

console.log('✅ Service category checks passed\n');

// 6. Check public runtime export coverage across all workspace libraries & secondary entry points
console.log('🔎 Checking public runtime export coverage across all workspace libraries...');
const configPath = path.resolve('tsconfig.json');
const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
const parsedConfig = ts.parseJsonConfigFileContent(configFile.config, ts.sys, process.cwd());

const entryPoints: Array<{ pkg: string; entryPoint: string; file: string }> = [];
for (const pkgPath of findNgPackages('libs').sort()) {
  const cfg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { lib?: { entryFile?: string } };
  const entryRel = cfg.lib?.entryFile;
  if (!entryRel) continue;
  const entryAbs = path.resolve(path.dirname(pkgPath), entryRel);
  const relDir = path.relative('libs', path.dirname(pkgPath)).replace(/\\/g, '/');
  const pkg = relDir.split('/')[0];
  entryPoints.push({ pkg, entryPoint: relDir, file: entryAbs });
}

const program = ts.createProgram(
  entryPoints.map((e) => e.file),
  {
    ...parsedConfig.options,
    noEmit: true,
    skipLibCheck: true,
  },
);
const checker = program.getTypeChecker();

const docsCoverageRegistry: Record<string, LibraryDocsRegistration> = {};
for (const [pkg, dataset] of Object.entries(DOCS_BY_LIBRARY)) {
  docsCoverageRegistry[pkg] = {
    file: dataset.file,
    corpus: collectDocumentedCorpus(dataset.docs),
  };
}

const exportCoverage = checkLibraryExportCoverage({
  entryPoints,
  docsByLibrary: docsCoverageRegistry,
  undocumentedLibraries: UNDOCUMENTED_LIBRARIES,
  getEntryPointExports: (ep) => {
    const sf = program.getSourceFile(ep.file);
    if (!sf) {
      return null;
    }

    const modSym = checker.getSymbolAtLocation(sf);
    if (!modSym) {
      return [];
    }

    return checker
      .getExportsOfModule(modSym)
      .filter((exp) => isRuntimeSymbol(checker, exp))
      .map((exp) => exp.getName());
  },
  isExcludedSymbol: isExcludedInternalOrFixture,
});

for (const issue of exportCoverage.issues) {
  assert(false, issue.message, issue.file);
}

console.log(
  `✅ Verified ${exportCoverage.checkedRuntimeExports} public runtime exports across ${exportCoverage.verifiedEntryPoints} entry points`,
);
if (exportCoverage.skippedAllowlistedEntryPoints > 0) {
  console.log(
    `⏭️  Skipped ${exportCoverage.skippedAllowlistedEntryPoints} allowlisted entry points (${exportCoverage.skippedAllowlistedLibraries.join(', ')})`,
  );
}
console.log();

// 7. Check blog post frontmatter tags and package CTA resolution
console.log('📝 Checking blog post frontmatter and package CTAs...');
const blogContentDir = path.resolve(
  import.meta.dirname,
  '..',
  'apps',
  'web',
  'public',
  'content',
  'blog',
);

const validPackageNames = new Set(PACKAGES.map((p) => p.name.toLowerCase()));

for (const post of BLOG_POSTS) {
  const relPath = `apps/web/public/content/blog/${post.slug}.md`;
  const mdPath = path.join(blogContentDir, `${post.slug}.md`);
  assert(
    fs.existsSync(mdPath),
    `BLOG_POSTS entry "${post.slug}" is missing markdown file`,
    relPath,
  );
  assert(
    post.tags.length > 0,
    `BLOG_POSTS entry "${post.slug}" must declare non-empty tags`,
    'apps/web/src/app/blog/config/posts.data.ts',
  );
}

const blogFiles = fs
  .readdirSync(blogContentDir)
  .filter((name) => name.endsWith('.md'))
  .sort();

const blogPostsBySlug = new Map(BLOG_POSTS.map((post) => [post.slug, post]));
const validBlogSlugs = new Set(blogPostsBySlug.keys());
const validDocsRoutes = new Set<string>(['/docs', '/docs/api']);
for (const lib of DOCS_NAV_LIBRARIES) {
  validDocsRoutes.add(lib.overviewRoute);
  for (const section of lib.sections) {
    for (const item of section.items) {
      validDocsRoutes.add(item.route);
    }
  }
}

const STALE_GITHUB_PACKAGES_URL_RE =
  /^https?:\/\/github\.com\/Gaspar1992\/angular-helpers\/(?:blob|tree)\/[^/]+\/packages\//i;

function extractMarkdownLinkTargets(markdown: string): string[] {
  const withoutCode = markdown
    .replace(/```[\s\S]*?```/g, '')
    .replace(/~~~[\s\S]*?~~~/g, '')
    .replace(/`[^`]*`/g, '');
  const targets: string[] = [];
  const linkRe = /(!?)\[[^\]]*\]\(([^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\)/g;
  for (const match of withoutCode.matchAll(linkRe)) {
    if (match[1] === '!') continue;
    const target = match[2].replace(/^<|>$/g, '').trim();
    if (target) {
      targets.push(target);
    }
  }
  return targets;
}

const blogFrontmatterBySlug = new Map<string, ReturnType<typeof parseBlogFrontmatter>>();

for (const fileName of blogFiles) {
  const relPath = `apps/web/public/content/blog/${fileName}`;
  const slug = fileName.replace(/\.md$/, '');
  const raw = fs.readFileSync(path.join(blogContentDir, fileName), 'utf8');
  const fm = parseBlogFrontmatter(raw);
  blogFrontmatterBySlug.set(slug, fm);
  const postMeta = blogPostsBySlug.get(slug);

  assert(fm.hasFrontmatter, `Blog post "${fileName}" is missing YAML frontmatter`, relPath);
  assert(
    fm.tags.length > 0,
    `Blog post "${fileName}" must declare non-empty frontmatter tags`,
    relPath,
  );
  assert(
    postMeta !== undefined,
    `Blog post "${fileName}" is missing a corresponding BLOG_POSTS entry`,
    'apps/web/src/app/blog/config/posts.data.ts',
  );
  if (postMeta) {
    const expectedChannel = postMeta.channel ?? 'stable';
    assert(
      fm.channel === expectedChannel,
      `Blog post "${fileName}" frontmatter channel "${fm.channel}" does not match BLOG_POSTS channel "${expectedChannel}"`,
      relPath,
    );
    const fmLang = fm.lang ?? 'en';
    const metaLang = postMeta.lang ?? 'en';
    assert(
      fmLang === metaLang,
      `Blog post "${fileName}" frontmatter lang "${fmLang}" does not match BLOG_POSTS lang "${metaLang}"`,
      relPath,
    );
  }

  if (fm.package && !isPackageOptOut(fm.package)) {
    const normalizedPkg = fm.package
      .trim()
      .toLowerCase()
      .replace(/^@angular-helpers\//, '');
    assert(
      validPackageNames.has(normalizedPkg),
      `Blog post "${fileName}" has unknown frontmatter package "${fm.package}" (expected a valid package name or "${BLOG_POST_PACKAGE_OPT_OUT}")`,
      relPath,
    );
  }

  const resolvedPkg = resolveRelatedPackage({ package: fm.package, tags: fm.tags });
  assert(
    resolvedPkg !== null || isPackageOptOut(fm.package),
    `Blog post "${fileName}" resolves neither a valid package CTA nor explicit opt-out (package: ${BLOG_POST_PACKAGE_OPT_OUT})`,
    relPath,
  );

  for (const target of extractMarkdownLinkTargets(raw)) {
    assert(
      !STALE_GITHUB_PACKAGES_URL_RE.test(target),
      `Blog post "${fileName}" links to removed GitHub path "${target}" (use libs/ instead of packages/)`,
      relPath,
    );

    const cleanPath = target.split(/[?#]/)[0].replace(/\/+$/, '');
    if (cleanPath.startsWith('/blog/')) {
      const targetSlug = cleanPath.slice('/blog/'.length);
      assert(
        validBlogSlugs.has(targetSlug),
        `Blog post "${fileName}" links to unknown internal blog target "${target}"`,
        relPath,
      );
    } else if (cleanPath === '/docs' || cleanPath.startsWith('/docs/')) {
      assert(
        validDocsRoutes.has(cleanPath),
        `Blog post "${fileName}" links to unknown internal docs target "${target}"`,
        relPath,
      );
    }
  }
}

console.log(`✅ Checked ${blogFiles.length} blog markdown files\n`);

// 7b. Check bilingual stable-package blog coverage and reciprocal alternateSlug links
console.log('🌍 Checking bilingual stable-package blog coverage and alternateSlug links...');
const EXPERIMENTAL_BLOG_PACKAGES: ReadonlySet<string> = new Set(['ai']);
const stableBlogPackages = PACKAGES.map((p) => p.name.toLowerCase()).filter(
  (name) => !EXPERIMENTAL_BLOG_PACKAGES.has(name),
);

const bilingualCoverage = checkBilingualBlogCoverage({
  posts: BLOG_POSTS.map((post) => ({
    ...post,
    package: post.package ?? blogFrontmatterBySlug.get(post.slug)?.package,
  })),
  stablePackages: stableBlogPackages,
  resolvePackage: (post) =>
    resolveRelatedPackage({
      package: post.package ?? undefined,
      tags: [...post.tags],
    })?.name ?? null,
});

for (const issue of bilingualCoverage.issues) {
  assert(false, issue.message, issue.file);
}

console.log(
  `✅ Verified bilingual EN/ES coverage across ${bilingualCoverage.checkedStablePackages} stable packages and ${bilingualCoverage.checkedAlternateLinks} alternateSlug links\n`,
);

// 8. Check README.md <-> README.es.md parity (published packages & Angular version range)
console.log('🌐 Checking README.md / README.es.md parity...');
const readmeEnPath = path.resolve('README.md');
const readmeEsPath = path.resolve('README.es.md');
assert(fs.existsSync(readmeEnPath), 'Missing root README.md', 'README.md');
assert(fs.existsSync(readmeEsPath), 'Missing root README.es.md', 'README.es.md');

if (fs.existsSync(readmeEnPath) && fs.existsSync(readmeEsPath)) {
  const readmeEn = fs.readFileSync(readmeEnPath, 'utf8');
  const readmeEs = fs.readFileSync(readmeEsPath, 'utf8');

  const getIntro = (md: string): string => {
    const idx = md.search(/^##\s+/m);
    return idx === -1 ? md : md.slice(0, idx);
  };
  const extractRange = (md: string): string | null => {
    const match = getIntro(md).match(/Angular\s+(\d+)\s*[–-]\s*(\d+)\b/i);
    return match ? `${match[1]}-${match[2]}` : null;
  };
  const extractTablePkgs = (md: string): Set<string> => {
    const pkgs = new Set<string>();
    for (const line of md.split(/\r?\n/)) {
      if (!line.trim().startsWith('|')) continue;
      const match = line.match(/^\|\s*\[`(@angular-helpers\/[^`]+)`\]/);
      if (match) pkgs.add(match[1]);
    }
    return pkgs;
  };
  const extractNgAddPkgs = (md: string): Set<string> => {
    const pkgs = new Set<string>();
    for (const match of md.matchAll(/^\s*ng\s+add\s+(@angular-helpers\/[^\s]+)/gm)) {
      pkgs.add(match[1]);
    }
    return pkgs;
  };

  const enRange = extractRange(readmeEn);
  const esRange = extractRange(readmeEs);
  assert(
    enRange !== null && esRange === enRange,
    `README.es.md Angular version range (${esRange ?? 'missing'}) must match README.md (${enRange ?? 'missing'})`,
    'README.es.md',
  );

  for (const staleMatch of readmeEs.matchAll(/Angular\s+(\d+)\+/gi)) {
    assert(
      false,
      `README.es.md contains outdated compatibility claim "${staleMatch[0]}"`,
      'README.es.md',
    );
  }

  const enPkgs = extractTablePkgs(readmeEn);
  const esPkgs = extractTablePkgs(readmeEs);
  for (const pkg of [...enPkgs].sort()) {
    assert(
      esPkgs.has(pkg),
      `README.es.md packages table is missing "${pkg}" listed in README.md`,
      'README.es.md',
    );
  }
  for (const pkg of [...esPkgs].sort()) {
    assert(
      enPkgs.has(pkg),
      `README.es.md packages table lists "${pkg}" not found in README.md`,
      'README.es.md',
    );
  }

  const enNgAdd = extractNgAddPkgs(readmeEn);
  const esNgAdd = extractNgAddPkgs(readmeEs);
  for (const pkg of [...enNgAdd].sort()) {
    assert(
      esNgAdd.has(pkg),
      `README.es.md Quick Start is missing "ng add ${pkg}" listed in README.md`,
      'README.es.md',
    );
  }
}

console.log('✅ README.md / README.es.md parity checked\n');

// 9. Check generated API Explorer metadata index parity (per-package shards + barrel)
console.log('🧭 Checking API Explorer generated metadata index...');
{
  const expectedByPackage = buildApiExplorerMetaByPackage();
  const expectedEntries = buildApiExplorerMeta();
  const expectedShardFiles = new Set(
    API_EXPLORER_META_PACKAGE_IDS.map((packageId) => `${packageId}.generated.ts`),
  );

  if (!fs.existsSync(API_EXPLORER_META_SHARDS_OUTPUT_DIR)) {
    assert(
      false,
      `Missing generated API Explorer metadata shard directory (${API_EXPLORER_META_SHARDS_REL_DIR}). Run "pnpm exec tsx scripts/generate-api-explorer-meta.ts".`,
      API_EXPLORER_META_SHARDS_REL_DIR,
    );
  } else {
    for (const fileName of fs.readdirSync(API_EXPLORER_META_SHARDS_OUTPUT_DIR).sort()) {
      if (!expectedShardFiles.has(fileName)) {
        assert(
          false,
          `Orphaned API Explorer metadata shard "${fileName}" in ${API_EXPLORER_META_SHARDS_REL_DIR}. Remove the orphaned file or register the package in scripts/generate-api-explorer-meta.ts.`,
          `${API_EXPLORER_META_SHARDS_REL_DIR}/${fileName}`,
        );
      }
    }
  }

  let allApiMetaShardsPresent = true;

  for (const packageId of API_EXPLORER_META_PACKAGE_IDS) {
    const shardPath = getApiExplorerMetaShardOutputPath(packageId);
    const shardRelPath = getApiExplorerMetaShardRelPath(packageId);
    const expectedPackageEntries = expectedByPackage[packageId] ?? [];

    if (!fs.existsSync(shardPath)) {
      allApiMetaShardsPresent = false;
      assert(
        false,
        `Missing generated API Explorer metadata shard for package "${packageId}" (${shardRelPath}). Run "pnpm exec tsx scripts/generate-api-explorer-meta.ts".`,
        shardRelPath,
      );
      continue;
    }

    const shardMod = (await import(pathToFileURL(shardPath).href)) as {
      API_EXPLORER_DOC_META?: readonly ApiExplorerDocMeta[];
    };
    const actualPackageEntries = shardMod.API_EXPLORER_DOC_META;

    if (!Array.isArray(actualPackageEntries)) {
      assert(
        false,
        `API Explorer metadata shard for package "${packageId}" (${shardRelPath}) must export API_EXPLORER_DOC_META array. Run "pnpm exec tsx scripts/generate-api-explorer-meta.ts".`,
        shardRelPath,
      );
      continue;
    }

    assert(
      actualPackageEntries.length === expectedPackageEntries.length,
      `API Explorer metadata shard for package "${packageId}" has ${actualPackageEntries.length} entries, expected ${expectedPackageEntries.length}. Run "pnpm exec tsx scripts/generate-api-explorer-meta.ts".`,
      shardRelPath,
    );

    const actualByRoute = new Map(actualPackageEntries.map((entry) => [entry.route, entry]));
    const expectedByRoute = new Map(expectedPackageEntries.map((entry) => [entry.route, entry]));

    for (const expected of expectedPackageEntries) {
      const actual = actualByRoute.get(expected.route);
      if (!actual) {
        assert(
          false,
          `API Explorer metadata shard for package "${packageId}" is missing route "${expected.route}". Run "pnpm exec tsx scripts/generate-api-explorer-meta.ts".`,
          shardRelPath,
        );
        continue;
      }
      if (
        actual.description !== expected.description ||
        actual.fnName !== expected.fnName ||
        actual.apiName !== expected.apiName ||
        actual.ssrSupport !== expected.ssrSupport ||
        actual.deprecated !== expected.deprecated ||
        actual.importPath !== expected.importPath ||
        actual.symbolKind !== expected.symbolKind
      ) {
        assert(
          false,
          `API Explorer metadata shard for package "${packageId}" is out of sync for "${expected.route}". Run "pnpm exec tsx scripts/generate-api-explorer-meta.ts".`,
          shardRelPath,
        );
      }
    }

    for (const actual of actualPackageEntries) {
      if (!expectedByRoute.has(actual.route)) {
        assert(
          false,
          `API Explorer metadata shard for package "${packageId}" contains stale route "${actual.route}". Run "pnpm exec tsx scripts/generate-api-explorer-meta.ts".`,
          shardRelPath,
        );
      }
    }
  }

  if (!fs.existsSync(API_EXPLORER_META_OUTPUT_PATH)) {
    assert(
      false,
      `Missing generated API Explorer metadata index (${API_EXPLORER_META_REL_PATH}). Run "pnpm exec tsx scripts/generate-api-explorer-meta.ts".`,
      API_EXPLORER_META_REL_PATH,
    );
  } else if (allApiMetaShardsPresent) {
    const generatedMod = (await import(pathToFileURL(API_EXPLORER_META_OUTPUT_PATH).href)) as {
      API_EXPLORER_DOC_META?: readonly ApiExplorerDocMeta[];
    };
    const actualEntries = generatedMod.API_EXPLORER_DOC_META;

    if (!Array.isArray(actualEntries)) {
      assert(
        false,
        `${API_EXPLORER_META_REL_PATH} must export API_EXPLORER_DOC_META array. Run "pnpm exec tsx scripts/generate-api-explorer-meta.ts".`,
        API_EXPLORER_META_REL_PATH,
      );
    } else {
      assert(
        actualEntries.length === expectedEntries.length,
        `API Explorer metadata barrel has ${actualEntries.length} entries, expected ${expectedEntries.length}. Run "pnpm exec tsx scripts/generate-api-explorer-meta.ts".`,
        API_EXPLORER_META_REL_PATH,
      );

      const actualByRoute = new Map(actualEntries.map((entry) => [entry.route, entry]));
      const expectedByRoute = new Map(expectedEntries.map((entry) => [entry.route, entry]));

      for (const expected of expectedEntries) {
        if (!actualByRoute.has(expected.route)) {
          assert(
            false,
            `API Explorer metadata barrel is missing route "${expected.route}". Run "pnpm exec tsx scripts/generate-api-explorer-meta.ts".`,
            API_EXPLORER_META_REL_PATH,
          );
        }
      }

      for (const actual of actualEntries) {
        if (!expectedByRoute.has(actual.route)) {
          assert(
            false,
            `API Explorer metadata barrel contains stale route "${actual.route}". Run "pnpm exec tsx scripts/generate-api-explorer-meta.ts".`,
            API_EXPLORER_META_REL_PATH,
          );
        }
      }
    }
  }
}

console.log('✅ API Explorer metadata index checked\n');

// 9b. Check generated docs source map index parity (per-package shards + barrel)
console.log('🔗 Checking docs source map generated index...');
{
  const expectedByPackage = buildDocsSourceMapByPackage();
  const expectedMap = buildDocsSourceMap();
  const expectedShardFiles = new Set(
    DOCS_SOURCE_MAP_PACKAGE_IDS.map((packageId) => `${packageId}.generated.ts`),
  );

  if (!fs.existsSync(DOCS_SOURCE_MAP_SHARDS_OUTPUT_DIR)) {
    assert(
      false,
      `Missing generated docs source map shard directory (${DOCS_SOURCE_MAP_SHARDS_REL_DIR}). Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
      DOCS_SOURCE_MAP_SHARDS_REL_DIR,
    );
  } else {
    for (const fileName of fs.readdirSync(DOCS_SOURCE_MAP_SHARDS_OUTPUT_DIR).sort()) {
      if (!expectedShardFiles.has(fileName)) {
        assert(
          false,
          `Orphaned docs source map shard "${fileName}" in ${DOCS_SOURCE_MAP_SHARDS_REL_DIR}. Remove the orphaned file or register the package in scripts/generate-docs-source-map.ts.`,
          `${DOCS_SOURCE_MAP_SHARDS_REL_DIR}/${fileName}`,
        );
      }
    }
  }

  let allSourceMapShardsPresent = true;

  for (const packageId of DOCS_SOURCE_MAP_PACKAGE_IDS) {
    const shardPath = getDocsSourceMapShardOutputPath(packageId);
    const shardRelPath = getDocsSourceMapShardRelPath(packageId);
    const expectedPackageMap = expectedByPackage[packageId] ?? {};

    if (!fs.existsSync(shardPath)) {
      allSourceMapShardsPresent = false;
      assert(
        false,
        `Missing generated docs source map shard for package "${packageId}" (${shardRelPath}). Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
        shardRelPath,
      );
      continue;
    }

    const shardMod = (await import(pathToFileURL(shardPath).href)) as {
      DOCS_SOURCE_MAP?: Readonly<Record<string, DocsSourceEntry>>;
    };
    const actualPackageMap = shardMod.DOCS_SOURCE_MAP;

    if (!actualPackageMap || typeof actualPackageMap !== 'object') {
      assert(
        false,
        `Docs source map shard for package "${packageId}" (${shardRelPath}) must export DOCS_SOURCE_MAP object. Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
        shardRelPath,
      );
      continue;
    }

    const actualKeys = Object.keys(actualPackageMap);
    const expectedKeys = Object.keys(expectedPackageMap);
    const sortedActualKeys = [...actualKeys].sort((a, b) => a.localeCompare(b));

    assert(
      actualKeys.every((key, idx) => key === sortedActualKeys[idx]),
      `Docs source map shard for package "${packageId}" keys are not sorted alphabetically. Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
      shardRelPath,
    );

    assert(
      actualKeys.length === expectedKeys.length,
      `Docs source map shard for package "${packageId}" has ${actualKeys.length} entries, expected ${expectedKeys.length}. Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
      shardRelPath,
    );

    for (const route of expectedKeys) {
      const actual = actualPackageMap[route];
      const expected = expectedPackageMap[route];
      if (!actual) {
        assert(
          false,
          `Docs source map shard for package "${packageId}" is missing route "${route}". Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
          shardRelPath,
        );
        continue;
      }
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        assert(
          false,
          `Docs source map shard for package "${packageId}" is out of sync for "${route}". Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
          shardRelPath,
        );
      }
    }

    for (const route of actualKeys) {
      if (!(route in expectedPackageMap)) {
        assert(
          false,
          `Docs source map shard for package "${packageId}" contains stale route "${route}". Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
          shardRelPath,
        );
      }
    }
  }

  if (!fs.existsSync(DOCS_SOURCE_MAP_OUTPUT_PATH)) {
    assert(
      false,
      `Missing generated docs source map (${DOCS_SOURCE_MAP_REL_PATH}). Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
      DOCS_SOURCE_MAP_REL_PATH,
    );
  } else if (allSourceMapShardsPresent) {
    const generatedSourceMod = (await import(pathToFileURL(DOCS_SOURCE_MAP_OUTPUT_PATH).href)) as {
      DOCS_SOURCE_MAP?: Readonly<Record<string, DocsSourceEntry>>;
    };
    const actualMap = generatedSourceMod.DOCS_SOURCE_MAP;

    if (!actualMap || typeof actualMap !== 'object') {
      assert(
        false,
        `${DOCS_SOURCE_MAP_REL_PATH} must export DOCS_SOURCE_MAP object. Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
        DOCS_SOURCE_MAP_REL_PATH,
      );
    } else {
      const actualKeys = Object.keys(actualMap);
      const expectedKeys = Object.keys(expectedMap);
      assert(
        actualKeys.length === expectedKeys.length,
        `Docs source map barrel has ${actualKeys.length} entries, expected ${expectedKeys.length}. Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
        DOCS_SOURCE_MAP_REL_PATH,
      );

      for (const route of expectedKeys) {
        if (!(route in actualMap)) {
          assert(
            false,
            `Docs source map barrel is missing route "${route}". Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
            DOCS_SOURCE_MAP_REL_PATH,
          );
        }
      }

      for (const route of actualKeys) {
        if (!(route in expectedMap)) {
          assert(
            false,
            `Docs source map barrel contains stale route "${route}". Run "pnpm exec tsx scripts/generate-docs-source-map.ts".`,
            DOCS_SOURCE_MAP_REL_PATH,
          );
        }
      }
    }
  }
}

console.log('✅ Docs source map index checked\n');

// 10. Check generated package metadata parity against TypeScript exports & libs/*/package.json
console.log('📦 Checking generated package metadata freshness...');
if (!fs.existsSync(PACKAGE_METADATA_OUTPUT_PATH)) {
  assert(
    false,
    `Missing generated package metadata (${PACKAGE_METADATA_REL_PATH}). Run "pnpm run generate:metadata".`,
    PACKAGE_METADATA_REL_PATH,
  );
} else {
  interface GeneratedMetadataShape {
    readonly version: string;
    readonly browserWebApis: {
      readonly serviceCount: number;
      readonly injectFnCount: number;
      readonly experimentalServiceCount: number;
      readonly services: readonly string[];
      readonly injectFunctions: readonly string[];
      readonly experimentalServices: readonly string[];
    };
    readonly documentedApiCounts?: Readonly<Record<string, number>>;
  }

  const generatedPkgMod = (await import(pathToFileURL(PACKAGE_METADATA_OUTPUT_PATH).href)) as {
    GENERATED_METADATA?: GeneratedMetadataShape;
  };
  const actualMetadata = generatedPkgMod.GENERATED_METADATA;
  const expectedMetadata: PackageMetadata = buildPackageMetadata();

  if (!actualMetadata?.browserWebApis) {
    assert(
      false,
      `${PACKAGE_METADATA_REL_PATH} must export GENERATED_METADATA.browserWebApis. Run "pnpm run generate:metadata".`,
      PACKAGE_METADATA_REL_PATH,
    );
  } else {
    assert(
      actualMetadata.version === expectedMetadata.version,
      `GENERATED_METADATA.version is "${actualMetadata.version}", expected "${expectedMetadata.version}". Run "pnpm run generate:metadata".`,
      PACKAGE_METADATA_REL_PATH,
    );
    assert(
      actualMetadata.browserWebApis.serviceCount === expectedMetadata.serviceCount,
      `GENERATED_METADATA.browserWebApis.serviceCount is ${actualMetadata.browserWebApis.serviceCount}, expected ${expectedMetadata.serviceCount}. Run "pnpm run generate:metadata".`,
      PACKAGE_METADATA_REL_PATH,
    );
    assert(
      actualMetadata.browserWebApis.injectFnCount === expectedMetadata.injectFnCount,
      `GENERATED_METADATA.browserWebApis.injectFnCount is ${actualMetadata.browserWebApis.injectFnCount}, expected ${expectedMetadata.injectFnCount}. Run "pnpm run generate:metadata".`,
      PACKAGE_METADATA_REL_PATH,
    );
    assert(
      actualMetadata.browserWebApis.experimentalServiceCount ===
        expectedMetadata.experimentalServiceCount,
      `GENERATED_METADATA.browserWebApis.experimentalServiceCount is ${actualMetadata.browserWebApis.experimentalServiceCount}, expected ${expectedMetadata.experimentalServiceCount}. Run "pnpm run generate:metadata".`,
      PACKAGE_METADATA_REL_PATH,
    );

    const assertListParity = (
      field: 'services' | 'injectFunctions' | 'experimentalServices',
      actualList: readonly string[],
      expectedList: readonly string[],
    ): void => {
      const actualSet = new Set(actualList);
      const expectedSet = new Set(expectedList);
      const missing = expectedList.filter((item) => !actualSet.has(item));
      const extra = actualList.filter((item) => !expectedSet.has(item));
      const orderMismatch =
        missing.length === 0 &&
        extra.length === 0 &&
        (actualList.length !== expectedList.length ||
          actualList.some((item, idx) => item !== expectedList[idx]));

      if (missing.length > 0 || extra.length > 0 || orderMismatch) {
        const details: string[] = [];
        if (missing.length > 0) details.push(`missing: ${missing.join(', ')}`);
        if (extra.length > 0) details.push(`extra: ${extra.join(', ')}`);
        if (orderMismatch) details.push('array ordering or duplicates differ');
        assert(
          false,
          `GENERATED_METADATA.browserWebApis.${field} is out of sync (${details.join('; ')}). Run "pnpm run generate:metadata".`,
          PACKAGE_METADATA_REL_PATH,
        );
      }
    };

    assertListParity('services', actualMetadata.browserWebApis.services, expectedMetadata.services);
    assertListParity(
      'injectFunctions',
      actualMetadata.browserWebApis.injectFunctions,
      expectedMetadata.injectFunctions,
    );
    assertListParity(
      'experimentalServices',
      actualMetadata.browserWebApis.experimentalServices,
      expectedMetadata.experimentalServices,
    );

    if (!actualMetadata.documentedApiCounts) {
      assert(
        false,
        `${PACKAGE_METADATA_REL_PATH} must export GENERATED_METADATA.documentedApiCounts. Run "pnpm run generate:metadata".`,
        PACKAGE_METADATA_REL_PATH,
      );
    } else {
      for (const [pkgId, expectedCount] of Object.entries(expectedMetadata.documentedApiCounts)) {
        const actualCount = actualMetadata.documentedApiCounts[pkgId];
        assert(
          actualCount === expectedCount,
          `GENERATED_METADATA.documentedApiCounts["${pkgId}"] is ${actualCount ?? 'undefined'}, expected ${expectedCount}. Run "pnpm run generate:metadata".`,
          PACKAGE_METADATA_REL_PATH,
        );
      }
      for (const pkgId of Object.keys(actualMetadata.documentedApiCounts)) {
        assert(
          pkgId in expectedMetadata.documentedApiCounts,
          `GENERATED_METADATA.documentedApiCounts has unexpected key "${pkgId}". Run "pnpm run generate:metadata".`,
          PACKAGE_METADATA_REL_PATH,
        );
      }
    }
  }
}

console.log('✅ Generated package metadata freshness checked\n');

// 11. TypeScript AST verification for documented method signatures, inputs/outputs, and option interface keys
console.log(
  '🧬 Checking documented method signatures, component inputs, and option interface keys (AST)...',
);

function normalizeTypeText(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\s*([<>,:|()[\]])\s*/g, '$1')
    .trim();
}

const exportsByPkg = new Map<string, Map<string, ts.Symbol>>();
for (const ep of entryPoints) {
  if (!DOCS_BY_LIBRARY[ep.pkg]) continue;
  const sf = program.getSourceFile(ep.file);
  if (!sf) continue;
  const modSym = checker.getSymbolAtLocation(sf);
  if (!modSym) continue;

  let pkgMap = exportsByPkg.get(ep.pkg);
  if (!pkgMap) {
    pkgMap = new Map<string, ts.Symbol>();
    exportsByPkg.set(ep.pkg, pkgMap);
  }
  for (const exp of checker.getExportsOfModule(modSym)) {
    const name = exp.getName();
    if (!pkgMap.has(name)) {
      pkgMap.set(name, resolveAliasedSymbol(checker, exp));
    }
  }
}

function getSymbolMemberNames(sym: ts.Symbol): Set<string> {
  const names = new Set<string>();
  const decl = sym.valueDeclaration ?? sym.declarations?.[0];
  if (!decl) return names;

  const declaredType = checker.getDeclaredTypeOfSymbol(sym);
  for (const prop of declaredType.getProperties()) {
    names.add(prop.getName());
  }
  if (names.size === 0) {
    const valueType = checker.getTypeOfSymbolAtLocation(sym, decl);
    for (const prop of valueType.getProperties()) {
      names.add(prop.getName());
    }
  }
  return names;
}

function getAstInputOutputNames(classSym: ts.Symbol): {
  inputs: Set<string>;
  outputs: Set<string>;
} {
  const inputs = new Set<string>();
  const outputs = new Set<string>();
  const visited = new Set<ts.Symbol>();

  const collect = (sym: ts.Symbol): void => {
    const resolved = resolveAliasedSymbol(checker, sym);
    if (visited.has(resolved)) return;
    visited.add(resolved);

    for (const decl of resolved.declarations ?? []) {
      if (!ts.isClassDeclaration(decl)) continue;
      for (const member of decl.members) {
        if (!ts.isPropertyDeclaration(member) || !member.initializer) continue;
        const memberName = ts.isIdentifier(member.name)
          ? member.name.text
          : ts.isStringLiteral(member.name)
            ? member.name.text
            : null;
        if (!memberName) continue;
        const initText = member.initializer.getText();
        if (/^input(?:\.required)?\s*(?:<|\()/.test(initText)) {
          inputs.add(memberName);
        } else if (/^output\s*(?:<|\()/.test(initText)) {
          outputs.add(memberName);
        }
      }

      for (const clause of decl.heritageClauses ?? []) {
        if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
        for (const expr of clause.types) {
          const baseType = checker.getTypeAtLocation(expr);
          const baseSym = baseType.getSymbol();
          if (baseSym) {
            collect(baseSym);
          }
        }
      }
    }
  };

  collect(classSym);
  return { inputs, outputs };
}

function getMemberAstSignature(
  containerSym: ts.Symbol,
  memberName: string,
): { paramTypes: string[]; returnType: string } | null {
  for (const decl of containerSym.declarations ?? []) {
    if (!ts.isClassDeclaration(decl) && !ts.isInterfaceDeclaration(decl)) continue;
    for (const member of decl.members) {
      const nameNode = member.name;
      if (!nameNode) continue;
      const name = ts.isIdentifier(nameNode)
        ? nameNode.text
        : ts.isStringLiteral(nameNode)
          ? nameNode.text
          : null;
      if (name !== memberName) continue;

      if (ts.isMethodDeclaration(member) || ts.isMethodSignature(member)) {
        const paramTypes = member.parameters.map((p) =>
          p.type ? normalizeTypeText(p.type.getText()) : 'unknown',
        );
        const returnType = member.type ? normalizeTypeText(member.type.getText()) : 'void';
        return { paramTypes, returnType };
      }
      if (ts.isGetAccessorDeclaration(member)) {
        const returnType = member.type ? normalizeTypeText(member.type.getText()) : 'unknown';
        return { paramTypes: [], returnType };
      }
      if (ts.isPropertySignature(member) || ts.isPropertyDeclaration(member)) {
        if (member.type && ts.isFunctionTypeNode(member.type)) {
          const paramTypes = member.type.parameters.map((p) =>
            p.type ? normalizeTypeText(p.type.getText()) : 'unknown',
          );
          const returnType = normalizeTypeText(member.type.type.getText());
          return { paramTypes, returnType };
        }
        if (member.type) {
          return { paramTypes: [], returnType: normalizeTypeText(member.type.getText()) };
        }
        const propSym = checker.getSymbolAtLocation(nameNode);
        if (propSym) {
          const propType = checker.getTypeOfSymbolAtLocation(propSym, member);
          return { paramTypes: [], returnType: normalizeTypeText(checker.typeToString(propType)) };
        }
      }
    }
  }
  return null;
}

function getFunctionAstSignature(
  fnSym: ts.Symbol,
): { paramTypes: string[]; returnType: string } | null {
  for (const decl of fnSym.declarations ?? []) {
    if (!ts.isFunctionDeclaration(decl)) continue;
    const paramTypes = decl.parameters.map((p) =>
      p.type ? normalizeTypeText(p.type.getText()) : 'unknown',
    );
    const returnType = decl.type ? normalizeTypeText(decl.type.getText()) : 'void';
    return { paramTypes, returnType };
  }
  return null;
}

function parseDocMethodSignature(
  signature: string,
): { paramTypes: string[]; returnType: string | null } | null {
  const trimmed = signature.trim();
  // Property/getter style: `client.bufferedCount: Signal<number>` or `readonly copied: Signal<boolean>`
  const parenIdx = trimmed.indexOf('(');
  const colonIdx = trimmed.indexOf(':');
  if (parenIdx === -1 || (colonIdx !== -1 && colonIdx < parenIdx)) {
    if (colonIdx === -1) return null;
    return {
      paramTypes: [],
      returnType: normalizeTypeText(trimmed.slice(colonIdx + 1)),
    };
  }

  // Method/function style: strip leading prefix like `client.` or `new `
  const normalizedDecl = trimmed.replace(/^new\s+/, '').replace(/^[A-Za-z_$][\w$]*\./, '');
  const wrapped = `interface __DocSig { ${normalizedDecl}; }`;
  const sf = ts.createSourceFile('doc-sig.ts', wrapped, ts.ScriptTarget.Latest, true);
  const iface = sf.statements[0];
  if (!iface || !ts.isInterfaceDeclaration(iface)) return null;
  const member = iface.members[0];
  if (!member || !ts.isMethodSignature(member)) return null;

  const paramTypes = member.parameters.map((p) =>
    p.type ? normalizeTypeText(p.type.getText(sf)) : 'unknown',
  );
  const returnType = member.type ? normalizeTypeText(member.type.getText(sf)) : null;
  return { paramTypes, returnType };
}

let astChecksCount = 0;

// 10a. Verify STORAGE_INTERFACES property keys against real TypeScript declarations
const storageExports = exportsByPkg.get('storage') ?? new Map<string, ts.Symbol>();
for (const [docId, interfaceDocs] of Object.entries(STORAGE_INTERFACES)) {
  for (const ifaceDoc of interfaceDocs) {
    const baseName = ifaceDoc.name.replace(/<.*>$/, '').trim();
    const sym = storageExports.get(baseName);
    if (!sym) continue;
    const astMembers = getSymbolMemberNames(sym);
    for (const prop of ifaceDoc.properties) {
      if (prop.name === '()') continue;
      const key = prop.name.replace(/\(\)$/, '').replace(/\?$/, '').trim();
      astChecksCount++;
      assert(
        astMembers.has(key),
        `Documented property "${prop.name}" on "${ifaceDoc.name}" (storage/${docId}) does not exist in TypeScript source`,
        'apps/web/src/app/docs/data/storage.data.ts',
      );
    }
  }
}

// Verify required StorageSignalOptions keys (ttl, version, migrate) are documented
const storageSignalOptionsDoc = STORAGE_INTERFACES['inject-storage-signal']?.find(
  (i) => i.name.replace(/<.*>$/, '') === 'StorageSignalOptions',
);
const storageSignalOptionsAst = storageExports.get('StorageSignalOptions');
if (storageSignalOptionsDoc && storageSignalOptionsAst) {
  const docKeys = new Set(
    storageSignalOptionsDoc.properties.map((p) => p.name.replace(/\?$/, '').trim()),
  );
  const astKeys = getSymbolMemberNames(storageSignalOptionsAst);
  for (const requiredKey of ['ttl', 'version', 'migrate']) {
    astChecksCount++;
    assert(
      astKeys.has(requiredKey) && docKeys.has(requiredKey),
      `StorageSignalOptions option key "${requiredKey}" must exist in both source AST and STORAGE_INTERFACES docs`,
      'apps/web/src/app/docs/data/storage.data.ts',
    );
  }
}

// 11b. Verify ClipboardRef fields and ClipboardOptions keys against AST
const browserExports = exportsByPkg.get('browser-web-apis') ?? new Map<string, ts.Symbol>();
const clipboardDoc = BROWSER_WEB_APIS_SERVICES.find((d) => d.id === 'clipboard');
const clipboardRefSym = browserExports.get('ClipboardRef');
const clipboardOptionsSym = browserExports.get('ClipboardOptions');
if (clipboardDoc?.fnVersion && clipboardRefSym) {
  const astRefMembers = getSymbolMemberNames(clipboardRefSym);
  for (const field of clipboardDoc.fnVersion.fields) {
    const key = field.name.replace(/\?$/, '').trim();
    astChecksCount++;
    assert(
      astRefMembers.has(key),
      `Documented injectClipboard field "${field.name}" does not exist on ClipboardRef in source`,
      'apps/web/src/app/docs/data/browser-web-apis.data.ts',
    );
  }
  const docFieldNames = new Set(clipboardDoc.fnVersion.fields.map((f) => f.name.trim()));
  for (const requiredField of ['text', 'copied', 'error', 'busy', 'isSupported']) {
    astChecksCount++;
    assert(
      astRefMembers.has(requiredField) && docFieldNames.has(requiredField),
      `ClipboardRef field "${requiredField}" must exist in source AST and injectClipboard docs`,
      'apps/web/src/app/docs/data/browser-web-apis.data.ts',
    );
  }
}
if (clipboardDoc?.fnVersion && clipboardOptionsSym) {
  const astOptionKeys = getSymbolMemberNames(clipboardOptionsSym);
  const clipboardFnText = `${clipboardDoc.fnVersion.description}\n${clipboardDoc.fnVersion.example}`;
  for (const optKey of ['copiedDuring', 'legacy', 'read']) {
    astChecksCount++;
    assert(
      astOptionKeys.has(optKey) && new RegExp(`\\b${optKey}\\b`).test(clipboardFnText),
      `ClipboardOptions key "${optKey}" must exist in source AST and be documented in injectClipboard`,
      'apps/web/src/app/docs/data/browser-web-apis.data.ts',
    );
  }
}

// 10c. Verify WebSocketClient method signatures & WebSocketClientConfig buffering options against AST
const wsDoc = BROWSER_WEB_APIS_SERVICES.find((d) => d.id === 'web-socket');
const wsClientSym = browserExports.get('WebSocketClient');
const wsConfigSym = browserExports.get('WebSocketClientConfig');
if (wsDoc && wsClientSym) {
  for (const method of wsDoc.methods) {
    if (!method.name.startsWith('client.')) continue;
    const memberName = method.name.slice('client.'.length);
    const astSig = getMemberAstSignature(wsClientSym, memberName);
    astChecksCount++;
    assert(
      astSig !== null,
      `Documented WebSocketClient member "${method.name}" does not exist in source`,
      'apps/web/src/app/docs/data/browser-web-apis.data.ts',
    );
    if (!astSig) continue;

    const docSig = parseDocMethodSignature(method.signature);
    if (docSig) {
      assert(
        docSig.paramTypes.length === astSig.paramTypes.length,
        `WebSocketClient.${memberName} parameter count mismatch: docs has ${docSig.paramTypes.length}, source has ${astSig.paramTypes.length}`,
        'apps/web/src/app/docs/data/browser-web-apis.data.ts',
      );
      for (let i = 0; i < Math.min(docSig.paramTypes.length, astSig.paramTypes.length); i++) {
        assert(
          docSig.paramTypes[i] === astSig.paramTypes[i],
          `WebSocketClient.${memberName} parameter #${i + 1} type mismatch: docs has "${docSig.paramTypes[i]}", source has "${astSig.paramTypes[i]}"`,
          'apps/web/src/app/docs/data/browser-web-apis.data.ts',
        );
      }
      if (docSig.returnType) {
        assert(
          docSig.returnType === astSig.returnType,
          `WebSocketClient.${memberName} return type mismatch: docs has "${docSig.returnType}", source has "${astSig.returnType}"`,
          'apps/web/src/app/docs/data/browser-web-apis.data.ts',
        );
      }
    }
  }
}
if (wsDoc && wsConfigSym) {
  const astWsConfigKeys = getSymbolMemberNames(wsConfigSym);
  const wsDocText = `${wsDoc.description}\n${wsDoc.notes.join('\n')}\n${wsDoc.example}`;
  for (const optKey of ['useBuffer', 'maxBufferSize', 'bufferOverflowPolicy']) {
    astChecksCount++;
    assert(
      astWsConfigKeys.has(optKey) && new RegExp(`\\b${optKey}\\b`).test(wsDocText),
      `WebSocketClientConfig option "${optKey}" must exist in source AST and be documented on WebSocketService`,
      'apps/web/src/app/docs/data/browser-web-apis.data.ts',
    );
  }
}

// 10d. Verify withAsyncStorageSync & AsyncStorageSyncRef signatures against AST
const coreExports = exportsByPkg.get('core') ?? new Map<string, ts.Symbol>();
const asyncSyncDoc = CORE_SERVICES.find((d) => d.id === 'with-async-storage-sync');
const asyncSyncFnSym = coreExports.get('withAsyncStorageSync');
const asyncSyncRefSym = coreExports.get('AsyncStorageSyncRef');
if (asyncSyncDoc && asyncSyncFnSym && asyncSyncRefSym) {
  const fnAst = getFunctionAstSignature(asyncSyncFnSym);
  const fnMethod = asyncSyncDoc.methods.find((m) => m.name === 'withAsyncStorageSync');
  if (fnAst && fnMethod) {
    const docSig = parseDocMethodSignature(fnMethod.signature);
    astChecksCount++;
    assert(
      docSig !== null &&
        docSig.paramTypes.length === fnAst.paramTypes.length &&
        docSig.returnType === fnAst.returnType,
      `withAsyncStorageSync signature mismatch against source AST`,
      'apps/web/src/app/docs/data/core.data.ts',
    );
  }
  for (const refMethodName of ['hydrate', 'persist', 'clear', 'destroy']) {
    const astSig = getMemberAstSignature(asyncSyncRefSym, refMethodName);
    const docMethod = asyncSyncDoc.methods.find((m) => m.name === refMethodName);
    astChecksCount++;
    assert(
      astSig !== null && docMethod !== undefined,
      `AsyncStorageSyncRef.${refMethodName} must exist in source AST and withAsyncStorageSync docs`,
      'apps/web/src/app/docs/data/core.data.ts',
    );
    if (astSig && docMethod) {
      const docSig = parseDocMethodSignature(docMethod.signature);
      assert(
        docSig !== null && docSig.returnType === astSig.returnType,
        `AsyncStorageSyncRef.${refMethodName} return type mismatch: docs has "${docSig?.returnType ?? 'unknown'}", source has "${astSig.returnType}"`,
        'apps/web/src/app/docs/data/core.data.ts',
      );
    }
  }
}

// 10e. Verify storage codec helper function signatures against AST
const storageSignalDoc = STORAGE_SERVICES.find((d) => d.id === 'inject-storage-signal');
if (storageSignalDoc) {
  for (const fnName of ['encodeForTransport', 'decodeFromTransport', 'isStorageEnvelope']) {
    const fnSym = storageExports.get(fnName);
    const docMethod = storageSignalDoc.methods.find((m) => m.name === fnName);
    astChecksCount++;
    assert(
      fnSym !== undefined && docMethod !== undefined,
      `Storage codec helper "${fnName}" must exist in source AST and injectStorageSignal docs`,
      'apps/web/src/app/docs/data/storage.data.ts',
    );
    if (fnSym && docMethod) {
      const astSig = getFunctionAstSignature(fnSym);
      const docSig = parseDocMethodSignature(docMethod.signature);
      if (astSig && docSig) {
        assert(
          docSig.paramTypes.length === astSig.paramTypes.length &&
            docSig.returnType === astSig.returnType,
          `Storage codec helper "${fnName}" signature mismatch: docs return "${docSig.returnType}", source return "${astSig.returnType}"`,
          'apps/web/src/app/docs/data/storage.data.ts',
        );
      }
    }
  }
}

// 10f. Verify Angular component/directive inputs & outputs against AST
const componentInputChecks: Array<{
  pkg: string;
  docId: string;
  className: string;
  file: string;
}> = [
  {
    pkg: 'browser-web-apis',
    docId: 'copy-button-directive',
    className: 'CopyButtonDirective',
    file: 'apps/web/src/app/docs/data/browser-web-apis.data.ts',
  },
  {
    pkg: 'openlayers',
    docId: 'marker',
    className: 'OlMarkerComponent',
    file: 'apps/web/src/app/docs/data/openlayers.data.ts',
  },
  {
    pkg: 'openlayers',
    docId: 'polyline',
    className: 'OlPolylineComponent',
    file: 'apps/web/src/app/docs/data/openlayers.data.ts',
  },
  {
    pkg: 'openlayers',
    docId: 'polygon',
    className: 'OlPolygonComponent',
    file: 'apps/web/src/app/docs/data/openlayers.data.ts',
  },
  {
    pkg: 'openlayers',
    docId: 'circle',
    className: 'OlCircleComponent',
    file: 'apps/web/src/app/docs/data/openlayers.data.ts',
  },
];

for (const check of componentInputChecks) {
  const pkgExports = exportsByPkg.get(check.pkg);
  const classSym = pkgExports?.get(check.className);
  const doc = DOCS_BY_LIBRARY[check.pkg]?.docs.find((d) => d.id === check.docId);
  astChecksCount++;
  assert(
    classSym !== undefined && doc !== undefined,
    `Component/directive "${check.className}" (${check.pkg}/${check.docId}) must exist in both source AST and docs`,
    check.file,
  );
  if (!classSym || !doc) continue;

  const { inputs: astInputs, outputs: astOutputs } = getAstInputOutputNames(classSym);
  const docInputs = new Set((doc.inputs ?? []).map((i) => i.name.trim()));
  const docOutputs = new Set((doc.outputs ?? []).map((o) => o.name.trim()));

  for (const inputName of astInputs) {
    astChecksCount++;
    assert(
      docInputs.has(inputName),
      `Input "${inputName}" on ${check.className} is missing from ${check.file}`,
      check.file,
    );
  }
  for (const inputName of docInputs) {
    astChecksCount++;
    assert(
      astInputs.has(inputName),
      `Documented input "${inputName}" on ${check.className} does not exist in source AST`,
      check.file,
    );
  }
  for (const outputName of astOutputs) {
    astChecksCount++;
    assert(
      docOutputs.has(outputName),
      `Output "${outputName}" on ${check.className} is missing from ${check.file}`,
      check.file,
    );
  }
  for (const outputName of docOutputs) {
    astChecksCount++;
    assert(
      astOutputs.has(outputName),
      `Documented output "${outputName}" on ${check.className} does not exist in source AST`,
      check.file,
    );
  }
}

console.log(
  `✅ Verified ${astChecksCount} TypeScript AST signature, input, and interface checks\n`,
);

// 12. Member-level API coverage for tracked interfaces and return types
console.log('🔬 Checking member-level API coverage for tracked interfaces and return types...');

function isPublicDocumentableMember(prop: ts.Symbol): boolean {
  const name = prop.getName();
  if (name.startsWith('_') || name.startsWith('#') || name.startsWith('ɵ')) {
    return false;
  }
  if (prop.getJsDocTags(checker).some((tag) => tag.name === 'internal')) {
    return false;
  }
  for (const decl of prop.getDeclarations() ?? []) {
    const modifiers = ts.canHaveModifiers(decl)
      ? ts.getCombinedModifierFlags(decl)
      : ts.ModifierFlags.None;
    if (modifiers & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) {
      return false;
    }
  }
  return true;
}

function getPublicTypeMemberNames(sym: ts.Symbol): string[] {
  const names = new Set<string>();
  const decl = sym.valueDeclaration ?? sym.declarations?.[0];
  if (!decl) return [];

  const declaredType = checker.getDeclaredTypeOfSymbol(sym);
  for (const prop of declaredType.getProperties()) {
    if (isPublicDocumentableMember(prop)) {
      names.add(prop.getName());
    }
  }
  if (names.size === 0) {
    const valueType = checker.getTypeOfSymbolAtLocation(sym, decl);
    for (const prop of valueType.getProperties()) {
      if (isPublicDocumentableMember(prop)) {
        names.add(prop.getName());
      }
    }
  }
  return [...names];
}

const TRACKED_TYPE_MEMBERS: readonly TrackedTypeMemberSpec[] = [
  { pkg: 'storage', typeName: 'StorageTransport', docId: 'storage-transport' },
  { pkg: 'yjs', typeName: 'YjsUndoRef', docId: 'inject-yjs-undo-manager' },
  { pkg: 'security', typeName: 'SessionIdleConfig', docId: 'session-idle' },
];

const memberCoverage = checkTypeMemberCoverage({
  trackedTypes: TRACKED_TYPE_MEMBERS,
  docsByLibrary: docsCoverageRegistry,
  getTypeMembers: (spec) => {
    const pkgExports = exportsByPkg.get(spec.pkg);
    const sym = pkgExports?.get(spec.typeName);
    if (!sym) return null;
    return getPublicTypeMemberNames(sym);
  },
  getDocCorpus: (spec) => {
    const dataset = DOCS_BY_LIBRARY[spec.pkg];
    if (!dataset) return null;
    const matchedDocs = spec.docId
      ? dataset.docs.filter((doc) => doc.id === spec.docId)
      : dataset.docs;
    if (spec.docId && matchedDocs.length === 0) {
      return null;
    }

    const matchedInterfaces: StructuredInterfaceTable[] = [];
    if (spec.pkg === 'storage') {
      const storageIfaces = spec.docId
        ? (STORAGE_INTERFACES[spec.docId] ?? [])
        : Object.values(STORAGE_INTERFACES).flat();
      matchedInterfaces.push(...storageIfaces);
    } else if (spec.pkg === 'security') {
      matchedInterfaces.push(
        ...SECURITY_INTERFACES.filter(
          (iface) => iface.name.replace(/<.*>$/, '').trim() === spec.typeName,
        ),
      );
    }

    return collectDocumentedCorpus(matchedDocs, matchedInterfaces);
  },
});

for (const issue of memberCoverage.issues) {
  assert(false, issue.message, issue.file);
}

console.log(
  `✅ Verified ${memberCoverage.checkedMembers} public members across ${memberCoverage.checkedTypes} tracked types\n`,
);

// Summary
console.log('='.repeat(50));
const errorCount = errors.filter((e) => e.type === 'error').length;
const warningCount = errors.filter((e) => e.type === 'warning').length;

if (errorCount === 0 && warningCount === 0) {
  console.log('✅ All documentation consistency checks passed!');
  process.exit(0);
} else {
  console.log(`❌ Found ${errorCount} errors and ${warningCount} warnings:\n`);
  for (const err of errors) {
    const icon = err.type === 'error' ? '❌' : '⚠️';
    console.log(`${icon} ${err.message}`);
    if (err.file) {
      console.log(`   File: ${err.file}`);
    }
    console.log();
  }
  process.exit(errorCount > 0 ? 1 : 0);
}
