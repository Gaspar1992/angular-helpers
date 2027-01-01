import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CodeBlockComponent } from '../../docs/shared/code-block/code-block.component';
import type { DemoApiMode } from './api-mode-toggle.component';

const DEFAULT_CONTAINER_CLASS = 'mt-8 animate-in fade-in slide-in-from-bottom-2 duration-500';

@Component({
  selector: 'app-demo-api-code-example',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CodeBlockComponent],
  template: `
    <div [class]="containerClass()">
      <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-3">
        {{ activeTitle() }}
      </p>
      @defer (on viewport) {
        <app-code-block [code]="activeCode()" />
      } @placeholder {
        <div
          class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 font-mono"
        >
          Loading code example…
        </div>
      }
      @if (activeBestFor(); as bestFor) {
        <p class="text-xs text-text-muted mt-4 font-medium leading-relaxed">
          <strong class="text-base-content">Best for:</strong> {{ bestFor }}
        </p>
      }
    </div>
  `,
})
export class DemoApiCodeExampleComponent {
  readonly mode = input.required<DemoApiMode>();
  readonly signalTitle = input.required<string>();
  readonly signalCode = input.required<string>();
  readonly serviceTitle = input.required<string>();
  readonly serviceCode = input.required<string>();
  readonly signalBestFor = input<string | undefined>(undefined);
  readonly serviceBestFor = input<string | undefined>(undefined);
  readonly containerClass = input<string>(DEFAULT_CONTAINER_CLASS);

  protected readonly activeTitle = computed(() =>
    this.mode() === 'Signal Fn' ? this.signalTitle() : this.serviceTitle(),
  );

  protected readonly activeCode = computed(() =>
    this.mode() === 'Signal Fn' ? this.signalCode() : this.serviceCode(),
  );

  protected readonly activeBestFor = computed(() =>
    this.mode() === 'Signal Fn' ? this.signalBestFor() : this.serviceBestFor(),
  );
}
