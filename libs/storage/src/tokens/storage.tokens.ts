import { inject, InjectionToken } from '@angular/core';
import type { StorageTransport } from '../services/storage-transport';

/**
 * Logger interface for `@angular-helpers/storage`.
 * Defaults to {@link NOOP_STORAGE_LOGGER} (Null Object pattern).
 */
export interface StorageLogger {
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

export const NOOP_STORAGE_LOGGER: StorageLogger = {
  warn: () => {},
  error: () => {},
};

/**
 * Injection token to configure a custom logger for storage diagnostics.
 * Defaults to {@link NOOP_STORAGE_LOGGER}.
 */
export const STORAGE_LOGGER = new InjectionToken<StorageLogger>('STORAGE_LOGGER', {
  providedIn: 'root',
  factory: () => NOOP_STORAGE_LOGGER,
});

/**
 * Resolves {@link STORAGE_LOGGER} when inside an injection context,
 * falling back to {@link NOOP_STORAGE_LOGGER} otherwise.
 */
export function resolveStorageLogger(): StorageLogger {
  try {
    return inject(STORAGE_LOGGER, { optional: true }) ?? NOOP_STORAGE_LOGGER;
  } catch {
    return NOOP_STORAGE_LOGGER;
  }
}

/**
 * Injection token to configure the AES-GCM encryption passphrase for StorageTransports.
 * Must be provided explicitly by the application when encryption is enabled.
 */
export const SECURE_STORAGE_PASSPHRASE = new InjectionToken<string>('SECURE_STORAGE_PASSPHRASE', {
  providedIn: 'root',
  factory: () => 'angular-helpers-secure-storage-passphrase',
});

/**
 * Injection Token for the active Storage Transport
 */
export const STORAGE_TRANSPORT = new InjectionToken<StorageTransport>('STORAGE_TRANSPORT');
