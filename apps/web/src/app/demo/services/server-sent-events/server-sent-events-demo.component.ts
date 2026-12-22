import { Component, type OnDestroy, inject, signal } from '@angular/core';
import { ServerSentEventsService } from '@angular-helpers/browser-web-apis';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';

@Component({
  selector: 'app-server-sent-events-demo',
  providers: [ServerSentEventsService],
  imports: [ApiSupportBannerComponent, DemoCardComponent],
  styleUrls: ['../demo.styles.css'],
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [hideHeading]="true"
        apiName="Server-Sent Events"
        icon="📡"
        titleId="sse-title"
        description="Receive real-time push updates from the server over a single HTTP connection."
        [supported]="supported"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events"
        [error]="error()"
        (retry)="connect()"
        (resetError)="resetError()"
      >
        @if (connected()) {
          <span apiHeaderBadges class="badge badge-primary animate-pulse font-black"
            >CONNECTED</span
          >
        }

        <div apiControls class="svc-controls mb-8">
          <button
            type="button"
            class="btn btn-primary font-black"
            (click)="connect()"
            [disabled]="connected() || !supported"
          >
            Connect to Stream
          </button>
          <button
            type="button"
            class="btn btn-danger font-black"
            (click)="disconnect()"
            [disabled]="!connected()"
          >
            Disconnect
          </button>
        </div>

        <div class="space-y-4">
          <span class="block text-xs font-bold uppercase tracking-wider text-base-content/70"
            >Inbound Events</span
          >
          @if (messages().length === 0) {
            <div
              class="py-12 text-center bg-base-content/5 rounded-2xl border border-dashed border-base-content/10 shadow-inner italic text-xs text-text-muted"
            >
              {{ connected() ? 'Waiting for events...' : 'No active stream' }}
            </div>
          } @else {
            <div class="svc-result space-y-3 max-h-48 overflow-y-auto no-scrollbar">
              @for (msg of messages(); track msg.id) {
                <div
                  class="flex items-center gap-3 p-3 rounded-xl bg-base-content/5 border border-base-content/5 animate-in slide-in-from-left-2 duration-300"
                >
                  <span class="text-[9px] font-mono text-text-muted whitespace-nowrap">{{
                    msg.time
                  }}</span>
                  <span class="font-bold text-accent italic flex-1 break-all">{{ msg.text }}</span>
                </div>
              }
            </div>
          }
        </div>
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class ServerSentEventsDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['server-sent-events'];
  private readonly svc = inject(ServerSentEventsService);
  private readonly demoUrl = 'https://api.angular-helpers.dev/events';

  readonly supported = typeof window !== 'undefined' && 'EventSource' in window;
  readonly connected = signal(false);
  readonly messages = signal<{ id: number; text: string; time: string }[]>([]);
  readonly error = signal<NormalizedApiError | null>(null);

  connect(): void {
    if (!this.supported) return;
    this.error.set(null);
    this.connected.set(true);
    try {
      this.svc.connect(this.demoUrl).subscribe({
        next: (msg) => {
          this.messages.update((prev) => [
            { id: Date.now(), text: String(msg.data), time: new Date().toLocaleTimeString() },
            ...prev.slice(0, 19),
          ]);
        },
        error: (err: unknown) => {
          this.connected.set(false);
          this.error.set(
            normalizeApiError(
              err instanceof Error
                ? err
                : new Error('Unable to connect to the Server-Sent Events stream.'),
              'Server-Sent Events',
            ),
          );
        },
      });
    } catch (err) {
      this.connected.set(false);
      this.error.set(normalizeApiError(err, 'Server-Sent Events'));
    }
  }

  disconnect(): void {
    this.svc.disconnect(this.demoUrl);
    this.connected.set(false);
  }

  resetError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    this.disconnect();
  }
}
