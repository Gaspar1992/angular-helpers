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
  selector: 'ol-marker',
  template: '<ng-content />',
  providers: [
    { provide: OL_VECTOR_FEATURE, useExisting: forwardRef(() => OlMarkerComponent) },
    { provide: OL_FEATURE_ANCHOR, useExisting: forwardRef(() => OlMarkerComponent) },
  ],
})
export class OlMarkerComponent extends OlInteractiveFeatureBase {
  private readonly defaultId = createDeclarativeFeatureId('marker');

  id = input<string | undefined>(undefined);
  position = input.required<Coordinate>();
  icon = input<string | Style['icon'] | undefined>(undefined);
  label = input<string | Style['text'] | undefined>(undefined);
  style = input<Style | undefined>(undefined);
  properties = input<Record<string, unknown> | undefined>(undefined);

  private readonly positionSource = computed<Coordinate | undefined>(
    () => tryReadRequiredInput(this.position),
    { equal: areCoordinatesEqual },
  );

  private readonly currentPosition = linkedSignal<Coordinate | undefined>(() =>
    this.positionSource(),
  );

  protected override readonly baseAnchorCoordinate: Signal<Coordinate | null> = computed(
    () => this.currentPosition() ?? null,
  );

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
    const position = this.currentPosition();
    if (!position) {
      return null;
    }

    const explicitId = this.id();
    const id = explicitId && explicitId.length > 0 ? explicitId : this.defaultId;
    const props = this.properties();
    const style = this.resolvedStyle();

    return {
      id,
      geometry: {
        type: 'Point',
        coordinates: position,
      },
      ...(props !== undefined ? { properties: props } : {}),
      ...(style !== undefined ? { style } : {}),
    };
  });

  protected override applyDraggedGeometry(geometry: Geometry, anchorCoordinate: Coordinate): void {
    const coords =
      geometry.type === 'Point' && Array.isArray(geometry.coordinates)
        ? (geometry.coordinates as Coordinate)
        : anchorCoordinate;
    this.currentPosition.set([coords[0], coords[1]]);
  }
}
