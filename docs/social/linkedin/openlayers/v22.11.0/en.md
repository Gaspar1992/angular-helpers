---
package: openlayers
release: 22.11.0
lang: en
title: 'Open/Closed GIS extensibility and SSR hydration in Angular 22 with OpenLayers'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/openlayers?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.11.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/openlayers.png'
tags: ['Angular', 'OpenLayers', 'GIS', 'DependencyInjection', 'TypeScript']
---

Hardcoding a giant `switch (layerConfig.type)` inside a map service works until your team needs a custom WebGL raster layer or a proprietary geospatial format.

In `@angular-helpers/openlayers@22.11.0`, SSR and hydration polish join our Angular DI registries — `OL_LAYER_FACTORIES`, `OL_FORMAT_FACTORIES`, `provideLayerFactories()`, and `provideFormatFactories()` — so you can extend layer and format creation cleanly without touching library internals:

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
- Defaults (`vector`, `heatmap`, `tile`, `image`, `geojson`) stay merged automatically, while `topojson` and `kml` are opt-in via `withTopoJsonFormat()` and `withKmlFormat()`.
- Hardened SSR and hydration behavior with narrowed TypeScript types across layer services.

Full OpenLayers documentation & API reference:
https://gaspar1992.github.io/angular-helpers/docs/openlayers?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.11.0&utm_content=en

Try the live interactive demo:
https://gaspar1992.github.io/angular-helpers/demo/openlayers?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.11.0&utm_content=en

#Angular #OpenLayers #GIS #DependencyInjection #TypeScript
