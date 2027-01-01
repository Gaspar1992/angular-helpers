import type { DemoProviderConfig } from '../../demo/shared/stackblitz-payload';
import type { ServiceDoc } from '../models/doc-meta.model';

const AI_PKG = '@angular-helpers/ai';
const AI_TASKS_PKG = '@angular-helpers/ai/tasks';
const AI_WEBMCP_PKG = '@angular-helpers/ai/webmcp';
const BROWSER_WEB_APIS_PKG = '@angular-helpers/browser-web-apis';
const BROWSER_WEB_APIS_EXPERIMENTAL_PKG = '@angular-helpers/browser-web-apis/experimental';
const SECURITY_PKG = '@angular-helpers/security';
const OPENLAYERS_CORE_PKG = '@angular-helpers/openlayers/core';
const STORAGE_PKG = '@angular-helpers/storage';
const WORKER_HTTP_BACKEND_PKG = '@angular-helpers/worker-http/backend';
const YJS_PKG = '@angular-helpers/yjs';

function singleProvider(importFrom: string, fnName: string): DemoProviderConfig {
  return {
    importFrom,
    imports: [fnName],
    expression: `${fnName}()`,
  };
}

function securityFeatureProvider(withFn: string): DemoProviderConfig {
  return {
    importFrom: SECURITY_PKG,
    imports: ['provideSecurity', withFn],
    expression: `provideSecurity(${withFn}())`,
  };
}

const BROWSER_WEB_API_PROVIDERS: Readonly<Record<string, DemoProviderConfig>> = {
  battery: singleProvider(BROWSER_WEB_APIS_PKG, 'provideBattery'),
  'inject-battery-resource': singleProvider(BROWSER_WEB_APIS_PKG, 'provideBattery'),
  camera: singleProvider(BROWSER_WEB_APIS_PKG, 'provideCamera'),
  clipboard: singleProvider(BROWSER_WEB_APIS_PKG, 'provideClipboard'),
  geolocation: singleProvider(BROWSER_WEB_APIS_PKG, 'provideGeolocation'),
  'media-devices': singleProvider(BROWSER_WEB_APIS_PKG, 'provideMediaDevices'),
  notification: singleProvider(BROWSER_WEB_APIS_PKG, 'provideNotifications'),
  permissions: singleProvider(BROWSER_WEB_APIS_PKG, 'providePermissions'),
  'web-share': singleProvider(BROWSER_WEB_APIS_PKG, 'provideWebShare'),
  'web-socket': singleProvider(BROWSER_WEB_APIS_PKG, 'provideWebSocket'),
  'web-storage': singleProvider(BROWSER_WEB_APIS_PKG, 'provideWebStorage'),
  'web-worker': singleProvider(BROWSER_WEB_APIS_PKG, 'provideWebWorker'),
  'intersection-observer': singleProvider(BROWSER_WEB_APIS_PKG, 'provideIntersectionObserver'),
  'resize-observer': singleProvider(BROWSER_WEB_APIS_PKG, 'provideResizeObserver'),
  'page-visibility': singleProvider(BROWSER_WEB_APIS_PKG, 'providePageVisibility'),
  'broadcast-channel': singleProvider(BROWSER_WEB_APIS_PKG, 'provideBroadcastChannel'),
  'network-information': singleProvider(BROWSER_WEB_APIS_PKG, 'provideNetworkInformation'),
  'inject-network-information-resource': singleProvider(
    BROWSER_WEB_APIS_PKG,
    'provideNetworkInformation',
  ),
  'screen-wake-lock': singleProvider(BROWSER_WEB_APIS_PKG, 'provideScreenWakeLock'),
  'screen-orientation': singleProvider(BROWSER_WEB_APIS_PKG, 'provideScreenOrientation'),
  fullscreen: singleProvider(BROWSER_WEB_APIS_PKG, 'provideFullscreen'),
  'file-system-access': singleProvider(BROWSER_WEB_APIS_PKG, 'provideFileSystemAccess'),
  'media-recorder': singleProvider(BROWSER_WEB_APIS_PKG, 'provideMediaRecorder'),
  'server-sent-events': singleProvider(BROWSER_WEB_APIS_PKG, 'provideServerSentEvents'),
  vibration: singleProvider(BROWSER_WEB_APIS_PKG, 'provideVibration'),
  'speech-synthesis': singleProvider(BROWSER_WEB_APIS_PKG, 'provideSpeechSynthesis'),
  'speech-recognition': singleProvider(BROWSER_WEB_APIS_PKG, 'provideSpeechRecognition'),
  'mutation-observer': singleProvider(BROWSER_WEB_APIS_PKG, 'provideMutationObserver'),
  'performance-observer': singleProvider(BROWSER_WEB_APIS_PKG, 'providePerformanceObserver'),
  'idle-detector': singleProvider(BROWSER_WEB_APIS_PKG, 'provideIdleDetector'),
  'eye-dropper': singleProvider(BROWSER_WEB_APIS_PKG, 'provideEyeDropper'),
  'barcode-detector': singleProvider(BROWSER_WEB_APIS_EXPERIMENTAL_PKG, 'provideBarcodeDetector'),
  'web-audio': singleProvider(BROWSER_WEB_APIS_PKG, 'provideWebAudio'),
  gamepad: singleProvider(BROWSER_WEB_APIS_PKG, 'provideGamepad'),
  'web-bluetooth': singleProvider(BROWSER_WEB_APIS_EXPERIMENTAL_PKG, 'provideWebBluetooth'),
  'web-usb': singleProvider(BROWSER_WEB_APIS_EXPERIMENTAL_PKG, 'provideWebUsb'),
  'web-nfc': singleProvider(BROWSER_WEB_APIS_EXPERIMENTAL_PKG, 'provideWebNfc'),
  'payment-request': singleProvider(BROWSER_WEB_APIS_EXPERIMENTAL_PKG, 'providePaymentRequest'),
  'credential-management': singleProvider(
    BROWSER_WEB_APIS_EXPERIMENTAL_PKG,
    'provideCredentialManagement',
  ),
  'web-locks': singleProvider(BROWSER_WEB_APIS_PKG, 'provideWebLocks'),
  'storage-manager': singleProvider(BROWSER_WEB_APIS_PKG, 'provideStorageManager'),
  compression: singleProvider(BROWSER_WEB_APIS_PKG, 'provideCompression'),
  'web-transport': singleProvider(BROWSER_WEB_APIS_PKG, 'provideWebTransport'),
  'device-motion': singleProvider(BROWSER_WEB_APIS_PKG, 'provideDeviceMotion'),
  'device-orientation': singleProvider(BROWSER_WEB_APIS_PKG, 'provideDeviceOrientation'),
  'web-hid': singleProvider(BROWSER_WEB_APIS_PKG, 'provideWebHid'),
  'web-serial': singleProvider(BROWSER_WEB_APIS_PKG, 'provideWebSerial'),
  'inject-permission-state': singleProvider(BROWSER_WEB_APIS_PKG, 'providePermissions'),
};

