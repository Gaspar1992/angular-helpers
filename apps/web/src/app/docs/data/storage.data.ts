import type { ServiceDoc } from '../models/doc-meta.model';

export interface InterfaceDoc {
  name: string;
  description: string;
  properties: { name: string; type: string; description: string }[];
}

export const STORAGE_SERVICES: ServiceDoc[] = [
  {
    id: 'inject-storage-signal',
    name: 'injectStorageSignal',
    symbolKind: 'function',
    description:
      'An advanced reactive L1 Signal backed by asynchronous L2 storage transport. Now featuring direct data access and separate loading/error sub-signals.',
    scope: 'provided',
    importPath: '@angular-helpers/storage',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers (WebCrypto + CacheAPI / IndexedDB / WebStorage)',
    category: 'storage-io',
    ssrSupport: 'ssr-safe',
    related: ['storage-resource', 'local-transport', 'core/with-storage-sync'],
    notes: [
      'Returns a WritableSignal emitting the data directly (no more .data access needed).',
      'Exposes .loading() and .error() read-only sub-signals for state monitoring.',
      'Includes smart diffing to prevent unnecessary UI updates if data is deep-equal.',
      'Supports TTL expiration (ttl in ms) and versioned schema migrations (version + migrate) via metadata StorageEnvelope wrapping, surfacing StorageMigrationError on version mismatch, missing/failed migration, validation, or decode failure.',
      'Exports codec helpers encodeForTransport, decodeFromTransport, isStorageEnvelope, StorageEnvelope, and StorageMigrationError from @angular-helpers/storage for custom transport pipelines.',
      'Supports automatic off-main-thread serialization/encryption if a worker is provided.',
    ],
    methods: [
      {
        name: 'encodeForTransport',
        signature:
          "encodeForTransport<T>(value: T, serializer: StorageSerializerOption<T> | undefined, envelopeOptions?: Pick<StorageSignalOptions<T>, 'ttl' | 'version'>): unknown",
        description:
          'Encodes a value on the main thread when an inline StorageSerializer<T> is configured and wraps it in a StorageEnvelope when ttl or version is set.',
        returns: 'unknown',
      },
      {
        name: 'decodeFromTransport',
        signature:
          'decodeFromTransport<T>(raw: unknown, serializer: StorageSerializerOption<T> | undefined): T',
        description:
          'Decodes a transport-returned payload on the main thread when an inline StorageSerializer<T> is configured.',
        returns: 'T',
      },
      {
        name: 'isStorageEnvelope',
        signature: 'isStorageEnvelope(value: unknown): value is StorageEnvelope',
        description:
          'Type guard checking whether a raw transport payload is a versioned/TTL StorageEnvelope metadata wrapper.',
        returns: 'value is StorageEnvelope',
      },
      {
        name: 'StorageMigrationError',
        signature:
          'new StorageMigrationError(code: StorageMigrationErrorCode, message: string, details?: { key?: string; fromVersion?: number; toVersion?: number; cause?: unknown })',
        description:
          'Typed Error class thrown or surfaced via error() on MIGRATION_MISSING, MIGRATION_FAILED, VERSION_MISMATCH, VALIDATION_FAILED, or DECODE_FAILED.',
        returns: 'StorageMigrationError',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectStorageSignal } from '@angular-helpers/storage';

interface UserPreferences {
  theme: 'light' | 'dark';
  zoom: number;
}

@Component({
  selector: 'app-user-preferences',
  template: \`
    @if (prefs.loading()) {
      <div class="loading-spinner">Loading preferences...</div>
    } @else {
      <div [class.dark-theme]="prefs().theme === 'dark'">
        <p>Current Theme: {{ prefs().theme }}</p>
        <button (click)="toggleTheme()">Toggle Theme</button>
      </div>
    }
  \`
})
export class UserPreferencesComponent {
  // Reactive signal persisted in localStorage with TTL expiration and schema migration
  protected prefs = injectStorageSignal<UserPreferences>(
    'user_prefs',
    { theme: 'light', zoom: 1 },
    {
      storageType: 'local',
      serializer: 'json',
      crossTabSync: true,
      ttl: 1000 * 60 * 60 * 24, // 24 hours
      version: 2,
      migrate: (persisted, fromVersion) => {
        const legacy = persisted as Partial<UserPreferences> & { darkMode?: boolean };
        if (fromVersion < 2) {
          return {
            theme: legacy.darkMode ? 'dark' : (legacy.theme ?? 'light'),
            zoom: legacy.zoom ?? 1,
          };
        }
        return persisted as UserPreferences;
      },
    },
  );

  toggleTheme() {
    this.prefs.update((state) => ({
      ...state,
      theme: state.theme === 'light' ? 'dark' : 'light',
    }));
  }
}`,
    guides: [
      {
        title: 'Offline-First Synchronization & L2 Caching',
        description: `This guide details how to orchestrate injectStorageSignal in combination with an HTTP client and OfflineSyncService to build a robust offline-first reactive state pattern.

Optimistic UI updates are written directly to the main thread signal, immediately persisted to high-performance IndexedDB L2 storage, and queued for server synchronization. When navigator connectivity status changes, OfflineSyncService intercepts the state and automatically triggers background draining pipelines.`,
        files: [
          {
            name: 'offline-settings.component.ts',
            language: 'ts',
            content: `import { Component, inject } from '@angular/core';
import { injectStorageSignal } from '@angular-helpers/storage';
import { OfflineSyncService } from '@angular-helpers/storage/offline-sync';

interface UserPreferences {
  theme: 'light' | 'dark';
  notifications: boolean;
  offlineChanges: any[];
}

@Component({
  selector: 'app-offline-settings',
  templateUrl: './offline-settings.component.html'
})
export class OfflineSettingsComponent {
  protected readonly sync = inject(OfflineSyncService);

  // 1. Reactive Signal backed by high-performance L2 IndexedDB storage
  protected readonly prefs = injectStorageSignal<UserPreferences>('user_preferences', {
    theme: 'light',
    notifications: true,
    offlineChanges: []
  }, {
    storageType: 'indexeddb',
    serializer: 'json',
    crossTabSync: true, // Auto-sync across multiple browser tabs
    validator: (data): data is UserPreferences => {
      return typeof data === 'object' && data !== null && 'theme' in data;
    }
  });

  toggleTheme() {
    const nextTheme = this.prefs().theme === 'light' ? 'dark' : 'light';
    
    // 2. Perform optimistic local write (immediately updates UI & persists to IndexedDB L2)
    this.prefs.update(state => ({ ...state, theme: nextTheme }));

    // 3. Queue request if offline, or sync immediately if online
    if (!this.sync.isOnline()) {
      this.prefs.update(state => ({
        ...state,
        offlineChanges: [...state.offlineChanges, { type: 'THEME_CHANGE', theme: nextTheme, time: Date.now() }]
      }));
      console.log('Offline: Optimistic save completed. Synchronization queued.');
    } else {
      this.sync.triggerSync();
    }
  }

  forceSync() {
    this.sync.triggerSync();
  }
}`,
          },
          {
            name: 'offline-settings.component.html',
            language: 'html',
            content: `<div class="card bg-base-200/50 backdrop-blur-md p-6 border border-border-subtle rounded-3xl shadow-sm">
  <div class="flex justify-between items-center mb-6">
    <h2 class="text-xl font-bold">User Preferences</h2>
    <span class="badge" [class.badge-success]="sync.isOnline()" [class.badge-warning]="!sync.isOnline()">
      {{ sync.isOnline() ? 'Online' : 'Offline (' + sync.pendingSyncsCount() + ' pending)' }}
    </span>
  </div>

  <div class="form-control gap-4">
    <label class="label cursor-pointer">
      <span class="label-text">Dark Theme</span>
      <input type="checkbox" class="toggle toggle-primary" 
             [checked]="prefs().theme === 'dark'" 
             (change)="toggleTheme()" />
    </label>

    <button class="btn btn-secondary w-full" 
            [disabled]="!sync.isOnline() && sync.pendingSyncsCount() === 0"
            (click)="forceSync()">
      Sync Now
    </button>
  </div>
</div>`,
          },
        ],
      },
    ],
  },
  {
    id: 'inject-entity-store',
    name: 'injectEntityStore',
    symbolKind: 'function',
    description:
      'Surgical, reactive entity management store with strict immutability (Freeze-on-Write) and optional L2 storage persistence. Now with batch write debouncing and easy patch/update API.',
    scope: 'provided',
    importPath: '@angular-helpers/storage/entity-store',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    category: 'storage-io',
    ssrSupport: 'ssr-safe',
    related: ['inject-storage-signal', 'offline-sync', 'core/signal-state'],
    notes: [
      'Enforces immutability by applying Object.freeze on all stored entities (Freeze-on-Write).',
      'Exposes reactive derived signals: list(), ids(), size(), and entities().',
      'Uses lazy versioned signals and WeakRef tracking to avoid retaining unused granular signals.',
      'Includes automatic persistence debouncing to microtasks to batch I/O operations.',
      'Automatically cleans up granular signals when entities are deleted to prevent memory leaks.',
    ],
    methods: [],
    example: `import { Component } from '@angular/core';
import { injectEntityStore } from '@angular-helpers/storage/entity-store';

interface User {
  id: number;
  name: string;
  role: string;
}

@Component({
  selector: 'app-users-admin',
  template: \`
    <ul class="user-list">
      @for (user of users.list(); track user.id) {
        <li>{{ user.name }} ({{ user.role }})</li>
      }
    </ul>
    <button (click)="addUser()">Add Administrator</button>
  \`
})
export class UsersAdminComponent {
  // Inject entity store with automatic persistence in IndexedDB
  protected users = injectEntityStore<number, User>({
    idKey: 'id',
    persistKey: 'admin_users_list',
    storageOptions: {
      storageType: 'indexeddb',
      dbName: 'admin_panel',
      storeName: 'users'
    }
  });

  addUser() {
    const newId = Date.now();
    this.users.setOne({
      id: newId,
      name: \`User_\${newId}\`,
      role: 'admin'
    });
  }
}`,
    guides: [
      {
        title: 'Hexagonal Repositories & Immutability (Freeze-on-Write)',
        description:
          'Learn how to build a highly scalable, robust domain repository using injectEntityStore under Hexagonal Architecture principles. Enforce immutability using Angular standalone services to decouple your presentation layer from the reactive storage medium.',
        files: [
          {
            name: 'product.model.ts',
            language: 'ts',
            content: `export interface Product {
  id: string;
  name: string;
  price: number;
  stock: number;
}`,
          },
          {
            name: 'product-repository.interface.ts',
            language: 'ts',
            content: `import type { Signal } from '@angular/core';
import type { Product } from './product.model';

// 1. Ports Definition: Enforce Hexagonal Architecture decoupled abstractions
export interface ProductRepository {
  products$: Signal<Product[]>;
  totalValue$: Signal<number>;
  save(product: Product): void;
  delete(id: string): void;
  updatePrice(id: string, newPrice: number): void;
}`,
          },
          {
            name: 'product-indexeddb.repository.ts',
            language: 'ts',
            content: `import { Injectable, computed } from '@angular/core';
import { injectEntityStore } from '@angular-helpers/storage/entity-store';
import type { Product } from './product.model';
import type { ProductRepository } from './product-repository.interface';

@Injectable({ providedIn: 'root' })
export class ProductIndexedDbRepository implements ProductRepository {
  // 2. Encapsulate EntityStore internally. 
  // Object.freeze is enforced on all entities via Freeze-on-Write to prevent direct state mutations.
  private readonly store = injectEntityStore<string, Product>({
    idKey: 'id',
    persistKey: 'catalog_products',
    storageOptions: {
      storageType: 'indexeddb',
      dbName: 'e_commerce_db',
      storeName: 'catalog'
    }
  });

  readonly products$ = this.store.list;
  readonly totalValue$ = computed(() => 
    this.store.list().reduce((total, p) => total + (p.price * p.stock), 0)
  );

  // Get highly granular signal for a specific entity (optimizes rendering performance)
  getProductSignal(id: string) {
    return this.store.entitySignal(id);
  }

  save(product: Product): void {
    this.store.setOne(product);
  }

  delete(id: string): void {
    this.store.deleteOne(id);
  }

  updatePrice(id: string, newPrice: number): void {
    this.store.patch(id, { price: newPrice });
  }
}`,
          },
          {
            name: 'product-list.component.ts',
            language: 'ts',
            content: `import { Component, inject } from '@angular/core';
import { ProductIndexedDbRepository } from './product-indexeddb.repository';
import type { Product } from './product.model';

@Component({
  selector: 'app-product-list',
  templateUrl: './product-list.component.html'
})
export class ProductListComponent {
  // 4. Inject the Repository Port abstraction (using implementation class for DI)
  protected readonly repo = inject(ProductIndexedDbRepository);

  discountProduct(id: string, currentPrice: number) {
    const discountedPrice = Math.max(0, currentPrice - 5);
    this.repo.updatePrice(id, discountedPrice);
  }

  remove(id: string) {
    this.repo.delete(id);
  }
}`,
          },
          {
            name: 'product-list.component.html',
            language: 'html',
            content: `<div class="p-6 bg-base-200/50 backdrop-blur-md border border-border-subtle rounded-3xl shadow-sm">
  <div class="flex justify-between items-center mb-6">
    <h2 class="text-xl font-bold">Catalog Products</h2>
    <span class="text-lg font-black text-primary">
      Total Value: \${{ repo.totalValue$() }}
    </span>
  </div>

  <div class="overflow-x-auto">
    <table class="table w-full">
      <thead>
        <tr>
          <th>Product Name</th>
          <th>Price</th>
          <th>Stock</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        @for (product of repo.products$(); track product.id) {
          <tr class="hover:bg-base-content/5 transition-colors">
            <td class="font-bold">{{ product.name }}</td>
            <td class="font-mono">\${{ product.price }}</td>
            <td>{{ product.stock }} units</td>
            <td class="flex gap-2">
              <button class="btn btn-sm btn-primary" (click)="discountProduct(product.id, product.price)">
                Apply -$5 Discount
              </button>
              <button class="btn btn-sm btn-outline btn-error" (click)="remove(product.id)">
                Delete
              </button>
            </td>
          </tr>
        } @empty {
          <tr>
            <td colspan="4" class="text-center py-6 text-text-muted">
              No products available in IndexedDB catalog.
            </td>
          </tr>
        }
      </tbody>
    </table>
  </div>
</div>`,
          },
        ],
      },
    ],
  },
  {
    id: 'local-transport',
    name: 'LocalStorageTransport',
    symbolKind: 'class',
    description:
      'Strategy-based storage transport implementation. Supports LocalStorage, SessionStorage, CacheAPI, and IndexedDB with automatic worker delegation support.',
    scope: 'provided',
    importPath: '@angular-helpers/storage/transports',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    category: 'storage-io',
    ssrSupport: 'ssr-safe',
    related: ['worker-transport', 'storage-transport', 'inject-storage-signal'],
    notes: [
      'Implements the StorageTransport interface using a Strategy router pattern.',
      'Use composable tree-shakable feature helpers with provideStorage(...): withWebStorage(), withIndexedDB(), withCacheApi(), withWorker(), withCrypto(), and withToon().',
      'DefaultStorageTransport uses plain JSON Web Storage in browsers (InMemoryStorageTransport on SSR) without bundling unused transports, WebCrypto, or TOON.',
      'Diagnostics route through STORAGE_LOGGER (silent no-op by default).',
    ],
    methods: [
      {
        name: 'read',
        signature: 'read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined>',
        description: 'Reads and deserializes a value from the configured storage mechanism.',
        returns: 'Promise<T | undefined>',
      },
      {
        name: 'write',
        signature: 'write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void>',
        description: 'Serializes, optionally encrypts, and writes a value to storage.',
        returns: 'Promise<void>',
      },
    ],
    example: `// app.config.ts
import {
  provideStorage,
  withWebStorage,
  withIndexedDB,
  withCacheApi,
  withWorker,
  withCrypto,
  withToon,
} from '@angular-helpers/storage';

export const appConfig = {
  providers: [
    provideStorage(
      withWebStorage(),
      withIndexedDB(),
      withCacheApi(),
      withWorker(() => new Worker(new URL('./storage.worker', import.meta.url), { type: 'module' })),
      withCrypto('app-secret-passphrase'),
      withToon(),
    ),
  ],
};

// storage.worker.ts
/// <reference lib="webworker" />
import {
  attachStorageWorker,
  withWorkerCrypto,
  withWorkerToon,
} from '@angular-helpers/storage/worker';

attachStorageWorker(withWorkerCrypto(), withWorkerToon());`,
  },
  {
    id: 'offline-sync',
    name: 'OfflineSyncService',
    symbolKind: 'service',
    description:
      'A reactive main-thread service that bridges network status changes to the background Http Web Worker. Monitors navigator.onLine reactively using Angular Signals, counts pending queued offline mutations, and triggers background synchronization on network recovery.',
    scope: 'provided',
    importPath: '@angular-helpers/storage/offline-sync',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers supporting window.onLine and IndexedDB',
    category: 'storage-io',
    ssrSupport: 'browser-only',
    related: ['inject-entity-store', 'storage-resource', 'browser-web-apis/network-information'],
    notes: [
      'Uses Angular Signals (isOnline and pendingSyncsCount) to expose reactive network and queue state.',
      'Listens to native window "online" and "offline" events to automatically trigger synchronization.',
      'Triggers background queue draining by calling the virtual route "/offline-sync-drain" through Angular HttpBackend.',
    ],
    methods: [
      {
        name: 'triggerSync',
        signature: 'triggerSync(): void',
        description: 'Triggers the offline sync queue draining pipeline in the worker.',
        returns: 'void',
      },
      {
        name: 'checkPendingCount',
        signature: 'checkPendingCount(): Promise<number>',
        description: `Manually checks the number of pending queued requests via the worker status endpoint,
falling back to a non-creating IndexedDB probe when HttpBackend is unavailable or fails.`,
        returns: 'Promise<number>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { OfflineSyncService } from '@angular-helpers/storage/offline-sync';

@Component({
  selector: 'app-offline-status',
  template: \`
    <div class="network-badge" [class.online]="syncService.isOnline()">
      Status: {{ syncService.isOnline() ? 'Online' : 'Offline' }}
    </div>
  \`
})
export class OfflineStatusComponent {
  protected syncService = inject(OfflineSyncService);
}`,
  },
  {
    id: 'worker-transport',
    name: 'WorkerStorageTransport',
    symbolKind: 'class',
    description:
      'Web Worker based storage transport. Proxies storage operations to a dedicated worker thread for high performance and isolation.',
    scope: 'provided',
    importPath: '@angular-helpers/storage/transports',
    requiresSecureContext: false,
    browserSupport: 'All browsers with Web Workers support',
    category: 'storage-io',
    ssrSupport: 'browser-only',
    related: ['local-transport', 'storage-transport', 'core/is-transferable'],
    notes: [
      'Automatically used by LocalStorageTransport when a worker factory is provided.',
      'Supports zero-copy transfer for large ArrayBuffer payloads.',
      'Ensures that main thread remains responsive during heavy crypto or serialization tasks.',
      'Configure the worker entry with composable tree-shakable features — attachStorageWorker(withWorkerCrypto(), withWorkerToon(), withWorkerSerializer(strategy)) — or call bare attachStorageWorker() for a minimal JSON-only worker bundle.',
    ],
    methods: [
      {
        name: 'read',
        signature: 'read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined>',
        description: 'Sends a RPC read request to the background storage worker.',
        returns: 'Promise<T | undefined>',
      },
      {
        name: 'write',
        signature: 'write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void>',
        description:
          'Sends a RPC write request to the background storage worker with zero-copy support.',
        returns: 'Promise<void>',
      },
      {
        name: 'delete',
        signature: 'delete(key: string, options?: StorageSignalOptions): Promise<void>',
        description: 'Sends a RPC delete request to the background storage worker.',
        returns: 'Promise<void>',
      },
    ],
    example: `import { WorkerStorageTransport } from '@angular-helpers/storage/transports';

// Instantiate or inject a worker-based transport (configured via STORAGE_WORKER_FACTORY)
const transport = new WorkerStorageTransport();
void transport.write('demo_key', { ready: true }, { storageType: 'indexeddb' });`,
  },
  {
    id: 'storage-transport',
    name: 'StorageTransport',
    symbolKind: 'utility',
    description:
      'Interface definition for pluggable storage backends. Enables the Strategy pattern used by LocalStorageTransport.',
    scope: 'provided',
    importPath: '@angular-helpers/storage',
    requiresSecureContext: false,
    browserSupport: 'N/A (Interface)',
    category: 'storage-io',
    ssrSupport: 'ssr-safe',
    related: ['local-transport', 'worker-transport'],
    notes: [
      'Define custom storage logic by implementing this interface.',
      'Core interface for WebStorage, IndexedDB, and CacheAPI specialized transports.',
      'Passing a non-empty options.prefix scopes clear(), keys(), values(), entries(), and clear-event notifications to `${prefix}:` and strips `${prefix}:` from returned keys.',
      'Use createStorageNamespace(transport, prefix, defaultOptions?) for a pure, tree-shakable prefix-scoped handle or injectStorageNamespace(prefix, defaultOptions?) in an Angular injection context for bound signal() and resource() helpers.',
    ],
    methods: [
      {
        name: 'read',
        signature: 'read<T>(key: string, options?: StorageSignalOptions): Promise<T | undefined>',
        description: 'Reads a value from the storage medium.',
        returns: 'Promise<T | undefined>',
      },
      {
        name: 'write',
        signature: 'write<T>(key: string, data: T, options?: StorageSignalOptions): Promise<void>',
        description: 'Writes a value to the storage medium.',
        returns: 'Promise<void>',
      },
      {
        name: 'update',
        signature:
          'update?<T>(key: string, updater: (current: T | undefined) => T, options?: StorageSignalOptions): Promise<T>',
        description:
          'Atomically reads, transforms, and persists a value for the given key in a single readwrite transaction when supported or under a per-key lock otherwise.',
        returns: 'Promise<T>',
      },
      {
        name: 'delete',
        signature: 'delete(key: string, options?: StorageSignalOptions): Promise<void>',
        description: 'Removes a value from the storage medium.',
        returns: 'Promise<void>',
      },
      {
        name: 'readMany',
        signature:
          'readMany?<T = unknown>(keys: readonly string[], options?: StorageSignalOptions): Promise<Array<T | undefined>>',
        description:
          'Reads multiple persisted values asynchronously in a single batch operation when supported.',
        returns: 'Promise<Array<T | undefined>>',
      },
      {
        name: 'writeMany',
        signature:
          'writeMany?<T = unknown>(entries: ReadonlyArray<readonly [string, T]>, options?: StorageSignalOptions): Promise<void>',
        description:
          'Writes multiple persisted `[key, value]` entries asynchronously in a single batch operation when supported.',
        returns: 'Promise<void>',
      },
      {
        name: 'deleteMany',
        signature:
          'deleteMany?(keys: readonly string[], options?: StorageSignalOptions): Promise<void>',
        description:
          'Deletes multiple persisted keys asynchronously in a single batch operation when supported.',
        returns: 'Promise<void>',
      },
      {
        name: 'clear',
        signature: 'clear?(options?: StorageSignalOptions): Promise<void>',
        description:
          'Removes all persisted entries from the target store or prefix-scoped namespace asynchronously.',
        returns: 'Promise<void>',
      },
      {
        name: 'keys',
        signature: 'keys?(options?: StorageSignalOptions): Promise<string[]>',
        description:
          'Lists all persisted keys in the target store or prefix-scoped namespace asynchronously.',
        returns: 'Promise<string[]>',
      },
      {
        name: 'values',
        signature: 'values?<T = unknown>(options?: StorageSignalOptions): Promise<T[]>',
        description:
          'Lists all persisted values in the target store or prefix-scoped namespace asynchronously.',
        returns: 'Promise<T[]>',
      },
      {
        name: 'entries',
        signature:
          'entries?<T = unknown>(options?: StorageSignalOptions): Promise<Array<[string, T]>>',
        description:
          'Lists all persisted `[key, value]` entries in the target store or prefix-scoped namespace asynchronously.',
        returns: 'Promise<Array<[string, T]>>',
      },
      {
        name: 'onChange',
        signature:
          'onChange?<T>(key: string, callback: (value: T | undefined) => void, options?: StorageSignalOptions): () => void',
        description:
          'Subscribes a callback for external multi-tab changes, passing `undefined` on delete or clear, and returns an unsubscribe function.',
        returns: '() => void',
      },
      {
        name: 'createStorageNamespace',
        signature:
          'createStorageNamespace(transport: StorageTransport, prefix: string, defaultOptions?: StorageNamespaceOptions): StorageNamespace',
        description:
          'Pure, tree-shakable factory creating an isolated, prefix-scoped StorageNamespace handle around any StorageTransport with nested scope() support.',
        returns: 'StorageNamespace',
      },
      {
        name: 'injectStorageNamespace',
        signature:
          'injectStorageNamespace(prefix: string, defaultOptions?: StorageNamespaceOptions): InjectedStorageNamespace',
        description:
          'Injects an isolated InjectedStorageNamespace bound to the active Angular StorageTransport with scoped signal(), resource(), and nested scope() helpers.',
        returns: 'InjectedStorageNamespace',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { InMemoryStorageTransport, STORAGE_TRANSPORT } from '@angular-helpers/storage';

@Component({
  selector: 'app-storage-transport-demo',
  providers: [{ provide: STORAGE_TRANSPORT, useFactory: () => new InMemoryStorageTransport() }],
  template: \`
    <button type="button" (click)="saveBatch()">Save Batch</button>
    <p>Stored keys: {{ storedKeys().join(', ') || 'empty' }}</p>
  \`,
})
export class StorageTransportDemoComponent {
  private readonly transport = inject(STORAGE_TRANSPORT);
  protected readonly storedKeys = signal<string[]>([]);

  async saveBatch(): Promise<void> {
    await this.transport.writeMany?.([
      ['greeting', 'Hello from custom transport'],
      ['theme', 'dark'],
    ]);
    const keys = (await this.transport.keys?.()) ?? [];
    this.storedKeys.set(keys);
  }
}`,
  },
  {
    id: 'storage-resource',
    name: 'storageResource',
    symbolKind: 'function',
    description: `Creates a reactive Angular \`resource()\` connected to a storage driver (\`persistedResource\` alias) with optimistic updates via \`linkedSignal\`, automatic rollback on write failure, Stale-While-Revalidate / Network-First / Cache-First strategies, and optional SSR \`transferState\` hydration.`,
    scope: 'provided',
    importPath: '@angular-helpers/storage',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (TransferState & in-memory fallback)',
    category: 'storage-io',
    ssrSupport: 'ssr-safe',
    related: ['inject-storage-resource', 'inject-storage-signal', 'offline-sync'],
    notes: [
      'Also exported under the persistedResource alias (persistedResource === storageResource).',
      'Set transferState: true to serialize server-resolved loader values into Angular TransferState during SSR and hydrate them on the client without re-running loader, then persist them to the active storage transport.',
      'Supports both Angular 21/22 params and legacy request reactive parameter functions, plus dynamic key: (request) => string resolution.',
      'Optimistic set() and update() calls immediately reflect in value() via linkedSignal and automatically roll back on persistence failure.',
      'Supports caching strategies: cache-first, stale-while-revalidate (default when loader is provided), and network-first.',
    ],
    methods: [
      {
        name: 'set',
        signature: 'set(value: T | undefined): Promise<void>',
        description:
          'Optimistically updates the value signal and persists to storage, rolling back automatically on error.',
        returns: 'Promise<void>',
      },
      {
        name: 'update',
        signature: 'update(updater: (current: T | undefined) => T | undefined): Promise<void>',
        description:
          'Optimistically updates the value via an updater function and persists with automatic rollback on failure.',
        returns: 'Promise<void>',
      },
      {
        name: 'reload',
        signature: 'reload(): boolean',
        description: 'Re-triggers the underlying Angular resource loader.',
        returns: 'boolean',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { storageResource } from '@angular-helpers/storage';

interface UserProfile {
  id: string;
  displayName: string;
  theme: 'light' | 'dark';
}

@Component({
  selector: 'app-user-profile',
  template: \`
    @if (profile.isLoading()) {
      <p>Loading profile...</p>
    } @else if (profile.value(); as data) {
      <h2>{{ data.displayName }}</h2>
      <button (click)="toggleTheme()">Theme: {{ data.theme }}</button>
    }
  \`,
})
export class UserProfileComponent {
  readonly userId = signal('u-42');

  readonly profile = storageResource<UserProfile, string>({
    params: () => this.userId(),
    key: (id) => \`profile:\${id}\`,
    storageType: 'indexeddb',
    strategy: 'stale-while-revalidate',
    transferState: true, // Serialize on SSR, hydrate on client without duplicate fetch
    loader: async ({ request: id, abortSignal }) => {
      const res = await fetch(\`/api/users/\${id}\`, { signal: abortSignal });
      return res.json() as Promise<UserProfile>;
    },
  });

  async toggleTheme(): Promise<void> {
    await this.profile.update((current) =>
      current ? { ...current, theme: current.theme === 'dark' ? 'light' : 'dark' } : current,
    );
  }
}`,
  },
  {
    id: 'inject-storage-resource',
    name: 'injectStorageResource',
    symbolKind: 'function',
    description: `Injects a reactive Angular \`resource()\` synchronized with an L2 storage transport, accepting either a static \`string\` key or a reactive \`Signal<string>\` key with schema-drift validation and cross-tab sync.`,
    scope: 'provided',
    importPath: '@angular-helpers/storage',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'storage-io',
    ssrSupport: 'ssr-safe',
    related: ['storage-resource', 'inject-storage-signal'],
    notes: [
      'Accepts either a static string key or a reactive Signal<string> key that reloads automatically when the key changes.',
      'Exposes the underlying Angular ResourceRef via .resource along with .set(), .update(), and .writeError() signals.',
      'Supports optional schema validator functions that automatically repair drifted stored data back to defaultValue.',
      'Supports crossTabSync and explicit { injector } option via assertInjector.',
    ],
    methods: [
      {
        name: 'set',
        signature: 'set(value: T | undefined): void',
        description:
          'Updates the resource value and persists the new value to storage asynchronously.',
        returns: 'void',
      },
      {
        name: 'update',
        signature: 'update(updater: (current: T | undefined) => T | undefined): void',
        description:
          'Applies a functional update to the current resource value and persists it to storage.',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { injectStorageResource } from '@angular-helpers/storage';

@Component({
  selector: 'app-workspace-settings',
  template: \`
    <p>Active workspace: {{ workspaceId() }}</p>
    <p>Sidebar collapsed: {{ settings.resource.value()?.collapsed }}</p>
    <button (click)="toggleSidebar()">Toggle Sidebar</button>
  \`,
})
export class WorkspaceSettingsComponent {
  readonly workspaceId = signal('default');

  readonly settings = injectStorageResource(
    this.workspaceId,
    { collapsed: false },
    { storageType: 'local', crossTabSync: true },
  );

  toggleSidebar(): void {
    this.settings.update((prev) => ({ collapsed: !(prev?.collapsed ?? false) }));
  }
}`,
  },
];

export const STORAGE_INTERFACES: Record<string, InterfaceDoc[]> = {
  'storage-resource': [
    {
      name: 'StorageResourceOptions<T, R>',
      description: 'Configuration options passed to storageResource() / persistedResource().',
      properties: [
        {
          name: 'key',
          type: 'string | ((request: R) => string)',
          description: 'Unique storage key or dynamic key resolver derived from params/request.',
        },
        {
          name: 'params',
          type: '() => R',
          description:
            'Reactive parameter function passed to Angular resource() (alias for request).',
        },
        {
          name: 'strategy',
          type: `'cache-first' | 'stale-while-revalidate' | 'network-first'`,
          description: 'Caching and remote loader resolution strategy.',
        },
        {
          name: 'loader',
          type: '(params: { request: R; abortSignal: AbortSignal }) => Promise<T>',
          description: 'Optional remote async loader function for fetching fresh data.',
        },
        {
          name: 'transferState',
          type: 'boolean',
          description:
            'When true, serializes SSR loader results into Angular TransferState and hydrates on the client without re-fetching.',
        },
        {
          name: 'defaultValue',
          type: 'T',
          description: 'Fallback value used when neither storage nor loader provides data.',
        },
      ],
    },
    {
      name: 'StorageResourceRef<T>',
      description: 'Reactive handle returned by storageResource() / persistedResource().',
      properties: [
        {
          name: 'value',
          type: 'Signal<T | undefined>',
          description: 'Linked signal exposing current value with immediate optimistic writes.',
        },
        {
          name: 'status',
          type: 'Signal<ResourceStatus>',
          description: 'Current status of the underlying Angular resource.',
        },
        {
          name: 'isLoading',
          type: 'Signal<boolean>',
          description: 'Indicates whether initial load or revalidation is in progress.',
        },
        {
          name: 'error',
          type: 'Signal<Error | null>',
          description: 'Combined read or persistence error signal.',
        },
        {
          name: 'resource',
          type: 'ResourceRef<T | undefined>',
          description: 'Direct access to the underlying Angular ResourceRef.',
        },
      ],
    },
  ],
  'inject-storage-resource': [
    {
      name: 'StorageResource<T>',
      description: 'Reactive storage handle returned by injectStorageResource().',
      properties: [
        {
          name: 'resource',
          type: 'ResourceRef<T | undefined>',
          description: 'Underlying Angular ResourceRef synchronized with storage.',
        },
        {
          name: 'writeError',
          type: 'Signal<Error | null>',
          description: 'Readonly signal exposing the most recent asynchronous write error, if any.',
        },
      ],
    },
  ],
  'inject-storage-signal': [
    {
      name: 'StorageSignal<T>',
      description: 'The reactively updated signal object with metadata properties.',
      properties: [
        { name: '()', type: 'T', description: 'Returns the current deserialized data.' },
        { name: 'loading()', type: 'Signal<boolean>', description: 'Reactive loading state.' },
        { name: 'error()', type: 'Signal<Error | null>', description: 'Reactive error state.' },
      ],
    },
    {
      name: 'StorageSignalOptions',
      description: 'Configuration options for injectStorageSignal.',
      properties: [
        {
          name: 'storageType?',
          type: "'local' | 'session' | 'indexeddb' | 'cacheapi' | 'memory'",
          description: 'Storage transport mechanism to use.',
        },
        {
          name: 'serializer?',
          type: 'StorageSerializerOption<T>',
          description:
            "Data serialization strategy ('json', 'toon', custom name, or inline { read, write }).",
        },
        {
          name: 'prefix?',
          type: 'string',
          description: 'Optional namespace prefix applied to the storage key.',
        },
        {
          name: 'mergeDefaults?',
          type: 'boolean | ((storageValue: T, defaults: T) => T)',
          description:
            'Shallow-merges plain persisted objects with defaults or invokes a custom merger.',
        },
        {
          name: 'removeOnNull?',
          type: 'boolean',
          description: 'Removes the key from storage when the signal is set to null or undefined.',
        },
        {
          name: 'encrypt?',
          type: 'boolean',
          description: 'Enable secure AES-GCM encryption.',
        },
        {
          name: 'passphrase?',
          type: 'string',
          description: 'Passphrase used to derive the encryption key when encrypt is enabled.',
        },
        {
          name: 'crossTabSync?',
          type: 'boolean',
          description:
            'Synchronize across tabs (enabled by default for local storage in browsers).',
        },
        {
          name: 'validator?',
          type: '(data: unknown) => data is T',
          description:
            'Runtime type guard validating decoded or migrated payloads against schema drift.',
        },
        {
          name: 'ttl?',
          type: 'number',
          description:
            'Time-to-live in milliseconds. Wraps persisted values in a StorageEnvelope with an expiresAt timestamp.',
        },
        {
          name: 'version?',
          type: 'number',
          description:
            'Schema version number persisted in the StorageEnvelope. Triggers migrate when stored version is older.',
        },
        {
          name: 'migrate?',
          type: 'StorageMigrateFn<T>',
          description:
            'Sync or async migration hook (persistedValue, persistedVersion) => T | Promise<T> invoked when stored version < version.',
        },
      ],
    },
    {
      name: 'StorageEnvelope<T>',
      description:
        'Metadata envelope written by encodeForTransport() when ttl or version is configured.',
      properties: [
        {
          name: '__ah_storage_envelope__',
          type: '1',
          description:
            'Internal marker literal (STORAGE_ENVELOPE_MARKER) identifying a codec envelope.',
        },
        {
          name: 'v',
          type: 'number',
          description: 'Persisted schema version number (defaults to 0).',
        },
        {
          name: 'data',
          type: 'T',
          description: 'Wrapped payload value (or inline-serialized string).',
        },
        {
          name: 'expiresAt?',
          type: 'number',
          description:
            'Optional Unix epoch timestamp in milliseconds after which the entry is treated as expired.',
        },
      ],
    },
    {
      name: 'StorageMigrationError',
      description:
        'Structured Error surfaced when envelope decoding, version checks, schema migrations, or validators fail.',
      properties: [
        {
          name: 'code',
          type: "'MIGRATION_MISSING' | 'MIGRATION_FAILED' | 'VERSION_MISMATCH' | 'VALIDATION_FAILED' | 'DECODE_FAILED'",
          description: 'Machine-readable failure category (StorageMigrationErrorCode).',
        },
        {
          name: 'key?',
          type: 'string',
          description: 'Storage key associated with the failed read or migration.',
        },
        {
          name: 'fromVersion?',
          type: 'number',
          description: 'Persisted schema version found in storage.',
        },
        {
          name: 'toVersion?',
          type: 'number',
          description: 'Configured target schema version.',
        },
      ],
    },
  ],
  'inject-entity-store': [
    {
      name: 'EntityStoreOptions<Id, Entity>',
      description: 'Configuration options for injectEntityStore / EntityStore.',
      properties: [
        {
          name: 'idKey',
          type: 'keyof Entity | ((entity: Entity) => Id)',
          description: 'Unique identifier key or custom resolver function.',
        },
        {
          name: 'persistKey?',
          type: 'string',
          description: 'If provided, synchronizes the collection to this L2 storage key.',
        },
      ],
    },
  ],
  'storage-transport': [
    {
      name: 'StorageNamespace',
      description:
        'Isolated, prefix-scoped storage handle returned by createStorageNamespace(). Every CRUD, batch, clear, enumeration, and onChange operation is scoped to `${prefix}:`.',
      properties: [
        {
          name: 'prefix',
          type: 'string',
          description: 'Normalized non-empty namespace prefix bound to this handle.',
        },
        {
          name: 'get',
          type: '<T = unknown>(key: string, options?: StorageNamespaceOptions<T>) => Promise<T | undefined>',
          description: 'Alias for read() scoped to this namespace.',
        },
        {
          name: 'set',
          type: '<T = unknown>(key: string, data: T, options?: StorageNamespaceOptions<T>) => Promise<void>',
          description: 'Alias for write() scoped to this namespace.',
        },
        {
          name: 'remove',
          type: '(key: string, options?: StorageNamespaceOptions) => Promise<void>',
          description: 'Alias for delete() scoped to this namespace.',
        },
        {
          name: 'scope',
          type: '(childPrefix: string, options?: StorageNamespaceOptions) => StorageNamespace',
          description:
            'Creates a nested sub-namespace with prefix `${this.prefix}:${childPrefix}`.',
        },
      ],
    },
    {
      name: 'InjectedStorageNamespace',
      description:
        'Angular DI-bound StorageNamespace returned by injectStorageNamespace(), adding reactive signal() and resource() helpers without double-prefixing.',
      properties: [
        {
          name: 'signal',
          type: '<T>(key: string | Signal<string>, defaultValue: T, options?: StorageNamespaceOptions<T>) => StorageSignal<T>',
          description: 'Creates a StorageSignal<T> scoped to this namespace.',
        },
        {
          name: 'resource',
          type: '<T, R = void>(options: StorageResourceOptions<T, R>) => StorageResourceRef<T>',
          description: 'Creates a StorageResourceRef<T> scoped to this namespace.',
        },
        {
          name: 'scope',
          type: '(childPrefix: string, options?: StorageNamespaceOptions) => InjectedStorageNamespace',
          description:
            'Creates a nested DI-bound sub-namespace with prefix `${this.prefix}:${childPrefix}`.',
        },
      ],
    },
  ],
};
