import {
  injectYjsUndoManager,
  YjsDocService,
  yjsSignal,
  YjsTextDirective,
} from '@angular-helpers/yjs';
import { injectYjsAwareness } from '@angular-helpers/yjs/awareness';
import { injectYjsIndexeddb } from '@angular-helpers/yjs/indexeddb';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  InjectionToken,
  signal,
} from '@angular/core';
import * as Y from 'yjs';
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoStatusBannerComponent } from '../shared/demo-status-banner.component';
import { createAsyncAction } from '../shared/demo-async-action';
import { DemoCardComponent } from '../shared/demo-card.component';
import { YJS_SNIPPETS } from './yjs.snippets';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';

const DEFAULT_YJS_DOC_CONTENT =
  'Architect reactive Angular applications with CRDT state management. Signals and directives automatically synchronize across users with zero feedback loops.';

export const YJS_HYDRATION_TIMEOUT_MS = new InjectionToken<number>('YJS_HYDRATION_TIMEOUT_MS', {
  factory: () => 4000,
});

type HydrationStatus = 'hydrated' | 'hydrating' | 'unsupported' | 'timeout' | 'cleared';

interface UserPresence {
  name: string;
  color: string;
  cursor?: { x: number; y: number };
}

@Component({
  selector: 'app-yjs-demo',
  imports: [
    YjsTextDirective,
    DemoHeroComponent,
    DemoStatusBannerComponent,
    DemoCardComponent,
    ScrollableRegionDirective,
    WidgetErrorFallbackComponent,
  ],
  template: `
    <div class="demo-page">
      <app-demo-hero
        icon="🔄"
        eyebrow="@angular-helpers/yjs"
        title="Real-Time CRDT Collaboration & Signals"
        subtitle="Synchronize Angular Signals with Yjs shared types, UndoManager, awareness, and IndexedDB."
        [tags]="[
          { label: 'Y.Doc & Signals', tone: 'primary' },
          { label: 'UndoManager', tone: 'secondary' },
          { label: 'Awareness', tone: 'accent' },
          { label: 'IndexedDB', tone: 'info' },
        ]"
      />

      <!-- Main Interactive Panel Grid -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <!-- Column 1 & 2: Collaborative Document & Signals -->
        <div class="lg:col-span-2 space-y-5">
          <!-- Collaborative Editor Card -->
          @boundary {
            <app-demo-card [demo]="snippets.collaborativeDocument">
              <ng-container demo-badges>
                <span class="badge badge-sm badge-accent font-mono">Y.Map &amp; Y.Text</span>
              </ng-container>
              <div class="space-y-4">
                <!-- Undo/Redo Toolbar -->
                <div
                  class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-base-300"
                >
                  <span class="text-xs font-semibold uppercase tracking-wider text-base-content/65">
                    History Stack
                  </span>
                  <div class="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg border border-base-content/25 bg-base-200/80 px-2.5 py-1 text-xs font-mono font-semibold text-base-content hover:bg-base-300 transition-colors disabled:opacity-100 disabled:bg-base-200/50 disabled:border-base-content/20 disabled:text-base-content/70 disabled:cursor-not-allowed"
                      [disabled]="!undoRef.canUndo()"
                      (click)="undoRef.undo()"
                      title="Undo last CRDT mutation"
                    >
                      <span aria-hidden="true">↺</span> Undo
                    </button>
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg border border-base-content/25 bg-base-200/80 px-2.5 py-1 text-xs font-mono font-semibold text-base-content hover:bg-base-300 transition-colors disabled:opacity-100 disabled:bg-base-200/50 disabled:border-base-content/20 disabled:text-base-content/70 disabled:cursor-not-allowed"
                      [disabled]="!undoRef.canRedo()"
                      (click)="undoRef.redo()"
                      title="Redo CRDT mutation"
                    >
                      <span aria-hidden="true">↻</span> Redo
                    </button>
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-lg border border-error/35 bg-base-200/80 px-2.5 py-1 text-xs font-mono font-semibold text-error hover:bg-error/10 transition-colors disabled:opacity-100 disabled:bg-base-200/50 disabled:border-base-content/20 disabled:text-base-content/70 disabled:cursor-not-allowed"
                      [disabled]="!undoRef.canUndo() && !undoRef.canRedo()"
                      (click)="undoRef.clear()"
                    >
                      Clear Stack
                    </button>
                  </div>
                </div>

                <!-- Fields -->
                <div class="space-y-4">
                  <div>
                    <label
                      for="yjs-doc-title"
                      class="block text-xs font-semibold text-base-content/70 uppercase tracking-wider mb-2"
                    >
                      Document Title (yjsSignal key: 'title')
                    </label>
                    <input
                      id="yjs-doc-title"
                      type="text"
                      [value]="title()"
                      (input)="title.set($any($event.target).value)"
                      placeholder="Enter document title..."
                      class="input input-bordered w-full font-bold text-lg bg-base-100/70 focus:outline-primary"
                    />
                  </div>

                  <div>
                    <label
                      for="yjs-doc-body"
                      class="block text-xs font-semibold text-base-content/70 uppercase tracking-wider mb-2"
                    >
                      Content Body ([yjsText] Directive with Cursor Preservation)
                    </label>
                    <textarea
                      id="yjs-doc-body"
                      rows="5"
                      [yjsText]="yText"
                      placeholder="Start typing collaborative notes..."
                      class="textarea textarea-bordered w-full font-mono text-sm bg-base-100/70 focus:outline-primary"
                    ></textarea>
                  </div>
                </div>

                <!-- Signal Output Inspector -->
                <div class="bg-base-300/40 rounded-2xl p-4 space-y-2 border border-base-300">
                  <div
                    class="text-xs font-semibold uppercase tracking-wider text-base-content/60 flex items-center justify-between"
                  >
                    <span>Live State Snapshot</span>
                    <span class="badge badge-xs badge-accent">Reactive Signals</span>
                  </div>
                  <pre
                    class="text-xs font-mono bg-base-100/80 p-3 rounded-xl overflow-x-auto text-primary"
                    [appScrollableRegion]="'Live State Snapshot JSON'"
                    >{{ JSON.stringify({ title: title(), textLength: yText.length }, null, 2) }}
              </pre>
                </div>
              </div>
            </app-demo-card>
          } @error (let err) {
            <app-widget-error-fallback
              [error]="err"
              widgetName="Collaborative Document"
              [compact]="true"
              (retry)="$reset()"
            />
          }

          <!-- Feature Cards Grid -->
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <!-- Offline Persistence Card -->
            @boundary {
              <app-demo-card [demo]="snippets.indexeddbPersistence">
                <div class="space-y-3">
                  <div class="flex items-center justify-between text-xs pt-2">
                    <span class="text-base-content/70">Hydration Status:</span>
                    <span
                      class="badge badge-sm gap-1"
                      data-testid="yjs-hydration-badge"
                      [class.badge-success]="hydrationStatus() === 'hydrated'"
                      [class.badge-warning]="
                        hydrationStatus() === 'hydrating' || hydrationStatus() === 'timeout'
                      "
                      [class.badge-ghost]="hydrationStatus() === 'unsupported'"
                      [class.badge-info]="hydrationStatus() === 'cleared'"
                    >
                      <span class="w-1.5 h-1.5 rounded-full bg-current"></span>
                      {{ hydrationBadgeLabel() }}
                    </span>
                  </div>

                  @if (hydrationStatus() === 'unsupported') {
                    <app-demo-status-banner
                      tone="warning"
                      title="Offline storage unavailable"
                      message="IndexedDB is not supported in this environment. Document edits stay in memory for this session."
                      testId="yjs-hydration-banner"
                    />
                  } @else if (hydrationStatus() === 'timeout') {
                    <app-demo-status-banner
                      tone="warning"
                      title="Hydration timed out"
                      message="IndexedDB did not respond in time (storage may be blocked or restricted). Continuing with in-memory state."
                      testId="yjs-hydration-banner"
                    />
                  }

                  <button
                    type="button"
                    class="btn btn-xs btn-outline btn-error w-full font-mono mt-1"
                    data-testid="yjs-clear-cache-btn"
                    [disabled]="clearCacheAction.isPending() || !dbRef.isSupported"
                    (click)="clearIndexeddbCache()"
                  >
                    @if (clearCacheAction.isPending()) {
                      <span
                        class="loading loading-spinner loading-xs motion-reduce:animate-none"
                        aria-hidden="true"
                      ></span>
                      Clearing Cache...
                    } @else {
                      Clear IndexedDB Cache
                    }
                  </button>

                  @if (clearCacheAction.isError() && clearCacheAction.error(); as clearErr) {
                    <app-demo-status-banner
                      tone="error"
                      title="Cache clear failed"
                      [message]="clearErr"
                      [dismissible]="true"
                      retryLabel="Retry"
                      [retryDisabled]="clearCacheAction.isPending()"
                      testId="yjs-clear-error-banner"
                      (retry)="clearIndexeddbCache()"
                      (dismiss)="clearCacheAction.reset()"
                    />
                  } @else if (clearCacheAction.isSuccess()) {
                    <app-demo-status-banner
                      tone="success"
                      message="IndexedDB cache cleared."
                      [dismissible]="true"
                      testId="yjs-clear-success-banner"
                      (dismiss)="clearCacheAction.reset()"
                    />
                  }
                </div>
              </app-demo-card>
            } @error (let err) {
              <app-widget-error-fallback
                [error]="err"
                widgetName="IndexedDB Persistence"
                [compact]="true"
                (retry)="$reset()"
              />
            }

            <!-- CRDT Architecture Specs -->
            @boundary {
              <div class="demo-card p-5 space-y-3">
                <div class="flex items-center gap-3">
                  <span class="text-2xl">⚡</span>
                  <div>
                    <h3 class="font-bold text-sm">CRDT Architecture</h3>
                    <span class="text-xs text-base-content/60">State-based convergence</span>
                  </div>
                </div>
                <div class="space-y-1 text-xs text-base-content/70">
                  <div class="flex justify-between">
                    <span>Client ID:</span>
                    <span class="font-mono text-primary font-bold">{{
                      isBrowser() ? yjs.doc.clientID : '—'
                    }}</span>
                  </div>
                  <div class="flex justify-between">
                    <span>Feedback Prevention:</span>
                    <span class="font-mono text-success">Active (Origin filter)</span>
                  </div>
                  <div class="flex justify-between">
                    <span>Cursor Tracking:</span>
                    <span class="font-mono text-accent">Relative Position Map</span>
                  </div>
                </div>
              </div>
            } @error (let err) {
              <app-widget-error-fallback
                [error]="err"
                widgetName="CRDT Architecture"
                [compact]="true"
                (retry)="$reset()"
              />
            }
          </div>
        </div>

        <!-- Column 3: Presence & Active Collaborators -->
        <div class="space-y-5">
          @boundary {
            <app-demo-card [demo]="snippets.awarenessPresence">
              <ng-container demo-badges>
                <span class="badge badge-sm badge-primary font-mono font-bold">
                  {{ presence.users().length }} online
                </span>
              </ng-container>

              <!-- Local User Info -->
              <div class="bg-base-300/40 p-4 rounded-2xl space-y-3 border border-base-300 mb-4">
                <span class="text-xs font-semibold uppercase tracking-wider text-base-content/60">
                  Local Presence
                </span>
                <div class="flex items-center gap-3">
                  <!-- lint-tokens-ignore: text-white on saturated avatar background -->
                  <div
                    class="w-10 h-10 rounded-2xl flex items-center justify-center text-white font-bold text-lg shadow-md"
                    [style.background-color]="
                      isBrowser() ? presence.localState()?.color : '#3b82f6'
                    "
                  >
                    {{ isBrowser() ? presence.localState()?.name?.charAt(0) : 'A' }}
                  </div>
                  <div class="flex-1 min-w-0">
                    <div class="font-bold text-sm truncate">
                      {{ isBrowser() ? presence.localState()?.name : 'Connecting...' }}
                    </div>
                    <div class="text-xs text-base-content/60 font-mono">
                      ClientID: {{ isBrowser() ? yjs.doc.clientID : '—' }}
                    </div>
                  </div>
                </div>
              </div>

              <!-- Remote Users List -->
              <div class="space-y-3">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-semibold uppercase tracking-wider text-base-content/60">
                    Active Remote Peers
                  </span>
                  <button
                    class="btn btn-xs btn-primary gap-1 font-mono"
                    (click)="simulateRemoteUserJoin()"
                  >
                    <span>+</span> Simulate Join
                  </button>
                </div>

                @if (presence.remoteUsers().length === 0) {
                  <div
                    class="text-center py-8 px-4 bg-base-300/20 rounded-2xl border border-dashed border-base-300 text-text-muted text-xs space-y-1"
                  >
                    <p>No remote peers connected.</p>
                    <p class="text-[11px]">
                      Open another tab in this browser for live BroadcastChannel sync, or click
                      "Simulate Join".
                    </p>
                  </div>
                }

                <div class="space-y-2 max-h-60 overflow-y-auto pr-1">
                  @for (user of presence.remoteUsers(); track user.clientID) {
                    <div
                      class="flex items-center justify-between p-3 rounded-2xl bg-base-100/60 border border-base-300 animate-in fade-in zoom-in-95 duration-200"
                    >
                      <div class="flex items-center gap-3">
                        <!-- lint-tokens-ignore: text-white on saturated avatar background -->
                        <div
                          class="w-8 h-8 rounded-xl flex items-center justify-center text-white font-bold text-sm shadow-sm"
                          [style.background-color]="user.state.color"
                        >
                          {{ user.state.name.charAt(0) }}
                        </div>
                        <div>
                          <div class="text-xs font-bold">
                            {{ user.state.name }}
                          </div>
                          <div class="text-[10px] text-text-muted font-mono">
                            ClientID: {{ user.clientID }}
                          </div>
                        </div>
                      </div>
                      @if (!user.isLocal) {
                        <button
                          type="button"
                          class="btn btn-ghost btn-xs text-error btn-circle"
                          (click)="removeSimulatedUser(user.clientID)"
                          title="Disconnect simulated user"
                          [attr.aria-label]="'Disconnect ' + user.state.name"
                        >
                          <span aria-hidden="true">✕</span>
                        </button>
                      }
                    </div>
                  }
                </div>
              </div>
            </app-demo-card>
          } @error (let err) {
            <app-widget-error-fallback
              [error]="err"
              widgetName="Awareness & Presence"
              [compact]="true"
              (retry)="$reset()"
            />
          }
        </div>
      </div>
    </div>
  `,
})
export class YjsDemoComponent {
  protected readonly snippets = YJS_SNIPPETS;
  protected readonly JSON = JSON;

