import { ChangeDetectionStrategy, Component, model } from '@angular/core';

export type DemoApiMode = 'Service' | 'Signal Fn';

@Component({
  selector: 'app-api-mode-toggle',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: '../services/demo.styles.css',
  template: `
    <div class="segmented" role="group" aria-label="API mode">
      <button
        type="button"
        class="btn btn-sm font-black"
        [class.active]="mode() === 'Service'"
        [attr.aria-pressed]="mode() === 'Service'"
        (click)="mode.set('Service')"
      >
        Service
      </button>
      <button
        type="button"
        class="btn btn-sm font-black"
        [class.active]="mode() === 'Signal Fn'"
        [attr.aria-pressed]="mode() === 'Signal Fn'"
        (click)="mode.set('Signal Fn')"
      >
        Signal Fn
      </button>
    </div>
  `,
})
export class ApiModeToggleComponent {
  readonly mode = model<DemoApiMode>('Service');
}
