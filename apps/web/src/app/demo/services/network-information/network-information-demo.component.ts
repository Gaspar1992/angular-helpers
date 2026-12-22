import { afterNextRender, Component, type OnDestroy, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import {
  NetworkInformationService,
  injectNetworkInformation,
  type NetworkInformation,
} from '@angular-helpers/browser-web-apis';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-network-information-demo',
  providers: [NetworkInformationService],
  imports: [DemoCardComponent],
  styleUrls: ['../demo.styles.css'],
  template: `
    <app-demo-card [demo]="demo">
      <ng-container demo-badges>
        @if (supported()) {
          <span class="badge badge-success font-black">supported</span>
        } @else {
          <span class="badge badge-warning font-black">partial</span>
        }
        <span class="badge badge-info font-black">{{ apiMode() }}</span>
      </ng-container>

      <p class="svc-desc">
        Live connection quality tracking. Detect bandwidth changes, effective connection types, and
        offline/online transitions.
      </p>

      <div class="svc-controls mb-8">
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
  readonly fnRef = injectNetworkInformation();

  constructor() {
    afterNextRender(() => {
      const isSupported = this.svc.isSupported();
      this.supported.set(isSupported);
      if (typeof navigator !== 'undefined') {
        this.networkInfo.set(this.svc.getSnapshot());
      }
      if (isSupported) {
        this.subs.push(this.svc.watch().subscribe((n) => this.networkInfo.set(n)));
      }
    });
  }

  setMode(mode: 'Service' | 'Signal Fn'): void {
    this.apiMode.set(mode);
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
  }
}
