# 🗺️ @angular-helpers/openlayers/core

Core sub-entry point for `@angular-helpers/openlayers`. Provides the foundational `<ol-map>` container component, `OlMapService`, projections setup, and geometric calculation services.

---

## Quick Path

### 1. Installation

```bash
pnpm add @angular-helpers/openlayers ol
```

### 2. Usage

```typescript
import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';

@Component({
  selector: 'app-base-map',
  imports: [OlMapComponent],
  template: ` <ol-map [center]="[0, 0]" [zoom]="2" class="w-full h-[400px] block" /> `,
})
export class BaseMapComponent {}
```

---

## Primitives & Services

| Primitive                | Category  | Description                                                                                                                                                                                                               |
| :----------------------- | :-------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `OlMapComponent`         | Component | Map canvas container with reactive `center`, `zoom`, `rotation`, `minZoom`, `maxZoom`, `extent`, `enableRotation`, `useRootService` inputs and `mapReady` output.                                                         |
| `OlMapService`           | Service   | Auto-bridges to an unclaimed parent/root `OlMapService` by default (`useRootService="auto"`) for zero-config single-map apps; use `[useRootService]="false"` with `provideMap*()` helpers for isolated multi-map layouts. |
| `GeometryService`        | Service   | Geodesic distance, area, and bearing calculations.                                                                                                                                                                        |
| `provideOpenLayers(...)` | Provider  | Configures OpenLayers environment providers, projection systems, and feature modules.                                                                                                                                     |

### Multi-map Isolation & Root Auto-Bridging

By default (`[useRootService]="'auto'"`), `<ol-map>` automatically bridges its local `OlMapService` to an unclaimed parent or root `OlMapService` so root-provided feature services (`withLayers()`, `withControls()`, `withInteractions()`, `withOverlays()`) work out of the box for single-map applications. If another `<ol-map>` already occupies the parent/root `OlMapService`, subsequent maps fall back to an isolated local `OlMapService` and log a development-mode warning.

For multi-map layouts where multiple maps are rendered and destroyed independently on the same page, bind `[useRootService]="false"` on each `<ol-map>` and scope feature services per map using `provideMapLayers()`, `provideMapControls()`, `provideMapInteractions()`, and `provideMapOverlays()`. Bind `[useRootService]="true"` to unconditionally bridge to the nearest parent or root `OlMapService`.

---

## Documentation

Full documentation and interactive examples:
👉 **[Angular Helpers OpenLayers Docs](https://gaspar1992.github.io/angular-helpers/docs/openlayers)**

---

## License

MIT
