import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { needsPolyfill } from '@angular-helpers/worker-http/streams-polyfill';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { WORKER_HTTP_SNIPPETS } from '../worker-http.snippets';

interface StreamCapability {
  readonly name: string;
  readonly supported: boolean;
  readonly details?: string;
}

@Component({
  selector: 'app-worker-http-streams-polyfill-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent],
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card h-full">
      <ng-container demo-badges>
        <span class="badge badge-info font-black">Safari Support</span>
      </ng-container>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
        <button type="button" (click)="detectCapabilities()" class="btn btn-primary">
          Detect Capabilities
        </button>
        <button type="button" (click)="simulateLegacySafari()" class="btn btn-secondary">
          Simulate Safari 17
        </button>
      </div>

      @if (detectionResult()) {
        <div class="space-y-4 mt-auto">
          <!-- Polyfill Needed -->
          <div
            class="p-5 rounded-2xl border bg-base-100/55"
            [class.border-success/20]="!detectionResult()?.needsPolyfill"
            [class.border-warning/20]="detectionResult()?.needsPolyfill"
          >
            <div class="flex items-center justify-between mb-2">
              <span class="font-black text-xs uppercase tracking-widest text-text-muted">
                Polyfill Required
              </span>
              <span
                class="badge badge-sm font-black"
                [class.badge-success]="!detectionResult()?.needsPolyfill"
                [class.badge-warning]="detectionResult()?.needsPolyfill"
              >
                {{ detectionResult()?.needsPolyfill ? 'YES' : 'NO' }}
              </span>
            </div>
            <p
              class="text-sm font-bold"
              [class.text-success]="!detectionResult()?.needsPolyfill"
              [class.text-warning]="detectionResult()?.needsPolyfill"
            >
              {{
                detectionResult()?.needsPolyfill
                  ? 'Safari 16-17 detected — ponyfill needed'
                  : 'Native transferable streams supported'
              }}
            </p>
          </div>

          <!-- User Agent -->
          <div class="mono-block">
            <span class="text-[9px] font-black uppercase tracking-widest text-primary">
              User Agent
            </span>
            <p
              class="text-[11px] font-mono break-all mt-2 text-base-content/70 leading-relaxed m-0"
            >
              {{ detectionResult()?.userAgent }}
            </p>
          </div>

          <!-- Capabilities Grid -->
          <div class="grid grid-cols-2 gap-2">
            @for (cap of detectionResult()?.capabilities; track cap.name) {
              <div
                class="p-3 rounded-xl text-xs flex items-center justify-between bg-base-100/55 border border-border-subtle"
              >
                <span class="font-bold opacity-80">{{ cap.name }}</span>
                <span
                  class="badge badge-xs font-black"
                  [class.badge-success]="cap.supported"
                  [class.badge-error]="!cap.supported"
                >
                  {{ cap.supported ? '✓' : '✗' }}
                </span>
              </div>
            }
          </div>

          <!-- Safari Version Detection -->
          @if (detectionResult()?.safariVersion) {
            <div
              class="p-3 bg-info/10 border border-info/20 rounded-xl text-xs flex items-center justify-between"
            >
              <span class="text-info font-black">Safari Version</span>
              <div class="flex items-center gap-2">
                <span class="font-mono font-bold text-info">{{
                  detectionResult()?.safariVersion
                }}</span>
                @if (detectionResult()?.isLegacySafari) {
                  <span class="badge badge-warning badge-xs font-black">LEGACY</span>
                }
              </div>
            </div>
          }
        </div>
      }
    </app-demo-card>
  `,
  host: { class: 'demo-surface' },
})
export class StreamsPolyfillCardComponent {
  protected readonly demo = WORKER_HTTP_SNIPPETS.streamsPolyfill;
  private readonly log = inject(WorkerHttpDemoLogService);

  protected readonly detectionResult = signal<{
    needsPolyfill: boolean;
    userAgent: string;
    capabilities: StreamCapability[];
    safariVersion?: string;
    isLegacySafari?: boolean;
  } | null>(null);

  detectCapabilities(): void {
    const userAgent = navigator.userAgent;
    const capabilities = this.checkCapabilities();
    const needsPoly = needsPolyfill();
    const safariVer = this.extractSafariVersion(userAgent);
    const isLegacy = this.checkLegacySafari(userAgent);

    this.detectionResult.set({
      needsPolyfill: needsPoly,
      userAgent,
      capabilities,
      safariVersion: safariVer,
      isLegacySafari: isLegacy,
    });

    this.log.log(
      'Streams',
      `Detection: ${needsPoly ? 'Ponyfill needed' : 'Native streams OK'} (${userAgent.slice(0, 50)}...)`,
      needsPoly ? 'error' : 'success',
    );
  }

  simulateLegacySafari(): void {
    // Simulate Safari 17 user agent for testing
    const simulatedUA =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
    const needsPoly = needsPolyfill(simulatedUA);
    const isLegacy = this.checkLegacySafari(simulatedUA);
    const safariVer = this.extractSafariVersion(simulatedUA);

    this.detectionResult.set({
      needsPolyfill: needsPoly,
      userAgent: simulatedUA,
      capabilities: [
        { name: 'ReadableStream', supported: true },
        { name: 'TransformStream', supported: true },
        { name: 'Transferable', supported: false, details: 'Not transferable in Safari 16-17' },
      ],
      safariVersion: safariVer,
      isLegacySafari: isLegacy,
    });

    this.log.log(
      'Streams',
      `Simulated Safari 17: ${needsPoly ? 'needs ponyfill' : 'native OK'}`,
      'info',
    );
  }

  private checkLegacySafari(userAgent: string): boolean {
    const isSafari =
      /Safari/.test(userAgent) && !/Chrome/.test(userAgent) && !/Chromium/.test(userAgent);
    if (!isSafari) return false;
    const match = /Version\/(\d+)/.exec(userAgent);
    if (!match) return false;
    return Number.parseInt(match[1], 10) < 18;
  }

  private checkCapabilities(): StreamCapability[] {
    const capabilities: StreamCapability[] = [
      {
        name: 'ReadableStream',
        supported: typeof ReadableStream !== 'undefined',
      },
      {
        name: 'TransformStream',
        supported: typeof TransformStream !== 'undefined',
      },
      {
        name: 'WritableStream',
        supported: typeof WritableStream !== 'undefined',
      },
    ];

    // Test actual transferable support
    try {
      const rs = new ReadableStream({
        start(controller) {
          controller.close();
        },
      });
      const channel = new MessageChannel();
      channel.port1.postMessage(rs, [rs as unknown as Transferable]);
      channel.port1.close();
      channel.port2.close();
      capabilities.push({ name: 'Transferable', supported: true });
    } catch {
      capabilities.push({
        name: 'Transferable',
        supported: false,
        details: 'Streams not transferable (Safari 16-17)',
      });
    }

    return capabilities;
  }

  private extractSafariVersion(ua: string): string | undefined {
    const match = /Version\/(\d+)/.exec(ua);
    return match?.[1];
  }
}
