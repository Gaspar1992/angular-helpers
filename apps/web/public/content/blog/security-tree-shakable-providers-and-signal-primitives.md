---
title: 'Tree-Shakable Client Security and Signal Primitives with @angular-helpers/security'
publishedAt: '2026-12-30'
tags: ['security', 'angular', 'signals', 'webcrypto', 'rate-limiter', 'zoneless']
package: 'security'
spotlightImage: 'security'
excerpt: 'Configure tree-shakable client-side security in Angular 20-22 with provideSecurity(with*()), zero-config signal primitives (injectRateLimiter, injectSessionIdle, injectJwt, injectPasswordStrength, injectHibp), and modular secondary entry points.'
---

# Tree-Shakable Client Security and Signal Primitives with `@angular-helpers/security`

Client-side security in Angular applications spans multiple concerns: throttling repeated login attempts, tracking session idle timeouts, inspecting JWT expiration, scoring password strength, checking breached credentials via k-anonymity, sanitizing HTML, and encrypting local data with WebCrypto. Bundling every utility unconditionally bloats applications that only need one or two features.

`@angular-helpers/security` (`22.13.0`) solves this with a composable `provideSecurity(with*())` provider architecture, zero-config signal-first `inject*()` primitives, and dedicated domain entry points across Angular 20, 21, and 22 LTS.

---

## 1. Tree-Shakable Provider Setup with `provideSecurity(with*())`

Instead of registering a monolithic configuration object that statically references every service, `provideSecurity(...)` accepts composable `with*()` feature helpers so unused services and worker pools are dropped at build time:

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

Each `with*()` helper registers only its own providers, keeping bundle sizes proportional to the capabilities your application actually uses.

---

## 2. Zero-Config Signal Primitives in Zoneless Components

Security `inject*()` primitives work out of the box in standalone zoneless components. When `provideSecurity(with*())` is registered, they share the configured singleton; otherwise, they fall back cleanly to a scoped instance with automatic `DestroyRef` cleanup:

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
    <p>Attempts left: {{ limiter.remaining('login')() }}</p>
    <p>Password strength: {{ strength().label }} ({{ strength().score }}/4)</p>
    @if (idle.isWarning()) {
      <p>Session expiring soon ({{ idle.timeRemaining() }}ms)</p>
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

### Reference-Counted Multi-Consumer Idle Monitoring

`injectSessionIdle()` manages active **owner leases** over the shared `SessionIdleService` singleton:

- **Owner**: Calling `injectSessionIdle(initialConfig)` acquires an owner lease; the monitor stops only when the last active owner unmounts or `stop()` is called explicitly.
- **Observer**: Child components calling `injectSessionIdle()` without configuration read `isIdle()`, `isWarning()`, and `timeRemaining()` without tearing down the shared monitor on unmount.

---

## 3. Domain-Specific Secondary Entry Points

For stricter bundle boundaries, import directly from domain entry points:

- `@angular-helpers/security/crypto` — `WebCryptoService`, `SecureStorageService`, `SecureMessageService`, and `injectSensitiveClipboard()`.
- `@angular-helpers/security/auth` — `JwtService`, `WebAuthnService`, `PasswordStrengthService`, `HibpService`, and `CsrfService`.
- `@angular-helpers/security/sanitization` — `InputSanitizerService`, `SafeHtmlDirective`, and `CspService`.
- `@angular-helpers/security/regex` — `RegexSecurityService`, `RegexAnalyzerService`, and `RegexWorkerPoolService` for worker-isolated ReDoS protection.
- `@angular-helpers/security/session` — `SessionIdleService`, `RateLimiterService`, `injectSessionIdle()`, and `injectRateLimiter()`.
- `@angular-helpers/security/forms` — `SecurityValidators` (`strongPassword`, `safeHtml`, `safeUrl`) for Reactive Forms.

---

## Getting Started

```bash
ng add @angular-helpers/security
```

Explore the full API reference in the [Security documentation](https://gaspar1992.github.io/angular-helpers/docs/security) or try the [interactive Security demo](https://gaspar1992.github.io/angular-helpers/demo/security).
