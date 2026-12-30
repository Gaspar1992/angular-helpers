import { isPlatformBrowser } from '@angular/common';
import {
  signal,
  computed,
  inject,
  DestroyRef,
  Injector,
  PLATFORM_ID,
  runInInjectionContext,
  type Signal,
  type WritableSignal,
  assertInInjectionContext,
} from '@angular/core';
import {
  applyStorageKeyPrefix,
  encodeForTransport,
  resolveStorageLogger,
  resolveStoragePayload,
  resolveStoragePayloadSyncOrAsync,
  resolveStorageTransport,
  shouldEnableCrossTabSync,
  StorageMigrationError,
  toTransportOptions,
  type EntityPatch,
  type EntityStoreOptions,
  type EntityUpdate,
  type ResolvedStoragePayload,
} from '@angular-helpers/storage';
import type {
  StorageSignalOptions as WorkerStorageSignalOptions,
  StorageTransport,
} from '@angular-helpers/storage/worker';

export interface InjectEntityStoreOptions {
  injector?: Injector;
}

let nextEntityStoreOriginId = 0;

function sameId<Id>(a: Id, b: Id): boolean {
  return a === b || (Number.isNaN(a) && Number.isNaN(b));
}

export class EntityStore<Id, Entity> {
  private readonly _rawMap = new Map<Id, Entity>();
  private readonly _version = signal(0);
  private readonly _isHydrated = signal(true);
  private readonly _isLoading = signal(false);
  private readonly _error = signal<Error | null>(null);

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
  readonly isEmpty: Signal<boolean> = computed(() => this.size() === 0);
  readonly isHydrated: Signal<boolean> = this._isHydrated.asReadonly();
  readonly isLoading: Signal<boolean> = this._isLoading.asReadonly();
  readonly error: Signal<Error | null> = this._error.asReadonly();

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
  private readonly _dirtyIds = new Set<Id>();
  private readonly _deletedIds = new Set<Id>();
  private _clearedDuringRestore = false;
  private _receivedRemoteChangeDuringRestore = false;
  private _isRestoring = false;
  private _destroyed = false;
  private _pendingPersist: Promise<void> | null = null;
  private _unsubscribeOnChange: (() => void) | null = null;
  private readonly _transport: StorageTransport | undefined;
  private readonly _logger = resolveStorageLogger();
  private readonly _origin = `entity-store:${++nextEntityStoreOriginId}`;

  constructor(private readonly options: EntityStoreOptions<Id, Entity>) {
    const idKey = options.idKey;
    this._idResolver =
      typeof idKey === 'function' ? idKey : (entity: Entity) => entity[idKey] as unknown as Id;

    try {
      const destroyRef = inject(DestroyRef, { optional: true });
      destroyRef?.onDestroy(() => {
        this.destroy();
      });
    } catch {
      // Usable outside an Angular injection context without automatic DestroyRef teardown
    }

    if (options.persistKey) {
      this._transport = resolveStorageTransport({
        ssrInMemory: true,
        allowOutsideInjectionContext: true,
      });
      this.initPersistence(options.persistKey, this.detectIsBrowser());
    }
  }

  /**
   * Tears down active storage listeners and cancels pending persistence writes.
   * Invoked automatically via `DestroyRef` when created in an Angular injection context.
   */
  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this._pendingPersist = null;
    this._unsubscribeOnChange?.();
    this._unsubscribeOnChange = null;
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
   * Returns whether an entity with the given ID exists in the store (O(1))
   */
  has(id: Id): boolean {
    return this._rawMap.has(id);
  }

  /**
   * Returns the entity for the given ID, or undefined if absent (O(1))
   */
  get(id: Id): Entity | undefined {
    return this._rawMap.get(id);
  }

  /**
   * Returns a derived reactive Signal containing entities matching the predicate
   */
  select<S extends Entity>(predicate: (entity: Entity) => entity is S): Signal<S[]>;
  select(predicate: (entity: Entity) => boolean): Signal<Entity[]>;
  select(predicate: (entity: Entity) => boolean): Signal<Entity[]> {
    return computed(() => this.list().filter(predicate));
  }

