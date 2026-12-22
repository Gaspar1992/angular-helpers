---
package: openlayers
release: 22.10.0
lang: en
title: 'Open/Closed GIS extensibility in Angular 22 with OL_LAYER_FACTORIES'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx'
tags: ['Angular', 'OpenLayers', 'GIS', 'DependencyInjection', 'TypeScript']
---

Hardcoding a giant `switch (layerConfig.type)` inside a map service works until your team needs a custom WebGL raster layer or a proprietary geospatial format.

In `@angular-helpers/openlayers@22.10.0`, we refactored `@angular-helpers/openlayers/layers` around Angular DI registries — `OL_LAYER_FACTORIES`, `OL_FORMAT_FACTORIES`, `provideLayerFactories()`, and `provideFormatFactories()` — so you can extend layer and format creation without touching library internals:

```typescript
import { ApplicationConfig } from '@angular/core';
import {
  OL_LAYER_FACTORIES,
  provideLayerFactories,
  provideFormatFactories,
} from '@angular-helpers/openlayers/layers';
import TileLayer from 'ol/layer/Tile';
import GeoJSON from 'ol/format/GeoJSON';

export const appConfig: ApplicationConfig = {
  providers: [
    provideLayerFactories({
      customRaster: (config) => new TileLayer({ opacity: config.opacity ?? 1 }),
    }),
    provideFormatFactories({
      customGeoJson: (options) => new GeoJSON(options),
    }),
  ],
};
```

Why DI registries shine for GIS apps:

- Open/Closed principle: add custom layers or formats without forking `OlLayerService`.
- Defaults (`vector`, `heatmap`, `tile`, `image`, `geojson`, `topojson`, `kml`) stay merged automatically.
- Narrowed TypeScript types replace legacy `any` parameters across layer services.

Full release overview & interactive OpenLayers demo:
https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx

#Angular #OpenLayers #GIS #DependencyInjection #TypeScript
