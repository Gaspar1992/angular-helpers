# 🛠️ @angular-helpers/schematics (Internal / Contributor-Only)

> **Note:** `@angular-helpers/schematics` is a **private** (`"private": true`) workspace package used exclusively by contributors to scaffold new libraries inside this monorepo. It is **not** published to npm.

---

## Installing `@angular-helpers/*` in Your Angular App

Each publishable `@angular-helpers/*` library ships its own built-in Angular CLI `ng-add` schematic. Run `ng add` directly against the library you want to install:

```bash
ng add @angular-helpers/browser-web-apis
ng add @angular-helpers/security
ng add @angular-helpers/storage
ng add @angular-helpers/worker-http
ng add @angular-helpers/openlayers
ng add @angular-helpers/yjs
ng add @angular-helpers/core
ng add @angular-helpers/testing
```

---

## Contributor Usage (Monorepo Scaffolding)

Inside this repository, build `@angular-helpers/schematics` and run the `create-package` generator to scaffold a new library under `libs/<name>`:

```bash
pnpm nx build @angular-helpers/schematics
pnpm run generate:package -- --name=my-feature --description="My new Angular helper library"
```

## Available Internal Schematics

| Schematic        | Purpose                                                                                                                                |
| :--------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| `create-package` | Scaffolds a new `@angular-helpers/*` library with `ng-packagr`, `project.json`, `package.json`, and root `tsconfig.json` path mapping. |

---

## Interactive Documentation

👉 **[Schematics Docs](https://gaspar1992.github.io/angular-helpers/docs/schematics)**

## License

MIT
