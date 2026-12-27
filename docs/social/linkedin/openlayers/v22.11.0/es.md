---
package: openlayers
release: 22.11.0
lang: es
title: 'Extensibilidad GIS Open/Closed e hidratación SSR en Angular 22 con OpenLayers'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/openlayers?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.11.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/openlayers.png'
tags: ['Angular', 'OpenLayers', 'GIS', 'InyeccionDeDependencias', 'TypeScript']
---

Mantener un `switch (layerConfig.type)` gigante dentro de un servicio de mapas funciona hasta que tu equipo necesita una capa raster personalizada o un formato geoespacial propio.

En `@angular-helpers/openlayers@22.11.0`, las mejoras de SSR e hidratación se suman a nuestros registros basados en DI de Angular — `OL_LAYER_FACTORIES`, `OL_FORMAT_FACTORIES`, `provideLayerFactories()` y `provideFormatFactories()` — para extender capas y formatos sin tocar el código interno de la librería:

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

Ventajas de este patrón en aplicaciones GIS:

- Principio Abierto/Cerrado: añade capas o formatos propios sin modificar `OlLayerService`.
- Los builders por defecto (`vector`, `heatmap`, `tile`, `image`, `geojson`) se combinan automáticamente, mientras que `topojson` y `kml` son opt-in mediante `withTopoJsonFormat()` y `withKmlFormat()`.
- Comportamiento SSR e hidratación reforzado con tipos estrictos de TypeScript en los servicios de capas.

Documentación completa de OpenLayers y referencia de API:
https://gaspar1992.github.io/angular-helpers/docs/openlayers?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.11.0&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/openlayers?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.11.0&utm_content=es

#Angular #OpenLayers #GIS #InyeccionDeDependencias #TypeScript
