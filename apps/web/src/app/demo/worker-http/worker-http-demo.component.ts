import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TransportCardComponent } from './cards/transport-card.component';
import { HmacCardComponent } from './cards/hmac-card.component';
import { HashCardComponent } from './cards/hash-card.component';
import { AesCardComponent } from './cards/aes-card.component';
import { BackendCardComponent } from './cards/backend-card.component';
import { CancellationCardComponent } from './cards/cancellation-card.component';
import { SerializerComparisonCardComponent } from './cards/serializer-comparison-card.component';
import { WorkerVsHttpClientCardComponent } from './cards/worker-vs-httpclient-card.component';
import { StreamsPolyfillCardComponent } from './cards/streams-polyfill-card.component';
import { WorkerHttpDemoLogService } from './shared/log.service';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';

@Component({
  selector: 'app-worker-http-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [WorkerHttpDemoLogService],
  imports: [
    TransportCardComponent,
    HmacCardComponent,
    HashCardComponent,
    AesCardComponent,
    BackendCardComponent,
    CancellationCardComponent,
    SerializerComparisonCardComponent,
    WorkerVsHttpClientCardComponent,
    StreamsPolyfillCardComponent,
    DemoHeroComponent,
    WidgetErrorFallbackComponent,
    ScrollableRegionDirective,
  ],
  template: `
    <div class="demo-page">
      <app-demo-hero
        icon="🚀"
        eyebrow="Off-Main-Thread Processing"
        title="Worker HTTP"
        subtitle="Off-main-thread HTTP with typed RPC bridge and pool orchestration."
        [tags]="[
          { label: 'Worker Transport', tone: 'primary' },
          { label: 'HMAC Crypto', tone: 'secondary' },
          { label: 'Content Hashing', tone: 'accent' },
          { label: 'AES Encryption', tone: 'info' },
          { label: 'HttpBackend', tone: 'success' },
          { label: 'Cancellation', tone: 'primary' },
          { label: 'TOON Serializer', tone: 'secondary' },
          { label: 'Streams Polyfill', tone: 'info' },
        ]"
      />

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-8">
        @boundary {
          <app-worker-http-transport-card />
        } @error (let err) {
          <app-widget-error-fallback
            [error]="err"
            widgetName="Worker Transport"
            [compact]="true"
            (retry)="$reset()"
          />
        }
        @boundary {
          <app-worker-http-hmac-card />
        } @error (let err) {
          <app-widget-error-fallback
            [error]="err"
            widgetName="HMAC Signing"
            [compact]="true"
            (retry)="$reset()"
          />
        }
        @boundary {
          <app-worker-http-hash-card />
        } @error (let err) {
          <app-widget-error-fallback
            [error]="err"
            widgetName="Content Hashing"
            [compact]="true"
            (retry)="$reset()"
          />
        }
        @boundary {
          <app-worker-http-aes-card />
        } @error (let err) {
          <app-widget-error-fallback
            [error]="err"
            widgetName="AES Encryption"
            [compact]="true"
            (retry)="$reset()"
          />
        }
      </div>

      <div class="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-8">
        @boundary {
          <app-worker-http-streams-polyfill-card />
        } @error (let err) {
          <app-widget-error-fallback
            [error]="err"
            widgetName="Streams Polyfill"
            [compact]="true"
            (retry)="$reset()"
          />
        }
        @boundary {
          <app-worker-http-cancellation-card />
        } @error (let err) {
          <app-widget-error-fallback
            [error]="err"
            widgetName="Request Cancellation"
            [compact]="true"
            (retry)="$reset()"
          />
        }
      </div>

      <div class="mt-8 grid grid-cols-1 gap-8">
        @boundary {
          <app-worker-http-backend-card />
        } @error (let err) {
          <app-widget-error-fallback
            [error]="err"
            widgetName="Worker HttpBackend"
            [compact]="true"
            (retry)="$reset()"
          />
        }
        @boundary {
          <app-worker-http-serializer-comparison-card />
        } @error (let err) {
          <app-widget-error-fallback
            [error]="err"
            widgetName="Serializer Comparison"
            [compact]="true"
            (retry)="$reset()"
          />
        }
        @boundary {
          <app-worker-http-vs-httpclient-card />
        } @error (let err) {
          <app-widget-error-fallback
            [error]="err"
            widgetName="Worker vs HttpClient"
            [compact]="true"
            (retry)="$reset()"
          />
        }
      </div>

      <section class="mt-16 demo-card p-6 sm:p-7" aria-label="Activity log">
        <div class="flex items-center justify-between mb-8">
          <h2 class="svc-card-title text-xl font-black">Activity Log</h2>
          <button
            type="button"
            (click)="clearLogs()"
            class="btn btn-secondary btn-sm"
            [disabled]="logs().length === 0"
          >
            Clear Logs
          </button>
        </div>

        @if (logs().length === 0) {
          <div
            class="py-12 text-center bg-base-content/5 rounded-2xl border border-dashed border-base-content/10"
          >
            <p class="text-sm text-text-muted font-medium italic">
              No activity yet. Try the demos above!
            </p>
          </div>
        } @else {
          <div
            class="p-6 bg-base-100/55 border border-border-subtle rounded-2xl shadow-inner space-y-3 max-h-80 overflow-y-auto"
            [appScrollableRegion]="'Worker HTTP activity log'"
          >
            @for (entry of logs(); track entry.id) {
              <div
                class="flex items-center gap-4 p-3 rounded-xl text-sm transition-colors hover:bg-base-content/5"
                [class.text-success]="entry.type === 'success'"
                [class.text-error]="entry.type === 'error'"
                [class.text-base-content/85]="entry.type === 'info'"
              >
                <span class="text-[10px] font-mono text-text-muted whitespace-nowrap">{{
                  entry.time
                }}</span>
                <span
                  class="badge badge-sm badge-secondary font-black shrink-0 min-w-[90px] text-center"
                  >{{ entry.section }}</span
                >
                <span class="flex-1 break-all font-semibold">{{ entry.message }}</span>
              </div>
            }
          </div>
        }
      </section>
    </div>
  `,
  host: { class: 'demo-surface' },
})
export class WorkerHttpDemoComponent {
  private readonly logService = inject(WorkerHttpDemoLogService);
  private readonly deepLink = inject(DemoDeepLinkService);
  protected readonly logs = this.logService.logs;

  constructor() {
    this.deepLink.connect({ section: 'worker-http' });
  }

  clearLogs(): void {
    this.logService.clear();
  }
}
