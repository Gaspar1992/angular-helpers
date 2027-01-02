import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';

@Component({
  selector: 'app-map-telemetry',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe],
  template: `
    <div class="demo-card p-3.5 sm:p-4">
      <h2 class="text-sm font-bold flex items-center gap-2 mb-3 text-base-content m-0">
        <svg
          aria-hidden="true"
          xmlns="http://www.w3.org/2000/svg"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
          class="text-info"
        >
          <path d="M2 12h4l2-9 5 18 3-10 5 3"></path>
        </svg>
        Map Telemetry
      </h2>

      <div class="grid grid-cols-2 gap-2 mb-3">
        <div class="bg-base-content/5 rounded-xl p-2.5 border border-base-content/10 min-w-0">
          <div class="text-[10px] font-black uppercase tracking-widest text-text-muted mb-0.5">
            Center
          </div>
          <div class="text-xs font-mono tracking-tight text-base-content font-bold truncate">
            {{ center()[0].toFixed(3) }}, {{ center()[1].toFixed(3) }}
          </div>
        </div>
        <div class="bg-base-content/5 rounded-xl p-2.5 border border-base-content/10 min-w-0">
          <div class="text-[10px] font-black uppercase tracking-widest text-text-muted mb-0.5">
            Zoom
          </div>
          <div class="text-xs font-mono tracking-tight text-info font-bold">
            {{ zoom() | number: '1.1-2' }}
          </div>
        </div>
      </div>

      <h3 class="text-[10px] font-black uppercase tracking-widest text-text-muted mb-1.5 px-0.5">
        Pointer Inspection
      </h3>
      <div
        class="bg-base-content/5 rounded-xl p-2.5 border border-base-content/10 font-mono text-xs min-h-[56px] flex flex-col justify-center"
      >
        @if (lastClick(); as click) {
          <div class="space-y-1.5 animate-in fade-in duration-300">
            <div
              class="flex justify-between items-center gap-2 pb-1.5 border-b border-base-content/10"
            >
              <span class="text-[10px] font-bold uppercase text-text-muted">Coord</span>
              <span class="font-bold text-success truncate"
                >{{ click.coordinate?.[0]?.toFixed(4) }},
                {{ click.coordinate?.[1]?.toFixed(4) }}</span
              >
            </div>
            <div class="flex justify-between items-center gap-2">
              <span class="text-[10px] font-bold uppercase text-text-muted">Viewport</span>
              <span class="font-bold text-base-content/85"
                >{{ click.pixel?.[0] | number: '1.0-0' }}px,
                {{ click.pixel?.[1] | number: '1.0-0' }}px</span
              >
            </div>
          </div>
        } @else {
          <div class="flex items-center justify-center gap-2 text-text-muted">
            <svg
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.75"
              stroke-linecap="round"
              stroke-linejoin="round"
              class="opacity-50 shrink-0"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <line x1="12" y1="2" x2="12" y2="22" />
            </svg>
            <span class="text-[10px] font-black uppercase tracking-wider"
              >Click map to inspect</span
            >
          </div>
        }
      </div>
    </div>
  `,
})
export class MapTelemetryComponent {
  readonly center = input.required<number[]>();
  readonly zoom = input.required<number>();
  readonly lastClick = input<any>();
}
