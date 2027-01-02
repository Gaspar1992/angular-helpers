# ⚡ Angular Helpers

> Suite de utilidades **Angular 20–22** lista para producción y diseñada para aplicaciones zoneless: APIs del navegador orientadas a Signals, seguridad cliente tree-shakable, almacenamiento en capas L1/L2, HTTP en Web Workers fuera del hilo principal, OpenLayers, CRDTs con Yjs y utilidades de testing.

🇪🇸 Español | 🇺🇸 [English](README.md)

[![CI](https://github.com/Gaspar1992/angular-helpers/actions/workflows/ci.yml/badge.svg)](https://github.com/Gaspar1992/angular-helpers/actions/workflows/ci.yml)
[![Hub en Español](https://img.shields.io/badge/espa%C3%B1ol-hub%20%2Fes-0EA5E9)](https://gaspar1992.github.io/angular-helpers/es)
[![Docs](https://img.shields.io/badge/docs-live-blue)](https://gaspar1992.github.io/angular-helpers/docs)
[![Demos](https://img.shields.io/badge/demos-interactive-violet)](https://gaspar1992.github.io/angular-helpers/demo)
[![Blog](https://img.shields.io/badge/blog-articles-indigo)](https://gaspar1992.github.io/angular-helpers/blog?lang=es)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-Gaspar%20Rodriguez-0A66C2)](https://www.linkedin.com/in/grodriguez1992)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

---

## Paquetes publicados

| Paquete                                                                                                    | Propósito                                                                                                                            | Docs                                                                                | Demo                                                                   |
| :--------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------- | :--------------------------------------------------------------------- |
| [`@angular-helpers/core`](libs/core/README.md)                                                             | Primitivas de Signals (`debouncedSignal`, `previousSignal`, `mutationSignal`, `historySignal`), `injectWorkerPool`, `injectPlatform` | [Docs](https://gaspar1992.github.io/angular-helpers/docs/core)                      | [Demo](https://gaspar1992.github.io/angular-helpers/demo/core)         |
| [`@angular-helpers/core/forms`](libs/core/README.md#reactive-forms-signal-bridge-angular-helperscoreforms) | Puentes de Signals para Reactive Forms (`controlValueSignal`, `controlStatusSignal`, `controlStateSignal`, `controlEventsSignal`)    | [Docs](https://gaspar1992.github.io/angular-helpers/docs/core/control-value-signal) | [Demo](https://gaspar1992.github.io/angular-helpers/demo/core)         |
| [`@angular-helpers/core/state`](libs/core/README.md#lightweight-signal-state-angular-helperscorestate)     | Estado ligero y reactivo en profundidad con `signalState`, `patchState` y `withStorageSync`                                          | [Docs](https://gaspar1992.github.io/angular-helpers/docs/core/signal-state)         | [Demo](https://gaspar1992.github.io/angular-helpers/demo/core)         |
| [`@angular-helpers/core/router`](libs/core/README.md#reactive-router-signals-angular-helperscorerouter)    | Signals reactivos de router (`injectParams`, `injectQueryParams`, `injectRouteData`, `injectFragment`, `injectNavigationEnd`)        | [Docs](https://gaspar1992.github.io/angular-helpers/docs/core/inject-params)        | [Demo](https://gaspar1992.github.io/angular-helpers/demo/core)         |
| [`@angular-helpers/core/rxjs-interop`](libs/core/README.md#core-primitives)                                | Interoperabilidad RxJS tree-shakable opcional (`rxMethod`, `rxMutationSignal`) para `HttpClient` y flujos RxJS                       | [Docs](https://gaspar1992.github.io/angular-helpers/docs/core/rx-method)            | [Demo](https://gaspar1992.github.io/angular-helpers/demo/core)         |
| [`@angular-helpers/browser-web-apis`](libs/browser-web-apis/README.md)                                     | APIs del navegador con Signals (`injectFullscreen`, `injectNotifications`, `injectWebShare`, observers, sensors)                     | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis)          | [Demo](https://gaspar1992.github.io/angular-helpers/demo/browser-apis) |
| [`@angular-helpers/security`](libs/security/README.md)                                                     | `provideSecurity(with*())` tree-shakable, WebCrypto, worker ReDoS, `injectRateLimiter`, `injectSessionIdle`                          | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security)                  | [Demo](https://gaspar1992.github.io/angular-helpers/demo/security)     |
| [`@angular-helpers/storage`](libs/storage/README.md)                                                       | Almacenamiento reactivo L1/L2, claves `Signal<string>`, `injectStorageResource`, `EntityStore` O(1)                                  | [Docs](https://gaspar1992.github.io/angular-helpers/docs/storage)                   | [Demo](https://gaspar1992.github.io/angular-helpers/demo/storage)      |
| [`@angular-helpers/worker-http`](libs/worker-http/README.md)                                               | `HttpClient` y `httpResource` de Angular fuera del hilo principal sobre Web Workers                                                  | [Docs](https://gaspar1992.github.io/angular-helpers/docs/worker-http)               | [Demo](https://gaspar1992.github.io/angular-helpers/demo/worker-http)  |
| [`@angular-helpers/openlayers`](libs/openlayers/README.md)                                                 | Componentes standalone modulares para OpenLayers (`core`, `layers`, `controls`, `interactions`, `overlays`)                          | [Docs](https://gaspar1992.github.io/angular-helpers/docs/openlayers)                | [Demo](https://gaspar1992.github.io/angular-helpers/demo/openlayers)   |
| [`@angular-helpers/yjs`](libs/yjs/README.md)                                                               | Signals reactivos para CRDTs de Yjs, `YjsDocService` multi-documento, sincronización WebSocket e IndexedDB                           | [Docs](https://gaspar1992.github.io/angular-helpers/docs/yjs)                       | [Demo](https://gaspar1992.github.io/angular-helpers/demo/yjs)          |
| [`@angular-helpers/ai`](libs/ai/README.md)                                                                 | Prompt API nativo (`injectLanguageModel`), fallbacks conectables, `AiToolRegistry` y puente `/webmcp` para Angular 22                | [Docs](https://gaspar1992.github.io/angular-helpers/docs/ai)                        | [Demo](https://gaspar1992.github.io/angular-helpers/demo/ai)           |
| [`@angular-helpers/testing`](libs/testing/README.md)                                                       | `render()` zoneless con `ComponentOutputs<T>` tipados, `getByRole`, `getByText`, `rerender()`                                        | [Docs](https://gaspar1992.github.io/angular-helpers/docs/testing)                   | [Demo](https://gaspar1992.github.io/angular-helpers/demo/testing)      |
| [`@angular-helpers/schematics`](libs/schematics/README.md)                                                 | Schematics de Angular CLI (`ng-add`, `api-service`, `signal-store`)                                                                  | [Docs](https://gaspar1992.github.io/angular-helpers/docs/schematics)                | [Demo](https://gaspar1992.github.io/angular-helpers/demo/schematics)   |

### Puntos de entrada secundarios por dominio

Para un tree-shaking óptimo, `@angular-helpers/browser-web-apis` y `@angular-helpers/security` también exponen 17 puntos de entrada secundarios organizados por dominio:

| Punto de entrada                                                                 | Propósito                                                                                                       | Docs                                                                                             |
| :------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- |
| [`@angular-helpers/browser-web-apis/a11y`](libs/browser-web-apis/README.md)      | Primitivas de accesibilidad (`LiveAnnouncerService`, `injectFocusTrap`, `injectLiveAnnouncer`, gestión de foco) | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/live-announcer)        |
| [`@angular-helpers/browser-web-apis/common`](libs/browser-web-apis/README.md)    | Clases base compartidas, `PermissionsService`, `injectPermissionState`, tokens de logger y tipos comunes        | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis)                       |
| [`@angular-helpers/browser-web-apis/dom`](libs/browser-web-apis/README.md)       | Utilidades DOM, viewport, scroll, ratón, media queries, breakpoints y teclado (`injectKeyStroke`, etc.)         | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/inject-key-stroke)     |
| [`@angular-helpers/browser-web-apis/observers`](libs/browser-web-apis/README.md) | `IntersectionObserver`, `ResizeObserver`, `MutationObserver` y `PerformanceObserver`                            | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/intersection-observer) |
| [`@angular-helpers/browser-web-apis/sensors`](libs/browser-web-apis/README.md)   | Geolocalización, batería, orientación, movimiento, gamepad, red, wake lock y visibilidad de página              | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/geolocation)           |
| [`@angular-helpers/browser-web-apis/media`](libs/browser-web-apis/README.md)     | Cámara, dispositivos multimedia, grabador, Web Audio, síntesis de voz y reconocimiento de voz                   | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/camera)                |
| [`@angular-helpers/browser-web-apis/clipboard`](libs/browser-web-apis/README.md) | Servicio de portapapeles, `CopyButtonDirective` e `injectClipboard()`                                           | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/clipboard)             |
| [`@angular-helpers/browser-web-apis/storage`](libs/browser-web-apis/README.md)   | Web Storage, Storage Manager y File System Access (servicios y funciones `inject*()`)                           | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/web-storage)           |
| [`@angular-helpers/browser-web-apis/system`](libs/browser-web-apis/README.md)    | Pantalla completa, notificaciones, Web Share, vibración, Web Locks y Compression Streams                        | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/fullscreen)            |
| [`@angular-helpers/browser-web-apis/realtime`](libs/browser-web-apis/README.md)  | WebSocket, WebTransport, Server-Sent Events, BroadcastChannel y utilidades de Web Worker                        | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/web-socket)            |
| [`@angular-helpers/browser-web-apis/hardware`](libs/browser-web-apis/README.md)  | Servicios y proveedores para Web Bluetooth, Web Serial y Web HID                                                | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/web-bluetooth)         |
| [`@angular-helpers/browser-web-apis/router`](libs/browser-web-apis/README.md)    | Guards de permisos para rutas (`permissionGuard`, `createPermissionGuard`) desacoplados del punto raíz          | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/permission-guard)      |
| [`@angular-helpers/security/crypto`](libs/security/README.md)                    | `WebCryptoService`, `SecureStorageService`, `SecureMessageService` e `injectSensitiveClipboard()`               | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security/web-crypto)                    |
| [`@angular-helpers/security/auth`](libs/security/README.md)                      | `JwtService`, `WebAuthnService`, `PasswordStrengthService`, `HibpService`, `CsrfService` y `inject*()`          | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security/jwt)                           |
| [`@angular-helpers/security/sanitization`](libs/security/README.md)              | `InputSanitizerService`, `SafeHtmlDirective`, `CspService` y utilidades núcleo de validación                    | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security/input-sanitizer)               |
| [`@angular-helpers/security/regex`](libs/security/README.md)                     | `RegexSecurityService`, `RegexAnalyzerService` y `RegexWorkerPoolService` contra ReDoS                          | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security/regex-security)                |
| [`@angular-helpers/security/session`](libs/security/README.md)                   | `SessionIdleService`, `RateLimiterService`, `injectSessionIdle()` e `injectRateLimiter()`                       | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security/rate-limiter)                  |

---

## Inicio rápido (Angular 20–22)

Cada uno de los 10 paquetes publicados incluye su propio schematic `ng-add` para Angular CLI:

```bash
ng add @angular-helpers/browser-web-apis
ng add @angular-helpers/security
ng add @angular-helpers/storage
ng add @angular-helpers/worker-http
ng add @angular-helpers/openlayers
ng add @angular-helpers/yjs
ng add @angular-helpers/ai
ng add @angular-helpers/core
ng add @angular-helpers/testing
ng add @angular-helpers/schematics
```

```typescript
// app.config.ts
import type { ApplicationConfig } from '@angular/core';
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

## Compatibilidad de versiones de Angular

Los 10 paquetes publicables `@angular-helpers/*` declaran peer dependencies de `@angular/*` / `@angular-devkit/*` con rango `^20.0.0 || ^21.0.0 || ^22.0.0`, alineándose con la política activa y LTS de Angular (Angular 19 y anteriores están fuera de la ventana LTS y no tienen soporte).

| Paquete / Punto de entrada               | Angular 20 (LTS) | Angular 21 (LTS) | Angular 22 (Activa) | Notas                                                                                        |
| :--------------------------------------- | :--------------: | :--------------: | :-----------------: | :------------------------------------------------------------------------------------------- |
| `@angular-helpers/core`                  |        ✅        |        ✅        |         ✅          | Soporte completo                                                                             |
| `@angular-helpers/core/forms`            |        ✅        |        ✅        |         ✅          | Punto de entrada secundario tree-shakable (`controlValueSignal`, `controlStateSignal`, etc.) |
| `@angular-helpers/core/state`            |        ✅        |        ✅        |         ✅          | Punto de entrada secundario tree-shakable (`signalState`, `patchState`, `withStorageSync`)   |
| `@angular-helpers/core/router`           |        ✅        |        ✅        |         ✅          | Punto de entrada secundario tree-shakable (`injectParams`, `injectQueryParams`, etc.)        |
| `@angular-helpers/core/rxjs-interop`     |        ✅        |        ✅        |         ✅          | Punto de entrada secundario tree-shakable (`rxMethod`, `rxMutationSignal`)                   |
| `@angular-helpers/browser-web-apis`      |        ✅        |        ✅        |         ✅          | Soporte completo                                                                             |
| `@angular-helpers/security`              |        ✅        |        ✅        |         ✅          | El punto de entrada principal y `/forms` nunca importan `@angular/forms/signals`             |
| `@angular-helpers/security/signal-forms` |        ❌        |        ✅        |         ✅          | Punto de entrada secundario opcional; requiere `@angular/forms/signals` (Angular 21–22)      |
| `@angular-helpers/storage`               |        ✅        |        ✅        |         ✅          | `storageResource()` soporta las opciones `params` y `request`                                |
| `@angular-helpers/worker-http`           |       ✅\*       |       ✅\*       |         ✅          | \*`WorkerHttpClient.query()` requiere Angular 22 (`HttpClient.query`); lanza error en 20/21  |
| `@angular-helpers/openlayers`            |        ✅        |        ✅        |         ✅          | Soporte completo                                                                             |
| `@angular-helpers/yjs`                   |        ✅        |        ✅        |         ✅          | Soporte completo                                                                             |
| `@angular-helpers/ai`                    |        ✅        |        ✅        |         ✅          | Prompt API (`injectLanguageModel`), fallbacks conectables y `AiToolRegistry`                 |
| `@angular-helpers/ai/webmcp`             |        ❌        |        ❌        |         ✅          | Punto de entrada secundario opcional; requiere el runtime experimental WebMCP de Angular 22  |
| `@angular-helpers/testing`               |        ✅        |        ✅        |         ✅          | Soporte completo                                                                             |
| `@angular-helpers/schematics`            |        ✅        |        ✅        |         ✅          | Angular CLI 20+ (`@angular-devkit/core` y `@angular-devkit/schematics` `20–22`)              |

Consulta la **[Guía de compatibilidad de versiones de Angular](docs/angular-compatibility.md)** para más detalles sobre peer dependencies, puntos de entrada secundarios y verificación en CI.

---

## Estructura del monorepo

```text
angular-helpers/
├── apps/
│   ├── web/            # Documentación, demos interactivas y blog técnico (Angular 22 SSR/SSG)
│   └── web-e2e/        # Pruebas E2E smoke y visuales con Playwright
├── libs/               # 10 librerías modulares de Angular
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

---

## Documentación, Blog y Comunidad

- 🇪🇸 **[Hub en español (`/es`)](https://gaspar1992.github.io/angular-helpers/es)** — Resumen interactivo en español de los 10 paquetes, compatibilidad Angular 20–22 y comandos `ng add`.
- 📚 **[Índice de documentación interna](docs/README.md)** — Arquitectura SSR/SSG, despliegue de workers y guías.
- 📝 **[Changelog](CHANGELOG.md)** — Historial de lanzamientos `22.x` y modernización DX/UX.
- 📰 **[Blog en español](https://gaspar1992.github.io/angular-helpers/es/blog)**, **[Feed RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml)** y **[Feed JSON (ES)](https://gaspar1992.github.io/angular-helpers/feed-es.json)** — Artículos técnicos de lanzamientos y notas de arquitectura Angular 22.
- 🤖 **[`llms.txt`](https://gaspar1992.github.io/angular-helpers/llms.txt)** — Índice completo de documentación optimizado para LLMs.

## Licencia

MIT © [Gaspar Rodriguez](https://github.com/Gaspar1992) · [LinkedIn](https://www.linkedin.com/in/grodriguez1992)
