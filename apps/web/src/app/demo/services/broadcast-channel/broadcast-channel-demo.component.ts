import { ChangeDetectionStrategy, Component, type OnDestroy, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BroadcastChannelService } from '@angular-helpers/browser-web-apis';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';

@Component({
  selector: 'app-broadcast-channel-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [BroadcastChannelService],
  imports: [DemoCardComponent, FormsModule, ApiSupportBannerComponent, ScrollableRegionDirective],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Broadcast Channel"
        icon="📡"
        titleId="bc-title"
        description="Communicate between different tabs or windows of the same origin in real-time."
        [supported]="supported"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Broadcast_Channel_API"
        [error]="error()"
        (retry)="send()"
        (resetError)="resetError()"
      >
        <div apiControls class="space-y-2 mb-6">
          <label for="broadcast-message-input">Broadcast Message</label>
          <div class="flex gap-3">
            <input
              id="broadcast-message-input"
              type="text"
              [(ngModel)]="message"
              placeholder="Type to sync across tabs..."
              class="demo-input flex-1 font-bold"
              [disabled]="!supported"
            />
            <button
              type="button"
              class="btn btn-primary font-black px-8"
              (click)="send()"
              [disabled]="!message().trim() || !supported"
            >
              Broadcast
            </button>
          </div>
        </div>

        <div class="space-y-4 pt-2">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold uppercase tracking-wider text-base-content/70 m-0"
              >Inbound Stream</span
            >
            <button
              type="button"
              class="btn btn-secondary btn-xs font-black"
              (click)="clearMessages()"
            >
              Clear
            </button>
          </div>

          @if (messages().length === 0) {
            <div
              class="py-12 text-center bg-base-content/5 rounded-2xl border border-dashed border-base-content/10 shadow-inner"
            >
              <p class="text-[10px] font-black uppercase tracking-widest text-text-muted italic">
                No incoming data
              </p>
            </div>
          } @else {
            <div
              class="svc-result space-y-3 max-h-48 overflow-y-auto no-scrollbar"
              [appScrollableRegion]="'Broadcast Channel inbound messages'"
            >
              @for (msg of messages(); track msg.id) {
                <div
                  class="flex items-center gap-3 p-3 rounded-xl bg-base-content/5 border border-base-content/5 animate-in slide-in-from-left-2 duration-300"
                >
                  <span class="text-[9px] font-mono text-text-muted whitespace-nowrap">{{
                    msg.time
                  }}</span>
                  <span class="font-bold text-primary italic flex-1 break-all">{{ msg.text }}</span>
                </div>
              }
            </div>
          }
        </div>
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class BroadcastChannelDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['broadcast-channel'];
  private readonly svc = inject(BroadcastChannelService);
  private readonly channelName = 'demo-channel';

  readonly supported = this.svc.isSupported();
  readonly message = signal('');
  readonly messages = signal<{ id: number; text: string; time: string }[]>([]);
  readonly error = signal<NormalizedApiError | null>(null);

  constructor() {
    if (this.supported) {
      this.svc.open(this.channelName).subscribe({
        next: (msg) => {
          this.messages.update((prev) => [
            { id: Date.now(), text: String(msg), time: new Date().toLocaleTimeString() },
            ...prev.slice(0, 19),
          ]);
        },
        error: (err: unknown) => this.error.set(normalizeApiError(err, 'Broadcast Channel')),
      });
    }
  }

  send(): void {
    if (!this.supported || !this.message().trim()) return;
    this.error.set(null);
    try {
      this.svc.post(this.channelName, this.message());
      this.message.set('');
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Broadcast Channel'));
    }
  }

  clearMessages(): void {
    this.messages.set([]);
  }

  resetError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    this.svc.close(this.channelName);
  }
}
