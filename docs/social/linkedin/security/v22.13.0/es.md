---
package: security
release: 22.13.0
lang: es
title: 'Entry points de dominio y migración automática v22-13-0 en @angular-helpers/security@22.13.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/security?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.13.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/security.png'
tags: ['Angular', 'Seguridad', 'WebCrypto', 'TypeScript', 'TreeShaking']
---

Una librería de seguridad no debería obligar a empaquetar WebAuthn, workers de regex o sanitizadores que tu aplicación no utiliza.

`@angular-helpers/security@22.13.0` divide su superficie en entry points de dominio (`/crypto`, `/auth`, `/sanitization`, `/regex`, `/session`, `/forms`, `/signal-forms`), elimina la doble sanitización, refuerza el recorrido del DOM frente a contaminación de prototipos e incluye migración automática con `ng update` (`v22-13-0`):

```typescript
import type { ApplicationConfig } from '@angular/core';
import { provideSecurity } from '@angular-helpers/security';
import { withWebCrypto } from '@angular-helpers/security/crypto';
import { withRateLimiter, withSessionIdle } from '@angular-helpers/security/session';

export const appConfig: ApplicationConfig = {
  providers: [
    provideSecurity(
      withWebCrypto(),
      withRateLimiter({
        defaults: { login: { type: 'sliding-window', max: 5, windowMs: 60_000 } },
      }),
      withSessionIdle(),
    ),
  ],
};
```

Novedades clave en `v22.13.0`:

- Importa únicamente el subdominio que necesitas (`/crypto`, `/auth`, `/sanitization`, `/regex`, `/session`) para minimizar el bundle.
- Ciclo de vida y limpieza DI corregidos en los helpers de signals para sesión y limitación de peticiones.
- Ejecuta `ng update @angular-helpers/security` para reescribir imports raíz hacia los entry points de dominio automáticamente.

Documentación de `@angular-helpers/security`:
https://gaspar1992.github.io/angular-helpers/docs/security?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.13.0&utm_content=es

#Angular #Seguridad #WebCrypto #TypeScript #TreeShaking
