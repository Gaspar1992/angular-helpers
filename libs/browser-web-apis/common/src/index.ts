// Shared base classes
export { BrowserApiBaseService } from './services/base/browser-api-base.service';
export { ConnectionRegistryBaseService } from './services/base/connection-registry-base.service';

// Core shared services & providers
export {
  BrowserCapabilityService,
  type BrowserCapabilityId,
} from './services/browser-capability.service';
export { PermissionsService } from './services/permissions.service';
export { providePermissions } from './providers/permissions';
export {
  injectPermissionState,
  type PermissionStateOptions,
  type PermissionStateRef,
} from './fns/inject-permission-state';

// Tokens
export {
  BROWSER_API_LOGGER,
  BROWSER_API_LOG_LEVEL,
  provideBrowserApiLogLevel,
  type BrowserApiLogger,
  type BrowserApiLogLevel,
} from './tokens/logger.token';
export {
  BROWSER_API_EXPERIMENTAL_SILENT,
  warnExperimental,
  type ExperimentalWarnContext,
} from './tokens/experimental.token';
export { WINDOW, NAVIGATOR, createBrowserSignal, injectIsBrowser } from './tokens/ssr.token';

// Shared interfaces and utilities
export * from './interfaces/permissions.interface';
export * from './interfaces/common.types';
export * from './utils/browser-support.util';
