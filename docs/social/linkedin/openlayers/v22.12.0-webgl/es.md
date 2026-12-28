---
package: openlayers
release: 22.12.0-webgl
lang: es
title: 'Renderiza +10.000 puntos en OpenLayers a 60 FPS con @angular-helpers/openlayers/webgl'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/openlayers-webgl-vector-layer-entry-point?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.12.0-webgl&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/openlayers-webgl.png'
tags: ['Angular', 'OpenLayers', 'WebGL', 'GIS', 'Rendimiento']
---

Dibujar más de 10.000 coordenadas en una capa Canvas 2D frena el paneo y el zoom, pero incluir shaders WebGL en cada mapa ligero penaliza el bundle inicial.

En `@angular-helpers/openlayers`, `OlWebGLVectorLayerComponent` vive ahora en su propio punto de entrada `@angular-helpers/openlayers/webgl`, listo para carga diferida con `@defer` y estilos GPU reactivos con Signals:

```typescript
import { Component, signal } from '@angular/core';
import { OlMapComponent, type Feature } from '@angular-helpers/openlayers/core';
import {
  DEFAULT_WEBGL_FLAT_STYLE,
  OlWebGLVectorLayerComponent,
} from '@angular-helpers/openlayers/webgl';
import type { FlatStyleLike } from 'ol/style/flat';

@Component({
  selector: 'app-telemetry-map',
  imports: [OlMapComponent, OlWebGLVectorLayerComponent],
  template: `
    <ol-map [center]="[-3.7038, 40.4168]" [zoom]="6">
      <ol-webgl-vector-layer
        id="telemetry-points"
        [features]="densePoints()"
        [flatStyle]="pointStyle"
        [disableHitDetection]="true"
      />
    </ol-map>
  `,
})
export class TelemetryMapComponent {
  readonly densePoints = signal<Feature[]>([]);
  readonly pointStyle: FlatStyleLike = {
    ...DEFAULT_WEBGL_FLAT_STYLE,
    'circle-radius': 6,
    'circle-fill-color': '#10b981',
  };
}
```

Por qué importa separar `/webgl`:

- Cero coste de shaders WebGL en mapas 2D estándar.
- Estilos declarativos `FlatStyleLike` y `[variables]` sin reconstruir buffers de geometría.
- Liberación automática de buffers GPU con `DestroyRef` al desmontar la capa.

Guía completa y referencia de API:
https://gaspar1992.github.io/angular-helpers/blog/openlayers-webgl-vector-layer-entry-point?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.12.0-webgl&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/openlayers?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.12.0-webgl&utm_content=es

#Angular #OpenLayers #WebGL #GIS #Rendimiento
