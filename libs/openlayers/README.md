# 🗺️ @angular-helpers/openlayers

Modular, signal-first Angular 20–22 wrapper for OpenLayers — standalone map, layer, control, interaction, and overlay components with tree-shakable entry points and typed `Feature<P>` generics.

---

## Quick Path

### 1. Installation

```bash
pnpm add @angular-helpers/openlayers ol
ng add @angular-helpers/openlayers
```

### 2. Provider Setup (`app.config.ts`)

```typescript
import type { ApplicationConfig } from '@angular/core';
import { provideOpenLayers } from '@angular-helpers/openlayers/core';
import { withControls } from '@angular-helpers/openlayers/controls';
import { withInteractions, withSelectInteraction } from '@angular-helpers/openlayers/interactions';
import { withLayers } from '@angular-helpers/openlayers/layers';
import { withOverlays } from '@angular-helpers/openlayers/overlays';

export const appConfig: ApplicationConfig = {
  providers: [
    provideOpenLayers(
      withLayers(),
      withControls(),
      withInteractions(),
      withSelectInteraction('main-select', { multi: true }),
      withOverlays(),
    ),
  ],
};
```

### 3. Component Usage

```typescript
import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlVectorLayerComponent } from '@angular-helpers/openlayers/layers';
import { OlZoomControlComponent } from '@angular-helpers/openlayers/controls';

@Component({
  selector: 'app-map-view',
  imports: [OlMapComponent, OlVectorLayerComponent, OlZoomControlComponent],
  template: `
    <ol-map [center]="[-3.7038, 40.4168]" [zoom]="6" class="block h-96 w-full">
      <ol-vector-layer id="markers" />
      <ol-zoom-control />
    </ol-map>
  `,
})
export class MapViewComponent {}
```

---

## Secondary Entry Points

| Entry Point                                | Description                                                                                                                                                                                                                                                          |
| :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@angular-helpers/openlayers/core`         | `provideOpenLayers`, `OlMapComponent`, `OlMapService`, `OlTimeService`, generic `Feature<P>`.                                                                                                                                                                        |
| `@angular-helpers/openlayers/layers`       | `withLayers`, `withKmlFormat`, `withTopoJsonFormat`, `provideLayerFactories`, `provideFormatFactories`, vector, cluster, heatmap layers, and declarative feature components (`OlMarkerComponent`, `OlPolylineComponent`, `OlPolygonComponent`, `OlCircleComponent`). |
| `@angular-helpers/openlayers/webgl`        | `OlWebGLVectorLayerComponent` and `DEFAULT_WEBGL_FLAT_STYLE` for GPU-accelerated WebGL vector rendering.                                                                                                                                                             |
| `@angular-helpers/openlayers/controls`     | `withControls`, zoom, attribution, scale-line, fullscreen, rotate, basemap switcher, `<ol-timeline>`.                                                                                                                                                                |
| `@angular-helpers/openlayers/interactions` | `withInteractions`, `withSelectInteraction`, `withDrawInteraction`, `withModifyInteraction`, `withMeasurementInteraction`.                                                                                                                                           |
| `@angular-helpers/openlayers/overlays`     | `withOverlays`, `OlPopupComponent`, `OlTooltipDirective`.                                                                                                                                                                                                            |
| `@angular-helpers/openlayers/testing`      | Test harnesses and mocks for OpenLayers specs.                                                                                                                                                                                                                       |

### Optional Vector Formats (`KML` & `TopoJSON`)

To keep default bundles lean, `withLayers()` registers only `GeoJSON` by default. If your application loads `kml` or `topojson` vector sources, opt in explicitly:

```typescript
import { provideOpenLayers } from '@angular-helpers/openlayers/core';
import { withLayers, withKmlFormat, withTopoJsonFormat } from '@angular-helpers/openlayers/layers';

provideOpenLayers(withLayers(), withKmlFormat(), withTopoJsonFormat());
```

Standalone provider helpers `provideKmlFormat()`, `provideTopoJsonFormat()`, and `provideFormatFactories(...)` are also exported for component or route `providers` arrays.

---

## Interactive Documentation & Demo

👉 **[OpenLayers Docs](https://gaspar1992.github.io/angular-helpers/docs/openlayers)**
👉 **[OpenLayers Live Demo](https://gaspar1992.github.io/angular-helpers/demo/openlayers)**

- **[Blog & Guides (EN)](https://gaspar1992.github.io/angular-helpers/blog)** · **[Documentación y guías en español (ES)](https://gaspar1992.github.io/angular-helpers/es)**
- **Feeds**: [RSS (EN)](https://gaspar1992.github.io/angular-helpers/rss.xml) · [RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml) · [JSON Feed](https://gaspar1992.github.io/angular-helpers/feed.json)

## License

MIT
