---
package: openlayers
release: 22.13.0
lang: en
title: 'Per-map OlMapService isolation and reactive mapReady signals in @angular-helpers/openlayers@22.13.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/openlayers?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.13.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/openlayers.png'
tags: ['Angular', 'OpenLayers', 'GIS', 'Signals', 'TypeScript']
---

Rendering side-by-side maps in a single Angular dashboard gets tricky fast when map state lives in a root singleton service or when 60 Hz timeline animations trigger unnecessary change detection.

`@angular-helpers/openlayers@22.13.0` scopes `OlMapService` per map instance with a `mapReady` output event on `<ol-map>`, declarative view constraints, bounded vector resource caching, and decoupled 60 Hz frame callbacks:

```typescript
import { Component, inject } from '@angular/core';
import { OlMapComponent, OlMapService } from '@angular-helpers/openlayers/core';

@Component({
  selector: 'app-telemetry-map',
  imports: [OlMapComponent],
  providers: [OlMapService],
  template: `<ol-map [center]="[-3.7038, 40.4168]" [zoom]="6" (mapReady)="onMapReady()" />`,
})
export class TelemetryMapComponent {
  readonly mapService = inject(OlMapService);

  onMapReady(): void {
    this.mapService.setZoom(10);
  }
}
```

Key improvements in `v22.13.0`:

- Multiple `<ol-map>` components on the same screen stay isolated through per-map `OlMapService` DI scoping.
- `(mapReady)` and `mapService.onReady()` give parent components and child directives a deterministic hook once the OpenLayers map instance is mounted.
- Shared vector helpers moved to `@angular-helpers/openlayers/core` for cleaner bundle boundaries alongside `@angular-helpers/openlayers/webgl`.

Explore `@angular-helpers/openlayers` docs:
https://gaspar1992.github.io/angular-helpers/docs/openlayers?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.13.0&utm_content=en

#Angular #OpenLayers #GIS #Signals #TypeScript
