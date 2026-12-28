import { Component, computed, forwardRef, input, type Signal } from '@angular/core';
import type { Coordinate, Feature, Style } from '@angular-helpers/openlayers/core';
import {
  createDeclarativeFeatureId,
  OL_VECTOR_FEATURE,
  tryReadRequiredInput,
  type OlVectorFeatureProvider,
} from './vector-feature.token';

function normalizePolygonCoordinates(coords: Coordinate[][] | Coordinate[]): Coordinate[][] {
  if (coords.length === 0) {
    return [];
  }
  const first = coords[0];
  if (Array.isArray(first) && typeof first[0] === 'number') {
    return [coords as Coordinate[]];
  }
  return coords as Coordinate[][];
}

@Component({
  selector: 'ol-polygon',
  template: '',
  providers: [{ provide: OL_VECTOR_FEATURE, useExisting: forwardRef(() => OlPolygonComponent) }],
})
export class OlPolygonComponent implements OlVectorFeatureProvider {
  private readonly defaultId = createDeclarativeFeatureId('polygon');

  id = input<string | undefined>(undefined);
  coordinates = input.required<Coordinate[][] | Coordinate[]>();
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
        type: 'Polygon',
        coordinates: normalizePolygonCoordinates(coordinates),
      },
      ...(props !== undefined ? { properties: props } : {}),
      ...(style !== undefined ? { style } : {}),
    };
  });
}
