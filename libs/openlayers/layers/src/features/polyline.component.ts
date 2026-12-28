import { Component, computed, forwardRef, input, type Signal } from '@angular/core';
import type { Coordinate, Feature, Style } from '@angular-helpers/openlayers/core';
import {
  createDeclarativeFeatureId,
  OL_VECTOR_FEATURE,
  tryReadRequiredInput,
  type OlVectorFeatureProvider,
} from './vector-feature.token';

@Component({
  selector: 'ol-polyline',
  template: '',
  providers: [{ provide: OL_VECTOR_FEATURE, useExisting: forwardRef(() => OlPolylineComponent) }],
})
export class OlPolylineComponent implements OlVectorFeatureProvider {
  private readonly defaultId = createDeclarativeFeatureId('polyline');

  id = input<string | undefined>(undefined);
  coordinates = input.required<Coordinate[]>();
  style = input<Style | undefined>(undefined);
  properties = input<Record<string, unknown> | undefined>(undefined);

  readonly feature: Signal<Feature | null> = computed<Feature | null>(() => {
    const coordinates = tryReadRequiredInput(this.coordinates);
    if (!coordinates) {
      return null;
    }

    const explicitId = this.id();
    const id = explicitId && explicitId.length > 0 ? explicitId : this.defaultId;
    const props = this.properties();
    const style = this.style();

    return {
      id,
      geometry: {
        type: 'LineString',
        coordinates,
      },
      ...(props !== undefined ? { properties: props } : {}),
      ...(style !== undefined ? { style } : {}),
    };
  });
}
