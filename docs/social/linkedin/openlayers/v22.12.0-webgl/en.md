---
package: openlayers
release: 22.12.0-webgl
lang: en
title: 'Render 10,000+ OpenLayers map features at 60 FPS with @angular-helpers/openlayers/webgl'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/openlayers-webgl-vector-layer-entry-point?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.12.0-webgl&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/openlayers-webgl.png'
tags: ['Angular', 'OpenLayers', 'WebGL', 'GIS', 'Performance']
---

Rendering 10,000+ live coordinates on a Canvas 2D map layer quickly stalls pan and zoom — yet bundling WebGL shaders into every lightweight map route bloats initial JavaScript.

In `@angular-helpers/openlayers`, `OlWebGLVectorLayerComponent` now ships from its own dedicated `@angular-helpers/openlayers/webgl` entry point so you can defer WebGL bundles with Angular `@defer` and drive GPU flat styles with Signals:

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

Why the dedicated `/webgl` entry point matters:

- Zero WebGL shader overhead on standard 2D tile/vector maps.
- Declarative `FlatStyleLike` and `[variables]` updates without rebuilding geometry buffers.
- Automatic GPU buffer disposal via `DestroyRef` when the layer unmounts.

Full walkthrough & API reference:
https://gaspar1992.github.io/angular-helpers/blog/openlayers-webgl-vector-layer-entry-point?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.12.0-webgl&utm_content=en

Try the live interactive demo:
https://gaspar1992.github.io/angular-helpers/demo/openlayers?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.12.0-webgl&utm_content=en

#Angular #OpenLayers #WebGL #GIS #Performance
