import { YjsDocService } from '@angular-helpers/yjs';
import { injectNetworkInformation } from '@angular-helpers/browser-web-apis/sensors';
import {
  ChangeDetectionStrategy,
  afterNextRender,
  Component,
  DestroyRef,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import * as Y from 'yjs';
import {
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import {
  DEFAULT_YJS_DOC_CONTENT,
  YjsCollaborativeDocWidgetComponent,
} from './widgets/yjs-collaborative-doc-widget.component';
import {
  YJS_HYDRATION_TIMEOUT_MS,
  YjsIndexeddbWidgetComponent,
} from './widgets/yjs-indexeddb-widget.component';
import { YjsAwarenessWidgetComponent } from './widgets/yjs-awareness-widget.component';

export { YJS_HYDRATION_TIMEOUT_MS };

@Component({
  selector: 'app-yjs-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DemoHeroComponent,
    WidgetErrorFallbackComponent,
    YjsCollaborativeDocWidgetComponent,
    YjsIndexeddbWidgetComponent,
    YjsAwarenessWidgetComponent,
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

      <!-- Live Connectivity Status (composed with @angular-helpers/browser-web-apis/sensors) -->
      <div
        class="mb-4 flex flex-wrap items-center gap-2 text-xs"
        data-testid="yjs-network-status"
        role="status"
        aria-live="polite"
      >
        <span
          class="badge badge-sm font-semibold"
          [class.badge-success]="network.online()"
          [class.badge-warning]="!network.online()"
        >
          {{ network.online() ? 'Online' : 'Offline' }}
        </span>
        @if (network.effectiveType(); as eff) {
          <span class="badge badge-sm badge-outline font-mono">{{ eff }}</span>
        }
        <span class="text-text-muted">
          {{
            network.online()
              ? 'Live CRDT sync active with IndexedDB backup'
              : 'Offline edits queued locally in IndexedDB'
          }}
        </span>
      </div>

      <!-- Main Interactive Panel Grid -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <!-- Column 1 & 2: Collaborative Document & Signals -->
        <div class="lg:col-span-2 space-y-5">
          <!-- Collaborative Editor Card -->
          @boundary {
            <app-yjs-collaborative-doc-widget [deferDefaultSeed]="true" />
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
              <app-yjs-indexeddb-widget />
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
            <app-yjs-awareness-widget />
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
  protected readonly network = injectNetworkInformation();
  protected readonly yjs = inject(YjsDocService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly deepLink = inject(DemoDeepLinkService);

  private readonly indexeddbWidget = viewChild(YjsIndexeddbWidgetComponent);
  private readonly awarenessWidget = viewChild.required(YjsAwarenessWidgetComponent);

  protected readonly yText = this.yjs.doc.getText('doc_content');
  protected readonly isBrowser = signal(false);
  private hasSeededDefaultText = false;

  constructor() {
    this.deepLink.connect({ section: 'yjs' });

    effect(() => {
      const idbWidget = this.indexeddbWidget();
      if (!idbWidget || !idbWidget.hydrationSettled() || this.hasSeededDefaultText) {
        return;
      }

      this.hasSeededDefaultText = true;
      if (this.yText.length === 0) {
        this.yText.insert(0, DEFAULT_YJS_DOC_CONTENT);
      }
    });

    afterNextRender(() => {
      this.isBrowser.set(true);

      if (typeof BroadcastChannel !== 'undefined') {
        const awarenessInstance = this.awarenessWidget().awarenessInstance;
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
            const encoded = encodeAwarenessUpdate(awarenessInstance, changed);
            channel.postMessage({
              type: 'awareness-update',
              update: Array.from(encoded),
            });
          }
        };

        this.yjs.doc.on('update', handleDocUpdate);
        awarenessInstance.on('update', handleAwarenessUpdate);

        channel.onmessage = (event: MessageEvent) => {
          const data = event.data as
            | { type: 'doc-update' | 'awareness-update'; update: number[] }
            | { type: 'sync-request' }
            | undefined;
          if (!data) return;

          if (data.type === 'doc-update') {
            Y.applyUpdate(this.yjs.doc, new Uint8Array(data.update), 'broadcast');
          } else if (data.type === 'awareness-update') {
            applyAwarenessUpdate(awarenessInstance, new Uint8Array(data.update), 'broadcast');
          } else if (data.type === 'sync-request') {
            channel.postMessage({
              type: 'doc-update',
              update: Array.from(Y.encodeStateAsUpdate(this.yjs.doc)),
            });
            channel.postMessage({
              type: 'awareness-update',
              update: Array.from(encodeAwarenessUpdate(awarenessInstance, [this.yjs.doc.clientID])),
            });
          }
        };

        channel.postMessage({ type: 'sync-request' });
        channel.postMessage({
          type: 'awareness-update',
          update: Array.from(encodeAwarenessUpdate(awarenessInstance, [this.yjs.doc.clientID])),
        });

        const handleUnload = () => {
          removeAwarenessStates(awarenessInstance, [this.yjs.doc.clientID], 'local');
        };

        if (typeof window !== 'undefined') {
          window.addEventListener('beforeunload', handleUnload);
        }

        this.destroyRef.onDestroy(() => {
          if (typeof window !== 'undefined') {
            window.removeEventListener('beforeunload', handleUnload);
          }
          removeAwarenessStates(awarenessInstance, [this.yjs.doc.clientID], 'local');
          this.yjs.doc.off('update', handleDocUpdate);
          awarenessInstance.off('update', handleAwarenessUpdate);
          channel.close();
        });
      }
    });
  }
}
