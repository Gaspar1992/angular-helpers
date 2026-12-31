# 🛠️ @angular-helpers/schematics

Angular CLI schematics for **Angular 20–22** applications — one-command onboarding with `ng add`, typed Browser Web API wrapper services, and zoneless signal stores.

---

## Installation

Install with Angular CLI (recommended — installs `@angular-helpers/browser-web-apis` and wires `provideBrowserWebApis()` into `app.config.ts`):

```bash
ng add @angular-helpers/schematics
```

Or install as a dev dependency with pnpm / npm:

```bash
pnpm add -D @angular-helpers/schematics
```

---

## Available Schematics

| Schematic      | Alias   | Purpose                                                                                                          |
| :------------- | :------ | :--------------------------------------------------------------------------------------------------------------- |
| `ng-add`       | —       | Installs `@angular-helpers/browser-web-apis` and idempotently adds `provideBrowserWebApis()` to `app.config.ts`. |
| `api-service`  | `api`   | Generates a typed standalone Angular 20–22 Browser Web API wrapper service and unit test file.                   |
| `signal-store` | `store` | Generates a zoneless signal store backed by `@angular-helpers/core/state` (`signalState`, `patchState`) + tests. |

---

## Usage Examples

### 1. `ng-add`

```bash
ng add @angular-helpers/schematics
```

Options:

- `--project <name>` — Target Angular project name from `angular.json`.
- `--skip-install` — Skip running the package manager install task.
- `--skip-browser-web-apis` — Skip installing `@angular-helpers/browser-web-apis` and wiring `provideBrowserWebApis()` into `app.config.ts` (useful for `signal-store`-only setups).

### 2. `api-service`

Generate a custom SSR-safe Browser Web API wrapper service:

```bash
ng generate @angular-helpers/schematics:api-service device-info
```

Or wrap a `@angular-helpers/browser-web-apis` signal primitive (`geolocation`, `clipboard`, `battery`, `notifications`, `fullscreen`, `wake-lock`, `web-share`, `custom`):

```bash
ng generate @angular-helpers/schematics:api-service user-location --api=geolocation
```

Options:

- `name` (required) — Service name (e.g. `user-location`).
- `--api <preset>` — Browser API preset (`custom`, `geolocation`, `clipboard`, `battery`, `notifications`, `fullscreen`, `wake-lock`, `web-share`). Defaults to `custom`.
- `--path <dir>` — Custom directory path (defaults to `<sourceRoot>/app/services`).
- `--project <name>` — Target Angular project name.
- `--flat` — Create files directly in the target path without a subdirectory.
- `--skip-tests` — Skip generating the `.spec.ts` unit test file.

### 3. `signal-store`

Generate a zoneless signal store backed by `@angular-helpers/core/state` (`signalState()` and `patchState()`) with typed state, `computed()` selectors, and immutable updaters:

```bash
ng generate @angular-helpers/schematics:signal-store todos --entity=Todo
```

Options:

- `name` (required) — Store name (e.g. `todos`, `shopping-cart`).
- `--entity <TypeName>` — Optional TypeScript interface name for store items (defaults to `<ClassifiedName>Item`).
- `--path <dir>` — Custom directory path (defaults to `<sourceRoot>/app/stores`).
- `--project <name>` — Target Angular project name.
- `--flat` — Create files directly in the target path without a subdirectory.
- `--skip-tests` — Skip generating the `.spec.ts` unit test file.

---

## Interactive Documentation & Demo

👉 **[Schematics Docs](https://gaspar1992.github.io/angular-helpers/docs/schematics)**
👉 **[Schematics Live Demo](https://gaspar1992.github.io/angular-helpers/demo/schematics)**

- **[Blog & Guides (EN)](https://gaspar1992.github.io/angular-helpers/blog)** · **[Documentación y guías en español (ES)](https://gaspar1992.github.io/angular-helpers/es)**
- **Feeds**: [RSS (EN)](https://gaspar1992.github.io/angular-helpers/rss.xml) · [RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml) · [JSON Feed](https://gaspar1992.github.io/angular-helpers/feed.json)

## License

MIT
