# 🛡️ @angular-helpers/security

Tree-shakable client-side security suite for Angular 20–22 — ReDoS-safe Web Worker regexes, WebCrypto AES-GCM/HMAC, encrypted storage, XSS sanitization, rate limiting, session idle tracking, Reactive Forms validators, and optional Signal Forms validators (Angular 21–22).

## Compatibility

- `@angular-helpers/security`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (main entry point and `/crypto`, `/auth`, `/sanitization`, `/regex`, `/session`, `/forms` never import `@angular/forms/signals` or `@angular/router`)
- `@angular-helpers/security/router`: Angular `^20.0.0 || ^21.0.0 || ^22.0.0` (optional secondary entry point; requires `@angular/router`)
- `@angular-helpers/security/signal-forms`: Angular `>=21.0.0` (optional secondary entry point; requires `@angular/forms/signals`)

---

## Quick Path

### 1. Installation

```bash
pnpm add @angular-helpers/security
ng add @angular-helpers/security
```

### 2. Tree-Shakable Provider Setup

Import only the security features your app needs using `with*()` helpers:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  provideSecurity,
  withWebCrypto,
  withInputSanitizer,
  withRateLimiter,
  withSessionIdle,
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

### 3. Signal-First Component Usage

All security `inject*()` primitives work **zero-config** out of the box (falling back to a scoped service instance in the current injection context when `provideSecurity(...)` is not registered), share the configured singleton when `provideSecurity(with*())` is provided, and accept `{ injector }` for calls outside a constructor:

```typescript
import { Component, signal } from '@angular/core';
import {
  injectRateLimiter,
  injectSessionIdle,
  injectPasswordStrength,
  injectHibp,
  injectJwt,
  injectSensitiveClipboard,
  injectWebAuthn,
} from '@angular-helpers/security';

@Component({
  selector: 'app-login-guard',
  template: `
    <p>Attempts left: {{ limiter.remaining('login')() }}</p>
    <p>Password strength: {{ strength().label }} ({{ strength().score }}/4)</p>
    @if (idle.isWarning()) {
      <p>Session expiring soon ({{ idle.timeRemaining() }}ms)!</p>
    }
    @if (jwt.isExpired()) {
      <p>Token expired</p>
    }
    @if (hibp.result()?.leaked) {
      <p>Password appeared in {{ hibp.result()?.count }} breaches</p>
    }
    <button type="button" (click)="clipboard.copy(secret())">
      Copy ({{ clipboard.status() }})
    </button>
    @if (webAuthn.isSupported()) {
      <button type="button" [disabled]="webAuthn.busy()">Sign in with Passkey</button>
    }
  `,
})
export class LoginGuardComponent {
  readonly password = signal('');
  readonly token = signal<string | null>(null);
  readonly secret = signal('sk_live_example');

  // Zero-config fallback or shared singleton if provideSecurity(withRateLimiter()) is registered
  readonly limiter = injectRateLimiter({
    defaults: { login: { type: 'sliding-window', max: 5, windowMs: 60_000 } },
  });

  // Owner lease: stops the shared SessionIdleService only when the last active owner unmounts.
  // Child components calling injectSessionIdle() (without config) observe signals without stopping it.
  readonly idle = injectSessionIdle({ timeoutMs: 300_000, warningThresholdMs: 30_000 });

  readonly strength = injectPasswordStrength(this.password);
  readonly hibp = injectHibp();
  readonly jwt = injectJwt(this.token);
  readonly clipboard = injectSensitiveClipboard();
  readonly webAuthn = injectWebAuthn();
}
```

#### Multi-Consumer Session Idle Lifecycle

`SessionIdleService` is an app-wide singleton (`providedIn: 'root'`). `injectSessionIdle()` tracks active **owner leases** with reference counting:

