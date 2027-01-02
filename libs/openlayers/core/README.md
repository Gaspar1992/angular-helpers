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
| `OlMapComponent`         | Component | Map canvas container with reactive `center`, `zoom`, `rotation`, `minZoom`, `maxZoom`, `extent`, `enableRotation`, `interactions`, `useRootService` inputs and `mapReady` output.                                         |
| `OlMapService`           | Service   | Auto-bridges to an unclaimed parent/root `OlMapService` by default (`useRootService="auto"`) for zero-config single-map apps; use `[useRootService]="false"` with `provideMap*()` helpers for isolated multi-map layouts. |
| `GeometryService`        | Service   | Geodesic distance, area, and bearing calculations.                                                                                                                                                                        |
| `provideOpenLayers(...)` | Provider  | Configures OpenLayers environment providers, projection systems, and feature modules.                                                                                                                                     |

### Configuring Default Map Interactions (`[interactions]`)

Use the reactive `interactions` input on `<ol-map>` to configure OpenLayers' built-in navigation interactions declaratively without subscribing to `(mapReady)`:

- Omit `[interactions]` or bind `[interactions]="true"` to keep all default OpenLayers navigation interactions active.
- Bind `[interactions]="false"` to disable all default navigation interactions (useful for static preview cards or thumbnails).
- Bind a `MapInteractionOptions` object for granular control. Omitted boolean flags default to `true`, except `onFocusOnly` which defaults to `false`.

```html
<!-- Scrollable page: disable mouse-wheel zoom while keeping drag pan -->
<ol-map [center]="[0, 0]" [zoom]="4" [interactions]="{ mouseWheelZoom: false }" />

<!-- Require map focus before wheel zooming or drag panning -->
<ol-map [center]="[0, 0]" [zoom]="4" [interactions]="{ onFocusOnly: true }" />

<!-- Static read-only preview card -->
<ol-map [center]="[0, 0]" [zoom]="4" [interactions]="false" />
```

#### `MapInteractionOptions`

| Option               | Type      | Default | Description                                                                                   |
| :------------------- | :-------- | :------ | :-------------------------------------------------------------------------------------------- |
| `mouseWheelZoom`     | `boolean` | `true`  | Enables zooming with the mouse wheel.                                                         |
| `dragPan`            | `boolean` | `true`  | Enables panning by dragging the map.                                                          |
| `doubleClickZoom`    | `boolean` | `true`  | Enables zooming by double-clicking the map.                                                   |
| `pinchZoom`          | `boolean` | `true`  | Enables pinch-to-zoom on touch devices.                                                       |
| `pinchRotate`        | `boolean` | `true`  | Enables pinch-to-rotate on touch devices (remains inactive when `enableRotation` is `false`). |
| `altShiftDragRotate` | `boolean` | `true`  | Enables Alt+Shift+drag rotation (remains inactive when `enableRotation` is `false`).          |
| `shiftDragZoom`      | `boolean` | `true`  | Enables Shift+drag box zoom.                                                                  |
| `keyboard`           | `boolean` | `true`  | Enables keyboard pan and zoom interactions.                                                   |
| `onFocusOnly`        | `boolean` | `false` | Restricts `MouseWheelZoom` and `DragPan` to when the map container has browser focus.         |

Updating `[interactions]` at runtime toggles `setActive(...)` on the managed default interactions in place outside Angular without recreating the `OLMap` instance or affecting custom interactions (such as `@angular-helpers/openlayers/interactions` editing tools). If `onFocusOnly` changes at runtime, only the tracked default interactions are replaced so custom interactions remain untouched.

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