  // Root Yjs Document service
  protected readonly yjs = inject(YjsDocService);
  private readonly destroyRef = inject(DestroyRef);

  // Yjs Shared Map for document properties
  private readonly yMap = this.yjs.doc.getMap<string>('doc_properties');

  // Yjs Shared Text for collaborative content
  protected readonly yText = this.yjs.doc.getText('doc_content');

  // WritableSignal bound to single 'title' key in Yjs Shared Map
  protected readonly title = yjsSignal<string>(this.yMap, {
    key: 'title',
    initialValue: 'Collaborative Strategy Roadmap',
  });

  // UndoManager tracking both map and collaborative text
  protected readonly undoRef = injectYjsUndoManager([this.yMap, this.yText]);

  // Awareness binding tied to the active Yjs document
  private readonly awarenessInstance = new Awareness(this.yjs.doc);

  private static readonly AVATAR_COLORS = [
    '#3b82f6',
    '#10b981',
    '#f59e0b',
    '#ec4899',
    '#8b5cf6',
    '#06b6d4',
  ];

  protected readonly presence = injectYjsAwareness<UserPresence>(this.awarenessInstance, {
    name: `Architect #${String(this.yjs.doc.clientID).slice(-4)}`,
    color:
      YjsDemoComponent.AVATAR_COLORS[this.yjs.doc.clientID % YjsDemoComponent.AVATAR_COLORS.length],
  });