  /**
   * Saves or updates an entity by cloning and freezing it on write (Freeze-on-Write)
   */
  setOne(entity: Entity): void {
    const id = this._idResolver(entity);
    const secureEntity = Object.freeze({ ...entity });
    this.commitEntries([[id, secureEntity]]);
  }

  /**
   * Saves or updates multiple entities at once atomically and frozen
   */
  setMany(entities: ReadonlyArray<Entity>): void {
    if (entities.length === 0) return;

    const entries = entities.map(
      (entity) => [this._idResolver(entity), Object.freeze({ ...entity })] as const,
    );
    this.commitEntries(entries);
  }

  /**
   * Replaces the entire collection atomically with the provided entities
   */
  setAll(entities: ReadonlyArray<Entity>): void {
    const nextEntries = new Map<Id, Entity>();
    for (const entity of entities) {
      const id = this._idResolver(entity);
      nextEntries.set(id, Object.freeze({ ...entity }));
    }

    for (const [id, sig] of Array.from(this._entitySignals.entries())) {
      if (!nextEntries.has(id)) {
        sig.set(undefined);
        this._entitySignals.delete(id);
        this.detachSignal(id, sig);
      }
    }

    this._rawMap.clear();
    if (this._isRestoring) {
      this._clearedDuringRestore = true;
      this._dirtyIds.clear();
      this._deletedIds.clear();
    }

    this.commitEntries(nextEntries.entries());
  }

  /**
   * Updates an existing entity using a transformation function
   */
  update(id: Id, updater: (entity: Entity) => Entity): void {
    const current = this._rawMap.get(id);
    if (!current) return;

    const next = updater(current);
    this.assertUnchangedId(id, next, 'update');
    this.setOne(next);
  }

  /**
   * Updates multiple existing entities atomically with a single version bump and persistence write
   */
  updateMany(updates: ReadonlyArray<EntityUpdate<Id, Entity>>): void {
    this.applyStagedBatch(updates, 'updateMany', (current, { updater }) => updater(current));
  }

  /**
   * Applies a partial patch to an existing entity
   */
  patch(id: Id, partial: Partial<Entity>): void {
    const current = this._rawMap.get(id);
    if (!current) return;

    const next = { ...current, ...partial };
    this.assertUnchangedId(id, next, 'patch');
    this.setOne(next);
  }

  /**
   * Applies partial patches to multiple existing entities atomically with a single version bump and persistence write
   */
  patchMany(patches: ReadonlyArray<EntityPatch<Id, Entity>>): void {
    this.applyStagedBatch(patches, 'patchMany', (current, { changes }) => ({
      ...current,
      ...changes,
    }));
  }

