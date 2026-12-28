import { Component, computed, forwardRef, input, type Signal } from '@angular/core';
import type { Coordinate, Feature, Style } from '@angular-helpers/openlayers/core';
import {
  createDeclarativeFeatureId,
  OL_VECTOR_FEATURE,
  tryReadRequiredInput,
  type OlVectorFeatureProvider,
} from './vector-feature.token';

@Component({
  selector: 'ol-circle',
  template: '',
  providers: [{ provide: OL_VECTOR_FEATURE, useExisting: forwardRef(() => OlCircleComponent) }],
})
export class OlCircleComponent implements OlVectorFeatureProvider {
  private readonly defaultId = createDeclarativeFeatureId('circle');

  id = input<string | undefined>(undefined);
  center = input.required<Coordinate>();
  radius = input<number>(1000);
  style = input<Style | undefined>(undefined);
  properties = input<Record<string, unknown> | undefined>(undefined);

  readonly feature: Signal<Feature | null> = computed<Feature | null>(() => {
    const center = tryReadRequiredInput(this.center);
    if (!center) {
      return null;
    }

    const explicitId = this.id();
    const id = explicitId && explicitId.length > 0 ? explicitId : this.defaultId;
    const props = this.properties();
    const style = this.style();

    return {
      id,
      geometry: {
        type: 'Circle',
        coordinates: center,
        radius: this.radius(),
      },
      ...(props !== undefined ? { properties: props } : {}),
      ...(style !== undefined ? { style } : {}),
    };
  });
}
