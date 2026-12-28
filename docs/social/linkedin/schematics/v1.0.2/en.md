---
package: schematics
release: 1.0.2
lang: en
title: 'Automated ng update migrations (v22-12-0, v22-13-0) and Angular 22 scaffolding in @angular-helpers/schematics@1.0.2'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/schematics?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.2&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/schematics.png'
tags: ['Angular', 'AngularCLI', 'Schematics', 'Migrations', 'DX']
---

Refactors that split monolithic packages into tree-shakable domain entry points shouldn't force teams into manual search-and-replace across hundreds of files.

Alongside `@angular-helpers/schematics@1.0.2`, the `v22.5`–`v22.13` release wave ships AST-based `ng update` migrations (`v22-12-0` for `@angular-helpers/browser-web-apis` and `v22-13-0` for `@angular-helpers/security`) that rewrite imports cleanly while keeping workspace onboarding one command away:

```bash
# Automatically relocate imports to domain secondary entry points
ng update @angular-helpers/browser-web-apis
ng update @angular-helpers/security

# Onboard and scaffold zoneless Angular 22 helpers
ng add @angular-helpers/schematics
ng generate @angular-helpers/schematics:signal-store tasks --entity=Task
```

Why automated migrations matter:

- Migration `v22-12-0` relocates `@angular-helpers/browser-web-apis` imports to `/dom`, `/sensors`, `/observers`, `/media`, `/clipboard`, `/realtime`, `/hardware`, `/router`, and `/common`.
- Migration `v22-13-0` relocates `@angular-helpers/security` imports to `/crypto`, `/auth`, `/sanitization`, `/regex`, and `/session`.
- `@angular-helpers/schematics@1.0.2` stays aligned with Angular 20, 21, and 22 LTS workspaces.

Explore `@angular-helpers/schematics` docs:
https://gaspar1992.github.io/angular-helpers/docs/schematics?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.2&utm_content=en

#Angular #AngularCLI #Schematics #Migrations #DX
