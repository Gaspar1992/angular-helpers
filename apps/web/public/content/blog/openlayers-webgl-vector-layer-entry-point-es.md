---
title: 'Mapas OpenLayers acelerados por GPU con @angular-helpers/openlayers/webgl'
publishedAt: '2026-12-30'
lang: 'es'
tags: ['openlayers', 'webgl', 'angular', 'gis', 'performance', 'signals']
package: 'openlayers'
spotlightImage: 'openlayers-webgl'
excerpt: 'Renderiza más de 10.000 geometrías vectoriales a 60 FPS usando OlWebGLVectorLayerComponent desde el punto de entrada dedicado @angular-helpers/openlayers/webgl, con división de bundle limpia mediante @defer.'
---

# Mapas OpenLayers acelerados por GPU con `@angular-helpers/openlayers/webgl`

Las capas vectoriales estándar en Canvas 2D funcionan bien para unos pocos cientos de polígonos o marcadores, pero cuando un panel GIS necesita renderizar más de 10.000 puntos de telemetría en tiempo real, el redibujado en CPU pierde fotogramas al desplazar o hacer zoom.

En `@angular-helpers/openlayers`, `OlWebGLVectorLayerComponent` y `DEFAULT_WEBGL_FLAT_STYLE` viven en su propio punto de entrada secundario dedicado: **`@angular-helpers/openlayers/webgl`**.

---

## 1. Por qué importa un punto de entrada `/webgl` dedicado

El pipeline de shaders WebGL de OpenLayers pesa bastante más que las capas básicas de teselas o vectores Canvas. Separar `OlWebGLVectorLayerComponent` de `@angular-helpers/openlayers/layers` hacia `@angular-helpers/openlayers/webgl` te aporta:

- **Coste WebGL cero en mapas 2D**: las aplicaciones que solo usan `OlTileLayerComponent` u `OlVectorLayerComponent` nunca empaquetan shaders WebGL.
- **Carga diferida limpia con `@defer`**: carga el chunk WebGL únicamente cuando el usuario activa un mapa de calor denso o una capa de telemetría.
- **Liberación automática de buffers GPU**: la limpieza mediante `DestroyRef` libera los buffers WebGL cuando el componente sale del DOM.

---

## 2. Renderizado de más de 10.000 elementos con `FlatStyleLike`

`OlWebGLVectorLayerComponent` utiliza expresiones de estilo `FlatStyleLike` de OpenLayers en lugar de objetos imperativos `ol/style/Style`, lo que permite compilar los estilos directamente a shaders GPU:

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
    'stroke-color': '#334155',
    'stroke-width': 1,
  };
}
```

### Consejos de rendimiento

1. Mantén `[disableHitDetection]="true"` (el valor por defecto) cuando no necesites detección de puntero píxel a píxel sobre decenas de miles de puntos.
2. Usa `[variables]` para actualizar umbrales o colores dinámicamente de modo que la GPU actualice uniforms sin reconstruir buffers de geometría.
3. Combínalo con `@defer (on viewport)` de Angular para mantener ligero el bundle inicial de la ruta.

---

## Documentación

Consulta la referencia completa de entradas y salidas en la [documentación de OlWebGLVectorLayerComponent](https://gaspar1992.github.io/angular-helpers/docs/openlayers/webgl-vector-layer) o prueba la [demo interactiva de OpenLayers](https://gaspar1992.github.io/angular-helpers/demo/openlayers).
