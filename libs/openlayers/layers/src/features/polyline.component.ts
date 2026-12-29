import { Component, computed, forwardRef, input, linkedSignal, type Signal } from '@angular/core';
import {
  OL_FEATURE_ANCHOR,
  type Coordinate,
  type Feature,
  type Geometry,
  type Style,
} from '@angular-helpers/openlayers/core';
import {
  areCoordinateListsEqual,
  computeCoordinateListCenter,
  createDeclarativeFeatureId,
  OL_VECTOR_FEATURE,
  OlInteractiveFeatureBase,
  tryReadRequiredInput,
} from './vector-feature.token';

@Component({
  selector: 'ol-polyline',
  template: '<ng-content />',
  providers: [
    { provide: OL_VECTOR_FEATURE, useExisting: forwardRef(() => OlPolylineComponent) },
    { provide: OL_FEATURE_ANCHOR, useExisting: forwardRef(() => OlPolylineComponent) },
  ],
})
export class OlPolylineComponent extends OlInteractiveFeatureBase {
  private readonly defaultId = createDeclarativeFeatureId('polyline');

  id = input<string | undefined>(undefined);
  coordinates = input.required<Coordinate[]>();
  style = input<Style | undefined>(undefined);
  properties = input<Record<string, unknown> | undefined>(undefined);

  private readonly coordinatesSource = computed<Coordinate[] | undefined>(
    () => tryReadRequiredInput(this.coordinates),
    { equal: areCoordinateListsEqual },
  );

  private readonly currentCoordinates = linkedSignal<Coordinate[] | undefined>(() =>
    this.coordinatesSource(),
  );

  protected override readonly baseAnchorCoordinate: Signal<Coordinate | null> = computed(() => {
    const coords = this.currentCoordinates();
    return coords ? computeCoordinateListCenter(coords) : null;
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
        type: 'LineString',
        coordinates,
      },
      ...(props !== undefined ? { properties: props } : {}),
      ...(style !== undefined ? { style } : {}),
    };
  });

  protected override applyDraggedGeometry(geometry: Geometry): void {
    if (geometry.type === 'LineString' && Array.isArray(geometry.coordinates)) {
      this.currentCoordinates.set(
        (geometry.coordinates as Coordinate[]).map(([x, y]) => [x, y] as Coordinate),
      );
    }
  }
}