  // IndexedDB persistence binding
  protected readonly dbRef = injectYjsIndexeddb('angular_helpers_yjs_demo', this.yjs.doc);
  private readonly hydrationTimeoutMs = inject(YJS_HYDRATION_TIMEOUT_MS);

  protected readonly clearCacheAction = createAsyncAction<void>();
  protected readonly hydrationTimedOut = signal(false);
  private hasSeededDefaultText = false;

  protected readonly hydrationStatus = computed<HydrationStatus>(() => {
    if (!this.dbRef.isSupported) {
      return 'unsupported';
    }
    if (this.dbRef.isHydrated()) {
      return 'hydrated';
    }
    if (this.clearCacheAction.isSuccess()) {
      return 'cleared';
    }
    if (this.hydrationTimedOut()) {
      return 'timeout';
    }
    return 'hydrating';
  });

  protected readonly hydrationBadgeLabel = computed(() => {
    switch (this.hydrationStatus()) {
      case 'hydrated':
        return 'Hydrated from IDB';
      case 'unsupported':
        return 'IndexedDB Unavailable';
      case 'timeout':
        return 'Hydration Timed Out';
      case 'cleared':
        return 'Cache Cleared';
      case 'hydrating':
        return 'Hydrating...';
    }
  });

  private readonly hydrationSettled = computed(() => this.hydrationStatus() !== 'hydrating');

