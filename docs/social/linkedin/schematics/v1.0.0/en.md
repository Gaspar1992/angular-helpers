---
package: schematics
release: 1.0.0
lang: en
title: 'One-command onboarding and signal store generators with @angular-helpers/schematics'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/schematics?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/schematics.png'
tags: ['Angular', 'AngularCLI', 'Schematics', 'Signals', 'DX']
---

Scaffolding SSR-safe Browser Web API wrappers and zoneless signal stores by hand across every feature module introduces drift and repetitive boilerplate.

`@angular-helpers/schematics@1.0.0` is now publicly available on npm with three Angular CLI workflows — idempotent `ng-add` setup, typed `api-service` presets, and zoneless `signal-store` generators:

```bash
# Install @angular-helpers/browser-web-apis and wire provideBrowserWebApis() into app.config.ts
ng add @angular-helpers/schematics

# Generate an SSR-safe Browser Web API wrapper service + spec
ng generate @angular-helpers/schematics:api-service user-location --api=geolocation

# Generate a zoneless Angular 22 signal store with computed() selectors + spec
ng generate @angular-helpers/schematics:signal-store todos --entity=Todo
```

Why CLI schematics help teams move faster:

- `ng-add` updates `app.config.ts` idempotently so running it twice never duplicates providers.
- `api-service` supports 8 presets (`geolocation`, `clipboard`, `battery`, `notifications`, `fullscreen`, `wake-lock`, `web-share`, `custom`).
- `signal-store` scaffolds immutable updaters, `computed()` selectors, and ready-to-run unit tests in one command.

Full Schematics documentation & CLI options:
https://gaspar1992.github.io/angular-helpers/docs/schematics?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.0&utm_content=en

Try the live interactive demo:
https://gaspar1992.github.io/angular-helpers/demo/schematics?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.0&utm_content=en

#Angular #AngularCLI #Schematics #Signals #DX
