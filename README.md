# ⚡ Angular Helpers

> Production-ready, zoneless-first **Angular 20–22** utility suite — signal-driven Browser Web APIs, tree-shakable client security, tiered L1/L2 storage, off-main-thread Web Worker HTTP, OpenLayers, Yjs CRDTs, and testing utilities.

🇺🇸 English | 🇪🇸 [Español](README.es.md)

[![CI](https://github.com/Gaspar1992/angular-helpers/actions/workflows/ci.yml/badge.svg)](https://github.com/Gaspar1992/angular-helpers/actions/workflows/ci.yml)
[![Docs](https://img.shields.io/badge/docs-live-blue)](https://gaspar1992.github.io/angular-helpers/docs)
[![Demos](https://img.shields.io/badge/demos-interactive-violet)](https://gaspar1992.github.io/angular-helpers/demo)
[![Blog](https://img.shields.io/badge/blog-articles-indigo)](https://gaspar1992.github.io/angular-helpers/blog)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-Gaspar%20Rodriguez-0A66C2)](https://www.linkedin.com/in/grodriguez1992)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

---

## Packages

| Package                                                                                                    | Purpose                                                                                                                          | Docs                                                                                | Demo                                                                   |
| :--------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------- | :--------------------------------------------------------------------- |
| [`@angular-helpers/core`](libs/core/README.md)                                                             | Signal primitives (`debouncedSignal`, `previousSignal`, `mutationSignal`, `historySignal`), `injectWorkerPool`, `injectPlatform` | [Docs](https://gaspar1992.github.io/angular-helpers/docs/core)                      | [Demo](https://gaspar1992.github.io/angular-helpers/demo/core)         |
| [`@angular-helpers/core/forms`](libs/core/README.md#reactive-forms-signal-bridge-angular-helperscoreforms) | Reactive Forms signal bridges (`controlValueSignal`, `controlStatusSignal`, `controlStateSignal`, `controlEventsSignal`)         | [Docs](https://gaspar1992.github.io/angular-helpers/docs/core/control-value-signal) | [Demo](https://gaspar1992.github.io/angular-helpers/demo/core)         |
| [`@angular-helpers/core/state`](libs/core/README.md#lightweight-signal-state-angular-helperscorestate)     | Lightweight deeply reactive `signalState`, `patchState`, and `withStorageSync` helpers                                           | [Docs](https://gaspar1992.github.io/angular-helpers/docs/core/signal-state)         | [Demo](https://gaspar1992.github.io/angular-helpers/demo/core)         |
| [`@angular-helpers/core/router`](libs/core/README.md#reactive-router-signals-angular-helperscorerouter)    | Reactive router signals (`injectParams`, `injectQueryParams`, `injectRouteData`, `injectFragment`, `injectNavigationEnd`)        | [Docs](https://gaspar1992.github.io/angular-helpers/docs/core/inject-params)        | [Demo](https://gaspar1992.github.io/angular-helpers/demo/core)         |
| [`@angular-helpers/core/rxjs-interop`](libs/core/README.md#core-primitives)                                | Optional tree-shakable RxJS interop (`rxMethod`, `rxMutationSignal`) for `HttpClient` and RxJS streams                           | [Docs](https://gaspar1992.github.io/angular-helpers/docs/core/rx-method)            | [Demo](https://gaspar1992.github.io/angular-helpers/demo/core)         |
| [`@angular-helpers/browser-web-apis`](libs/browser-web-apis/README.md)                                     | Signal-first Browser APIs (`injectFullscreen`, `injectNotifications`, `injectWebShare`, observers, sensors)                      | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis)          | [Demo](https://gaspar1992.github.io/angular-helpers/demo/browser-apis) |
| [`@angular-helpers/security`](libs/security/README.md)                                                     | Tree-shakable `provideSecurity(with*())`, WebCrypto, ReDoS worker, `injectRateLimiter`, `injectSessionIdle`                      | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security)                  | [Demo](https://gaspar1992.github.io/angular-helpers/demo/security)     |
| [`@angular-helpers/storage`](libs/storage/README.md)                                                       | Tiered L1/L2 storage, reactive `Signal<string>` keys, `injectStorageResource`, O(1) `EntityStore`                                | [Docs](https://gaspar1992.github.io/angular-helpers/docs/storage)                   | [Demo](https://gaspar1992.github.io/angular-helpers/demo/storage)      |
| [`@angular-helpers/worker-http`](libs/worker-http/README.md)                                               | Off-main-thread Angular `HttpClient` & `httpResource` over Web Workers                                                           | [Docs](https://gaspar1992.github.io/angular-helpers/docs/worker-http)               | [Demo](https://gaspar1992.github.io/angular-helpers/demo/worker-http)  |
| [`@angular-helpers/openlayers`](libs/openlayers/README.md)                                                 | Modular standalone OpenLayers components (`core`, `layers`, `controls`, `interactions`, `overlays`)                              | [Docs](https://gaspar1992.github.io/angular-helpers/docs/openlayers)                | [Demo](https://gaspar1992.github.io/angular-helpers/demo/openlayers)   |
| [`@angular-helpers/yjs`](libs/yjs/README.md)                                                               | Reactive Yjs CRDT signals, multi-doc `YjsDocService`, WebSocket & IndexedDB sync                                                 | [Docs](https://gaspar1992.github.io/angular-helpers/docs/yjs)                       | [Demo](https://gaspar1992.github.io/angular-helpers/demo/yjs)          |
| [`@angular-helpers/ai`](libs/ai/README.md)                                                                 | Browser-native Prompt API (`injectLanguageModel`), pluggable fallbacks, `AiToolRegistry`, and Angular 22 `/webmcp` tool bridging | [Docs](https://gaspar1992.github.io/angular-helpers/docs/ai)                        | [Demo](https://gaspar1992.github.io/angular-helpers/demo/ai)           |
| [`@angular-helpers/testing`](libs/testing/README.md)                                                       | Zoneless `render()` with typed `ComponentOutputs<T>`, `getByRole`, `getByText`, `rerender()`                                     | [Docs](https://gaspar1992.github.io/angular-helpers/docs/testing)                   | [Demo](https://gaspar1992.github.io/angular-helpers/demo/testing)      |
| [`@angular-helpers/schematics`](libs/schematics/README.md)                                                 | Angular CLI schematics (`ng-add`, `api-service`, `signal-store`)                                                                 | [Docs](https://gaspar1992.github.io/angular-helpers/docs/schematics)                | [Demo](https://gaspar1992.github.io/angular-helpers/demo/schematics)   |

### Domain Secondary Entry Points

For optimal tree-shaking, `@angular-helpers/browser-web-apis` and `@angular-helpers/security` also expose 17 domain-focused secondary entry points:

| Entry Point                                                                      | Purpose                                                                                                    | Docs                                                                                             |
| :------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------- |
| [`@angular-helpers/browser-web-apis/a11y`](libs/browser-web-apis/README.md)      | Accessibility primitives (`LiveAnnouncerService`, `injectFocusTrap`, `injectLiveAnnouncer`, focus helpers) | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/live-announcer)        |
| [`@angular-helpers/browser-web-apis/common`](libs/browser-web-apis/README.md)    | Shared base classes, `PermissionsService`, `injectPermissionState`, logger tokens, and common types        | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis)                       |
| [`@angular-helpers/browser-web-apis/dom`](libs/browser-web-apis/README.md)       | DOM, viewport, scroll, mouse, media query, breakpoint, and keyboard helpers (`injectKeyStroke`, etc.)      | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/inject-key-stroke)     |
| [`@angular-helpers/browser-web-apis/observers`](libs/browser-web-apis/README.md) | `IntersectionObserver`, `ResizeObserver`, `MutationObserver`, and `PerformanceObserver` helpers            | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/intersection-observer) |
| [`@angular-helpers/browser-web-apis/sensors`](libs/browser-web-apis/README.md)   | Geolocation, battery, orientation, motion, gamepad, network, wake lock, and page visibility APIs           | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/geolocation)           |
| [`@angular-helpers/browser-web-apis/media`](libs/browser-web-apis/README.md)     | Camera, media devices, recorder, Web Audio, speech synthesis, and speech recognition helpers               | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/camera)                |
| [`@angular-helpers/browser-web-apis/clipboard`](libs/browser-web-apis/README.md) | Clipboard service, `CopyButtonDirective`, and `injectClipboard()`                                          | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/clipboard)             |
| [`@angular-helpers/browser-web-apis/storage`](libs/browser-web-apis/README.md)   | Web Storage, Storage Manager, and File System Access services & `inject*()` functions                      | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/web-storage)           |
| [`@angular-helpers/browser-web-apis/system`](libs/browser-web-apis/README.md)    | Fullscreen, Notifications, Web Share, Vibration, Web Locks, and Compression Streams                        | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/fullscreen)            |
| [`@angular-helpers/browser-web-apis/realtime`](libs/browser-web-apis/README.md)  | WebSocket, WebTransport, Server-Sent Events, BroadcastChannel, and Web Worker helpers                      | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/web-socket)            |
| [`@angular-helpers/browser-web-apis/hardware`](libs/browser-web-apis/README.md)  | Web Bluetooth, Web Serial, and Web HID API services and providers                                          | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/web-bluetooth)         |
| [`@angular-helpers/browser-web-apis/router`](libs/browser-web-apis/README.md)    | Permission route guards (`permissionGuard`, `createPermissionGuard`) decoupled from the root entry point   | [Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis/permission-guard)      |
| [`@angular-helpers/security/crypto`](libs/security/README.md)                    | `WebCryptoService`, `SecureStorageService`, `SecureMessageService`, and `injectSensitiveClipboard()`       | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security/web-crypto)                    |
| [`@angular-helpers/security/auth`](libs/security/README.md)                      | `JwtService`, `WebAuthnService`, `PasswordStrengthService`, `HibpService`, `CsrfService`, and `inject*()`  | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security/jwt)                           |
| [`@angular-helpers/security/sanitization`](libs/security/README.md)              | `InputSanitizerService`, `SafeHtmlDirective`, `CspService`, and validator core utilities                   | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security/input-sanitizer)               |
| [`@angular-helpers/security/regex`](libs/security/README.md)                     | ReDoS-safe `RegexSecurityService`, `RegexAnalyzerService`, and `RegexWorkerPoolService`                    | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security/regex-security)                |
| [`@angular-helpers/security/session`](libs/security/README.md)                   | `SessionIdleService`, `RateLimiterService`, `injectSessionIdle()`, and `injectRateLimiter()`               | [Docs](https://gaspar1992.github.io/angular-helpers/docs/security/rate-limiter)                  |

---

## Quick Start (Angular 20–22)

Every publishable `@angular-helpers/*` library ships its own Angular CLI `ng-add` schematic:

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

## Angular Version Compatibility

All 10 publishable `@angular-helpers/*` packages declare `@angular/*` / `@angular-devkit/*` peer dependencies of `^20.0.0 || ^21.0.0 || ^22.0.0`, aligning with Angular's active and LTS release policy (Angular 19 and older are outside the LTS window and are not supported).

| Package / Entry Point                    | Angular 20 (LTS) | Angular 21 (LTS) | Angular 22 (Active) | Notes                                                                                   |
| :--------------------------------------- | :--------------: | :--------------: | :-----------------: | :-------------------------------------------------------------------------------------- |
| `@angular-helpers/core`                  |        ✅        |        ✅        |         ✅          | Full support                                                                            |
| `@angular-helpers/core/forms`            |        ✅        |        ✅        |         ✅          | Tree-shakable secondary entry point (`controlValueSignal`, `controlStateSignal`, etc.)  |
| `@angular-helpers/core/state`            |        ✅        |        ✅        |         ✅          | Tree-shakable secondary entry point (`signalState`, `patchState`, `withStorageSync`)    |
| `@angular-helpers/core/router`           |        ✅        |        ✅        |         ✅          | Tree-shakable secondary entry point (`injectParams`, `injectQueryParams`, etc.)         |
| `@angular-helpers/core/rxjs-interop`     |        ✅        |        ✅        |         ✅          | Tree-shakable secondary entry point (`rxMethod`, `rxMutationSignal`)                    |
| `@angular-helpers/browser-web-apis`      |        ✅        |        ✅        |         ✅          | Full support                                                                            |
| `@angular-helpers/security`              |        ✅        |        ✅        |         ✅          | Main entry point and `/forms` never import `@angular/forms/signals`                     |
| `@angular-helpers/security/signal-forms` |        ❌        |        ✅        |         ✅          | Optional secondary entry point; requires `@angular/forms/signals` (Angular 21+)         |
| `@angular-helpers/storage`               |        ✅        |        ✅        |         ✅          | `storageResource()` supports both `params` and `request` options                        |
| `@angular-helpers/worker-http`           |       ✅\*       |       ✅\*       |         ✅          | \*`WorkerHttpClient.query()` requires Angular 22+ (`HttpClient.query`); throws on 20/21 |
| `@angular-helpers/openlayers`            |        ✅        |        ✅        |         ✅          | Full support                                                                            |
| `@angular-helpers/yjs`                   |        ✅        |        ✅        |         ✅          | Full support                                                                            |
| `@angular-helpers/ai`                    |        ✅        |        ✅        |         ✅          | Prompt API (`injectLanguageModel`), pluggable fallbacks, and `AiToolRegistry`           |
| `@angular-helpers/ai/webmcp`             |        ❌        |        ❌        |         ✅          | Optional secondary entry point; requires Angular 22 experimental WebMCP runtime         |
| `@angular-helpers/testing`               |        ✅        |        ✅        |         ✅          | Full support                                                                            |
| `@angular-helpers/schematics`            |        ✅        |        ✅        |         ✅          | Angular CLI 20+ (`@angular-devkit/core` & `@angular-devkit/schematics` `20–22`)         |

See the full **[Angular Version Compatibility Guide](docs/angular-compatibility.md)** for peer dependency details, secondary entry point requirements, and CI verification.

---

## Monorepo Structure

```text
angular-helpers/
├── apps/
│   ├── web/            # Documentation, Interactive Demos & Blog (Angular 22 SSR/SSG)
│   └── web-e2e/        # Playwright E2E smoke & visual specs
├── libs/               # 10 modular Angular libraries
├── docs/               # Internal architecture, SDDs & guides (see docs/README.md)
└── scripts/            # Build, lint-packages (publint + attw), llms.txt & release automation
```

---

## Common Workspace Commands

| Command                    | Description                                                                  |
| :------------------------- | :--------------------------------------------------------------------------- |
| `pnpm test:ci`             | Run full Vitest suite across libraries and `apps/web`                        |
| `pnpm build:packages:prod` | Build all publishable packages in production mode (`@angular/build:library`) |
| `pnpm lint:packages`       | Validate package exports and TypeScript types (`publint` + `attw`)           |
| `pnpm nx build web`        | Build `apps/web` with SSR and static prerendering                            |
| `pnpm nx serve web`        | Start local docs & demo dev server                                           |
| `pnpm format:check`        | Verify formatting with `oxfmt`                                               |

---

## Internal Documentation & Releases

- 📚 **[Internal Docs Index](docs/README.md)** — SSR/SSG architecture, worker deployment, and SDDs.
- 📝 **[Changelog](CHANGELOG.md)** — Recent `22.x` releases and DX/UX modernization history.
- 🇪🇸 **[Spanish Hub (`/es`)](https://gaspar1992.github.io/angular-helpers/es)** — Spanish overview of all 10 packages, Angular 20–22 compatibility, and `ng add` commands.
- 📰 **[Blog](https://gaspar1992.github.io/angular-helpers/blog)** · **[RSS (EN)](https://gaspar1992.github.io/angular-helpers/rss.xml)** · **[RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml)** · **[JSON Feed (EN)](https://gaspar1992.github.io/angular-helpers/feed.json)** · **[JSON Feed (ES)](https://gaspar1992.github.io/angular-helpers/feed-es.json)** — Release deep dives and Angular 22+ architecture notes.
- 🤖 **[`llms.txt`](https://gaspar1992.github.io/angular-helpers/llms.txt)** — LLM-friendly full documentation index.

## License

MIT © [Gaspar Rodriguez](https://github.com/Gaspar1992) · [LinkedIn](https://www.linkedin.com/in/grodriguez1992)
