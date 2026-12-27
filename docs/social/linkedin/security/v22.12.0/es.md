---
package: security
release: 22.12.0
lang: es
title: 'Seguridad 100% tree-shakable en Angular 22 con provideSecurity(with*())'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/security?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.12.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/security.png'
tags: ['Angular', 'Seguridad', 'TreeShaking', 'Signals', 'TypeScript']
---

Los objetos de configuración con flags booleanos (`provideSecurity({ enableWebCrypto: true, ... })`) parecen cómodos, pero rompen el tree-shaking porque la función proveedora sigue referenciando todas las clases del paquete.

En `@angular-helpers/security@22.12.0`, `provideSecurity(...features)` es 100% composable sin **ninguna referencia estática** a servicios no utilizados ni a `REGEX_WORKER_INLINE`, junto a las primitivas zoneless basadas en Signals `injectSessionIdle()` e `injectRateLimiter()`:

```typescript
import { ApplicationConfig, Component } from '@angular/core';
import {
  provideSecurity,
  withWebCrypto,
  withRateLimiter,
  withSessionIdle,
  injectSessionIdle,
  injectRateLimiter,
} from '@angular-helpers/security';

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

@Component({
  selector: 'app-login-guard',
  template: `
    @if (idle.isWarning()) {
      <p>La sesión expira en {{ idle.timeRemaining() }}ms</p>
    }
    <button [disabled]="!limiter.canExecute('login')()" (click)="attempt()">
      Entrar ({{ limiter.remaining('login')() }} intentos restantes)
    </button>
  `,
})
export class LoginGuardComponent {
  readonly idle = injectSessionIdle({ timeoutMs: 300_000, warningThresholdMs: 30_000 });
  readonly limiter = injectRateLimiter();

  async attempt(): Promise<void> {
    if (await this.limiter.tryConsume('login')) {
      // Continuar con el flujo de inicio de sesión
    }
  }
}
```

Por qué importa esta arquitectura:

- Los servicios que no usas (WebAuthn, HIBP, worker de ReDoS) desaparecen por completo del bundle final.
- `SessionIdleService` ya no depende de `NgZone`: 100% compatible con aplicaciones zoneless.
- `injectSessionIdle()` detiene el monitoreo automáticamente mediante `DestroyRef`.

Documentación completa de Security y referencia de API:
https://gaspar1992.github.io/angular-helpers/docs/security?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.12.0&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/security?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.12.0&utm_content=es

#Angular #Seguridad #TreeShaking #Signals #TypeScript
