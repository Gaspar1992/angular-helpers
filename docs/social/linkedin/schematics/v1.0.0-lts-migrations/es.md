---
package: schematics
release: 1.0.0-lts-migrations
lang: es
title: 'Compatibilidad con Angular 20-22 LTS y migraciones automáticas ng-update en @angular-helpers'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-20-22-lts-and-ng-update-migrations?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.0-lts-migrations&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/schematics-lts-migrations.png'
tags: ['Angular', 'AngularLTS', 'AngularCLI', 'Schematics', 'Migraciones']
---

Los equipos enterprise rara vez actualizan todos sus proyectos el primer día de un nuevo major de Angular. Convivir con Angular 20 LTS, 21 y 22 no debería requerir refactors manuales propensos a errores.

Los 9 paquetes de `@angular-helpers/*` ofrecen ahora compatibilidad verificada en CI con Angular 20–22 LTS (`^20.0.0 || ^21.0.0 || ^22.0.0`), junto con manifiestos estandarizados de `ng-update` y generadores en `@angular-helpers/schematics`:

```bash
# Ejecuta migraciones automáticas ng-update para cambios de API en v22
ng update @angular-helpers/browser-web-apis
ng update @angular-helpers/storage
ng update @angular-helpers/security

# O configura y genera servicios y signal stores zoneless en Angular 20-22
ng add @angular-helpers/schematics
ng generate @angular-helpers/schematics:signal-store todos --entity=Todo
```

Qué garantiza esto en tus actualizaciones:

- Cada PR valida una matriz completa de compatibilidad con Angular 20, 21 y 22 LTS sobre TypeScript 5.8, 5.9 y 6.0.
- Los manifiestos `ng-update` se comprueban en cada build junto con `publint` y `attw`.
- Los mismos generadores de signal stores y servicios de Browser APIs funcionan en Angular 20, 21 y 22.

Guía completa de LTS y migraciones:
https://gaspar1992.github.io/angular-helpers/blog/angular-20-22-lts-and-ng-update-migrations?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.0-lts-migrations&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/schematics?utm_source=linkedin&utm_medium=social&utm_campaign=schematics-v1.0.0-lts-migrations&utm_content=es

#Angular #AngularLTS #AngularCLI #Schematics #Migraciones
