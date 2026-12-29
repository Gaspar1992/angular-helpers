import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { Feature } from '../../models/feature.model';

@Component({
  selector: 'app-feature-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="demo-card demo-card-interactive flex flex-col gap-5 p-7 h-full group">
      <div
        class="w-14 h-14 flex items-center justify-center bg-primary/10 rounded-2xl border border-primary/20 shadow-inner group-hover:scale-110 transition-transform duration-300"
      >
        <span class="text-3xl leading-none" aria-hidden="true">{{ feature().icon }}</span>
      </div>
      <div>
        <h3 class="text-lg font-black text-base-content m-0 mb-3 tracking-tight">
          {{ feature().title }}
        </h3>
        <p
          class="text-sm text-base-content/70 leading-relaxed m-0 font-medium"
          [innerHTML]="feature().desc"
        ></p>
      </div>
    </div>
  `,
})
export class FeatureCardComponent {
  readonly feature = input.required<Feature>();
}
