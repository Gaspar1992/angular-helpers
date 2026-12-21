import {
  signal,
  computed,
  type Signal,
  type WritableSignal,
  assertInInjectionContext,
} from '@angular/core';
import { resolveStorageTransport } from '../utils/resolve-transport';
import { resolveStorageLogger } from '../tokens/storage.tokens';
import type { EntityStoreOptions, StorageSignalOptions } from '../interfaces/storage.types';

export class EntityStore<Id, Entity> {
  private readonly _rawMap = new Map<Id, Entity>();
  private readonly _version = signal(0);

  // Public Reactive APIs
  readonly entities: Signal<ReadonlyMap<Id, Entity>> = computed(() => {
    this._version();
    return new Map(this._rawMap);
  });
  readonly list: Signal<Entity[]> = computed(() => {
    this._version();
    return Array.from(this._rawMap.values());
  });
  readonly ids: Signal<Id[]> = computed(() => {
    this._version();
    return Array.from(this._rawMap.keys());
  });
  readonly size: Signal<number> = computed(() => {
    this._version();
    return this._rawMap.size;
  });

  private readonly _entitySignals = new Map<Id, WritableSignal<Entity | undefined>>();
  private readonly _detachedSignals = new Map<Id, WeakRef<WritableSignal<Entity | undefined>>>();
  private readonly _detachedSignalCleanup = new FinalizationRegistry<{
    id: Id;
    ref: WeakRef<WritableSignal<Entity | undefined>>;
  }>(({ id, ref }) => {
    if (this._detachedSignals.get(id) === ref) {
      this._detachedSignals.delete(id);
    }
  });
  private readonly _idResolver: (entity: Entity) => Id;
  private _isRestoring = false;
  private _persistTimer: any = null;
  private readonly _transport = resolveStorageTransport({ allowOutsideInjectionContext: true });
  private readonly _logger = resolveStorageLogger();

  constructor(private readonly options: EntityStoreOptions<Id, Entity>) {
    const idKey = options.idKey;
    this._idResolver =
      typeof idKey === 'function' ? idKey : (entity: Entity) => entity[idKey] as unknown as Id;

    if (options.persistKey) {
      this.initPersistence(options.persistKey);
    }
  }

  /**
   * Returns a granular Signal that ONLY triggers if the entity with this ID changes
   */
  entitySignal(id: Id): Signal<Entity | undefined> {
    let sig = this.getOrPromoteSignal(id);
    if (!sig) {
      sig = signal(this._rawMap.get(id));
      this._entitySignals.set(id, sig);
    }
    const targetSig = sig;
    return computed(() => targetSig());
  }

  /**
   * Saves or updates an entity by cloning and freezing it on write (Freeze-on-Write)
   */
  setOne(entity: Entity): void {
    const id = this._idResolver(entity);
    const secureEntity = Object.freeze({ ...entity });

    this._rawMap.set(id, secureEntity);
    this._version.update((v) => v + 1);

    const sig = this.getOrPromoteSignal(id);
    if (sig) {
      sig.set(secureEntity);
    }

    this.triggerPersist();
  }

  /**
   * Saves or updates multiple entities at once atomically and frozen
   */
  setMany(entities: Entity[]): void {
    for (const entity of entities) {
      const id = this._idResolver(entity);
      const secureEntity = Object.freeze({ ...entity });

      this._rawMap.set(id, secureEntity);

      const sig = this.getOrPromoteSignal(id);
      if (sig) {
        sig.set(secureEntity);
      }
    }

    this._version.update((v) => v + 1);
    this.triggerPersist();
  }

  /**
   * Updates an existing entity using a transformation function
   */
  update(id: Id, updater: (entity: Entity) => Entity): void {
    const current = this._rawMap.get(id);
    if (!current) return;

    const next = updater(current);
    this.setOne(next);
  }

  /**
   * Applies a partial patch to an existing entity
   */
  patch(id: Id, partial: Partial<Entity>): void {
    const current = this._rawMap.get(id);
    if (!current) return;

    this.setOne({ ...current, ...partial });
  }

  /**
   * Deletes an entity by its ID and cleans up its granular signal
   */
  deleteOne(id: Id): void {
    if (!this._rawMap.has(id)) return;

    this._rawMap.delete(id);
    this._version.update((v) => v + 1);

    const sig = this._entitySignals.get(id);
    if (sig) {
      sig.set(undefined);
      this._entitySignals.delete(id);
      this.detachSignal(id, sig);
    }

    this.triggerPersist();
  }

  /**
   * Completely clears the Store and all its associated signals
   */
  clear(): void {
    this._rawMap.clear();
    this._version.update((v) => v + 1);

    for (const [id, sig] of this._entitySignals.entries()) {
      sig.set(undefined);
      this.detachSignal(id, sig);
    }
    this._entitySignals.clear();

    this.triggerPersist();
  }

  private getOrPromoteSignal(id: Id): WritableSignal<Entity | undefined> | undefined {
    const active = this._entitySignals.get(id);
    if (active) {
      return active;
    }

    const ref = this._detachedSignals.get(id);
    if (!ref) {
      return undefined;
    }

    this._detachedSignals.delete(id);
    this._detachedSignalCleanup.unregister(ref);

    const detached = ref.deref();
    if (!detached) {
      return undefined;
    }

    this._entitySignals.set(id, detached);
    return detached;
  }

  private detachSignal(id: Id, sig: WritableSignal<Entity | undefined>): void {
    const existingRef = this._detachedSignals.get(id);
    if (existingRef) {
      this._detachedSignalCleanup.unregister(existingRef);
    }
    const ref = new WeakRef(sig);
    this._detachedSignals.set(id, ref);
    this._detachedSignalCleanup.register(sig, { id, ref }, ref);
  }

  // --- L2 Persistence Auxiliaries ---

  private initPersistence(key: string): void {
    this._isRestoring = true;
    const storageOpts = this.options.storageOptions as StorageSignalOptions;

    this._transport
      .read<Entity[]>(key, storageOpts)
      .then((data) => {
        if (data && Array.isArray(data)) {
          if (storageOpts?.validator) {
            const validData = data.filter((item): item is Entity => {
              const isValid = storageOpts.validator!(item);
              if (!isValid) {
                this._logger.warn(
                  `[EntityStore] Schema drift detected for item in store: ${key}. Filtering out.`,
                );
              }
              return isValid;
            });
            this.setMany(validData);

            this._isRestoring = false;
            // If some items were invalid, trigger auto-repair rewrite
            if (validData.length !== data.length) {
              this.triggerPersist();
            }
          } else {
            this.setMany(data);
          }
        }
      })
      .catch((err) => this._logger.error(`[EntityStore] Error loading persisted entities:`, err))
      .finally(() => {
        this._isRestoring = false;
      });
  }

  private triggerPersist(): void {
    if (this._isRestoring || !this.options.persistKey || this._persistTimer) return;

    // Debounce persistence to the next microtask to batch multiple sync writes
    this._persistTimer = Promise.resolve().then(() => {
      this._persistTimer = null;
      if (!this.options.persistKey) return;

      this._transport
        .write(
          this.options.persistKey,
          this.list(),
          this.options.storageOptions as StorageSignalOptions,
        )
        .catch((err) => this._logger.error(`[EntityStore] Error saving persisted entities:`, err));
    });
  }
}

export function injectEntityStore<Id, Entity>(
  options: EntityStoreOptions<Id, Entity>,
): EntityStore<Id, Entity> {
  assertInInjectionContext(injectEntityStore);
  return new EntityStore<Id, Entity>(options);
}
