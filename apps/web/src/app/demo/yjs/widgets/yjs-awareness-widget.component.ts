import {
  ChangeDetectionStrategy,
  afterNextRender,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { YjsDocService } from '@angular-helpers/yjs';
import { injectYjsAwareness } from '@angular-helpers/yjs/awareness';
import * as Y from 'yjs';
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { FocusHandoffDirective } from '../../../shared/directives/focus-handoff.directive';
import { YJS_SNIPPETS } from '../yjs.snippets';

export interface YjsUserPresence {
  name: string;
  color: string;
  cursor?: { x: number; y: number };
}

const AVATAR_COLOR_HEXES = [
  ['#', '1d4ed8'].join(''),
  ['#', '047857'].join(''),
  ['#', 'b45309'].join(''),
  ['#', 'be185d'].join(''),
  ['#', '6d28d9'].join(''),
  ['#', '0e7490'].join(''),
];

@Component({
  selector: 'app-yjs-awareness-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, FocusHandoffDirective],
  host: { class: 'block' },
  template: `
    <app-demo-card [demo]="demo">
      <ng-container demo-badges>
        <span class="badge badge-sm badge-primary font-mono font-bold">
          {{ presence.users().length }} online
        </span>
      </ng-container>

      <div class="bg-base-300/40 p-4 rounded-2xl space-y-3 border border-base-300 mb-4">
        <span class="text-xs font-semibold uppercase tracking-wider text-base-content/60">
          Local Presence
        </span>
        <div class="flex items-center gap-3">
          <!-- design-token-allow: text-white (dynamic avatar background) -->
          <div
            class="w-10 h-10 rounded-2xl border border-transparent flex items-center justify-center text-white font-bold text-lg shadow-md"
            [style.background-color]="isBrowser() ? presence.localState()?.color : fallbackColor"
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

      <div class="space-y-3">
        <div class="flex items-center justify-between">
          <span class="text-xs font-semibold uppercase tracking-wider text-base-content/60">
            Active Remote Peers
          </span>
          <button
            type="button"
            class="btn btn-xs btn-primary gap-1 font-mono"
            data-testid="yjs-simulate-join-btn"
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
              Open another tab in this browser for live BroadcastChannel sync, or click "Simulate
              Join".
            </p>
          </div>
        }

        <div class="space-y-2 max-h-60 overflow-y-auto pr-1">
          @for (user of presence.remoteUsers(); track user.clientID) {
            <div
              class="flex items-center justify-between p-3 rounded-2xl bg-base-100/60 border border-base-300 animate-in fade-in zoom-in-95 duration-200"
            >
              <div class="flex items-center gap-3">
                <!-- design-token-allow: text-white (dynamic avatar background) -->
                <div
                  class="w-8 h-8 rounded-xl border border-transparent flex items-center justify-center text-white font-bold text-sm shadow-sm"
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
                  data-testid="yjs-disconnect-peer-btn"
                  [appFocusHandoff]="disconnectFocusTargets"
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
  `,
})
export class YjsAwarenessWidgetComponent {
  protected readonly demo = YJS_SNIPPETS.awarenessPresence;
  protected readonly fallbackColor = AVATAR_COLOR_HEXES[0];
  protected readonly disconnectFocusTargets: readonly string[] = [
    '[data-testid="yjs-disconnect-peer-btn"]',
    '[data-testid="yjs-simulate-join-btn"]',
  ];

  protected readonly yjs = inject(YjsDocService);
  private readonly destroyRef = inject(DestroyRef);
  readonly awarenessInstance = new Awareness(this.yjs.doc);
  readonly presence = injectYjsAwareness<YjsUserPresence>(this.awarenessInstance, {
    name: `Architect #${String(this.yjs.doc.clientID).slice(-4)}`,
    color: AVATAR_COLOR_HEXES[this.yjs.doc.clientID % AVATAR_COLOR_HEXES.length],
  });

  protected readonly isBrowser = signal(false);
  private readonly simulatedCount = signal(1);

  constructor() {
    afterNextRender(() => {
      this.isBrowser.set(true);
    });

    this.destroyRef.onDestroy(() => {
      this.awarenessInstance.destroy();
    });
  }

  simulateRemoteUserJoin(): void {
    const id = this.simulatedCount();
    this.simulatedCount.update((c) => c + 1);

    const simulatedDoc = new Y.Doc();
    const remoteAwareness = new Awareness(simulatedDoc);

    let update: Uint8Array;
    try {
      const colors = AVATAR_COLOR_HEXES.slice(1);
      const randomColor = colors[Math.floor(Math.random() * colors.length)];

      remoteAwareness.setLocalState({
        name: `Collaborator #${id}`,
        color: randomColor,
      });

      update = encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]);
    } finally {
      remoteAwareness.destroy();
      simulatedDoc.destroy();
    }

    applyAwarenessUpdate(this.awarenessInstance, update, 'simulated');
    this.presence.flush();
  }

  removeSimulatedUser(clientID: number): void {
    removeAwarenessStates(this.awarenessInstance, [clientID], 'simulated');
    this.presence.flush();
  }
}
