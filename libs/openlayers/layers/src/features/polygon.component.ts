import { Component, computed, forwardRef, input, linkedSignal, type Signal } from '@angular/core';
import {
  OL_FEATURE_ANCHOR,
  type Coordinate,
  type Feature,
  type Geometry,
  type Style,
} from '@angular-helpers/openlayers/core';
import {
  arePolygonRingsEqual,
  computeCoordinateListCenter,
  createDeclarativeFeatureId,
  OL_VECTOR_FEATURE,
  OlInteractiveFeatureBase,
  tryReadRequiredInput,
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
  template: '<ng-content />',
  providers: [
    { provide: OL_VECTOR_FEATURE, useExisting: forwardRef(() => OlPolygonComponent) },
    { provide: OL_FEATURE_ANCHOR, useExisting: forwardRef(() => OlPolygonComponent) },
  ],
})
export class OlPolygonComponent extends OlInteractiveFeatureBase {
  private readonly defaultId = createDeclarativeFeatureId('polygon');

  id = input<string | undefined>(undefined);
  coordinates = input.required<Coordinate[][] | Coordinate[]>();
  style = input<Style | undefined>(undefined);
  properties = input<Record<string, unknown> | undefined>(undefined);

  private readonly coordinatesSource = computed<Coordinate[][] | undefined>(
    () => {
      const coords = tryReadRequiredInput(this.coordinates);
      return coords ? normalizePolygonCoordinates(coords) : undefined;
    },
    { equal: arePolygonRingsEqual },
  );

  private readonly currentCoordinates = linkedSignal<Coordinate[][] | undefined>(() =>
    this.coordinatesSource(),
  );

  protected override readonly baseAnchorCoordinate: Signal<Coordinate | null> = computed(() => {
    const rings = this.currentCoordinates();
    if (!rings || rings.length === 0) return null;
    return computeCoordinateListCenter(rings[0]);
  });

  override readonly feature: Signal<Feature | null> = computed<Feature | null>(() => {
    const coordinates = this.currentCoordinates();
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
        coordinates,
      },
      ...(props !== undefined ? { properties: props } : {}),
      ...(style !== undefined ? { style } : {}),
    };
  });

  protected override applyDraggedGeometry(geometry: Geometry): void {
    if (geometry.type === 'Polygon' && Array.isArray(geometry.coordinates)) {
      this.currentCoordinates.set(
        (geometry.coordinates as Coordinate[][]).map((ring) =>
          ring.map(([x, y]) => [x, y] as Coordinate),
        ),
      );
    }
  }
}
