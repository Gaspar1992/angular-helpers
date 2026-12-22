import { inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  DefaultStorageTransport,
  InMemoryStorageTransport,
  STORAGE_TRANSPORT,
} from '@angular-helpers/storage/transports';
import type { StorageTransport } from '../services/storage-transport';

export interface ResolveStorageTransportOptions {
  transport?: StorageTransport;
  ssrInMemory?: boolean;
  allowOutsideInjectionContext?: boolean;
}

/**
 * Resolves the active `StorageTransport` from the Angular injector or options,
 * falling back to the lightweight `DefaultStorageTransport` (plain JSON Web Storage
 * in browser, `InMemoryStorageTransport` during SSR) without bundling IndexedDB,
 * Cache API, Web Workers, WebCrypto, or TOON.
 */
export function resolveStorageTransport(
  options: ResolveStorageTransportOptions = {},
): StorageTransport {
  try {
    if (options.ssrInMemory) {
      const platformId = inject(PLATFORM_ID);
      if (!isPlatformBrowser(platformId)) {
        return new InMemoryStorageTransport();
      }
    }

    if (options.transport) {
      return options.transport;
    }

    return inject(STORAGE_TRANSPORT, { optional: true }) ?? inject(DefaultStorageTransport);
  } catch (err) {
    if (options.allowOutsideInjectionContext) {
      return options.transport ?? new DefaultStorageTransport();
    }
    throw err;
  }
}