const SECURITY_PROVIDERS: Readonly<Record<string, readonly DemoProviderConfig[]>> = {
  'regex-security': [securityFeatureProvider('withRegexSecurity')],
  'web-crypto': [securityFeatureProvider('withWebCrypto')],
  'secure-storage': [securityFeatureProvider('withSecureStorage')],
  'input-sanitizer': [securityFeatureProvider('withInputSanitizer')],
  'password-strength': [securityFeatureProvider('withPasswordStrength')],
  jwt: [securityFeatureProvider('withJwt')],
  hibp: [securityFeatureProvider('withHibp')],
  csrf: [
    securityFeatureProvider('withCsrf'),
    singleProvider('@angular/common/http', 'provideHttpClient'),
  ],
  'oauth-pkce': [securityFeatureProvider('withOAuthPkce')],
  'rate-limiter': [securityFeatureProvider('withRateLimiter')],
  'sensitive-clipboard': [securityFeatureProvider('withSensitiveClipboard')],
  'session-idle': [securityFeatureProvider('withSessionIdle')],
};

function buildAiDefaultProvider(options: {
  readonly includeWebMcp: boolean;
  readonly includeTaskPromptFallback: boolean;
  readonly includeChatPersistence?: boolean;
}): DemoProviderConfig {
  const extraImports: { readonly importFrom: string; readonly imports: readonly string[] }[] = [];
  const imports = ['provideAi', 'withBuiltInPrompt', 'withToolRegistry', 'withFallbackProvider'];
  const features = [
    'withBuiltInPrompt()',
    'withToolRegistry()',
    'withFallbackProvider(createDemoFallbackProvider)',
  ];

  if (options.includeChatPersistence) {
    imports.push('withChatPersistence');
    features.push('withChatPersistence()');
  }

  if (options.includeTaskPromptFallback) {
    extraImports.push({
      importFrom: AI_TASKS_PKG,
      imports: ['withTaskPromptFallback'],
    });
    features.push('withTaskPromptFallback()');
  }

  if (options.includeWebMcp) {
    extraImports.push({
      importFrom: AI_WEBMCP_PKG,
      imports: ['withWebMcpBridge'],
    });
    features.push('withWebMcpBridge()');
  }

  extraImports.push({
    importFrom: './app/ai-demo-fallback.provider',
    imports: ['createDemoFallbackProvider'],
  });

  return {
    importFrom: AI_PKG,
    imports,
    extraImports,
    expression: `provideAi(${features.join(', ')})`,
  };
}

const STORAGE_DEFAULT_PROVIDER: DemoProviderConfig = {
  importFrom: STORAGE_PKG,
  imports: ['provideStorage', 'withWebStorage', 'withIndexedDB'],
  expression: 'provideStorage(withWebStorage(), withIndexedDB())',
};

