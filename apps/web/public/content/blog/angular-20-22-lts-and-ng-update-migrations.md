---
title: 'Angular 20-22 LTS Compatibility and Automated ng-update Migrations'
publishedAt: '2026-12-24'
tags: ['schematics', 'angular', 'lts', 'migration', 'ng-update', 'cli']
package: 'schematics'
spotlightImage: 'schematics-lts-migrations'
excerpt: 'Every @angular-helpers/* package now supports Angular 20, 21, and 22 LTS with CI-verified compatibility matrices and ng-update migration manifests via @angular-helpers/schematics.'
---

# Angular 20–22 LTS Compatibility and Automated `ng-update` Migrations

Enterprise Angular teams rarely upgrade every workspace on day one of a major release. Running across Angular 20 LTS, Angular 21, and Angular 22 simultaneously is the norm — and library upgrades should never force brittle manual refactors.

All 9 published `@angular-helpers/*` packages now declare full **Angular 20, 21, and 22 LTS** peer dependency compatibility (`^20.0.0 || ^21.0.0 || ^22.0.0`), verified automatically in CI, alongside standardized `ng-update` migration manifests and CLI generators in `@angular-helpers/schematics`.

---

## 1. Automated Upgrades with `ng update`

Each package declares `"ng-update": { "migrations": "./schematics/migrations.json" }` (and `@angular-helpers/schematics` ships `./migrations.json`), validated on every build by `publint`, `attw`, and our package-integrity checks:

```bash
# Upgrade packages and run automated AST migrations when available
ng update @angular-helpers/browser-web-apis
ng update @angular-helpers/storage
ng update @angular-helpers/security

# Or onboard a new Angular 20-22 app in one command
ng add @angular-helpers/schematics
```

Automated migrations already cover key v22 API transitions:

- `@angular-helpers/browser-web-apis` (`v22.11.0`): migrates legacy flag-bag provider setup to composable `provideBrowserWebApis()`.
- `@angular-helpers/storage` (`v22.8.0`): updates storage entry-point imports and composable transport providers.
- `@angular-helpers/security` (`v22.12.0`): migrates to tree-shakable `provideSecurity(with*())` features.

---

## 2. Scaffolding Across Angular 20, 21, and 22

With `@angular-helpers/schematics`, teams on Angular 20, 21, or 22 can generate identical zoneless-ready services and signal stores:

```bash
# Generate an SSR-safe Browser Web API wrapper service + spec
ng generate @angular-helpers/schematics:api-service user-location --api=geolocation

# Generate a zoneless signal store backed by @angular-helpers/core/state + spec
ng generate @angular-helpers/schematics:signal-store todos --entity=Todo
```

The generated signal stores build directly on `@angular-helpers/core/state`:

```typescript
import { Injectable, computed } from '@angular/core';
import { patchState, signalState } from '@angular-helpers/core/state';

export interface TodoItem {
  id: string;
  title: string;
  done: boolean;
}

@Injectable({ providedIn: 'root' })
export class TodosStore {
  readonly state = signalState<{ items: TodoItem[] }>({ items: [] });
  readonly remaining = computed(() => this.state.items().filter((item) => !item.done).length);

  add(item: TodoItem): void {
    patchState(this.state, (current) => ({ items: [...current.items, item] }));
  }
}
```

---

## 3. Verified Against Angular 20, 21, and 22 in CI

Every pull request builds all 9 publishable packages and runs our Angular LTS compatibility matrix (`node scripts/verify-angular-lts.mjs --angular 20|21|22`) against TypeScript 5.8, 5.9, and 6.0 so upgrades stay predictable across every active Angular LTS line.

Explore the full CLI reference in the [Schematics documentation](https://gaspar1992.github.io/angular-helpers/docs/schematics) or try the [interactive Schematics demo](https://gaspar1992.github.io/angular-helpers/demo/schematics).
