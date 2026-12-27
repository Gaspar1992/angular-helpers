---
package: schematics
release: 1.0.0
lang: es
title: 'Onboarding en un comando y generadores de signal stores con @angular-helpers/schematics'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/schematics?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/schematics.png'
tags: ['Angular', 'AngularCLI', 'Schematics', 'Signals', 'DX']
---

Crear a mano servicios envolventes de APIs del navegador seguros en SSR y signal stores zoneless en cada módulo termina generando inconsistencias y boilerplate repetitivo.

`@angular-helpers/schematics@1.0.0` ya está disponible públicamente en npm con tres flujos de Angular CLI — configuración idempotente con `ng-add`, generador `api-service` con presets tipados y generador `signal-store` zoneless:

```bash
# Instala @angular-helpers/browser-web-apis y registra provideBrowserWebApis() en app.config.ts
ng add @angular-helpers/schematics

# Genera un servicio SSR-safe para Browser Web APIs con su spec
ng generate @angular-helpers/schematics:api-service user-location --api=geolocation

# Genera un signal store zoneless de Angular 22 con selectores computed() y spec
ng generate @angular-helpers/schematics:signal-store todos --entity=Todo
```

Por qué los schematics aceleran a tu equipo:

- `ng-add` actualiza `app.config.ts` de forma idempotente sin duplicar providers.
- `api-service` incluye 8 presets (`geolocation`, `clipboard`, `battery`, `notifications`, `fullscreen`, `wake-lock`, `web-share`, `custom`).
- `signal-store` genera actualizadores inmutables, selectores `computed()` y tests unitarios listos para ejecutar en un solo comando.

Documentación completa de Schematics y opciones CLI:
https://gaspar1992.github.io/angular-helpers/docs/schematics?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.0&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/schematics?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.0&utm_content=es

#Angular #AngularCLI #Schematics #Signals #DX
