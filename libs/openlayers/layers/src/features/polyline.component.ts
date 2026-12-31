import {
  ChangeDetectionStrategy,
  Component,
  computed,
  forwardRef,
  input,
  linkedSignal,
  type Signal,
} from '@angular/core';
import {
  OL_FEATURE_ANCHOR,
  type Coordinate,
  type Feature,
  type Geometry,
} from '@angular-helpers/openlayers/core';
import {
  areCoordinateListsEqual,
  computeCoordinateListCenter,
  OL_VECTOR_FEATURE,
  OlInteractiveFeatureBase,
  tryReadRequiredInput,
} from './vector-feature.token';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-polyline',
  template: '<ng-content />',
  providers: [
    { provide: OL_VECTOR_FEATURE, useExisting: forwardRef(() => OlPolylineComponent) },
    { provide: OL_FEATURE_ANCHOR, useExisting: forwardRef(() => OlPolylineComponent) },
  ],
})
export class OlPolylineComponent extends OlInteractiveFeatureBase {
  protected override readonly defaultIdPrefix = 'polyline';

  coordinates = input.required<Coordinate[]>();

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

    return this.assembleFeature({
      type: 'LineString',
      coordinates,
    });
  });

  protected override applyDraggedGeometry(geometry: Geometry): void {
    if (geometry.type === 'LineString' && Array.isArray(geometry.coordinates)) {
      this.currentCoordinates.set(
        (geometry.coordinates as Coordinate[]).map(([x, y]) => [x, y] as Coordinate),
      );
    }
  }
}
