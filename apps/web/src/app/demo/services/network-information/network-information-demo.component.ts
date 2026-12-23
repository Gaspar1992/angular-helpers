import { afterNextRender, Component, type OnDestroy, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import {
  NetworkInformationService,
  injectNetworkInformation,
  type NetworkInformation,
} from '@angular-helpers/browser-web-apis';
import { CodeBlockComponent } from '../../../docs/shared/code-block/code-block.component';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-network-information-demo',
  providers: [NetworkInformationService],
  imports: [DemoCardComponent, CodeBlockComponent, ApiSupportBannerComponent],
  styleUrls: ['../demo.styles.css'],
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Network Information"
        icon="📶"
        titleId="net-title"
        description="Live connection quality tracking. Detect bandwidth changes, effective connection types, and offline/online transitions."
        [supported]="supported()"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Network_Information_API"
        unsupportedMessage="Detailed connection metrics (navigator.connection) are only exposed in Chromium-based browsers; basic online/offline status still works."
        [error]="error()"
        (retry)="startWatch()"
        (resetError)="resetError()"
      >
        <span apiHeaderBadges class="badge badge-info font-black">{{ apiMode() }}</span>

        <div apiControls class="svc-controls mb-8">
          <div class="segmented" role="group" aria-label="API mode">
            <button
              type="button"
              class="btn btn-sm font-black"
              [class.active]="apiMode() === 'Service'"
              [attr.aria-pressed]="apiMode() === 'Service'"
              (click)="setMode('Service')"
            >
              Service
            </button>
            <button
              type="button"
              class="btn btn-sm font-black"
              [class.active]="apiMode() === 'Signal Fn'"
              [attr.aria-pressed]="apiMode() === 'Signal Fn'"
              (click)="setMode('Signal Fn')"
            >
              Signal Fn
            </button>
          </div>
          <div
            class="flex items-center gap-2 px-4 py-2 rounded-xl bg-base-content/5 border border-base-content/5 shadow-inner"
          >
            <span class="text-[10px] font-black uppercase tracking-widest text-text-muted"
              >Status</span
            >
            @if (apiMode() === 'Service' ? networkInfo().online : fnRef.online()) {
              <span class="badge badge-success font-black">ONLINE</span>
            } @else {
              <span class="badge badge-error font-black">OFFLINE</span>
            }
          </div>
        </div>

        <div class="svc-result">
          @if (apiMode() === 'Service') {
            <div class="kv-row">
              <span class="kv-key">Connection Type</span>
              <span class="kv-val text-primary">{{ networkInfo().type ?? 'N/A' }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-key">Effective Type</span>
              <span class="kv-val text-secondary">{{ networkInfo().effectiveType ?? 'N/A' }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-key">Downlink</span>
              <span class="kv-val text-accent">{{ networkInfo().downlink ?? 0 }} Mbps</span>
            </div>
            <div class="kv-row">
              <span class="kv-key">RTT</span>
              <span class="kv-val text-info">{{ networkInfo().rtt ?? 0 }} ms</span>
            </div>
          } @else {
            <div class="kv-row">
              <span class="kv-key">type()</span>
              <span class="kv-val text-primary">{{ fnRef.type() ?? 'N/A' }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-key">effectiveType()</span>
              <span class="kv-val text-secondary">{{ fnRef.effectiveType() ?? 'N/A' }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-key">downlink()</span>
              <span class="kv-val text-accent">{{ fnRef.downlink() ?? 0 }} Mbps</span>
            </div>
            <div class="kv-row">
              <span class="kv-key">rtt()</span>
              <span class="kv-val text-info">{{ fnRef.rtt() ?? 0 }} ms</span>
            </div>
            <div class="kv-row">
              <span class="kv-key">saveData()</span>
              <span class="kv-val text-warning">{{ fnRef.saveData() ? 'YES' : 'NO' }}</span>
            </div>
          }
        </div>

        @if (apiMode() === 'Signal Fn') {
          <div class="mt-8 animate-in fade-in slide-in-from-bottom-2 duration-500">
            <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-3">
              Signal Composition Example
            </p>
            @defer (on viewport) {
              <app-code-block
                code="import { injectNetworkInformation } from '@angular-helpers/browser-web-apis';

readonly net = injectNetworkInformation();

// Access signals directly:
// net.online(), net.effectiveType(), net.downlink()"
              />
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 font-mono"
              >
                Loading code example…
              </div>
            }
          </div>
        } @else {
          <div class="mt-8 animate-in fade-in slide-in-from-bottom-2 duration-500">
            <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-3">
              Manual RxJS Stream
            </p>
            @defer (on viewport) {
              <app-code-block
                code="import { NetworkInformationService } from '@angular-helpers/browser-web-apis';

readonly svc = inject(NetworkInformationService);

ngOnInit() {
  const current = this.svc.getSnapshot();
  this.svc.watch().subscribe(info => { ... });
}"
              />
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 font-mono"
              >
                Loading code example…
              </div>
            }
          </div>
        }
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class NetworkInformationDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['network-information'];
  private readonly svc = inject(NetworkInformationService);
  private readonly subs: Subscription[] = [];

  readonly supported = signal(false);
  readonly apiMode = signal<'Service' | 'Signal Fn'>('Service');
  readonly networkInfo = signal<NetworkInformation>({
    online: true,
  });
  readonly error = signal<NormalizedApiError | null>(null);
  readonly fnRef = injectNetworkInformation();

  constructor() {
    afterNextRender(() => {
      const isSupported = this.svc.isSupported();
      this.supported.set(isSupported);
      if (typeof navigator !== 'undefined') {
        this.networkInfo.set(this.svc.getSnapshot());
      }
      if (isSupported) {
        this.startWatch();
      }
    });
  }

  startWatch(): void {
    if (!this.supported()) return;
    this.error.set(null);
    this.subs.forEach((s) => s.unsubscribe());
    this.subs.length = 0;
    this.subs.push(
      this.svc.watch().subscribe({
        next: (n) => this.networkInfo.set(n),
        error: (err: unknown) => this.error.set(normalizeApiError(err, 'Network Information')),
      }),
    );
  }

  setMode(mode: 'Service' | 'Signal Fn'): void {
    this.apiMode.set(mode);
  }

  resetError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
  }
}
