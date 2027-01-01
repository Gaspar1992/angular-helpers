import type { ServiceDoc } from '../../models/doc-meta.model';

export const CORE_STATE_SERVICES: ServiceDoc[] = [
  {
    id: 'signal-state',
    name: 'signalState',
    symbolKind: 'function',
    description:
      'Creates a lightweight, deeply reactive readonly state container (`SignalState<T>`) exposing nested `DeepSignal` properties for plain object trees. Updates are applied immutably and atomically via `patchState`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/state',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'state',
    ssrSupport: 'ssr-safe',
    related: ['patch-state', 'with-storage-sync', 'select-signal'],
    notes: [
      'Imported from the tree-shakable @angular-helpers/core/state secondary entry point.',
      'Every nested plain-object property is lazily exposed as a fine-grained readonly Signal (e.g. state.pagination.page()).',
      'Keeps state readonly to direct callers; mutate only through patchState(state, ...) or synchronize with withStorageSync(state, ...).',
      'Pairs with getState(state) for untracked snapshots, watchState(state, listener, options?) for reactive effect-based watching, and withDevtools(state, options) for Redux DevTools inspection.',
      'Requires no injection context and is fully zoneless and SSR safe.',
    ],
    methods: [
      {
        name: 'signalState',
        signature: 'signalState<T extends object>(initialState: T): SignalState<T>',
        description:
          'Creates a deeply reactive readonly SignalState container from an initial plain state object.',
        returns: 'SignalState<T>',
      },
      {
        name: 'getState',
        signature: 'getState<T extends object>(state: WritableStateSource<T>): T',
        description:
          'Returns an untracked snapshot of the current state without registering a reactive dependency.',
        returns: 'T',
      },
      {
        name: 'watchState',
        signature:
          'watchState<T extends object>(state: WritableStateSource<T>, callback: (state: T) => void, options?: WatchStateOptions): WatchStateRef',
        description:
          'Observes state updates via an Angular effect() with automatic DestroyRef cleanup and a manual destroy() handle.',
        returns: 'WatchStateRef',
      },
      {
        name: 'withDevtools',
        signature:
          'withDevtools<T extends object>(state: WritableStateSource<T>, options: DevtoolsOptions<T>): DevtoolsRef',
        description:
          'Connects a WritableStateSource to the browser Redux DevTools extension with time-travel support and SSR no-op safety.',
        returns: 'DevtoolsRef',
      },
    ],
    example: `import { Component } from '@angular/core';
import { patchState, signalState } from '@angular-helpers/core/state';

interface FilterState {
  query: string;
  pagination: { page: number; pageSize: number };
}

@Component({
  selector: 'app-signal-state-demo',
  template: \`
    <p>Query: {{ state.query() || '(empty)' }} (page {{ state.pagination.page() }})</p>
    <button (click)="setQuery('angular')">Filter "angular"</button>
  \`,
})
export class SignalStateDemoComponent {
  protected readonly state = signalState<FilterState>({
    query: '',
    pagination: { page: 1, pageSize: 25 },
  });

  setQuery(query: string): void {
    patchState(this.state, { query }, (s) => ({
      pagination: { ...s.pagination, page: 1 },
    }));
  }
}`,
  },
  {
    id: 'patch-state',
    name: 'patchState',
    symbolKind: 'function',
    description:
      'Applies one or more partial state objects or pure updater functions to a `SignalState` immutably and atomically in a single signal update.',
    scope: 'provided',
    importPath: '@angular-helpers/core/state',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'state',
    ssrSupport: 'ssr-safe',
    related: ['signal-state', 'with-storage-sync'],
    notes: [
      'Imported from @angular-helpers/core/state.',
      'Accepts any sequence of Partial<T> objects and (state: T) => Partial<T> updater functions.',
      'Skips emitting a new state reference if no updaters are provided or all patched values are Object.is-equal to the current state.',
      'Multiple updaters are folded sequentially within a single atomic signal update.',
      'Pairs with normalized entity helpers (available in @angular-helpers/core@next: initialEntityState, entityConfig, addEntity, addEntities, setEntity, setAllEntities, updateEntity, updateEntities, upsertEntity, upsertEntities, removeEntity, removeEntities, removeAllEntities) and derived selectors (selectEntities, selectEntityCount, selectEntityById).',
      'Pairs with async call-state helpers (available in @angular-helpers/core@next: callStateConfig, initialCallState, setPending, setFulfilled, setError, resetCallState) and derived selectors (selectIsPending, selectIsFulfilled, selectCallStateError, selectHasError).',
    ],
    methods: [
      {
        name: 'patchState',
        signature:
          'patchState<T extends object>(state: WritableStateSource<T>, ...updaters: ReadonlyArray<StateUpdater<T>>): void',
        description:
          'Applies one or more partial objects or updater functions to a SignalState in a single atomic update.',
        returns: 'void',
      },
      {
        name: 'initialEntityState',
        signature:
          'initialEntityState<Entity, Collection extends string>(config?: EntityConfig<Entity, Collection>): EntityState<Entity> | NamedEntityState<Entity, Collection>',
        description:
          'Creates an empty normalized entity state ({ entityMap: {}, ids: [] }) or its named-collection equivalent.',
        returns: 'EntityState<Entity> | NamedEntityState<Entity, Collection>',
      },
      {
        name: 'entityConfig',
        signature:
          'entityConfig<Entity, Collection extends string>(config: EntityConfig<Entity, Collection>): EntityConfig<Entity, Collection>',
        description:
          'Defines a reusable entity configuration with optional custom selectId, named collection prefix, and/or sortComparer.',
        returns: 'EntityConfig<Entity, Collection>',
      },
      {
        name: 'addEntity / addEntities',
        signature:
          'addEntity(entity, config?) | addEntities(entities, config?): PartialStateUpdater<EntityState<Entity>>',
        description:
          'Adds one or more entities to the collection, skipping any IDs that already exist.',
        returns: 'PartialStateUpdater<EntityState<Entity>>',
      },
      {
        name: 'setEntity / setAllEntities',
        signature:
          'setEntity(entity, config?) | setAllEntities(entities, config?): PartialStateUpdater<EntityState<Entity>>',
        description:
          'Inserts or replaces a single entity, or replaces the entire entity collection atomically.',
        returns: 'PartialStateUpdater<EntityState<Entity>>',
      },
      {
        name: 'updateEntity / updateEntities',
        signature:
          'updateEntity(update, config?) | updateEntities(update, config?): PartialStateUpdater<EntityState<Entity>>',
        description:
          'Partially updates one or more existing entities by ID, ID list, predicate, or update array.',
        returns: 'PartialStateUpdater<EntityState<Entity>>',
      },
      {
        name: 'upsertEntity / upsertEntities',
        signature:
          'upsertEntity(entity, config?) | upsertEntities(entities, config?): PartialStateUpdater<EntityState<Entity>>',
        description:
          'Inserts missing entities or shallow-merges changes into existing entities with no-op reference stability.',
        returns: 'PartialStateUpdater<EntityState<Entity>>',
      },
      {
        name: 'removeEntity / removeEntities / removeAllEntities',
        signature:
          'removeEntity(id, config?) | removeEntities(idsOrPredicate, config?) | removeAllEntities(config?): PartialStateUpdater<EntityState<Entity>>',
        description: 'Removes one, multiple, or all entities from the collection immutably.',
        returns: 'PartialStateUpdater<EntityState<Entity>>',
      },
      {
        name: 'selectEntities / selectEntityCount / selectEntityById',
        signature:
          'selectEntities(state, config?) | selectEntityCount(state, config?) | selectEntityById(state, id, config?)',
        description:
          'Derived computed() signal helpers reading the ordered entity array, total count, and single-item lookup.',
        returns: 'Signal<Entity[]> | Signal<number> | Signal<Entity | undefined>',
      },
      {
        name: 'callStateConfig',
        signature:
          'callStateConfig<Collection extends string>(config: CallStateConfig<Collection>): CallStateConfig<Collection>',
        description:
          'Defines a reusable named call-state configuration targeting ${Collection}CallState so multiple async lifecycles can coexist in one SignalState.',
        returns: 'CallStateConfig<Collection>',
      },
      {
        name: 'initialCallState',
        signature:
          'initialCallState<E = string, Collection extends string = string>(config?: CallStateConfig<Collection>): CallStateSlice<E> | NamedCallStateSlice<Collection, E>',
        description:
          "Creates an initial call-state slice ({ callState: 'idle' }) or named equivalent ({ [collection]CallState: 'idle' }) for tracking async operation status.",
        returns: 'CallStateSlice<E> | NamedCallStateSlice<Collection, E>',
      },
      {
        name: 'setPending / setFulfilled / setError / resetCallState',
        signature:
          'setPending(config?) | setFulfilled(config?) | setError<E>(error: E, config?) | resetCallState(config?)',
        description:
          'Pure PartialStateUpdater helpers transitioning default or named callState between idle, pending, fulfilled, and error.',
        returns: 'PartialStateUpdater<CallStateSlice<E> | NamedCallStateSlice<Collection, E>>',
      },
      {
        name: 'selectIsPending / selectIsFulfilled / selectCallStateError / selectHasError',
        signature:
          'selectIsPending(state, config?) | selectIsFulfilled(state, config?) | selectCallStateError(state, config?) | selectHasError(state, config?)',
        description:
          'Fine-grained computed() selectors reading pending, fulfilled, error payload, and error presence from default or named callState.',
        returns: 'Signal<boolean> | Signal<E | null>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { patchState, signalState } from '@angular-helpers/core/state';

@Component({
  selector: 'app-patch-state-demo',
  template: \`
    <p>{{ counterState.label() }}: {{ counterState.count() }}</p>
    <button (click)="increment()">Increment</button>
  \`,
})
export class PatchStateDemoComponent {
  protected readonly counterState = signalState({ count: 0, label: 'Clicks' });

  increment(): void {
    patchState(
      this.counterState,
      { label: 'Total Clicks' },
      (state) => ({ count: state.count + 1 }),
    );
  }
}`,
  },
  {
    id: 'with-storage-sync',
    name: 'withStorageSync',
    symbolKind: 'function',
    description:
      'Hydrates a `SignalState` from a synchronous storage adapter on initialization and automatically persists subsequent state updates via an Angular `effect()`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/state',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'state',
    ssrSupport: 'ssr-safe',
    related: ['signal-state', 'patch-state', 'storage/inject-storage-signal'],
    notes: [
      'Imported from @angular-helpers/core/state (withAsyncStorageSync and deepMergeState require @angular-helpers/core@next).',
      'Defaults to globalThis.localStorage in browser environments; accepts any synchronous StateStorageAdapter ({ getItem, setItem, removeItem? }) or lazy factory.',
      'For AsyncStateStorageAdapter, StateStorageTransport, or lazy async storage factories, use withAsyncStorageSync instead (the async overload on withStorageSync is deprecated).',
      'SSR safe: when running on the server, storage is never touched and a no-op StorageSyncRef is returned with isHydrated() permanently false.',
      'Supports versioned schema migrations (version, migrate — sync or async in withAsyncStorageSync), treating legacy unversioned payloads as version 0 and reporting migration issues via onError(error, "migrate").',
      'Supports custom merge(persistedState, currentState) or the exported deepMergeState helper to preserve nested default properties during hydration.',
      'Supports select (persist a subset of state), custom serialize/deserialize, skipHydration, onRehydrateStorage lifecycle hooks, onError, and explicit injector options.',
    ],
    methods: [
      {
        name: 'isHydrated',
        signature: 'isHydrated: Signal<boolean>',
        description:
          'Readonly signal indicating whether hydration has settled. Starts as false, flips to true after sync or async hydration completes, and remains false under SSR or when skipHydration is true until hydrate() runs.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'hydrate',
        signature: 'hydrate(): boolean | Promise<boolean>',
        description:
          'Re-hydrates the SignalState from storage, running version migrations and custom merge when configured. Returns true (or resolves to true) if a valid plain-object payload was loaded.',
        returns: 'boolean | Promise<boolean>',
      },
      {
        name: 'persist',
        signature: 'persist(): boolean | Promise<boolean>',
        description:
          'Persists the current state to storage immediately. Returns true (or resolves to true) if the write succeeded.',
        returns: 'boolean | Promise<boolean>',
      },
      {
        name: 'clear',
        signature: 'clear(): void | Promise<void>',
        description:
          'Removes the persisted key from storage if the configured adapter implements removeItem (or delete on StateStorageTransport).',
        returns: 'void | Promise<void>',
      },
      {
        name: 'destroy',
        signature: 'destroy(): void',
        description:
          'Stops the automatic persistence effect and cancels pending hydration updates.',
        returns: 'void',
      },
      {
        name: 'deepMergeState',
        signature: 'deepMergeState<T extends object>(persistedState: unknown, currentState: T): T',
        description:
          'Tree-shakable deep merge helper that recursively combines nested plain-object fields from persistedState with currentState defaults.',
        returns: 'T',
      },
      {
        name: 'withStorageSync (async overload)',
        signature:
          'withStorageSync<T extends object>(state: WritableStateSource<T>, options: AsyncStorageSyncOptions<T>): AsyncStorageSyncRef',
        description:
          'Legacy overload accepting AsyncStateStorageAdapter, StateStorageTransport, or lazy async storage factories.',
        returns: 'AsyncStorageSyncRef',
        deprecated: {
          message:
            'Calling `withStorageSync` with asynchronous adapters cannot reliably detect lazy async factories or plain Promise adapters during SSR. Use `withAsyncStorageSync` instead.',
          replacement: 'withAsyncStorageSync',
        },
      },
    ],
    example: `import { Component } from '@angular/core';
import {
  deepMergeState,
  patchState,
  signalState,
  withStorageSync,
} from '@angular-helpers/core/state';

@Component({
  selector: 'app-storage-sync-demo',
  template: \`
    <p>Theme: {{ state.theme() }} · Page size: {{ state.layout.pageSize() }}</p>
    <button (click)="toggleTheme()">Toggle Theme</button>
  \`,
})
export class StorageSyncDemoComponent {
  protected readonly state = signalState({
    theme: 'light' as 'light' | 'dark',
    layout: { sidebarOpen: true, pageSize: 25 },
  });

  protected readonly sync = withStorageSync(this.state, {
    key: 'app:preferences',
    version: 2,
    migrate: (persisted, fromVersion) => {
      const legacy = persisted as { darkMode?: boolean };
      return fromVersion === 0
        ? { theme: legacy.darkMode ? ('dark' as const) : ('light' as const) }
        : (persisted as Partial<ReturnType<typeof this.state>>);
    },
    merge: deepMergeState,
    onRehydrateStorage: () => (_state, err) => {
      if (err) console.warn('Rehydration failed:', err);
    },
    onError: (err, op) => console.warn(\`Storage sync \${op} failed:\`, err),
  });

  readonly isHydrated = this.sync.isHydrated;

  toggleTheme(): void {
    patchState(this.state, (s) => ({
      theme: s.theme === 'light' ? ('dark' as const) : ('light' as const),
    }));
  }
}`,
  },
  {
    id: 'with-async-storage-sync',
    name: 'withAsyncStorageSync',
    symbolKind: 'function',
    description:
      'Hydrates a `SignalState` from an `AsyncStateStorageAdapter`, `StateStorageTransport`, or lazy async storage factory on initialization and automatically persists subsequent state updates via an Angular `effect()`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/state',
    releaseChannel: 'next',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'state',
    notes: [
      'Requires @angular-helpers/core@next (22.11.0-next.1); not included in @angular-helpers/core@22.10.0 (latest).',
      'Imported from @angular-helpers/core/state.',
      'Accepts AsyncStorageSyncOptions<T> with a required storage property supporting AsyncStateStorageAdapter ({ getItem, setItem, removeItem? } returning Promises), StateStorageTransport ({ read, write, delete? }), or a lazy factory returning either.',
      'Always returns an AsyncStorageSyncRef whose hydrate(), persist(), and clear() methods return Promises — including under SSR and when adapters return null or throw synchronously in the browser.',
      'SSR no-op behavior: when running on the server, lazy storage factories are never invoked, storage is never touched, and a no-op AsyncStorageSyncRef (hydrate/persist resolve to false, clear resolves to void, destroy is a no-op) is returned.',
      'Supports select (persist a subset of state), custom serialize/deserialize, onError(error, operation), and explicit injector options.',
    ],
    methods: [
      {
        name: 'withAsyncStorageSync',
        signature:
          'withAsyncStorageSync<T extends object>(state: WritableStateSource<T>, options: AsyncStorageSyncOptions<T>): AsyncStorageSyncRef',
        description:
          'Connects a SignalState to an asynchronous storage adapter, StateStorageTransport, or lazy async factory with deterministic Promise semantics.',
        returns: 'AsyncStorageSyncRef',
      },
      {
        name: 'hydrate',
        signature: 'hydrate(): Promise<boolean>',
        description:
          'Re-hydrates the SignalState from async storage. Resolves to true if a valid plain-object payload was loaded, or false under SSR / error / stale hydration.',
        returns: 'Promise<boolean>',
      },
      {
        name: 'persist',
        signature: 'persist(): Promise<boolean>',
        description:
          'Persists the current state to async storage immediately. Resolves to true if the write succeeded, or false under SSR / error.',
        returns: 'Promise<boolean>',
      },
      {
        name: 'clear',
        signature: 'clear(): Promise<void>',
        description:
          'Removes the persisted key from async storage via removeItem() or delete() when implemented by the adapter/transport.',
        returns: 'Promise<void>',
      },
      {
        name: 'destroy',
        signature: 'destroy(): void',
        description:
          'Stops the automatic persistence effect and cancels any pending async hydration updates.',
        returns: 'void',
      },
    ],
    example: `import { Injectable } from '@angular/core';
import {
  signalState,
  patchState,
  withAsyncStorageSync,
  type AsyncStateStorageAdapter,
} from '@angular-helpers/core/state';

@Injectable({ providedIn: 'root' })
export class PreferencesStore {
  private readonly asyncStorage: AsyncStateStorageAdapter = {
    async getItem(key) {
      return localStorage.getItem(key);
    },
    async setItem(key, value) {
      localStorage.setItem(key, value);
    },
    async removeItem(key) {
      localStorage.removeItem(key);
    },
  };

  readonly state = signalState({ theme: 'light' as 'light' | 'dark', pageSize: 25 });

  readonly sync = withAsyncStorageSync(this.state, {
    key: 'app:preferences',
    storage: () => this.asyncStorage,
    select: (s) => ({ theme: s.theme, pageSize: s.pageSize }),
    onError: (err, op) => console.warn(\`Async storage sync \${op} failed:\`, err),
  });

  async reset(): Promise<void> {
    await this.sync.clear();
    patchState(this.state, { theme: 'light', pageSize: 25 });
  }
}`,
  },
  {
    id: 'with-transfer-state',
    name: 'withTransferState',
    symbolKind: 'function',
    description:
      'Transfers selected `signalState` slices from SSR to the browser via Angular `TransferState`, hydrating synchronously on the client before `withStorageSync` reconciles client storage.',
    scope: 'provided',
    importPath: '@angular-helpers/core/state',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'state',
    ssrSupport: 'ssr-safe',
    related: ['signal-state', 'with-storage-sync', 'transfer-state-signal'],
    notes: [
      'Imported from the tree-shakable @angular-helpers/core/state secondary entry point.',
      'On the server, serializes the current state (or select(state) slice) into TransferState immediately and keeps it synchronized whenever patchState updates the store.',
      'In the browser, hydrates the store synchronously during initialization and removes the consumed TransferState key by default (removeOnRead: true).',
      'Supports custom merge (e.g. deepMergeState), serialize, and deserialize hooks, and falls back safely without throwing when TransferState is absent.',
    ],
    methods: [
      {
        name: 'withTransferState',
        signature:
          'withTransferState<T extends object, TSerialized = Partial<T>>(state: WritableStateSource<T>, keyOrOptions: string | TransferStateSyncOptions<T, TSerialized>): TransferStateRef',
        description:
          'Connects a SignalState to Angular TransferState for SSR serialization and synchronous browser hydration.',
        returns: 'TransferStateRef',
      },
      {
        name: 'serialize',
        signature: 'serialize(): boolean',
        description:
          'Manually serializes and writes the current state (or selected slice) to TransferState on the server.',
        returns: 'boolean',
      },
      {
        name: 'hydrate',
        signature: 'hydrate(): boolean',
        description: 'Manually hydrates state from TransferState in the browser.',
        returns: 'boolean',
      },
      {
        name: 'destroy',
        signature: 'destroy(): void',
        description: 'Stops automatic server-side synchronization (effect()).',
        returns: 'void',
      },
    ],
    example: `import { Injectable } from '@angular/core';
import { signalState, withStorageSync, withTransferState } from '@angular-helpers/core/state';

interface AppState {
  user: string | null;
  theme: 'light' | 'dark';
}

@Injectable({ providedIn: 'root' })
export class AppStore {
  readonly state = signalState<AppState>({ user: null, theme: 'light' });

  readonly transfer = withTransferState(this.state, {
    key: 'app:state',
    select: (s) => ({ user: s.user }),
  });

  readonly storage = withStorageSync(this.state, {
    key: 'app:prefs',
    select: (s) => ({ theme: s.theme }),
  });
}`,
  },
];
