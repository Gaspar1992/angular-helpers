import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { injectWebTransportResource } from '@angular-helpers/browser-web-apis';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoFieldComponent } from '../../shared/demo-field.component';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-web-transport-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, ApiSupportBannerComponent, DemoFieldComponent],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="WebTransport Resource"
        icon="⚡"
        titleId="wt-title"
        description="Modern low-latency HTTP/3 & QUIC multiplexed streams and datagrams via Angular Signal Resource (rxResource)."
        [supported]="wt.isSupported()"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/WebTransport_API"
        [error]="effectiveError()"
        (retry)="retry()"
        (resetError)="resetError()"
      >
        <span apiHeaderBadges class="badge badge-outline font-black uppercase">{{
          wt.status()
        }}</span>

        <div
          apiControls
          class="svc-controls mb-6 flex flex-wrap gap-3"
          [style.align-items]="'flex-end'"
        >
          <app-demo-field
            fieldId="wt-server-url"
            label="WebTransport URL"
            class="flex-1 min-w-[220px]"
          >
            <input
              id="wt-server-url"
              type="text"
              class="input input-bordered w-full"
              [value]="inputUrl()"
              (input)="updateInput($event)"
              placeholder="https://echo.webtransport.day"
              [disabled]="!wt.isSupported()"
            />
          </app-demo-field>
          <button
            type="button"
            class="btn btn-primary font-black"
            (click)="connect()"
            [disabled]="!wt.isSupported() || wt.status() === 'connected' || !inputUrl().trim()"
          >
            Connect
          </button>
          <button
            type="button"
            class="btn btn-danger font-black"
            (click)="disconnect()"
            [disabled]="wt.status() === 'closed'"
          >
            Disconnect
          </button>
          <button
            type="button"
            class="btn btn-accent font-black"
            (click)="sendTestDatagram()"
            [disabled]="!wt.isSupported() || wt.status() !== 'connected'"
          >
            Send Datagram 🚀
          </button>
        </div>

        <div class="space-y-4">
          <div class="p-4 rounded-2xl bg-base-content/5 border border-base-content/5">
            <span class="text-xs font-bold text-text-muted uppercase tracking-wider block mb-1">
              Latest Inbound Datagram Payload
            </span>
            @if (wt.datagram()) {
              <code class="text-sm font-mono text-accent break-all">
                {{ decodedDatagram() }}
              </code>
            } @else {
              <span class="text-xs italic text-text-muted">
                {{
                  wt.status() === 'connected'
                    ? 'Connected. Waiting for datagrams...'
                    : 'Not connected'
                }}
              </span>
            }
          </div>

          <p class="text-xs text-text-muted italic m-0">
            * WebTransport requires an active HTTP/3 + QUIC server (e.g.
            <code class="font-mono">https://echo.webtransport.day</code>).
          </p>
        </div>
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class WebTransportDemoComponent {
  protected readonly demo = BROWSER_API_SNIPPETS['web-transport'];
  readonly inputUrl = signal<string>('https://echo.webtransport.day');
  readonly activeUrl = signal<string>('');
  readonly error = signal<NormalizedApiError | null>(null);
  private lastAction: (() => void | Promise<void>) | null = null;

  readonly wt = injectWebTransportResource(this.activeUrl);

  readonly effectiveError = computed<NormalizedApiError | null>(() => {
    const manual = this.error();
    if (manual) return manual;
    if (this.wt.status() === 'error') {
      return {
        kind: 'network',
        title: 'WebTransport connection error',
        message: 'Failed to establish QUIC session.',
        recoveryHint:
          'Verify that the HTTP/3 server is reachable and UDP port 443 is unblocked by your firewall, then retry.',
        isPermissionDenied: false,
      };
    }
    return null;
  });

  updateInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input) {
      this.inputUrl.set(input.value);
    }
  }

  connect(): void {
    const targetUrl = this.inputUrl().trim();
    if (!targetUrl) return;
    this.lastAction = () => this.connect();
    this.error.set(null);
    if (this.activeUrl() === targetUrl) {
      this.wt.resource.reload();
    } else {
      this.activeUrl.set(targetUrl);
    }
  }

  disconnect(): void {
    this.wt.close();
    this.activeUrl.set('');
    this.error.set(null);
  }

  decodedDatagram(): string {
    const raw = this.wt.datagram();
    if (!raw) return '';
    try {
      return new TextDecoder().decode(raw);
    } catch {
      return `[Binary Data ${raw.byteLength} bytes]`;
    }
  }

  async sendTestDatagram(): Promise<void> {
    if (!this.wt.isSupported() || this.wt.status() !== 'connected') return;
    this.lastAction = () => this.sendTestDatagram();
    this.error.set(null);
    try {
      const message = `Ping from Angular: ${new Date().toLocaleTimeString()}`;
      const payload = new TextEncoder().encode(message);
      await this.wt.sendDatagram(payload);
    } catch (err) {
      this.error.set(normalizeApiError(err, 'WebTransport'));
    }
  }

  retry(): void {
    if (this.lastAction) {
      void this.lastAction();
    } else {
      this.connect();
    }
  }

  resetError(): void {
    this.error.set(null);
    if (this.wt.status() === 'error') {
      this.activeUrl.set('');
    }
  }
}
