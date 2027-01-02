# Angular Version Compatibility

All 10 publishable `@angular-helpers/*` packages ship from a single release line on `main` and support Angular's active and Long-Term Support (LTS) major releases: **Angular 20 LTS**, **Angular 21 LTS**, and **Angular 22**.

## Peer Dependency Policy

Every publishable package declares `@angular/*` peer dependencies as:

```json
"^20.0.0 || ^21.0.0 || ^22.0.0"
```

This allows teams running Angular 20 LTS, Angular 21 LTS, or Angular 22 to install any `@angular-helpers/*` package cleanly with `pnpm`, `npm`, or `yarn` without `--legacy-peer-deps` or peer dependency overrides.

> **Why Angular 19 and older are out of scope:** Per the [Angular release policy](https://angular.dev/reference/releases), each Angular major version receives 6 months of active support followed by 12 months of LTS. Angular 19 is outside the active and LTS support window, so peer ranges begin at Angular 20.

## Compatibility Matrix

| Package / Entry Point                    | Angular 20 (LTS) | Angular 21 (LTS) | Angular 22 (Active) | Notes                                                                                                                             |
| :--------------------------------------- | :--------------: | :--------------: | :-----------------: | :-------------------------------------------------------------------------------------------------------------------------------- |
| `@angular-helpers/core`                  |        ✅        |        ✅        |         ✅          | All signal primitives, worker pool, and platform utilities                                                                        |
| `@angular-helpers/browser-web-apis`      |        ✅        |        ✅        |         ✅          | Includes `/a11y`, `/router`, and `/experimental` secondary entry points                                                           |
| `@angular-helpers/security`              |        ✅        |        ✅        |         ✅          | Main entry point and `/forms` have zero dependency on `@angular/forms/signals`                                                    |
| `@angular-helpers/security/signal-forms` |        ❌        |        ✅        |         ✅          | Optional secondary entry point requiring `@angular/forms/signals` (Angular 21+)                                                   |
| `@angular-helpers/storage`               |        ✅        |        ✅        |         ✅          | `storageResource()` preserves compatibility for both `params` and `request` options                                               |
| `@angular-helpers/worker-http`           |       ✅\*       |       ✅\*       |         ✅          | \*All standard HTTP methods work; `WorkerHttpClient.query()` requires Angular 22+                                                 |
| `@angular-helpers/openlayers`            |        ✅        |        ✅        |         ✅          | All modular entry points (`core`, `layers`, `controls`, `interactions`, `overlays`, `webgl`, `testing`)                           |
| `@angular-helpers/yjs`                   |        ✅        |        ✅        |         ✅          | Includes `/websocket`, `/indexeddb`, `/broadcast-channel`, and `/awareness` secondary entry points                                |
| `@angular-helpers/ai`                    |        ✅        |        ✅        |         ✅          | Prompt API (`injectLanguageModel`), fallbacks, `AiToolRegistry`, and `/tasks`, `/forms`, `/rag`, `/providers`, `/adk`, `/testing` |
| `@angular-helpers/ai/webmcp`             |        ❌        |        ❌        |         ✅          | Optional secondary entry point requiring Angular 22 experimental WebMCP runtime                                                   |
| `@angular-helpers/testing`               |        ✅        |        ✅        |         ✅          | Zoneless `render()`, queries, and headless browser mocks                                                                          |
| `@angular-helpers/schematics`            |        ✅        |        ✅        |         ✅          | Angular CLI 20+ (`@angular-devkit/core` & `@angular-devkit/schematics` `20–22`)                                                   |

## Entry Point & Runtime Exceptions

### `@angular-helpers/security/signal-forms` (Angular 21+)

The `@angular-helpers/security/signal-forms` secondary entry point integrates with Angular Signal Forms (`@angular/forms/signals`), which was introduced in Angular 21.

- **Angular 20 consumers** can install and use `@angular-helpers/security` and `@angular-helpers/security/forms` without any build or runtime errors, because `@angular/forms/signals` is strictly isolated inside the optional `@angular-helpers/security/signal-forms` entry point and is never imported by the root entry point.
- **Angular 21+ consumers** can opt into Signal Forms validators by importing from `@angular-helpers/security/signal-forms`.

### `@angular-helpers/ai/webmcp` (Angular 22+)

The `@angular-helpers/ai/webmcp` secondary entry point integrates with Angular 22's experimental WebMCP runtime.

- **Angular 20 and 21 consumers** can install and use `@angular-helpers/ai` (including `/tasks`, `/forms`, `/rag`, `/providers`, `/adk`, and `/testing`) without any build or runtime errors.
- **Angular 22+ consumers** can opt into WebMCP tool bridging by importing from `@angular-helpers/ai/webmcp`.

### `WorkerHttpClient.query()` (Angular 22+)

`HttpClient.query()` (HTTP `QUERY` method) was added in Angular 22 (`@angular/common/http`).

- **Angular 20 and 21 consumers** can use all standard `WorkerHttpClient` methods (`get`, `post`, `put`, `patch`, `delete`, `head`) as well as `provideWorkerHttpClient()`.
- Calling `WorkerHttpClient.query()` on Angular 20 or 21 performs a runtime feature check and throws a descriptive `Error`:
  > `WorkerHttpClient.query() requires Angular 22 or newer (HttpClient.query is not available in the installed @angular/common runtime).`

### `storageResource()` (`@angular-helpers/storage`)

`storageResource()` accepts both `params` (Angular 20–22 `resource()`) and `request` (legacy alias) options so existing callers continue working without migration churn.

## Automated CI Verification

The `.github/workflows/exhaustive-checks.yml` workflow runs the `angular-lts-compat` matrix job (on pushes to `main`, nightly, and via `workflow_dispatch`) against Angular **20**, **21**, and **22** via `scripts/verify-angular-lts.mjs`:

1. Builds all 10 publishable packages in production mode (`pnpm nx run-many -t build:prod`) and packs them into `.tgz` tarballs.
2. Installs all 10 tarballs (plus `@angular-devkit/core` and `@angular-devkit/schematics` matching the target Angular major) into an isolated consumer workspace per Angular major version with `strict-peer-dependencies=true` and verifies zero peer dependency warnings or overrides.
3. Executes runtime and schematic compatibility tests against the installed Angular 20, 21, or 22 runtime, verifying:
   - Clean imports and runtime execution across all 9 runtime packages.
   - Zero-warning `ng-add` execution for all 10 packages and `signal-store` generation on Angular DevKit 20, 21, and 22.
   - `@angular-helpers/security` runs on Angular 20 without loading `@angular/forms/signals`.
   - `@angular-helpers/security/signal-forms` runs on Angular 21 and 22.
   - `@angular-helpers/ai` runs on Angular 20, 21, and 22, while `@angular-helpers/ai/webmcp` is gated to Angular 22.
   - `WorkerHttpClient.query()` throws its descriptive error on Angular 20 and 21 and delegates to `HttpClient.query()` on Angular 22.

You can run the same check locally after building packages:

```bash
pnpm build:packages:prod
node scripts/verify-angular-lts.mjs --angular 20
node scripts/verify-angular-lts.mjs --angular 21
node scripts/verify-angular-lts.mjs --angular 22
```
