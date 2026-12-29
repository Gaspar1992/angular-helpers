---
title: 'GPU-Accelerated OpenLayers Maps with @angular-helpers/openlayers/webgl'
publishedAt: '2026-12-24'
tags: ['openlayers', 'webgl', 'angular', 'gis', 'performance', 'signals']
package: 'openlayers'
spotlightImage: 'openlayers-webgl'
excerpt: 'Render 10,000+ vector features at 60 FPS using OlWebGLVectorLayerComponent from the dedicated @angular-helpers/openlayers/webgl entry point, with clean @defer bundle splitting.'
---

# GPU-Accelerated OpenLayers Maps with `@angular-helpers/openlayers/webgl`

Standard Canvas 2D vector layers work well for a few hundred polygons or markers, but once a GIS dashboard needs to render 10,000+ live telemetry points, CPU-bound Canvas redraws quickly drop frames on pan and zoom.

In `@angular-helpers/openlayers`, `OlWebGLVectorLayerComponent` and `DEFAULT_WEBGL_FLAT_STYLE` now live in their own dedicated secondary entry point: **`@angular-helpers/openlayers/webgl`**.

---

## 1. Why a Dedicated `/webgl` Entry Point Matters

OpenLayers' WebGL shader pipeline is significantly heavier than basic tile or Canvas vector layers. Splitting `OlWebGLVectorLayerComponent` out of `@angular-helpers/openlayers/layers` into `@angular-helpers/openlayers/webgl` gives you:

- **Zero WebGL cost for 2D maps**: Applications using only `OlTileLayerComponent` or `OlVectorLayerComponent` never bundle WebGL shaders.
- **Clean `@defer` lazy loading**: Load the WebGL layer chunk only when the user enables a dense heatmap or telemetry overlay.
- **Automatic GPU buffer disposal**: `DestroyRef` teardown releases WebGL buffers cleanly when the component leaves the DOM.

---

## 2. Rendering 10,000+ Features with `FlatStyleLike`

`OlWebGLVectorLayerComponent` uses OpenLayers `FlatStyleLike` style expressions rather than imperative `ol/style/Style` objects, allowing styles to compile directly into GPU shaders:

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

### Performance Tips

1. Keep `[disableHitDetection]="true"` (the default) when you do not need per-pixel pointer hit testing on tens of thousands of points.
2. Use `[variables]` for dynamic threshold or color updates so the GPU updates uniforms without rebuilding geometry buffers.
3. Combine with Angular `@defer (on viewport)` to keep your initial route bundle lean.

---

## Documentation

Read the full input/output API reference in the [OlWebGLVectorLayerComponent docs](https://gaspar1992.github.io/angular-helpers/docs/openlayers/webgl-vector-layer) or try the [interactive OpenLayers demo](https://gaspar1992.github.io/angular-helpers/demo/openlayers).