  /**
   * Deletes an entity by its ID and cleans up its granular signal
   */
  deleteOne(id: Id): void {
    if (this._isRestoring) {
      this._deletedIds.add(id);
      this._dirtyIds.delete(id);
    }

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
   * Deletes multiple entities atomically with a single version bump and persistence write
   */
  deleteMany(ids: ReadonlyArray<Id>): void {
    if (ids.length === 0) return;

    let deleted = false;
    for (const id of ids) {
      if (this._isRestoring) {
        this._deletedIds.add(id);
        this._dirtyIds.delete(id);
      }

      if (!this._rawMap.has(id)) continue;

      this._rawMap.delete(id);
      deleted = true;

      const sig = this._entitySignals.get(id);
      if (sig) {
        sig.set(undefined);
        this._entitySignals.delete(id);
        this.detachSignal(id, sig);
      }
    }

    if (deleted) {
      this._version.update((v) => v + 1);
      this.triggerPersist();
    }
  }

  /**
   * Completely clears the Store and all its associated signals
   */
  clear(): void {
    if (this._isRestoring) {
      this._clearedDuringRestore = true;
      this._dirtyIds.clear();
      this._deletedIds.clear();
    }

    this._rawMap.clear();
    this._version.update((v) => v + 1);

    for (const [id, sig] of this._entitySignals.entries()) {
      sig.set(undefined);
      this.detachSignal(id, sig);
    }
    this._entitySignals.clear();

    this.triggerPersist();
  }

  private commitEntries(entries: Iterable<readonly [Id, Entity]>): void {
    for (const [id, secureEntity] of entries) {
      this._rawMap.set(id, secureEntity);
      this.markDirty(id);

      const sig = this.getOrPromoteSignal(id);
      if (sig) {
        sig.set(secureEntity);
      }
    }

    this._version.update((v) => v + 1);
    this.triggerPersist();
  }

  private applyStagedBatch<Item extends { readonly id: Id }>(
    items: ReadonlyArray<Item>,
    operation: string,
    transform: (current: Entity, item: Item) => Entity,
  ): void {
    if (items.length === 0) return;

    const staged = new Map<Id, Entity>();
    for (const item of items) {
      const current = staged.has(item.id) ? staged.get(item.id) : this._rawMap.get(item.id);
      if (!current) continue;

      const next = transform(current, item);
      this.assertUnchangedId(item.id, next, operation);
      staged.set(item.id, Object.freeze({ ...next }));
    }

    if (staged.size === 0) return;

    this.commitEntries(staged.entries());
  }

  private markDirty(id: Id): void {
    if (this._isRestoring) {
      this._dirtyIds.add(id);
      this._deletedIds.delete(id);
    }
  }

  private assertUnchangedId(expectedId: Id, nextEntity: Entity, operation: string): void {
    const nextId = this._idResolver(nextEntity);
    if (!sameId(nextId, expectedId)) {
      throw new Error(
        `[EntityStore] Cannot change entity ID during ${operation} (expected "${String(expectedId)}", received "${String(nextId)}"). Delete and re-insert instead.`,
      );
    }
  }

  private applyHydratedEntities(entities: ReadonlyArray<Entity>): void {
    let applied = false;
    for (const entity of entities) {
      const id = this._idResolver(entity);
      if (this._dirtyIds.has(id) || this._deletedIds.has(id)) {
        continue;
      }

      const secureEntity = Object.freeze({ ...entity });
      this._rawMap.set(id, secureEntity);
      applied = true;

      const sig = this.getOrPromoteSignal(id);
      if (sig) {
        sig.set(secureEntity);
      }
    }

    if (applied) {
      this._version.update((v) => v + 1);
    }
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

  private detectIsBrowser(): boolean {
    try {
      const platformId = inject(PLATFORM_ID, { optional: true });
      if (platformId !== null) {
        return isPlatformBrowser(platformId);
      }
    } catch {
      // Outside injection context; fall back to global window check
    }
    return typeof window !== 'undefined';
  }

  private getTransportOptions(): WorkerStorageSignalOptions<unknown> | undefined {
    const storageOpts = this.options.storageOptions;
    if (!storageOpts) {
      return undefined;
    }
    return toTransportOptions(storageOpts as unknown as WorkerStorageSignalOptions<unknown>);
  }

  private getOriginTransportOptions(): WorkerStorageSignalOptions<unknown> {
    const baseOpts = this.getTransportOptions();
    if (!baseOpts) {
      return { origin: this._origin };
    }
    return {
      ...baseOpts,
      origin: baseOpts.origin ?? this._origin,
    };
  }

  private filterValidEntities(
    items: readonly unknown[],
    prefixedKey: string,
  ): { validData: Entity[]; hadInvalid: boolean } {
    const validator = this.options.storageOptions?.validator;
    if (!validator) {
      return { validData: items as Entity[], hadInvalid: false };
    }

    const validData = items.filter((item): item is Entity => {
      const isValid = validator(item);
      if (!isValid) {
        this._logger.warn(
          `[EntityStore] Schema drift detected for item in store: ${prefixedKey}. Filtering out.`,
        );
      }
      return isValid;
    });

    return { validData, hadInvalid: validData.length !== items.length };
  }

  private _incomingChangeSeq = 0;

  private clearAllForIncomingRemoval(): void {
    this._error.set(null);
    if (this._isRestoring) {
      this._receivedRemoteChangeDuringRestore = true;
      if (this._clearedDuringRestore) {
        return;
      }
      let changed = false;
      for (const id of Array.from(this._rawMap.keys())) {
        if (this._dirtyIds.has(id)) continue;
        this._rawMap.delete(id);
        changed = true;
        const sig = this._entitySignals.get(id);
        if (sig) {
          sig.set(undefined);
          this._entitySignals.delete(id);
          this.detachSignal(id, sig);
        }
      }
      if (changed) {
        this._version.update((v) => v + 1);
      }
      return;
    }

    if (this._rawMap.size === 0 && this._entitySignals.size === 0) {
      return;
    }

    this._rawMap.clear();
    for (const [id, sig] of this._entitySignals.entries()) {
      sig.set(undefined);
      this.detachSignal(id, sig);
    }
    this._entitySignals.clear();
    this._version.update((v) => v + 1);
  }

  private getCodecOptions(): WorkerStorageSignalOptions<Entity[]> {
    const storageOpts = this.options.storageOptions;
    return {
      serializer: storageOpts?.serializer,
      ttl: storageOpts?.ttl,
      version: storageOpts?.version,
      migrate: storageOpts?.migrate,
    };
  }

  private applyReconciledPayload(
    result: ResolvedStoragePayload<Entity[]>,
    prefixedKey: string,
  ): void {
    if (this._destroyed) return;

    const storageOpts = this.options.storageOptions;

    if (result.deleted) {
      this.clearAllForIncomingRemoval();
      return;
    }

    if (result.expired) {
      this.clearAllForIncomingRemoval();
      if (this._transport) {
        void this._transport.delete(prefixedKey, this.getOriginTransportOptions()).catch((err) => {
          this._logger.warn(
            `[EntityStore] Error deleting expired key for store: ${prefixedKey}.`,
            err,
          );
        });
      }
      return;
    }

    if (!result.valid) {
      if (result.error instanceof StorageMigrationError && result.error.code === 'DECODE_FAILED') {
        const cause = result.error.cause;
        const errorObj = cause instanceof Error ? cause : new Error(String(cause));
        this._error.set(errorObj);
        this._logger.warn(
          `[EntityStore] Failed to decode cross-tab payload for store: ${prefixedKey}.`,
        );
        return;
      }
      const errorObj =
        result.error ??
        new Error(`[EntityStore] Failed to decode cross-tab payload for store: ${prefixedKey}.`);
      this._error.set(errorObj);
      this._logger.warn(errorObj.message);
      return;
    }

    const decoded = result.value;
    if (!Array.isArray(decoded)) {
      if (result.migrated) {
        const validationErr = new StorageMigrationError(
          'VALIDATION_FAILED',
          `[EntityStore] Migrated cross-tab payload for store: ${prefixedKey} is not an array.`,
          { key: prefixedKey, toVersion: storageOpts?.version },
        );
        this._error.set(validationErr);
        this._logger.warn(validationErr.message);
      } else {
        this._logger.warn(
          `[EntityStore] Invalid cross-tab payload for store: ${prefixedKey}. Expected an array.`,
        );
      }
      return;
    }

    const { validData, hadInvalid } = this.filterValidEntities(decoded, prefixedKey);
    if (result.migrated && hadInvalid) {
      const validationErr = new StorageMigrationError(
        'VALIDATION_FAILED',
        `[EntityStore] Migrated cross-tab entities failed validation for store: ${prefixedKey}.`,
        { key: prefixedKey, toVersion: storageOpts?.version },
      );
      this._error.set(validationErr);
      this._logger.warn(validationErr.message);
      return;
    }

    this._error.set(null);

    if (result.migrated && this._transport) {
      const payload = encodeForTransport(validData, storageOpts?.serializer, storageOpts);
      void this._transport
        .write(prefixedKey, payload, this.getOriginTransportOptions())
        .catch((err) => {
          this._logger.warn(
            `[EntityStore] Error persisting migrated cross-tab payload for store: ${prefixedKey}.`,
            err,
          );
        });
    }

    const nextEntries = new Map<Id, Entity>();
    for (const entity of validData) {
      const id = this._idResolver(entity);
      nextEntries.set(id, Object.freeze({ ...entity }));
    }

    if (this._isRestoring) {
      this._receivedRemoteChangeDuringRestore = true;
      if (this._clearedDuringRestore) {
        return;
      }

      let changed = false;
      for (const id of Array.from(this._rawMap.keys())) {
        if (this._dirtyIds.has(id) || nextEntries.has(id)) continue;
        this._rawMap.delete(id);
        changed = true;
        const sig = this._entitySignals.get(id);
        if (sig) {
          sig.set(undefined);
          this._entitySignals.delete(id);
          this.detachSignal(id, sig);
        }
      }

      for (const [id, secureEntity] of nextEntries.entries()) {
        if (this._dirtyIds.has(id) || this._deletedIds.has(id)) {
          continue;
        }
        this._rawMap.set(id, secureEntity);
        changed = true;
        const sig = this.getOrPromoteSignal(id);
        if (sig) {
          sig.set(secureEntity);
        }
      }

      if (changed) {
        this._version.update((v) => v + 1);
      }
      return;
    }

    for (const [id, sig] of Array.from(this._entitySignals.entries())) {
      if (!nextEntries.has(id)) {
        sig.set(undefined);
        this._entitySignals.delete(id);
        this.detachSignal(id, sig);
      }
    }

    this._rawMap.clear();
    for (const [id, secureEntity] of nextEntries.entries()) {
      this._rawMap.set(id, secureEntity);
      const sig = this.getOrPromoteSignal(id);
      if (sig) {
        sig.set(secureEntity);
      }
    }

    this._version.update((v) => v + 1);
  }

  private reconcileIncomingChange(raw: unknown, prefixedKey: string): void {
    if (this._destroyed) return;

    const seq = ++this._incomingChangeSeq;
    const resolved = resolveStoragePayloadSyncOrAsync<Entity[]>(raw, [], this.getCodecOptions(), {
      key: prefixedKey,
      tag: 'EntityStore',
    });

    if (resolved instanceof Promise) {
      void resolved.then((asyncResult) => {
        if (this._destroyed || seq !== this._incomingChangeSeq) {
          return;
        }
        this.applyReconciledPayload(asyncResult, prefixedKey);
      });
      return;
    }

    this.applyReconciledPayload(resolved, prefixedKey);
  }

  private initPersistence(key: string, isBrowser: boolean): void {
    const transport = this._transport;
    if (!transport) return;

    this._isRestoring = true;
    this._isLoading.set(true);
    this._isHydrated.set(false);
    this._error.set(null);

    const storageOpts = this.options.storageOptions;
    const prefixedKey = applyStorageKeyPrefix(key, storageOpts?.prefix);
    const transportOpts = this.getTransportOptions();
    const originTransportOpts = this.getOriginTransportOptions();
    let needsRepair = false;

    if (
      shouldEnableCrossTabSync(storageOpts?.storageType, storageOpts?.crossTabSync, isBrowser) &&
      transport.onChange
    ) {
      this._unsubscribeOnChange = transport.onChange<unknown>(
        prefixedKey,
        (raw) => this.reconcileIncomingChange(raw, prefixedKey),
        originTransportOpts,
      );
    }

    transport
      .read<unknown>(prefixedKey, transportOpts)
      .then(async (raw) => {
        if (this._destroyed) return;

        this._error.set(null);

        if (raw !== undefined) {
          const result = await resolveStoragePayload<Entity[]>(raw, [], this.getCodecOptions(), {
            key: prefixedKey,
            tag: 'EntityStore',
          });
          if (this._destroyed) return;

          if (result.expired) {
            this._error.set(null);
            await transport.delete(prefixedKey, originTransportOpts).catch((err) => {
              this._logger.warn(
                `[EntityStore] Error deleting expired key for store: ${prefixedKey}.`,
                err,
              );
            });
            return;
          }

          if (!result.valid) {
            const errorObj =
              result.error ??
              new Error(`[EntityStore] Failed to decode persisted entities for: ${prefixedKey}.`);
            this._error.set(errorObj);
            this._logger.warn(errorObj.message);
            return;
          }

          const data = result.value;
          if (Array.isArray(data)) {
            const { validData, hadInvalid } = this.filterValidEntities(data, prefixedKey);
            if (result.migrated && hadInvalid) {
              const validationErr = new StorageMigrationError(
                'VALIDATION_FAILED',
                `[EntityStore] Migrated entities failed validation for store: ${prefixedKey}.`,
                { key: prefixedKey, toVersion: storageOpts?.version },
              );
              this._error.set(validationErr);
              this._logger.warn(validationErr.message);
              return;
            }
            needsRepair = hadInvalid || result.migrated;

            if (!this._clearedDuringRestore && !this._receivedRemoteChangeDuringRestore) {
              this.applyHydratedEntities(validData);
            }
          } else if (result.migrated) {
            const validationErr = new StorageMigrationError(
              'VALIDATION_FAILED',
              `[EntityStore] Migrated payload for store: ${prefixedKey} is not an array.`,
              { key: prefixedKey, toVersion: storageOpts?.version },
            );
            this._error.set(validationErr);
            this._logger.warn(validationErr.message);
          }
        }
      })
      .catch((err) => {
        if (this._destroyed) return;
        const errorObj = err instanceof Error ? err : new Error(String(err));
        this._error.set(errorObj);
        this._logger.error(`[EntityStore] Error loading persisted entities:`, err);
      })
      .finally(() => {
        if (this._destroyed) return;

        const hadMutations =
          this._clearedDuringRestore || this._dirtyIds.size > 0 || this._deletedIds.size > 0;

        this._dirtyIds.clear();
        this._deletedIds.clear();
        this._clearedDuringRestore = false;
        this._receivedRemoteChangeDuringRestore = false;
        this._isRestoring = false;
        this._isLoading.set(false);
        this._isHydrated.set(true);

        if (hadMutations || needsRepair) {
          this.triggerPersist();
        }
      });
  }

  private triggerPersist(): void {
    if (
      this._destroyed ||
      this._isRestoring ||
      !this.options.persistKey ||
      !this._transport ||
      this._pendingPersist
    ) {
      return;
    }

    // Debounce persistence to the next microtask to batch multiple sync writes
    const pending = Promise.resolve().then(() => {
      if (this._pendingPersist === pending) {
        this._pendingPersist = null;
      }
      if (this._destroyed || !this.options.persistKey || !this._transport) return;

      const storageOpts = this.options.storageOptions;
      const prefixedKey = applyStorageKeyPrefix(this.options.persistKey, storageOpts?.prefix);
      const transportOpts = this.getOriginTransportOptions();
      const payload = encodeForTransport(this.list(), storageOpts?.serializer, storageOpts);

      this._transport
        .write(prefixedKey, payload, transportOpts)
        .then(() => {
          if (!this._destroyed) {
            this._error.set(null);
          }
        })
        .catch((err) => {
          if (!this._destroyed) {
            const errorObj = err instanceof Error ? err : new Error(String(err));
            this._error.set(errorObj);
            this._logger.error(`[EntityStore] Error saving persisted entities:`, err);
          }
        });
    });

    this._pendingPersist = pending;
  }
}

export function injectEntityStore<Id, Entity>(
  options: EntityStoreOptions<Id, Entity>,
  injectOptions?: InjectEntityStoreOptions,
): EntityStore<Id, Entity> {
  const injector = injectOptions?.injector;
  if (injector) {
    return runInInjectionContext(injector, () => new EntityStore<Id, Entity>(options));
  }
  assertInInjectionContext(injectEntityStore);
  return new EntityStore<Id, Entity>(options);
}
