import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

@Component({
  selector: 'app-demo-city-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="surface-elevated rounded-xl p-4 min-w-[200px] text-sm border border-base-content/10"
    >
      <div class="flex items-center gap-2.5 mb-2.5 pb-2.5 border-b border-base-content/10">
        <div class="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
          🏙️
        </div>
        <div class="font-black text-base-content tracking-tight text-sm">{{ name() }}</div>
      </div>
      <div class="space-y-2 mb-3">
        <div class="flex justify-between items-center">
          <span class="text-text-muted font-bold uppercase text-[10px]">Population</span>
          <span class="text-base-content font-mono font-bold text-xs">{{
            population().toLocaleString()
          }}</span>
        </div>
      </div>
      <button
        type="button"
        class="btn btn-xs btn-primary btn-outline w-full rounded-lg font-bold"
        (click)="closed.emit()"
      >
        Close popup
      </button>
    </div>
  `,
})
export class DemoCityCardComponent {
  readonly name = input.required<string>();
  readonly population = input.required<number>();
  readonly closed = output<void>();
}
