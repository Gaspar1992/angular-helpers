import { Component, input } from '@angular/core';
import type { Stat } from '../../models/stat.model';

@Component({
  selector: 'app-stats-bar',
  template: `
    <div class="border-b border-base-content/10 bg-base-200/35 backdrop-blur-md">
      <div role="list" class="max-width-container grid grid-cols-2 sm:grid-cols-4">
        @for (s of stats(); track s.label) {
          <div
            role="listitem"
            class="flex flex-col items-center py-9 px-4 gap-1.5 border-r border-base-content/8 even:border-r-0 sm:even:border-r sm:[&:last-child]:border-r-0 [&:nth-child(n+3)]:border-t border-base-content/8 sm:[&:nth-child(n+3)]:border-t-0"
          >
            <span
              class="stat-value text-3xl sm:text-4xl font-black tracking-tighter leading-none bg-gradient-to-b from-white to-base-content/70 bg-clip-text text-transparent"
            >
              {{ s.value }}
            </span>
            <span
              class="text-[11px] font-bold uppercase tracking-[0.18em] text-base-content/60 text-center leading-snug"
            >
              {{ s.label }}
            </span>
          </div>
        }
      </div>
    </div>
  `,
  styles: `
    @media (forced-colors: active) {
      .stat-value {
        background: none;
        color: CanvasText;
        -webkit-text-fill-color: CanvasText;
      }
    }
  `,
})
export class StatsBarComponent {
  readonly stats = input.required<readonly Stat[]>();
}
