import {
  ChangeDetectionStrategy,
  Component,
  computed,
  forwardRef,
  input,
  type Signal,
} from '@angular/core';
import {
  OL_FEATURE_ANCHOR,
  type Coordinate,
  type Feature,
  type Geometry,
} from '@angular-helpers/openlayers/core';
import {
  createSingleCoordinateDragState,
  OL_VECTOR_FEATURE,
  OlInteractiveFeatureBase,
} from './vector-feature.token';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-circle',
  template: '<ng-content />',
  providers: [
    { provide: OL_VECTOR_FEATURE, useExisting: forwardRef(() => OlCircleComponent) },
    { provide: OL_FEATURE_ANCHOR, useExisting: forwardRef(() => OlCircleComponent) },
  ],
})
export class OlCircleComponent extends OlInteractiveFeatureBase {
  protected override readonly defaultIdPrefix = 'circle';

  center = input.required<Coordinate>();
  radius = input<number>(1000);

  private readonly centerDrag = createSingleCoordinateDragState(this.center, 'Circle');

  protected override readonly baseAnchorCoordinate: Signal<Coordinate | null> =
    this.centerDrag.baseAnchorCoordinate;

  override readonly feature: Signal<Feature | null> = computed<Feature | null>(() => {
    const center = this.centerDrag.current();
    if (!center) {
      return null;
    }

    return this.assembleFeature({
      type: 'Circle',
      coordinates: center,
      radius: this.radius(),
    });
  });

  protected override applyDraggedGeometry(geometry: Geometry, anchorCoordinate: Coordinate): void {
    this.centerDrag.applyDraggedGeometry(geometry, anchorCoordinate);
  }
}
