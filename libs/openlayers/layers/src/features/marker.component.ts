import { Component, computed, forwardRef, input, type Signal } from '@angular/core';
import type { Coordinate, Feature, Style } from '@angular-helpers/openlayers/core';
import {
  createDeclarativeFeatureId,
  OL_VECTOR_FEATURE,
  tryReadRequiredInput,
  type OlVectorFeatureProvider,
} from './vector-feature.token';

@Component({
  selector: 'ol-marker',
  template: '',
  providers: [{ provide: OL_VECTOR_FEATURE, useExisting: forwardRef(() => OlMarkerComponent) }],
})
export class OlMarkerComponent implements OlVectorFeatureProvider {
  private readonly defaultId = createDeclarativeFeatureId('marker');

  id = input<string | undefined>(undefined);
  position = input.required<Coordinate>();
  icon = input<string | Style['icon'] | undefined>(undefined);
  label = input<string | Style['text'] | undefined>(undefined);
  style = input<Style | undefined>(undefined);
  properties = input<Record<string, unknown> | undefined>(undefined);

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

  readonly feature: Signal<Feature | null> = computed<Feature | null>(() => {
    const position = tryReadRequiredInput(this.position);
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
}