- **Owner**: Calling `injectSessionIdle(initialConfig)` or calling `idle.start(config)` acquires an owner lease. The singleton stops only when the last active owner unmounts (or when `idle.stop()` is called explicitly).
- **Observer**: Calling `injectSessionIdle()` without `initialConfig` (for example in a child countdown banner) reads `isIdle`, `isWarning`, and `timeRemaining` without stopping the singleton when the child unmounts.
- **Forced teardown**: Pass `{ stopOnDestroy: true }` as the second argument (`injectSessionIdle(config, { stopOnDestroy: true })`) to force `SessionIdleService.stop()` on destroy.

---

## Core Primitives

| Primitive / Entry Point                  | Domain                | Description                                                                                                                                                                      |
| :--------------------------------------- | :-------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provideSecurity(...features)`           | **DI / Tree-Shaking** | Registers only selected `with*()` security capabilities (zero static references to unused services).                                                                             |
| `provideSecurityConfig(config?)`         | **Legacy DI**         | Deprecated config-object provider for migrating from legacy `provideSecurity(config)`.                                                                                           |
| `injectRateLimiter(options?)`            | **Throttling**        | Zero-config signal-first rate limiter (`tryConsume`, `remaining`, `canExecute`) with scoped DI cleanup.                                                                          |
| `injectSessionIdle(config?, options?)`   | **Session**           | Zoneless idle & warning signal monitor with reference-counted multi-consumer owner leases.                                                                                       |
| `injectJwt(token, options?)`             | **Auth / Tokens**     | Reactive JWT claims, validity, expiration status, and countdown signals with zero-config DI fallback.                                                                            |
| `injectPasswordStrength(pwd, options?)`  | **Auth**              | Reactive `PasswordStrengthResult` `computed()` signal for a password signal or getter.                                                                                           |
| `injectSensitiveClipboard(options?)`     | **Clipboard**         | Signal-first secret copy with verified auto-clear (`status`, `busy`, `copy`, `cancelPendingClear`).                                                                              |
| `injectWebAuthn(options?)`               | **Passkeys**          | Signal-first WebAuthn (`isSupported`, `isPlatformAvailable`, `busy`, `error`, `register`, `authenticate`).                                                                       |
| `injectHibp(options?)`                   | **Auth / Breach**     | Signal-first k-anonymity HIBP breach check (`result`, `loading`, `isSupported`, `check`, `reset`).                                                                               |
| `injectOAuthPkce(options?)`              | **Auth / OAuth PKCE** | Signal-first RFC 7636 OAuth 2.0 PKCE (`S256`) login URL builder and single-use `sessionStorage` callback validator.                                                              |
| `withBearerToken(getToken, options?)`    | **Auth / HTTP**       | Origin-scoped functional `HttpInterceptorFn` attaching `Authorization: Bearer <token>` only on same-origin or allowlisted origins.                                               |
| `withTokenRefresh(options)`              | **Auth / HTTP**       | Single-flight `401` token refresh `HttpInterceptorFn` with concurrent request queuing, retry cap, `BYPASS_TOKEN_REFRESH`, and SSR policies.                                      |
| `RegexSecurityService`                   | **ReDoS Defense**     | Evaluates regex patterns in an isolated Web Worker with timeout protection.                                                                                                      |
| `WebCryptoService`                       | **Cryptography**      | Native AES-GCM encryption, SHA-256 hashing, and HMAC signing.                                                                                                                    |
| `InputSanitizerService`                  | **XSS Defense**       | Allowlist HTML/URL sanitization.                                                                                                                                                 |
| `PasswordStrengthService`                | **Auth**              | NIST-aligned entropy scoring and breach checks (`HibpService`).                                                                                                                  |
| `@angular-helpers/security/crypto`       | **Cryptography**      | `WebCryptoService`, `SecureStorageService`, `SecureMessageService`, and `injectSensitiveClipboard()`.                                                                            |
| `@angular-helpers/security/auth`         | **Auth**              | `JwtService`, `WebAuthnService`, `PasswordStrengthService`, `HibpService`, `CsrfService`, `OAuthPkceService`, `withBearerToken()`, `withTokenRefresh()`, and `inject*()`.        |
| `@angular-helpers/security/sanitization` | **XSS Defense**       | `InputSanitizerService`, `SafeHtmlDirective`, `CspService`, and validator core utilities.                                                                                        |
| `@angular-helpers/security/regex`        | **ReDoS Defense**     | `RegexSecurityService`, `RegexAnalyzerService`, and `RegexWorkerPoolService`.                                                                                                    |
| `@angular-helpers/security/session`      | **Session**           | `SessionIdleService`, `RateLimiterService`, `injectSessionIdle()`, and `injectRateLimiter()`.                                                                                    |
| `@angular-helpers/security/forms`        | **Reactive Forms**    | `SecurityValidators` (`strongPassword`, `safeHtml`, `safeUrl`).                                                                                                                  |
| `@angular-helpers/security/signal-forms` | **Signal Forms**      | Native Angular Signal Forms validators including async HIBP checks (requires Angular 21+ and `@angular/forms/signals`).                                                          |
| `@angular-helpers/security/router`       | **Router Guards**     | Optional functional `CanActivateFn` / `CanMatchFn` guards (`authGuard`, `authMatchGuard`, `roleGuard`, `roleMatchGuard`) and `sanitizeReturnUrl()` (requires `@angular/router`). |

### OAuth 2.0 PKCE & Origin-Scoped Bearer Token Interceptor (Unreleased)

> **Unreleased:** `OAuthPkceService`, `injectOAuthPkce()`, `withOAuthPkce()`, and `withBearerToken()` are available on `main` and will be included in the next `@angular-helpers/security` release.

Use `OAuthPkceService` / `injectOAuthPkce()` to run RFC 7636 Authorization Code + PKCE (`S256`) flows with ephemeral single-use `sessionStorage` state, and `withBearerToken()` to attach `Authorization: Bearer <token>` only on same-origin or explicitly allowlisted HTTP(S) APIs:

```typescript
import type { ApplicationConfig } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideSecurity } from '@angular-helpers/security';
import { withOAuthPkce, withBearerToken } from '@angular-helpers/security/auth';

