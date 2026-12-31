---
title: 'Seguridad en cliente con tree-shaking y primitivas de Signals con @angular-helpers/security'
publishedAt: '2026-12-30'
lang: 'es'
tags: ['security', 'angular', 'signals', 'webcrypto', 'rate-limiter', 'zoneless']
package: 'security'
spotlightImage: 'security'
excerpt: 'Configura seguridad en cliente con tree-shaking en Angular 20-22 usando provideSecurity(with*()), primitivas de Signals sin configuración previa (injectRateLimiter, injectSessionIdle, injectJwt, injectPasswordStrength, injectHibp) y puntos de entrada secundarios.'
---

# Seguridad en cliente con tree-shaking y primitivas de Signals con `@angular-helpers/security`

La seguridad en el cliente dentro de aplicaciones Angular abarca múltiples responsabilidades: limitar intentos repetidos de inicio de sesión, vigilar la inactividad de sesión, inspeccionar la expiración de JWT, evaluar la fortaleza de contraseñas, consultar filtraciones mediante k-anonimato, sanitizar HTML y cifrar datos locales con WebCrypto. Incluir todas esas utilidades sin discriminación penaliza el tamaño del bundle cuando una aplicación solo necesita algunas.

`@angular-helpers/security` (`22.13.0`) resuelve este problema con una arquitectura de proveedores componible mediante `provideSecurity(with*())`, primitivas `inject*()` orientadas a Signals listas para usar sin configuración previa y puntos de entrada secundarios por dominio compatibles con Angular 20, 21 y 22 LTS.

---

## 1. Configuración componible con `provideSecurity(with*())`

En lugar de registrar un objeto monolítico que referencia estáticamente todos los servicios, `provideSecurity(...)` acepta funciones `with*()` componibles para que el empaquetador descarte cualquier servicio o worker pool que no utilices:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  provideSecurity,
  withInputSanitizer,
  withRateLimiter,
  withSessionIdle,
  withWebCrypto,
} from '@angular-helpers/security';

export const appConfig: ApplicationConfig = {
  providers: [
    provideSecurity(
      withWebCrypto(),
      withInputSanitizer(),
      withRateLimiter({
        defaults: {
          login: { type: 'sliding-window', max: 5, windowMs: 60_000 },
        },
      }),
      withSessionIdle(),
    ),
  ],
};
```

Cada helper `with*()` registra únicamente sus propios proveedores, manteniendo el peso final alineado con las capacidades que tu aplicación emplea realmente.

---

## 2. Primitivas de Signals sin configuración previa en componentes zoneless

Las primitivas `inject*()` funcionan directamente en componentes standalone y zoneless. Si registras `provideSecurity(with*())`, comparten el singleton configurado; en caso contrario, recurren a una instancia acotada al contexto de inyección con limpieza automática vía `DestroyRef`:

```typescript
import { Component, signal } from '@angular/core';
import {
  injectHibp,
  injectJwt,
  injectPasswordStrength,
  injectRateLimiter,
  injectSensitiveClipboard,
  injectSessionIdle,
  injectWebAuthn,
} from '@angular-helpers/security';

@Component({
  selector: 'app-login-guard',
  template: `
    <p>Intentos restantes: {{ limiter.remaining('login')() }}</p>
    <p>Fortaleza: {{ strength().label }} ({{ strength().score }}/4)</p>
    @if (idle.isWarning()) {
      <p>La sesión expirará pronto ({{ idle.timeRemaining() }}ms)</p>
    }
    @if (jwt.isExpired()) {
      <p>Token expirado</p>
    }
    @if (hibp.result()?.leaked) {
      <p>La contraseña apareció en {{ hibp.result()?.count }} brechas</p>
    }
    <button type="button" (click)="clipboard.copy(secret())">
      Copiar ({{ clipboard.status() }})
    </button>
    @if (webAuthn.isSupported()) {
      <button type="button" [disabled]="webAuthn.busy()">Entrar con Passkey</button>
    }
  `,
})
export class LoginGuardComponent {
  readonly password = signal('');
  readonly token = signal<string | null>(null);
  readonly secret = signal('sk_live_example');

  readonly limiter = injectRateLimiter({
    defaults: { login: { type: 'sliding-window', max: 5, windowMs: 60_000 } },
  });
  readonly idle = injectSessionIdle({ timeoutMs: 300_000, warningThresholdMs: 30_000 });
  readonly strength = injectPasswordStrength(this.password);
  readonly hibp = injectHibp();
  readonly jwt = injectJwt(this.token);
  readonly clipboard = injectSensitiveClipboard();
  readonly webAuthn = injectWebAuthn();
}
```

### Ciclo de vida de inactividad con múltiples consumidores

`injectSessionIdle()` administra **concesiones de propietario** con conteo de referencias sobre el singleton `SessionIdleService`:

- **Propietario**: llamar a `injectSessionIdle(initialConfig)` adquiere una concesión activa; el monitor solo se detiene cuando se desmonta el último propietario o se invoca `stop()` explícitamente.
- **Observador**: los componentes hijos que llaman a `injectSessionIdle()` sin configuración leen `isIdle()`, `isWarning()` y `timeRemaining()` sin detener el monitor compartido al destruirse.

---

## 3. Puntos de entrada secundarios por dominio

Para límites de bundle más estrictos, importa directamente desde cada dominio:

- `@angular-helpers/security/crypto` — `WebCryptoService`, `SecureStorageService`, `SecureMessageService` e `injectSensitiveClipboard()`.
- `@angular-helpers/security/auth` — `JwtService`, `WebAuthnService`, `PasswordStrengthService`, `HibpService` y `CsrfService`.
- `@angular-helpers/security/sanitization` — `InputSanitizerService`, `SafeHtmlDirective` y `CspService`.
- `@angular-helpers/security/regex` — `RegexSecurityService`, `RegexAnalyzerService` y `RegexWorkerPoolService` para protección contra ReDoS en Web Workers.
- `@angular-helpers/security/session` — `SessionIdleService`, `RateLimiterService`, `injectSessionIdle()` e `injectRateLimiter()`.
- `@angular-helpers/security/forms` — `SecurityValidators` (`strongPassword`, `safeHtml`, `safeUrl`) para Reactive Forms.

---

## Primeros pasos

```bash
ng add @angular-helpers/security
```

Consulta la referencia completa en la [documentación de Security](https://gaspar1992.github.io/angular-helpers/docs/security) o prueba la [demo interactiva de Security](https://gaspar1992.github.io/angular-helpers/demo/security).
