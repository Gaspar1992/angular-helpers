import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { DemoFieldComponent } from '../../shared/demo-field.component';

@Component({
  selector: 'app-feature-inspector',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoFieldComponent],
  template: `
    @if (selectedFeatures().length > 0) {
      <div class="demo-card p-3.5 sm:p-4 animate-in fade-in slide-in-from-right-4 duration-300">
        <div class="flex items-center justify-between gap-2 mb-3">
          <h2 class="text-sm font-bold flex items-center gap-2 text-base-content m-0">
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
              class="text-primary"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
            Inspector
          </h2>
          <button
            type="button"
            class="btn btn-xs btn-ghost font-bold text-text-muted hover:text-error hover:bg-error/10 rounded-lg"
            (click)="deselect.emit()"
          >
            Deselect
          </button>
        </div>

        @let feature = selectedFeatures()[0];
        <div class="space-y-3">
          <div class="bg-base-content/5 rounded-lg px-2.5 py-1.5 border border-base-content/10">
            <span class="text-[10px] font-black uppercase tracking-widest text-text-muted block"
              >Feature ID</span
            >
            <div class="font-mono text-xs break-all text-base-content/85">
              {{ feature.id }}
            </div>
          </div>

          @if (
            feature.id &&
            (feature.id.toString().startsWith('drawn-') || !feature.properties?.['population'])
          ) {
            <div class="space-y-2.5">
              <div>
                <label
                  for="fi-label"
                  class="text-[10px] font-black uppercase tracking-widest text-text-muted block mb-1"
                  >Label / Annotation</label
                >
                <input
                  id="fi-label"
                  type="text"
                  [value]="feature.properties?.['name'] || ''"
                  (input)="onUpdate(feature.id, { name: $any($event.target).value })"
                  class="input input-xs input-bordered w-full rounded-lg bg-base-content/5 font-semibold focus:border-border-control-primary text-base-content"
                  placeholder="e.g. Area A"
                />
              </div>

              <div class="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    for="fi-stroke"
                    class="text-[10px] font-black uppercase tracking-widest text-text-muted block mb-1"
                    >Stroke Color</label
                  >
                  <div class="flex items-center gap-1.5">
                    <input
                      id="fi-stroke"
                      type="color"
                      [value]="feature.properties?.['strokeColor'] || '#3b82f6'"
                      (input)="onUpdate(feature.id, { strokeColor: $any($event.target).value })"
                      class="w-8 h-7 rounded-md cursor-pointer border border-border-control bg-transparent shrink-0"
                    />
                    <span class="text-[11px] font-mono font-bold text-base-content/80 truncate">{{
                      feature.properties?.['strokeColor'] || '#3b82f6'
                    }}</span>
                  </div>
                </div>

                <div>
                  <label
                    for="fi-fill"
                    class="text-[10px] font-black uppercase tracking-widest text-text-muted block mb-1"
                    >Fill Color</label
                  >
                  <div class="flex items-center gap-1.5">
                    <input
                      id="fi-fill"
                      type="color"
                      [value]="feature.properties?.['fillColor'] || '#3b82f6'"
                      (input)="onUpdate(feature.id, { fillColor: $any($event.target).value })"
                      class="w-8 h-7 rounded-md cursor-pointer border border-border-control bg-transparent shrink-0"
                    />
                    <span class="text-[11px] font-mono font-bold text-base-content/80 truncate">{{
                      feature.properties?.['fillColor'] || '#3b82f6'
                    }}</span>
                  </div>
                </div>
              </div>

              <app-demo-field
                fieldId="fi-stroke-width"
                label="Stroke Width"
                [valueText]="(feature.properties?.['strokeWidth'] || 2) + 'px'"
                labelClass="text-[10px] font-black uppercase tracking-widest text-text-muted"
                valueClass="text-[10px] font-mono font-bold text-base-content"
              >
                <input
                  id="fi-stroke-width"
                  type="range"
                  min="1"
                  max="10"
                  step="1"
                  [value]="feature.properties?.['strokeWidth'] || 2"
                  (input)="onUpdate(feature.id, { strokeWidth: +$any($event.target).value })"
                  class="range range-primary range-xs a11y-target-min"
                />
              </app-demo-field>

              <app-demo-field
                fieldId="fi-fill-transparency"
                label="Fill Transparency"
                [valueText]="
                  (+$any(feature.properties?.['fillOpacity'] ?? 0.2) * 100).toFixed(0) + '%'
                "
                labelClass="text-[10px] font-black uppercase tracking-widest text-text-muted"
                valueClass="text-[10px] font-mono font-bold text-base-content"
              >
                <input
                  id="fi-fill-transparency"
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  [value]="feature.properties?.['fillOpacity'] ?? 0.2"
                  (input)="onUpdate(feature.id, { fillOpacity: +$any($event.target).value })"
                  class="range range-primary range-xs a11y-target-min"
                />
              </app-demo-field>
            </div>
          } @else {
            @if (feature.properties?.['name']) {
              <div class="bg-base-content/5 rounded-lg px-2.5 py-2 border border-base-content/10">
                <span class="text-[10px] font-black uppercase tracking-widest text-text-muted block"
                  >Name</span
                >
                <div class="text-sm font-black text-base-content tracking-tight">
                  {{ feature.properties!['name'] }}
                </div>
              </div>
            }
          }
        </div>
      </div>
    }
  `,
})
export class FeatureInspectorComponent {
  readonly selectedFeatures = input.required<any[]>();
  readonly updateStyle = output<{
    id: string | number;
    updates: {
      name?: string;
      strokeColor?: string;
      strokeWidth?: number;
      fillColor?: string;
      fillOpacity?: number;
    };
  }>();
  readonly deselect = output<void>();

  onUpdate(id: string | number, updates: any): void {
    this.updateStyle.emit({ id, updates });
  }
}