export const oauthConfig: ApplicationConfig = {
  providers: [
    provideSecurity(withOAuthPkce({ storageKeyPrefix: '__my_app_pkce__:' })),
    provideHttpClient(
      withInterceptors([
        withBearerToken(() => sessionStorage.getItem('access_token'), {
          allowedOrigins: ['https://api.example.com'],
        }),
      ]),
    ),
  ],
};
```

### Migrating from legacy `provideSecurity(config)`

To guarantee tree-shaking, `provideSecurity(...)` now only accepts `with*()` feature functions and no longer statically references unchosen services or `RegexWorkerPoolService`. If your app still passes a legacy `SecurityConfig` object, switch to the deprecated `provideSecurityConfig(config)` helper until you migrate to `with*()` features:

```typescript
// Temporary migration path (deprecated)
import { provideSecurityConfig } from '@angular-helpers/security';

provideSecurityConfig({ enableWebCrypto: true, enableRateLimiter: true });

// Recommended tree-shakable setup
import { provideSecurity, withWebCrypto, withRateLimiter } from '@angular-helpers/security';

provideSecurity(withWebCrypto(), withRateLimiter());
```

---

## Interactive Documentation & Demo

👉 **[Security Docs](https://gaspar1992.github.io/angular-helpers/docs/security)**
👉 **[Security Live Demo](https://gaspar1992.github.io/angular-helpers/demo/security)**

- **[Blog & Guides (EN)](https://gaspar1992.github.io/angular-helpers/blog)** · **[Documentación y guías en español (ES)](https://gaspar1992.github.io/angular-helpers/es)**
- **Feeds**: [RSS (EN)](https://gaspar1992.github.io/angular-helpers/rss.xml) · [RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml) · [JSON Feed](https://gaspar1992.github.io/angular-helpers/feed.json)

## License

MIT
