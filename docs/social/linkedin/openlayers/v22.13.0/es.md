---
package: openlayers
release: 22.13.0
lang: es
title: 'Aislamiento por mapa con OlMapService y señal mapReady en @angular-helpers/openlayers@22.13.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/openlayers?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.13.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/openlayers.png'
tags: ['Angular', 'OpenLayers', 'GIS', 'Signals', 'TypeScript']
---

Mostrar varios mapas en paralelo en un mismo dashboard de Angular se complica cuando el estado vive en un servicio singleton o cuando las animaciones a 60 Hz disparan detección de cambios innecesaria.

`@angular-helpers/openlayers@22.13.0` aísla `OlMapService` por cada instancia de mapa con el evento `mapReady` en `<ol-map>`, restricciones declarativas de vista, caché acotada para recursos vectoriales y callbacks de animación desacoplados a 60 Hz:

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

Mejoras clave en `v22.13.0`:

- Múltiples componentes `<ol-map>` en la misma vista permanecen aislados gracias al alcance DI por mapa de `OlMapService`.
- `(mapReady)` y `mapService.onReady()` ofrecen un hook determinista para ejecutar comandos justo cuando el mapa termina de montarse.
- Los helpers vectoriales compartidos viven en `@angular-helpers/openlayers/core` para mantener límites de bundle limpios junto a `@angular-helpers/openlayers/webgl`.

Documentación de `@angular-helpers/openlayers`:
https://gaspar1992.github.io/angular-helpers/docs/openlayers?utm_source=linkedin&utm_medium=social&utm_campaign=openlayers-v22.13.0&utm_content=es

#Angular #OpenLayers #GIS #Signals #TypeScript
