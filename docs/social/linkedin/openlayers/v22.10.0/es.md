---
package: openlayers
release: 22.10.0
lang: es
title: 'Extensibilidad Open/Closed para mapas en Angular 22 con OL_LAYER_FACTORIES'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx'
tags: ['Angular', 'OpenLayers', 'GIS', 'InyeccionDeDependencias', 'TypeScript']
---

Mantener un `switch (layerConfig.type)` gigante dentro de un servicio de mapas funciona hasta que tu equipo necesita una capa raster personalizada o un formato geoespacial propio.

En `@angular-helpers/openlayers@22.10.0` refactorizamos `@angular-helpers/openlayers/layers` con registros basados en la inyección de dependencias de Angular — `OL_LAYER_FACTORIES`, `OL_FORMAT_FACTORIES`, `provideLayerFactories()` y `provideFormatFactories()` — para extender capas y formatos sin tocar el código interno de la librería:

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
- Los builders por defecto (`vector`, `heatmap`, `tile`, `image`, `geojson`, `topojson`, `kml`) se combinan automáticamente.
- Tipos estrictos de TypeScript en lugar de `any` en los servicios de capas.

Resumen completo y demo interactiva de OpenLayers:
https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx

#Angular #OpenLayers #GIS #InyeccionDeDependencias #TypeScript
