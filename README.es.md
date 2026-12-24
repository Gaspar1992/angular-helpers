# ⚡ Angular Helpers

> Suite de utilidades **Angular 20–22** lista para producción y diseñada para aplicaciones zoneless: APIs del navegador orientadas a Signals, seguridad cliente tree-shakable, almacenamiento en capas L1/L2, HTTP en Web Workers fuera del hilo principal, OpenLayers, CRDTs con Yjs y utilidades de testing.

🇪🇸 Español | 🇺🇸 [English](README.md)

[![CI](https://github.com/Gaspar1992/angular-helpers/actions/workflows/ci.yml/badge.svg)](https://github.com/Gaspar1992/angular-helpers/actions/workflows/ci.yml)
[![Docs](https://img.shields.io/badge/docs-live-blue)](https://gaspar1992.github.io/angular-helpers/docs)
[![Demos](https://img.shields.io/badge/demos-interactive-violet)](https://gaspar1992.github.io/angular-helpers/demo)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

---

## Paquetes publicados

| Paquete                                                                                                | Propósito                                                                                                                            | Docs                                                                        | Demo                                                                   |
| :----------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------- | :--------------------------------------------------------------------- |
| [`@angular-helpers/core`](libs/core/README.md)                                                         | Primitivas de Signals (`debouncedSignal`, `previousSignal`, `mutationSignal`, `historySignal`), `injectWorkerPool`, `injectPlatform` | [Docs](https://gaspar1992.github.io/angular-helpers/docs/core)              | —                                                                      |
| [`@angular-helpers/core/state`](libs/core/README.md#lightweight-signal-state-angular-helperscorestate) | Helpers ligeros y profundamente reactivos `signalState`, `patchState` y `withStorageSync`                                            | [Docs](https://gaspar1992.github.io/angular-helpers/docs/core/signal-state) | —                                                                      |
| [`@angular-helpers/browser-web-apis`](libs/browser-web-apis/README.md)                                 | APIs del navegador con Signals (`injectFullscreen`, `injectNotifications`, `injectWebShare`, observers, sensors)                     | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis)  | [Demo](https://gaspar1992.github.io/angular-helpers/demo/browser-apis) |
| [`@angular-helpers/security`](libs/security/README.md)                                                 | `provideSecurity(with*())` tree-shakable, WebCrypto, worker ReDoS, `injectRateLimiter`, `injectSessionIdle`                          | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security)          | [Demo](https://gaspar1992.github.io/angular-helpers/demo/security)     |
| [`@angular-helpers/storage`](libs/storage/README.md)                                                   | Almacenamiento reactivo L1/L2, claves `Signal<string>`, `injectStorageResource`, `EntityStore` O(1)                                  | [Docs](https://gaspar1992.github.io/angular-helpers/docs/storage)           | [Demo](https://gaspar1992.github.io/angular-helpers/demo/storage)      |
| [`@angular-helpers/worker-http`](libs/worker-http/README.md)                                           | `HttpClient` y `httpResource` de Angular fuera del hilo principal sobre Web Workers                                                  | [Docs](https://gaspar1992.github.io/angular-helpers/docs/worker-http)       | [Demo](https://gaspar1992.github.io/angular-helpers/demo/worker-http)  |
| [`@angular-helpers/openlayers`](libs/openlayers/README.md)                                             | Componentes standalone modulares para OpenLayers (`core`, `layers`, `controls`, `interactions`, `overlays`)                          | [Docs](https://gaspar1992.github.io/angular-helpers/docs/openlayers)        | [Demo](https://gaspar1992.github.io/angular-helpers/demo/openlayers)   |
| [`@angular-helpers/yjs`](libs/yjs/README.md)                                                           | Signals reactivos para CRDTs de Yjs, `YjsDocService` multi-documento, sincronización WebSocket e IndexedDB                           | [Docs](https://gaspar1992.github.io/angular-helpers/docs/yjs)               | [Demo](https://gaspar1992.github.io/angular-helpers/demo/yjs)          |
| [`@angular-helpers/testing`](libs/testing/README.md)                                                   | `render()` zoneless con `ComponentOutputs<T>` tipados, `getByRole`, `getByText`, `rerender()`                                        | [Docs](https://gaspar1992.github.io/angular-helpers/docs/testing)           | —                                                                      |
| [`@angular-helpers/schematics`](libs/schematics/README.md)                                             | Schematics para Angular CLI (`ng-add`, `api-service`, `signal-store`)                                                                | [Docs](https://gaspar1992.github.io/angular-helpers/docs/schematics)        | —                                                                      |

---

## Inicio rápido (Angular 20–22)

Cada uno de los 9 paquetes publicados incluye su propio schematic `ng-add` para Angular CLI:

```bash
ng add @angular-helpers/browser-web-apis
ng add @angular-helpers/security
ng add @angular-helpers/storage
ng add @angular-helpers/worker-http
ng add @angular-helpers/openlayers
ng add @angular-helpers/yjs
ng add @angular-helpers/core
ng add @angular-helpers/testing
ng add @angular-helpers/schematics
```

```typescript
// app.config.ts
import { ApplicationConfig } from '@angular/core';
import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';
import { provideSecurity, withWebCrypto, withRateLimiter } from '@angular-helpers/security';
import { provideStorage } from '@angular-helpers/storage';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserWebApis(),
    provideSecurity(withWebCrypto(), withRateLimiter()),
    provideStorage(),
  ],
};
```

---

## Estructura del monorepo

```text
angular-helpers/
├── apps/
│   ├── web/            # Documentación, demos interactivas y blog técnico (Angular 22 SSR/SSG)
│   └── web-e2e/        # Pruebas E2E smoke y visuales con Playwright
├── libs/               # Librerías modulares de Angular
├── docs/               # Arquitectura interna, guías y banco de contenido bilingüe (docs/README.md)
└── scripts/            # Scripts de build, validación de paquetes (publint + attw) y publicación
```

---

## Comandos frecuentes del workspace

| Comando                    | Descripción                                                                    |
| :------------------------- | :----------------------------------------------------------------------------- |
| `pnpm test:ci`             | Ejecuta la suite completa de Vitest en las librerías y `apps/web`              |
| `pnpm build:packages:prod` | Compila los paquetes publicables en modo producción (`@angular/build:library`) |
| `pnpm lint:packages`       | Valida exportaciones y tipos de TypeScript (`publint` + `attw`)                |
| `pnpm nx build web`        | Compila `apps/web` con SSR y prerenderizado estático                           |
| `pnpm nx serve web`        | Inicia el servidor local de documentación y demos                              |
| `pnpm format:check`        | Verifica el formato de código con `oxfmt`                                      |
| `pnpm validate:social`     | Valida los borradores bilingües de LinkedIn y las reglas de API estable        |

---

## Documentación, Blog y Comunidad

- 📚 **[Índice de documentación interna](docs/README.md)** — Arquitectura SSR/SSG, despliegue de workers y guías.
- 🌐 **[Banco de contenido técnico bilingüe para LinkedIn](docs/social/linkedin/README.md)** — Borradores verificados en inglés y español para los 8 paquetes publicados.
- ✅ **[Checklist de contenido para lanzamientos](docs/social/linkedin/release-checklist.md)** — Lista de verificación de publicaciones al liberar nuevas versiones.
- 📝 **[Changelog](CHANGELOG.md)** — Historial de lanzamientos `22.x` y modernización DX/UX.
- 🤖 **[`llms.txt`](https://gaspar1992.github.io/angular-helpers/llms.txt)** — Índice completo de documentación optimizado para LLMs.

## Licencia

MIT © [Gaspar](https://github.com/Gaspar1992)
