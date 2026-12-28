import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { CORE_SNIPPETS } from '../core.snippets';

@Component({
  selector: 'app-core-platform-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent],
  host: { class: 'block' },
  template: `
    <app-demo-card [demo]="demo" data-testid="core-platform-card">
      <ng-container demo-badges>
        <span
          class="shrink-0 px-2.5 py-1 rounded-full text-xs font-bold border"
          [class.bg-success/15]="platform.isBrowser"
          [class.text-success]="platform.isBrowser"
          [class.border-success/35]="platform.isBrowser"
          [class.bg-info/15]="!platform.isBrowser"
          [class.text-info]="!platform.isBrowser"
          [class.border-info/35]="!platform.isBrowser"
          data-testid="core-platform-badge"
        >
          {{ platform.isBrowser ? 'Browser' : 'Server (SSR)' }}
        </span>
      </ng-container>

      <dl class="grid grid-cols-2 gap-3 m-0">
        <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
          <dt class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
            isBrowser
          </dt>
          <dd class="text-sm font-mono font-bold text-base-content m-0 mt-1">
            {{ platform.isBrowser }}
          </dd>
        </div>
        <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
          <dt class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
            isServer
          </dt>
          <dd class="text-sm font-mono font-bold text-base-content m-0 mt-1">
            {{ platform.isServer }}
          </dd>
        </div>
        <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
          <dt class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
            WINDOW Token
          </dt>
          <dd class="text-sm font-mono font-bold text-base-content m-0 mt-1">
            {{ platform.window ? 'Resolved' : 'null (SSR safe)' }}
          </dd>
        </div>
        <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
          <dt class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
            DOCUMENT Token
          </dt>
          <dd class="text-sm font-mono font-bold text-base-content m-0 mt-1">
            {{ platform.document ? 'Resolved' : 'null (SSR safe)' }}
          </dd>
        </div>
        <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
          <dt class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
            Hardware Cores
          </dt>
          <dd class="text-sm font-mono font-bold text-base-content m-0 mt-1">
            {{ hardwareCores() }}
          </dd>
        </div>
        <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
          <dt class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
            Viewport
          </dt>
          <dd class="text-sm font-mono font-bold text-base-content m-0 mt-1">
            {{ viewportSummary() }}
          </dd>
        </div>
      </dl>
    </app-demo-card>
  `,
})
export class CorePlatformWidgetComponent {
  protected readonly demo = CORE_SNIPPETS.platformDetection;
  protected readonly platform = injectPlatform();

  protected readonly hardwareCores = computed(() => {
    const nav = this.platform.window?.navigator;
    return nav?.hardwareConcurrency ? `${nav.hardwareConcurrency} logical cores` : 'Unavailable';
  });

  protected readonly viewportSummary = computed(() => {
    const win = this.platform.window;
    return win ? `${win.innerWidth} × ${win.innerHeight}px` : 'SSR (no viewport)';
  });
}
