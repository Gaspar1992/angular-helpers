---
package: security
release: 22.11.0
lang: en
title: 'Tree-shakable client security in Angular 22 with provideSecurity(with*())'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx'
tags: ['Angular', 'Security', 'TreeShaking', 'Signals', 'TypeScript']
---

Flag-bag configuration objects (`provideSecurity({ enableWebCrypto: true, ... })`) look convenient, but they silently defeat tree-shaking because the provider function still references every service class in the package.

In `@angular-helpers/security@22.11.0`, we shipped **14 composable `with*()` feature helpers** alongside two zoneless, signal-first primitives: `injectSessionIdle()` and `injectRateLimiter()`.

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
      <p>Session expires in {{ idle.timeRemaining() }}ms</p>
    }
    <button [disabled]="!limiter.canExecute('login')()" (click)="attempt()">
      Sign in ({{ limiter.remaining('login')() }} attempts left)
    </button>
  `,
})
export class LoginGuardComponent {
  readonly idle = injectSessionIdle({ timeoutMs: 300_000, warningThresholdMs: 30_000 });
  readonly limiter = injectRateLimiter();

  async attempt(): Promise<void> {
    if (await this.limiter.tryConsume('login')) {
      // Proceed with login flow
    }
  }
}
```

Why this architecture matters:

- Unused security services (WebAuthn, HIBP, ReDoS worker pool) are tree-shaken out of your bundle.
- `SessionIdleService` no longer requires `NgZone` — fully zoneless compatible.
- `injectSessionIdle()` automatically stops monitoring on `DestroyRef`.

Full breakdown & interactive security demo:
https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx

#Angular #Security #TreeShaking #Signals #TypeScript
