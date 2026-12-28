---
package: schematics
release: 1.0.2
lang: es
title: 'Migraciones automáticas ng update (v22-12-0, v22-13-0) y scaffolding para Angular 22 en @angular-helpers/schematics@1.0.2'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/schematics?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.2&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/schematics.png'
tags: ['Angular', 'AngularCLI', 'Schematics', 'Migraciones', 'DX']
---

Dividir librerías en entry points de dominio para mejorar el tree-shaking no debería obligar a los equipos a buscar y reemplazar imports manualmente en cientos de archivos.

Junto a `@angular-helpers/schematics@1.0.2`, la ola `v22.5`–`v22.13` incluye migraciones `ng update` basadas en AST (`v22-12-0` para `@angular-helpers/browser-web-apis` y `v22-13-0` para `@angular-helpers/security`) que reescriben tus imports automáticamente:

```bash
# Reubica imports hacia los entry points de dominio automáticamente
ng update @angular-helpers/browser-web-apis
ng update @angular-helpers/security

# Configura y genera helpers zoneless para Angular 22
ng add @angular-helpers/schematics
ng generate @angular-helpers/schematics:signal-store tasks --entity=Task
```

Por qué ayudan las migraciones automatizadas:

- La migración `v22-12-0` mueve los imports de `@angular-helpers/browser-web-apis` a `/dom`, `/sensors`, `/observers`, `/media`, `/clipboard`, `/realtime`, `/hardware`, `/router` y `/common`.
- La migración `v22-13-0` mueve los imports de `@angular-helpers/security` a `/crypto`, `/auth`, `/sanitization`, `/regex` y `/session`.
- `@angular-helpers/schematics@1.0.2` se mantiene alineado con workspaces LTS de Angular 20, 21 y 22.

Documentación de `@angular-helpers/schematics`:
https://gaspar1992.github.io/angular-helpers/docs/schematics?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.2&utm_content=es

#Angular #AngularCLI #Schematics #Migraciones #DX
