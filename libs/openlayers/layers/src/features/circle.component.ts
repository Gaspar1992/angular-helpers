import { Component, computed, forwardRef, input, linkedSignal, type Signal } from '@angular/core';
import {
  OL_FEATURE_ANCHOR,
  type Coordinate,
  type Feature,
  type Geometry,
  type Style,
} from '@angular-helpers/openlayers/core';
import {
  areCoordinatesEqual,
  createDeclarativeFeatureId,
  OL_VECTOR_FEATURE,
  OlInteractiveFeatureBase,
  tryReadRequiredInput,
} from './vector-feature.token';

@Component({
  selector: 'ol-circle',
  template: '<ng-content />',
  providers: [
    { provide: OL_VECTOR_FEATURE, useExisting: forwardRef(() => OlCircleComponent) },
    { provide: OL_FEATURE_ANCHOR, useExisting: forwardRef(() => OlCircleComponent) },
  ],
})
export class OlCircleComponent extends OlInteractiveFeatureBase {
  private readonly defaultId = createDeclarativeFeatureId('circle');

  id = input<string | undefined>(undefined);
  center = input.required<Coordinate>();
  radius = input<number>(1000);
  style = input<Style | undefined>(undefined);
  properties = input<Record<string, unknown> | undefined>(undefined);

  private readonly centerSource = computed<Coordinate | undefined>(
    () => tryReadRequiredInput(this.center),
    { equal: areCoordinatesEqual },
  );

  private readonly currentCenter = linkedSignal<Coordinate | undefined>(() => this.centerSource());

  protected override readonly baseAnchorCoordinate: Signal<Coordinate | null> = computed(
    () => this.currentCenter() ?? null,
  );

  override readonly feature: Signal<Feature | null> = computed<Feature | null>(() => {
    const center = this.currentCenter();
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

  protected override applyDraggedGeometry(geometry: Geometry, anchorCoordinate: Coordinate): void {
    const coords =
      geometry.type === 'Circle' && Array.isArray(geometry.coordinates)
        ? (geometry.coordinates as Coordinate)
        : anchorCoordinate;
    this.currentCenter.set([coords[0], coords[1]]);
  }
}
