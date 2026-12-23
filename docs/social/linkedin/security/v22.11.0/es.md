---
package: security
release: 22.11.0
lang: es
title: 'Seguridad tree-shakable en Angular 22 con provideSecurity(with*())'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx'
tags: ['Angular', 'Seguridad', 'TreeShaking', 'Signals', 'TypeScript']
---

Los objetos de configuración con flags booleanos (`provideSecurity({ enableWebCrypto: true, ... })`) parecen cómodos, pero rompen el tree-shaking porque la función proveedora sigue referenciando todas las clases del paquete.

En `@angular-helpers/security@22.11.0` lanzamos **14 funciones composables `with*()`** junto a dos primitivas zoneless basadas en Signals: `injectSessionIdle()` e `injectRateLimiter()`.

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

- Los servicios que no usas (WebAuthn, HIBP, worker de ReDoS) desaparecen del bundle final.
- `SessionIdleService` ya no depende de `NgZone`: 100% compatible con aplicaciones zoneless.
- `injectSessionIdle()` detiene el monitoreo automáticamente mediante `DestroyRef`.

Detalles completos y demo interactiva de seguridad:
https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx

#Angular #Seguridad #TreeShaking #Signals #TypeScript