const OPENLAYERS_DEFAULT_PROVIDER: DemoProviderConfig = singleProvider(
  OPENLAYERS_CORE_PKG,
  'provideOpenLayers',
);

const YJS_DEFAULT_PROVIDER: DemoProviderConfig = singleProvider(YJS_PKG, 'provideYjsDoc');

const WORKER_HTTP_DEFAULT_PROVIDER: DemoProviderConfig = singleProvider(
  WORKER_HTTP_BACKEND_PKG,
  'provideWorkerHttpClient',
);

const ROUTER_DEFAULT_PROVIDER: DemoProviderConfig = {
  importFrom: '@angular/router',
  imports: ['provideRouter'],
  expression: 'provideRouter([])',
};

const HTTP_CLIENT_PROVIDER: DemoProviderConfig = singleProvider(
  '@angular/common/http',
  'provideHttpClient',
);

function hasLocalProviders(tsCode: string): boolean {
  return /(?:^|[\s,{])providers\s*:\s*\[/.test(tsCode);
}

function dedupeProviders(providers: readonly DemoProviderConfig[]): DemoProviderConfig[] {
  const seen = new Set<string>();
  const result: DemoProviderConfig[] = [];
  for (const provider of providers) {
    if (!seen.has(provider.expression)) {
      seen.add(provider.expression);
      result.push(provider);
    }
  }
  return result;
}

/**
 * Resolves the Angular DI providers required to bootstrap a documentation example
 * in StackBlitz without missing-provider runtime errors.
 */
export function resolveDocStackBlitzProviders(
  service: ServiceDoc,
  variant: 'service' | 'fn',
  tsCode: string,
): DemoProviderConfig[] {
  const explicitProviders =
    variant === 'fn'
      ? (service.fnVersion?.stackBlitzProviders ?? service.stackBlitzProviders)
      : service.stackBlitzProviders;

  const resolved: DemoProviderConfig[] = explicitProviders ? [...explicitProviders] : [];

  const importPath =
    variant === 'fn' ? (service.fnVersion?.importPath ?? service.importPath) : service.importPath;

  const isAiPackage = importPath === AI_PKG || importPath.startsWith(`${AI_PKG}/`);
  const needsAiProvider =
    isAiPackage &&
    (service.scope === 'provided' ||
      service.scope === 'injection-context' ||
      service.scope === 'root');

  const needsPackageProvider =
    resolved.length === 0 &&
    (service.scope === 'provided' || needsAiProvider) &&
    !hasLocalProviders(tsCode);

  if (needsPackageProvider) {
    if (isAiPackage) {
      const includeWebMcp = importPath === AI_WEBMCP_PKG || tsCode.includes(AI_WEBMCP_PKG);
      const includeTaskPromptFallback =
        importPath === AI_TASKS_PKG || tsCode.includes(AI_TASKS_PKG);
      const includeChatPersistence =
        /\b(?:threadId|withChatPersistence|AI_CHAT_PERSISTENCE|createWebStorageChatPersistenceAdapter)\b/.test(
          tsCode,
        );
      resolved.push(
        buildAiDefaultProvider({
          includeWebMcp,
          includeTaskPromptFallback,
          includeChatPersistence,
        }),
      );
    } else if (importPath.startsWith(BROWSER_WEB_APIS_PKG)) {
      const provider = BROWSER_WEB_API_PROVIDERS[service.id];
      if (provider) {
        resolved.push(provider);
      }
    } else if (importPath.startsWith(SECURITY_PKG)) {
      const providers = SECURITY_PROVIDERS[service.id];
      if (providers) {
        resolved.push(...providers);
      }
    } else if (importPath.startsWith('@angular-helpers/openlayers')) {
      resolved.push(OPENLAYERS_DEFAULT_PROVIDER);
    } else if (importPath.startsWith(STORAGE_PKG)) {
      resolved.push(STORAGE_DEFAULT_PROVIDER);
    } else if (importPath.startsWith(YJS_PKG)) {
      resolved.push(YJS_DEFAULT_PROVIDER);
    } else if (importPath.startsWith('@angular-helpers/worker-http')) {
      resolved.push(WORKER_HTTP_DEFAULT_PROVIDER);
    }
  }

  if (
    importPath === '@angular-helpers/core/router' ||
    tsCode.includes('@angular-helpers/core/router')
  ) {
    resolved.push(ROUTER_DEFAULT_PROVIDER);
  }

  if (
    /\b(?:HttpClient|httpResource)\b/.test(tsCode) &&
    !resolved.some(
      (provider) =>
        provider.expression.includes('provideHttpClient') ||
        provider.expression.includes('provideWorkerHttpClient'),
    )
  ) {
    resolved.push(HTTP_CLIENT_PROVIDER);
  }

  return dedupeProviders(resolved);
}
