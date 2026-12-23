import type { Provider } from '@angular/core';
import KML from 'ol/format/KML';
import TopoJSON from 'ol/format/TopoJSON';
import type { OlFeature } from '@angular-helpers/openlayers/core';
import { provideFormatFactories } from './layer-registry';

/**
 * Provides the OpenLayers `KML` vector format parser for `OlLayerService`.
 * Use in `providers: [...]` arrays when not using `provideOpenLayers()`.
 */
export function provideKmlFormat(): Provider {
  return provideFormatFactories({
    kml: () => new KML(),
  });
}

/**
 * Provides the OpenLayers `TopoJSON` vector format parser for `OlLayerService`.
 * Use in `providers: [...]` arrays when not using `provideOpenLayers()`.
 */
export function provideTopoJsonFormat(): Provider {
  return provideFormatFactories({
    topojson: (options) => new TopoJSON(options),
  });
}

/**
 * Opt-in feature helper that registers the `KML` vector format parser with `provideOpenLayers()`.
 *
 * @example
 * ```typescript
 * provideOpenLayers(withLayers(), withKmlFormat())
 * ```
 */
export function withKmlFormat(): OlFeature<'layers'> {
  return {
    kind: 'layers',
    providers: [provideKmlFormat()],
  };
}

/**
 * Opt-in feature helper that registers the `TopoJSON` vector format parser with `provideOpenLayers()`.
 *
 * @example
 * ```typescript
 * provideOpenLayers(withLayers(), withTopoJsonFormat())
 * ```
 */
export function withTopoJsonFormat(): OlFeature<'layers'> {
  return {
    kind: 'layers',
    providers: [provideTopoJsonFormat()],
  };
}