  protected readonly isBrowser = signal(false);
  private readonly simulatedCount = signal(1);

  constructor() {
    let hydrationTimer: ReturnType<typeof setTimeout> | null = null;

    if (this.dbRef.isSupported && !this.dbRef.isHydrated()) {
      hydrationTimer = setTimeout(() => {
        if (!this.dbRef.isHydrated()) {
          this.hydrationTimedOut.set(true);
        }
      }, this.hydrationTimeoutMs);
    }

    effect(() => {
      if (this.dbRef.isHydrated() && hydrationTimer !== null) {
        clearTimeout(hydrationTimer);
        hydrationTimer = null;
      }

      if (!this.hydrationSettled() || this.hasSeededDefaultText) {
        return;
      }

      this.hasSeededDefaultText = true;
      if (this.yText.length === 0) {
        this.yText.insert(0, DEFAULT_YJS_DOC_CONTENT);
      }
    });

    this.destroyRef.onDestroy(() => {
      if (hydrationTimer !== null) {
        clearTimeout(hydrationTimer);
        hydrationTimer = null;
      }
    });

    afterNextRender(() => {
      this.isBrowser.set(true);

      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel('angular_helpers_yjs_demo_sync');

        const handleDocUpdate = (update: Uint8Array, origin: unknown) => {
          if (origin !== 'broadcast') {
            channel.postMessage({
              type: 'doc-update',
              update: Array.from(update),
            });
          }
        };

        const handleAwarenessUpdate = (
          { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
          origin: unknown,
        ) => {
          if (origin !== 'broadcast') {
            const changed = added.concat(updated, removed);
            const encoded = encodeAwarenessUpdate(this.awarenessInstance, changed);
            channel.postMessage({
              type: 'awareness-update',
              update: Array.from(encoded),
            });
          }
        };

        this.yjs.doc.on('update', handleDocUpdate);
        this.awarenessInstance.on('update', handleAwarenessUpdate);

        channel.onmessage = (event: MessageEvent) => {
          const data = event.data as
            | { type: 'doc-update' | 'awareness-update'; update: number[] }
            | { type: 'sync-request' }
            | undefined;
          if (!data) return;

          if (data.type === 'doc-update') {
            Y.applyUpdate(this.yjs.doc, new Uint8Array(data.update), 'broadcast');
          } else if (data.type === 'awareness-update') {
            applyAwarenessUpdate(this.awarenessInstance, new Uint8Array(data.update), 'broadcast');
          } else if (data.type === 'sync-request') {
            channel.postMessage({
              type: 'doc-update',
              update: Array.from(Y.encodeStateAsUpdate(this.yjs.doc)),
            });
            channel.postMessage({
              type: 'awareness-update',
              update: Array.from(
                encodeAwarenessUpdate(this.awarenessInstance, [this.yjs.doc.clientID]),
              ),
            });
          }
        };

        // Request current state from existing tabs and announce our own presence
        channel.postMessage({ type: 'sync-request' });
        channel.postMessage({
          type: 'awareness-update',
          update: Array.from(
            encodeAwarenessUpdate(this.awarenessInstance, [this.yjs.doc.clientID]),
          ),
        });

        const handleUnload = () => {
          removeAwarenessStates(this.awarenessInstance, [this.yjs.doc.clientID], 'local');
        };

        if (typeof window !== 'undefined') {
          window.addEventListener('beforeunload', handleUnload);
        }

        this.destroyRef.onDestroy(() => {
          if (typeof window !== 'undefined') {
            window.removeEventListener('beforeunload', handleUnload);
          }
          removeAwarenessStates(this.awarenessInstance, [this.yjs.doc.clientID], 'local');
          this.yjs.doc.off('update', handleDocUpdate);
          this.awarenessInstance.off('update', handleAwarenessUpdate);
          channel.close();
        });
      }
    });
  }

  protected async clearIndexeddbCache(): Promise<void> {
    if (!this.dbRef.isSupported || this.clearCacheAction.isPending()) {
      return;
    }
    await this.clearCacheAction.run(async () => {
      await this.dbRef.clearData();
    });
  }

  simulateRemoteUserJoin(): void {
    const id = this.simulatedCount();
    this.simulatedCount.update((c) => c + 1);

    const simulatedDoc = new Y.Doc();
    const remoteAwareness = new Awareness(simulatedDoc);

    const colors = ['#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];
    const randomColor = colors[Math.floor(Math.random() * colors.length)];

    remoteAwareness.setLocalState({
      name: `Collaborator #${id}`,
      color: randomColor,
    });

    const update = encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]);
    applyAwarenessUpdate(this.awarenessInstance, update, 'simulated');
  }

  removeSimulatedUser(clientID: number): void {
    removeAwarenessStates(this.awarenessInstance, [clientID], 'simulated');
  }
}
