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
  type Style,
} from '@angular-helpers/openlayers/core';
import {
  createSingleCoordinateDragState,
  OL_VECTOR_FEATURE,
  OlInteractiveFeatureBase,
} from './vector-feature.token';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-marker',
  template: '<ng-content />',
  providers: [
    { provide: OL_VECTOR_FEATURE, useExisting: forwardRef(() => OlMarkerComponent) },
    { provide: OL_FEATURE_ANCHOR, useExisting: forwardRef(() => OlMarkerComponent) },
  ],
})
export class OlMarkerComponent extends OlInteractiveFeatureBase {
  protected override readonly defaultIdPrefix = 'marker';

  position = input.required<Coordinate>();
  icon = input<string | Style['icon'] | undefined>(undefined);
  label = input<string | Style['text'] | undefined>(undefined);

  private readonly positionDrag = createSingleCoordinateDragState(this.position, 'Point');

  protected override readonly baseAnchorCoordinate: Signal<Coordinate | null> =
    this.positionDrag.baseAnchorCoordinate;

  private readonly resolvedStyle = computed<Style | undefined>(() => {
    const baseStyle = this.style();
    const iconInput = this.icon();
    const labelInput = this.label();

    const resolvedIcon =
      typeof iconInput === 'string'
        ? iconInput.length > 0
          ? { src: iconInput }
          : undefined
        : iconInput;

    const resolvedText =
      typeof labelInput === 'string'
        ? labelInput.length > 0
          ? { text: labelInput }
          : undefined
        : labelInput;

    if (!resolvedIcon && !resolvedText) {
      return baseStyle;
    }

    return {
      ...baseStyle,
      ...(resolvedIcon ? { icon: resolvedIcon } : {}),
      ...(resolvedText ? { text: { ...baseStyle?.text, ...resolvedText } } : {}),
    };
  });

  override readonly feature: Signal<Feature | null> = computed<Feature | null>(() => {
    const position = this.positionDrag.current();
    if (!position) {
      return null;
    }

    return this.assembleFeature(
      {
        type: 'Point',
        coordinates: position,
      },
      this.resolvedStyle(),
    );
  });

  protected override applyDraggedGeometry(geometry: Geometry, anchorCoordinate: Coordinate): void {
    this.positionDrag.applyDraggedGeometry(geometry, anchorCoordinate);
  }

  protected override getAccessibleLabelFallback(): string | undefined {
    const labelInput = this.label();
    if (typeof labelInput === 'string') {
      return labelInput;
    }
    return labelInput?.text;
  }
}
