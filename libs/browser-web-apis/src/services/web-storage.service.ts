import { inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { distinctUntilChanged, fromEvent, Observable, Subject } from 'rxjs';
import { BrowserApiBaseService } from './base/browser-api-base.service';
import type { BrowserCapabilityId } from './browser-capability.service';
import { BROWSER_API_LOGGER } from '../tokens/logger.token';
import type { StorageValue } from '../interfaces/common.types';
import {
  StorageNamespaceImpl,
  type StorageNamespace,
  type StorageOptions,
  type StorageEvent,
} from '../storage/storage-namespace';

export type { StorageOptions, StorageEvent } from '../storage/storage-namespace';
export type { StorageNamespace } from '../storage/storage-namespace';

let legacyDeprecationLogged = false;

/**
 * Web Storage service with two namespaces (`local`, `session`) sharing one method
 * surface. SecurityError-safe (Safari private mode, sandboxed iframes return defaults
 * instead of throwing).
 *
 * Preferred usage:
 * ```ts
 * const storage = inject(WebStorageService);
 * storage.local.set('user', { id: 1 });
 * const user = storage.local.get<{ id: number }>('user');
 * storage.local.watch<{ id: number }>('user').subscribe(console.log);
 * ```
 *
 * Legacy methods (`setLocalStorage`, `getLocalStorage`, etc.) remain as deprecated
 * wrappers for one minor cycle; removal slated for v22.
 */
@Injectable()
export class WebStorageService extends BrowserApiBaseService {
  private readonly storageLogger = inject(BROWSER_API_LOGGER);
  private readonly storageEvents$ = new Subject<StorageEvent>();

  private readonly eventBus: {
    emit: (event: StorageEvent) => void;
    events$: Observable<StorageEvent>;
  };

  /** Local storage namespace. */
  readonly local: StorageNamespace;

  /** Session storage namespace. */
  readonly session: StorageNamespace;

  constructor() {
    super();
    this.destroyRef.onDestroy(() => this.storageEvents$.complete());
    this.eventBus = {
      emit: (event: StorageEvent) => this.storageEvents$.next(event),
      events$: this.storageEvents$
        .asObservable()
        .pipe(
          distinctUntilChanged(
            (a, b) =>
              a.key === b.key &&
              a.newValue === b.newValue &&
              a.oldValue === b.oldValue &&
              a.storageArea === b.storageArea,
          ),
        ),
    };

    this.local = new StorageNamespaceImpl(
      'localStorage',
      this.eventBus,
      this.storageLogger,
      () => this.localStorage,
    );
    this.session = new StorageNamespaceImpl(
      'sessionStorage',
      this.eventBus,
      this.storageLogger,
      () => this.sessionStorage,
    );

    this.setupCrossTabListener();
  }

  protected override getApiName(): string {
    return 'storage';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'webStorage';
  }

  /** Returns true if either local or session storage is usable. */
  override isSupported(): boolean {
    return this.local.isSupported() || this.session.isSupported();
  }

  /** Stream of every storage mutation observed in this tab or other tabs. */
  getStorageEvents(): Observable<StorageEvent> {
    return this.eventBus.events$;
  }

  private setupCrossTabListener(): void {
    if (!this.isBrowserEnvironment() || typeof this.window?.addEventListener !== 'function') return;
    fromEvent<globalThis.StorageEvent>(this.window, 'storage')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => {
        const area: 'localStorage' | 'sessionStorage' =
          event.storageArea === this.localStorage ? 'localStorage' : 'sessionStorage';
        this.storageEvents$.next({
          key: event.key,
          newValue: event.newValue ? this.safeParse(event.newValue) : null,
          oldValue: event.oldValue ? this.safeParse(event.oldValue) : null,
          storageArea: area,
        });
      });
  }

  private safeParse(value: string): StorageValue {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }

  // ---------- legacy API (deprecated) ----------

  /** @deprecated Use `storage.local.set(key, value, opts)`. Removed in v22. */
  /** Serializes and stores a value in localStorage under the given key with optional prefix and TTL options. */
  setLocalStorage<T extends StorageValue>(
    key: string,
    value: T,
    options: StorageOptions = {},
  ): boolean {
    this.warnLegacyOnce();
    return this.local.set(key, value, options);
  }

  /** @deprecated Use `storage.local.get(key, defaultValue, opts)`. Removed in v22. */
  /** Reads and deserializes a value from localStorage, returning defaultValue if absent or expired. */
  getLocalStorage<T extends StorageValue>(
    key: string,
    defaultValue: T | null = null,
    options: StorageOptions = {},
  ): T | null {
    this.warnLegacyOnce();
    return this.local.get<T>(key, defaultValue, options);
  }

  /** @deprecated Use `storage.local.remove(key, opts)`. Removed in v22. */
  /** Removes the specified key from localStorage. */
  removeLocalStorage(key: string, options: StorageOptions = {}): boolean {
    this.warnLegacyOnce();
    return this.local.remove(key, options);
  }

  /** @deprecated Use `storage.local.clear(opts)`. Removed in v22. */
  /** Clears entries from localStorage (respecting any configured prefix option). */
  clearLocalStorage(options: StorageOptions = {}): boolean {
    this.warnLegacyOnce();
    return this.local.clear(options);
  }

  /** @deprecated Use `storage.session.set(key, value, opts)`. Removed in v22. */
  /** Serializes and stores a value in sessionStorage under the given key with optional prefix and TTL options. */
  setSessionStorage<T extends StorageValue>(
    key: string,
    value: T,
    options: StorageOptions = {},
  ): boolean {
    this.warnLegacyOnce();
    return this.session.set(key, value, options);
  }

  /** @deprecated Use `storage.session.get(key, defaultValue, opts)`. Removed in v22. */
  /** Reads and deserializes a value from sessionStorage, returning defaultValue if absent or expired. */
  getSessionStorage<T extends StorageValue>(
    key: string,
    defaultValue: T | null = null,
    options: StorageOptions = {},
  ): T | null {
    this.warnLegacyOnce();
    return this.session.get<T>(key, defaultValue, options);
  }

  /** @deprecated Use `storage.session.remove(key, opts)`. Removed in v22. */
  /** Removes the specified key from sessionStorage. */
  removeSessionStorage(key: string, options: StorageOptions = {}): boolean {
    this.warnLegacyOnce();
    return this.session.remove(key, options);
  }

  /** @deprecated Use `storage.session.clear(opts)`. Removed in v22. */
  /** Clears entries from sessionStorage (respecting any configured prefix option). */
  clearSessionStorage(options: StorageOptions = {}): boolean {
    this.warnLegacyOnce();
    return this.session.clear(options);
  }

  /** @deprecated Use `storage.local.size(opts)`. Removed in v22. */
  /** Returns the approximate byte size of entries stored in localStorage. */
  getLocalStorageSize(options: StorageOptions = {}): number {
    this.warnLegacyOnce();
    return this.local.size(options);
  }

  /** @deprecated Use `storage.session.size(opts)`. Removed in v22. */
  /** Returns the approximate byte size of entries stored in sessionStorage. */
  getSessionStorageSize(options: StorageOptions = {}): number {
    this.warnLegacyOnce();
    return this.session.size(options);
  }

  /** @deprecated Use `storage.local.watch<T>(key, opts)`. Removed in v22. */
  /** Returns an Observable that emits updates whenever the specified localStorage key changes. */
  watchLocalStorage<T extends StorageValue>(
    key: string,
    options: StorageOptions = {},
  ): Observable<T | null> {
    this.warnLegacyOnce();
    return this.local.watch<T>(key, options);
  }

  /** @deprecated Use `storage.session.watch<T>(key, opts)`. Removed in v22. */
  /** Returns an Observable that emits updates whenever the specified sessionStorage key changes. */
  watchSessionStorage<T extends StorageValue>(
    key: string,
    options: StorageOptions = {},
  ): Observable<T | null> {
    this.warnLegacyOnce();
    return this.session.watch<T>(key, options);
  }

  /** @deprecated Use `storage.local.native()`. Removed in v22. */
  /** Returns the underlying native window.localStorage object. */
  getNativeLocalStorage(): Storage {
    this.warnLegacyOnce();
    return this.local.native();
  }

  /** @deprecated Use `storage.session.native()`. Removed in v22. */
  /** Returns the underlying native window.sessionStorage object. */
  getNativeSessionStorage(): Storage {
    this.warnLegacyOnce();
    return this.session.native();
  }

  private warnLegacyOnce(): void {
    if (legacyDeprecationLogged) return;
    legacyDeprecationLogged = true;
    this.storageLogger.warn(
      '[storage] WebStorageService.{set,get,remove,clear,watch}{Local,Session}Storage are ' +
        'deprecated. Use storage.local and storage.session namespaces. Legacy methods will be ' +
        'removed in v22.',
    );
  }
}
