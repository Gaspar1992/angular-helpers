import type { ServiceDoc } from '../models/doc-meta.model';

export const YJS_SERVICES: ServiceDoc[] = [
  {
    id: 'yjs-signal',
    name: 'yjsSignal',
    symbolKind: 'function',
    description:
      'Creates a bidirectional Angular WritableSignal synchronized with Yjs CRDT types (Y.Map, Y.Array, Y.Text). Features non-destructive delta reconciliation, recursive nested CRDT structure preservation, key-level mapping, and configurable batching. Fully interoperable as a model driver for Angular Signal Forms (@angular/forms/signals).',
    scope: 'provided',
    importPath: '@angular-helpers/yjs',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    category: 'realtime-crdt',
    ssrSupport: 'ssr-safe',
    related: ['inject-yjs-undo-manager', 'yjs-provider', 'yjs-text-directive'],
    notes: [
      'Bidirectional synchronization between Angular WritableSignal and Yjs CRDT types.',
      'Supports Y.Map, Y.Array, and Y.Text with non-destructive delta reconciliation.',
      'Preserves recursive nested CRDT instances (sub-maps, sub-arrays, sub-texts) instead of flattening them to plain JSON.',
      'Supports batching strategies: "none", "microtask" (consolidates bursts via queueMicrotask), "animationFrame", or debounced number in ms.',
      'Works natively as the model signal for Angular v21/v22 Signal Forms via form(yjsModel, schema).',
      'Prevents recursive feedback loops by matching transaction origin.',
      'Automatically unbinds observers on component/service DestroyRef.',
    ],
    methods: [],
    fnVersion: {
      name: 'yjsSignal',
      importPath: '@angular-helpers/yjs',
      returnType: 'WritableSignal<T>',
      description:
        'Creates a bidirectional Angular WritableSignal synchronized with Yjs CRDT types (Y.Map, Y.Array, Y.Text).',
      fields: [
        {
          name: 'sharedType',
          type: 'Y.Map<any> | Y.Array<any> | Y.Text',
          description: 'The target Yjs shared type instance to synchronize.',
        },
        {
          name: 'options?',
          type: 'YjsSignalOptions<T>',
          description:
            'Options specifying key (for Y.Map), initialValue, batching ("none" | "microtask" | "animationFrame" | number), destroyRef, and origin.',
        },
      ],
      example: `import { Component, inject } from '@angular/core';
import { form, required, FormField } from '@angular/forms/signals';
import { yjsSignal, YjsDocService, YjsTextDirective } from '@angular-helpers/yjs';

interface ProjectSettings {
  title: string;
  visibility: 'public' | 'private';
}

@Component({
  selector: 'app-yjs-signal-demo',
  imports: [FormField, YjsTextDirective],
  template: \`
    <form class="space-y-4">
      <!-- 1. Angular Signal Forms powered directly by yjsSignal model -->
      <div>
        <label class="font-bold">Project Title</label>
        <input [control]="projectForm.title" class="input input-bordered w-full" />
      </div>

      <!-- 2. High-throughput collaborative stream with microtask batching -->
      <div>
        <label class="font-bold">Collaborative Body</label>
        <textarea [yjsText]="bodyText" class="textarea textarea-bordered w-full"></textarea>
      </div>
    </form>
  \`
})
export class YjsSignalDemoComponent {
  private readonly yjs = inject(YjsDocService);
  private readonly yMap = this.yjs.doc.getMap('settings');
  protected readonly bodyText = this.yjs.doc.getText('body');

  // WritableSignal model powering the Signal Form directly
  private readonly model = yjsSignal<ProjectSettings>(this.yMap, {
    initialValue: { title: 'Untitled Project', visibility: 'public' },
    batching: 'microtask',
  });

  protected readonly projectForm = form(this.model, (f) => {
    required(f.title);
  });
}`,
    },
    example: `import { Component, inject } from '@angular/core';
import { yjsSignal, YjsDocService } from '@angular-helpers/yjs';

@Component({
  selector: 'app-yjs-demo',
  template: \`
    <div class="p-4 border rounded-xl">
      <h3 class="font-bold text-lg mb-2">Collaborative Notes</h3>
      <input
        type="text"
        [value]="title()"
        (input)="title.set($any($event.target).value)"
        class="input input-bordered w-full"
      />
    </div>
  \`
})
export class YjsDemoComponent {
  private yjs = inject(YjsDocService);
  private yMap = this.yjs.doc.getMap('settings');

  // Title signal automatically synced with Y.Map 'title' property
  protected title = yjsSignal<string>(this.yMap, {
    key: 'title',
    initialValue: 'Untitled Document',
    batching: 'microtask',
  });
}`,
  },
  {
    id: 'inject-yjs-undo-manager',
    name: 'injectYjsUndoManager',
    symbolKind: 'function',
    description:
      'Creates a reactive Angular adapter for Yjs UndoManager. Accepts static Yjs types or reactive `YjsUndoReactiveInput` (`Signal<T> | (() => T)`) scopes for seamless room switching, exposes `canUndo`, `canRedo`, `isPaused`, and `undoManagerSignal` read-only Signals, and provides `pause()` / `resume()` batching to merge multi-step mutations into a single undo entry.',
    scope: 'provided',
    importPath: '@angular-helpers/yjs',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    category: 'realtime-crdt',
    ssrSupport: 'ssr-safe',
    related: ['yjs-signal', 'core/history-signal'],
    notes: [
      'Accepts static YjsUndoScope or reactive YjsUndoReactiveInput<YjsUndoScope | null | undefined> (Signal or getter) to automatically tear down and recreate the UndoManager when switching rooms or documents.',
      'Exposes reactive canUndo(), canRedo(), isPaused(), and undoManagerSignal() read-only Signals alongside the current undoManager getter.',
      'Use pause() and resume() to coalesce multiple mutations across async ticks or drag gestures into a single undo stack entry.',
      'By default tracks transactions originating from null, undefined, "yjs-signal", and "yjs-text-directive".',
      'SSR-safe: returns an inert YjsUndoRef with no-op methods and null undoManager when running on the server or when scope is nullish.',
    ],
    methods: [
      {
        name: 'canUndo',
        signature: 'readonly canUndo: Signal<boolean>',
        description: 'Read-only signal indicating whether an undo operation is available.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'canRedo',
        signature: 'readonly canRedo: Signal<boolean>',
        description: 'Read-only signal indicating whether a redo operation is available.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'isPaused',
        signature: 'readonly isPaused: Signal<boolean>',
        description:
          'Read-only signal indicating whether undo history stack splitting is currently paused via pause().',
        returns: 'Signal<boolean>',
      },
      {
        name: 'undoManagerSignal',
        signature: 'readonly undoManagerSignal: Signal<Y.UndoManager | null>',
        description:
          'Reactive signal holding the currently active Y.UndoManager instance, or null when scope is nullish or on SSR.',
        returns: 'Signal<Y.UndoManager | null>',
      },
      {
        name: 'undoManager',
        signature: 'readonly undoManager: Y.UndoManager | null',
        description:
          'Getter returning the underlying Y.UndoManager instance (or null when scope is nullish or during SSR).',
        returns: 'Y.UndoManager | null',
      },
      {
        name: 'undo',
        signature: 'undo(): void',
        description: 'Reverts the latest tracked stack item and synchronizes canUndo / canRedo.',
        returns: 'void',
      },
      {
        name: 'redo',
        signature: 'redo(): void',
        description: 'Re-applies the latest undone stack item and synchronizes canUndo / canRedo.',
        returns: 'void',
      },
      {
        name: 'clear',
        signature: 'clear(): void',
        description: 'Clears both undo and redo stacks on the active Y.UndoManager.',
        returns: 'void',
      },
      {
        name: 'stopCapturing',
        signature: 'stopCapturing(): void',
        description: 'Finalizes the current undo capture item so the next edit starts a new entry.',
        returns: 'void',
      },
      {
        name: 'pause',
        signature: 'pause(): void',
        description:
          'Pauses undo stack splitting so subsequent mutations merge into a single undo entry until resume() is called.',
        returns: 'void',
      },
      {
        name: 'resume',
        signature: 'resume(): void',
        description:
          'Restores the configured captureTimeout, finalizes the paused batch, and sets isPaused() back to false.',
        returns: 'void',
      },
    ],
    fnVersion: {
      name: 'injectYjsUndoManager',
      importPath: '@angular-helpers/yjs',
      returnType: 'YjsUndoRef<Y.UndoManager | null>',
      description:
        'Creates an Angular reactive adapter wrapping Yjs UndoManager with reactive YjsUndoReactiveInput scopes and pause()/resume() batching.',
      fields: [
        {
          name: 'typeScope',
          type: 'YjsUndoReactiveInput<YjsUndoScope | null | undefined>',
          description:
            'A static Yjs shared type (or array of types) or a reactive Signal / getter resolving to the current scope for room switching.',
        },
        {
          name: 'options?',
          type: 'YjsUndoOptions',
          description:
            'Optional configuration for trackedOrigins, ignoredOrigins, or captureTimeout (default: 500 ms).',
        },
      ],
      example: `import { Component, computed, inject, signal } from '@angular/core';
import { injectYjsUndoManager, YjsDocService } from '@angular-helpers/yjs';

@Component({
  selector: 'app-collab-editor',
  template: \`
    <div class="toolbar flex gap-2">
      <button type="button" class="btn" [disabled]="!undoRef.canUndo()" (click)="undoRef.undo()">
        ↺ Undo
      </button>
      <button type="button" class="btn" [disabled]="!undoRef.canRedo()" (click)="undoRef.redo()">
        ↻ Redo
      </button>
      <button type="button" class="btn" (click)="toggleBatch()">
        {{ undoRef.isPaused() ? 'Resume Batch' : 'Pause Batch' }}
      </button>
      <span>Active manager: {{ undoRef.undoManagerSignal() ? 'ready' : 'idle' }}</span>
    </div>
  \`,
})
export class CollabEditorComponent {
  private readonly yjs = inject(YjsDocService);
  protected readonly activeKey = signal('document_content');
  private readonly activeText = computed(() => this.yjs.doc.getText(this.activeKey()));

  // Reactive YjsUndoReactiveInput automatically re-binds when activeKey() changes
  protected readonly undoRef = injectYjsUndoManager(this.activeText);

  toggleBatch(): void {
    if (this.undoRef.isPaused()) {
      this.undoRef.resume();
    } else {
      this.undoRef.pause();
    }
  }
}`,
    },
    example: `import { Component, computed, inject, signal } from '@angular/core';
import { injectYjsUndoManager, YjsDocService } from '@angular-helpers/yjs';

@Component({
  selector: 'app-undo-demo',
  template: \`
    <button type="button" [disabled]="!undoRef.canUndo()" (click)="undoRef.undo()">Undo</button>
    <button type="button" [disabled]="!undoRef.canRedo()" (click)="undoRef.redo()">Redo</button>
    <button type="button" (click)="batchEdits()">Batch Edits</button>
    <span>Paused: {{ undoRef.isPaused() }} | Manager: {{ !!undoRef.undoManagerSignal() }}</span>
  \`,
})
export class UndoDemoComponent {
  private readonly yjs = inject(YjsDocService);
  protected readonly room = signal('state');
  private readonly scope = computed(() => this.yjs.doc.getMap(this.room()));
  protected readonly undoRef = injectYjsUndoManager(this.scope);

  batchEdits(): void {
    this.undoRef.pause();
    this.scope().set('step1', true);
    this.scope().set('step2', true);
    this.undoRef.resume();
  }
}`,
  },
  {
    id: 'inject-yjs-awareness',
    name: 'injectYjsAwareness',
    symbolKind: 'function',
    description:
      'Connects an Angular component or service to a Yjs Awareness protocol instance. Exposes reactive signals for local presence, active remote collaborators, and cursor/state updates with automatic tab visibility resync and phantom cleanup.',
    scope: 'provided',
    importPath: '@angular-helpers/yjs/awareness',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    category: 'realtime-crdt',
    ssrSupport: 'browser-only',
    related: ['inject-yjs-websocket', 'yjs-provider', 'browser-web-apis/page-visibility'],
    notes: [
      'Exposes localState(), users(), and remoteUsers() as read-only Angular Signals.',
      'throttleMs: Default 100 ms leading-plus-trailing outbound throttling (clamped to 16–1000 ms; pass 0 to disable) with immediate optimistic localState() updates.',
      "batching: Coalesces inbound awareness updates per frame ('animationFrame' by default in browsers, 'microtask' otherwise; pass 'none' for synchronous signal updates).",
      'Provides setLocalState(), patchLocalState(), and flush() helpers; setLocalState(null) cancels pending throttle timers and broadcasts exit immediately.',
      'autoResyncOnVisibility: Immediately flushes or re-announces local presence when the browser tab becomes visible, preventing background timer dropout.',
      'clearOnDestroy: Cancels pending timers and animation frames, detaches listeners, and clears local presence (setLocalState(null)) on component destruction.',
      'SSR-safe: accepts Awareness | null | undefined and returns inert signals with zero timers when awareness is nullish or running on the server.',
    ],
    methods: [],
    fnVersion: {
      name: 'injectYjsAwareness',
      importPath: '@angular-helpers/yjs/awareness',
      returnType: 'YjsAwarenessRef<TState>',
      description: 'Connects to a Yjs Awareness instance and returns reactive presence signals.',
      fields: [
        {
          name: 'awareness',
          type: 'Awareness | null | undefined',
          description:
            'The Yjs Awareness protocol instance (from y-websocket or custom provider), or null/undefined in SSR.',
        },
        {
          name: 'initialLocalState?',
          type: 'TState',
          description: 'Optional initial presence state for the local user.',
        },
        {
          name: 'options?',
          type: 'YjsAwarenessOptions',
          description:
            'Configuration options including throttleMs (default 100 ms, 16–1000 ms or 0), batching (YjsBatchingMode), clearOnDestroy, and autoResyncOnVisibility.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectYjsAwareness } from '@angular-helpers/yjs/awareness';
import { Awareness } from 'y-protocols/awareness';

interface UserPresence {
  name: string;
  color: string;
  cursor?: { x: number; y: number };
}

@Component({
  selector: 'app-collab-cursors',
  template: \`
    <div class="collab-container">
      <h3>Active Collaborators ({{ presence.remoteUsers().length }})</h3>
      @for (user of presence.remoteUsers(); track user.clientID) {
        <div class="user-badge" [style.background-color]="user.state.color">
          {{ user.state.name }}
        </div>
      }
    </div>
  \`
})
export class CollabCursorsComponent {
  // Outbound updates throttle at 100 ms and inbound updates batch per animation frame by default.
  // Pass { throttleMs: 0, batching: 'none' } when synchronous propagation is required.
  protected presence = injectYjsAwareness<UserPresence>(awareness, {
    name: 'Gaspar',
    color: '#3b82f6'
  }, {
    throttleMs: 100,
    batching: 'animationFrame',
    autoResyncOnVisibility: true,
    clearOnDestroy: true,
  });

  updateCursor(x: number, y: number) {
    // Updates localState() immediately while coalescing outbound broadcasts
    this.presence.patchLocalState({ cursor: { x, y } });
  }

  commitPresenceNow() {
    // Immediately sends any queued outbound patch and applies queued remote updates
    this.presence.flush();
  }

  signOut() {
    // Cancels pending throttle timers and broadcasts null immediately
    this.presence.setLocalState(null);
  }
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectYjsAwareness } from '@angular-helpers/yjs/awareness';
import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';

interface UserPresence {
  name: string;
  color: string;
}

const awareness = new Awareness(new Y.Doc());

@Component({
  selector: 'app-presence-demo',
  template: \`
    <div>Local User: {{ presence.localState()?.name }}</div>
  \`
})
export class PresenceDemoComponent {
  protected presence = injectYjsAwareness<UserPresence>(awareness, {
    name: 'Collaborator',
    color: '#10b981'
  });
}`,
  },
  {
    id: 'inject-yjs-websocket',
    name: 'injectYjsWebsocket',
    symbolKind: 'function',
    description:
      'Connects a Y.Doc to a y-websocket server with static or reactive Signal inputs. Exposes 5-state status(), syncStatus(), error(), lastCloseEvent(), reconnectAttempts(), lostConnection(), and providerSignal() read-only Signals.',
    scope: 'provided',
    importPath: '@angular-helpers/yjs/websocket',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers with WebSockets support',
    category: 'realtime-crdt',
    ssrSupport: 'browser-only',
    related: ['inject-yjs-indexeddb', 'inject-yjs-awareness', 'yjs-provider'],
    notes: [
      'Accepts static values or reactive Signals/getters for serverUrl, roomName, and doc; passing null or undefined disconnects and pauses until valid values arrive.',
      "Exposes 5-state status() ('initial' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected'), isSynced(), and syncStatus() ('synchronizing' | 'synchronized') Signals.",
      "Subscribes to connection-error and connection-close events, exposing error(), lastCloseEvent(), reconnectAttempts(), and threshold-based lostConnection() ('none' | 'lost' | 'restored' | 'failed') with configurable lostConnectionTimeoutMs.",
      'Exposes providerSignal() for reactive consumers while preserving wsRef.provider as a readable property.',
      'Detaches all four listeners and destroys WebsocketProvider on room switch or DestroyRef.',
    ],
    methods: [],
    fnVersion: {
      name: 'injectYjsWebsocket',
      importPath: '@angular-helpers/yjs/websocket',
      returnType: 'YjsWebsocketRef',
      description:
        'Connects a Y.Doc to a y-websocket server endpoint and returns reactive connection, sync, and error signals.',
      fields: [
        {
          name: 'serverUrl',
          type: 'YjsWebsocketReactiveInput<string | null | undefined>',
          description:
            'The WebSocket server endpoint (e.g. wss://demos.yjs.dev), or a reactive Signal/getter.',
        },
        {
          name: 'roomName',
          type: 'YjsWebsocketReactiveInput<string | null | undefined>',
          description:
            'Room/document identifier key, or a reactive Signal/getter that switches rooms cleanly.',
        },
        {
          name: 'doc?',
          type: 'YjsWebsocketReactiveInput<Y.Doc | null | undefined>',
          description: 'Optional target Y.Doc instance or reactive Signal/getter.',
        },
        {
          name: 'options?',
          type: 'YjsWebsocketOptions',
          description:
            'Optional provider params, polyfills, or lostConnectionTimeoutMs threshold (default 5000 ms).',
        },
      ],
      example: `import { Component, inject, signal } from '@angular/core';
import { injectYjsWebsocket } from '@angular-helpers/yjs/websocket';
import { YjsDocService } from '@angular-helpers/yjs';

@Component({
  selector: 'app-websocket-collab',
  template: \`
    <div class="status">
      Connection: {{ ws.status() }} | Sync: {{ ws.syncStatus() }}
      @if (ws.lostConnection() === 'lost') {
        <span>Connection lost — reconnecting (attempt {{ ws.reconnectAttempts() }})...</span>
      }
    </div>
  \`
})
export class WebsocketCollabComponent {
  private yjs = inject(YjsDocService);
  protected readonly roomId = signal('my-room');
  protected ws = injectYjsWebsocket('wss://demos.yjs.dev', this.roomId, this.yjs.doc, {
    lostConnectionTimeoutMs: 5000,
  });
}`,
    },
    example: `import { Component, inject } from '@angular/core';
import { injectYjsWebsocket } from '@angular-helpers/yjs/websocket';
import { YjsDocService } from '@angular-helpers/yjs';

@Component({
  selector: 'app-ws-demo',
  template: \`<div>Status: {{ ws.status() }}</div>\`
})
export class WsDemoComponent {
  private yjs = inject(YjsDocService);
  protected ws = injectYjsWebsocket('wss://demos.yjs.dev', 'demo-room', this.yjs.doc);
}`,
  },
  {
    id: 'inject-yjs-indexeddb',
    name: 'injectYjsIndexeddb',
    symbolKind: 'function',
    description:
      'Persists a Y.Doc to local IndexedDB storage using y-indexeddb with static or reactive Signal inputs. Exposes isHydrated, isHydrating, synced, error, and providerSignal Signals plus whenSynced() for async hydration.',
    scope: 'provided',
    importPath: '@angular-helpers/yjs/indexeddb',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers with IndexedDB support',
    category: 'realtime-crdt',
    ssrSupport: 'browser-only',
    related: ['inject-yjs-websocket', 'yjs-provider'],
    notes: [
      'Accepts static values or reactive Signals/getters for name and doc, cleanly tearing down and recreating IndexeddbPersistence on change.',
      'Exposes isHydrated(), isHydrating(), synced(), error(), and providerSignal() Signals.',
      'Captures IndexedDB open, quota-exceeded, blocked-upgrade, and transaction failures in error() without unhandled promise rejections.',
      'Provides whenSynced() promise helper that resolves when the active database finishes hydration.',
      'Ideal for @defer (when db.isHydrated()) to prevent SSR hydration mismatch errors (NG0500).',
      'SSR-safe: gracefully falls back when indexedDB is unavailable.',
    ],
    methods: [],
    fnVersion: {
      name: 'injectYjsIndexeddb',
      importPath: '@angular-helpers/yjs/indexeddb',
      returnType: 'YjsIndexeddbRef',
      description:
        'Persists a Y.Doc to IndexedDB and returns reactive hydration, error, and provider signals.',
      fields: [
        {
          name: 'name',
          type: 'YjsIndexeddbReactiveInput<string | null | undefined>',
          description: 'IndexedDB database name, or a reactive Signal/getter.',
        },
        {
          name: 'doc?',
          type: 'YjsIndexeddbReactiveInput<Y.Doc | null | undefined>',
          description: 'Optional target Y.Doc instance or reactive Signal/getter.',
        },
      ],
      example: `import { Component, inject, signal } from '@angular/core';
import { injectYjsIndexeddb } from '@angular-helpers/yjs/indexeddb';
import { YjsDocService } from '@angular-helpers/yjs';

@Component({
  selector: 'app-offline-persistence',
  template: \`
    @if (db.error(); as err) {
      <div role="alert">Offline storage unavailable: {{ err.message }}</div>
    }
    @defer (when db.isHydrated()) {
      <div class="editor-ready">Offline Cache Loaded!</div>
    } @placeholder {
      <div class="skeleton">Hydrating from IndexedDB...</div>
    }
  \`
})
export class OfflinePersistenceComponent {
  private yjs = inject(YjsDocService);
  protected readonly dbName = signal('my_app_doc');
  protected db = injectYjsIndexeddb(this.dbName, this.yjs.doc);
}`,
    },
    example: `import { Component, inject } from '@angular/core';
import { injectYjsIndexeddb } from '@angular-helpers/yjs/indexeddb';
import { YjsDocService } from '@angular-helpers/yjs';

@Component({
  selector: 'app-db-demo',
  template: \`<div>Hydrated: {{ db.isHydrated() }}</div>\`
})
export class DbDemoComponent {
  private yjs = inject(YjsDocService);
  protected db = injectYjsIndexeddb('doc_db', this.yjs.doc);
}`,
  },
  {
    id: 'inject-yjs-broadcast-channel',
    name: 'injectYjsBroadcastChannel',
    symbolKind: 'function',
    description:
      'Synchronizes a Y.Doc across same-origin browser tabs over the native BroadcastChannel API with zero external runtime dependencies. Supports static or reactive Signal inputs, bidirectional state-vector handshake on connect, echo-loop prevention, and SSR-safe fallback.',
    scope: 'provided',
    importPath: '@angular-helpers/yjs/broadcast-channel',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers with BroadcastChannel support',
    category: 'realtime-crdt',
    ssrSupport: 'ssr-safe',
    related: ['inject-yjs-indexeddb', 'inject-yjs-websocket', 'yjs-provider'],
    notes: [
      'Zero external runtime dependencies: relies solely on yjs and the native browser BroadcastChannel API.',
      'Accepts static values or reactive Signals/getters for channelName and doc, cleanly tearing down and reopening channels on change.',
      'Tags remote Y.applyUpdate calls with YJS_BROADCAST_CHANNEL_ORIGIN (or a custom options.origin) to prevent echo loops.',
      'Performs a lightweight state-vector handshake (sync-request / sync-response) on connect and via requestSync() so newly opened tabs converge immediately.',
      'Exposes isConnected(), lastSyncTime(), error() readonly Signals, isSupported, and connect() / disconnect() / requestSync() lifecycle methods.',
      'SSR-safe: returns an inert ref with isSupported: false when running on the server or when BroadcastChannel is unavailable.',
    ],
    methods: [],
    fnVersion: {
      name: 'injectYjsBroadcastChannel',
      importPath: '@angular-helpers/yjs/broadcast-channel',
      returnType: 'YjsBroadcastChannelRef',
      description:
        'Synchronizes a Y.Doc across same-origin tabs via BroadcastChannel and returns reactive connection, sync timestamp, and error signals.',
      fields: [
        {
          name: 'channelName',
          type: 'YjsBroadcastChannelReactiveInput<string | null | undefined>',
          description: 'BroadcastChannel name, or a reactive Signal/getter.',
        },
        {
          name: 'doc?',
          type: 'YjsBroadcastChannelReactiveInput<Y.Doc | null | undefined>',
          description:
            'Optional target Y.Doc instance or reactive Signal/getter. Defaults to YJS_DOC or YjsDocService.doc.',
        },
        {
          name: 'options?',
          type: 'YjsBroadcastChannelOptions',
          description:
            'Optional configuration for connect (default true), syncOnConnect (default true), and origin.',
        },
      ],
      example: `import { Component, inject, signal } from '@angular/core';
import { injectYjsBroadcastChannel } from '@angular-helpers/yjs/broadcast-channel';
import { YjsDocService } from '@angular-helpers/yjs';

@Component({
  selector: 'app-cross-tab-sync',
  template: \`
    <div>Connected: {{ sync.isConnected() }}</div>
    <div>Last sync: {{ sync.lastSyncTime() }}</div>
    <button (click)="sync.requestSync()">Sync now</button>
  \`
})
export class CrossTabSyncComponent {
  private yjs = inject(YjsDocService);
  protected readonly channel = signal('my-app-doc');
  protected readonly sync = injectYjsBroadcastChannel(this.channel, this.yjs.doc);
}`,
    },
    example: `import { Component, inject } from '@angular/core';
import { injectYjsBroadcastChannel } from '@angular-helpers/yjs/broadcast-channel';
import { YjsDocService } from '@angular-helpers/yjs';

@Component({
  selector: 'app-broadcast-demo',
  template: \`<div>Cross-tab sync: {{ sync.isConnected() }}</div>\`
})
export class BroadcastDemoComponent {
  private yjs = inject(YjsDocService);
  protected readonly sync = injectYjsBroadcastChannel('doc-channel', this.yjs.doc);
}`,
  },
  {
    id: 'yjs-text-directive',
    name: 'YjsTextDirective',
    symbolKind: 'directive',
    description:
      'Angular directive that binds a Y.Text CRDT instance to an <input> or <textarea> element. Automatically synchronizes collaborative edits bidirectionally and retains cursor and selection position across concurrent remote changes.',
    scope: 'component',
    importPath: '@angular-helpers/yjs',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    category: 'realtime-crdt',
    ssrSupport: 'browser-only',
    related: ['yjs-signal', 'inject-yjs-undo-manager'],
    notes: [
      'Applies to input[yjsText] and textarea[yjsText].',
      'Preserves cursor and selection range using Yjs relative positions during remote concurrent insertions.',
      'Computes minimal text diffs to prevent cyclic updates and excessive CRDT fragmentation.',
      'Automatically unbinds observers on DestroyRef.',
    ],
    methods: [],
    example: `import { Component, inject } from '@angular/core';
import { YjsDocService, YjsTextDirective } from '@angular-helpers/yjs';

@Component({
  selector: 'app-collab-editor',
  imports: [YjsTextDirective],
  template: \`
    <div class="space-y-4">
      <label class="block font-bold">Real-Time Collaborative Textarea:</label>
      <textarea
        [yjsText]="yText"
        placeholder="Type here with collaborators..."
        class="textarea textarea-bordered w-full h-40"
      ></textarea>
    </div>
  \`,
})
export class CollabEditorComponent {
  private yjs = inject(YjsDocService);
  protected yText = this.yjs.doc.getText('document_body');
}`,
  },
  {
    id: 'yjs-provider',
    name: 'YjsDocService',
    symbolKind: 'service',
    description:
      'Injectable Angular service providing a managed singleton Y.Doc instance with lifecycle management and cleanup helpers.',
    scope: 'provided',
    importPath: '@angular-helpers/yjs',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    category: 'realtime-crdt',
    ssrSupport: 'ssr-safe',
    related: ['yjs-signal', 'inject-yjs-websocket', 'inject-yjs-indexeddb'],
    notes: [
      'Provides a root-level Y.Doc instance.',
      'Cleanly destroys document on root injector disposal.',
    ],
    methods: [
      {
        name: 'doc',
        description: 'The root Y.Doc instance managed by the service.',
        signature: 'readonly doc: Y.Doc',
        returns: 'Y.Doc',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { YjsDocService } from '@angular-helpers/yjs';

@Component({
  selector: 'app-collab-editor',
  template: \`<div>Yjs Doc ID: {{ yjs.doc.clientID }}</div>\`
})
export class CollabEditorComponent {
  protected yjs = inject(YjsDocService);
}`,
  },
];
