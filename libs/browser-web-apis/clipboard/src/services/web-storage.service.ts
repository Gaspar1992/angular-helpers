import { inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { distinctUntilChanged, fromEvent, Observable, Subject } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';
import { BROWSER_API_LOGGER } from '@angular-helpers/browser-web-apis/common';
import type { StorageValue } from '@angular-helpers/browser-web-apis/common';
import {
  StorageNamespaceImpl,
  type StorageNamespace,
  type StorageEvent,
} from '../storage/storage-namespace';

export type { StorageOptions, StorageEvent } from '../storage/storage-namespace';
export type { StorageNamespace } from '../storage/storage-namespace';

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
}
