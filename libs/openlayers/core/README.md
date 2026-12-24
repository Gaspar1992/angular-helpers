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

| Primitive                | Category  | Description                                                                                                                                                       |
| :----------------------- | :-------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OlMapComponent`         | Component | Map canvas container with reactive `center`, `zoom`, `rotation`, `minZoom`, `maxZoom`, `extent`, `enableRotation`, `useRootService` inputs and `mapReady` output. |
| `OlMapService`           | Service   | Component-scoped per `<ol-map>` by default for isolated multi-map layouts; opt into parent/root sharing via `[useRootService]="true"`.                            |
| `GeometryService`        | Service   | Geodesic distance, area, and bearing calculations.                                                                                                                |
| `provideOpenLayers(...)` | Provider  | Configures OpenLayers environment providers, projection systems, and feature modules.                                                                             |

### Multi-map Isolation & Root Fallback

Each `<ol-map>` provides its own isolated `OlMapService` instance by default so multiple maps can be rendered and destroyed independently on the same page. Access the initialized OpenLayers `Map` via `(mapReady)` or the component's readonly `mapService` property, and scope feature services per map using `provideMapLayers()`, `provideMapControls()`, `provideMapInteractions()`, and `provideMapOverlays()`.

For existing single-map applications migrating from parent/root `OlMapService` injection, bind `[useRootService]="true"` on `<ol-map>` to share the nearest parent or root `OlMapService` instance.

---

## Documentation

Full documentation and interactive examples:
👉 **[Angular Helpers OpenLayers Docs](https://gaspar1992.github.io/angular-helpers/docs/openlayers)**

---

## License

MIT
