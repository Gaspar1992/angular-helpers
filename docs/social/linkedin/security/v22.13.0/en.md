---
package: security
release: 22.13.0
lang: en
title: 'Domain secondary entry points and automated v22-13-0 migration in @angular-helpers/security@22.13.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/security?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.13.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/security.png'
tags: ['Angular', 'Security', 'WebCrypto', 'TypeScript', 'TreeShaking']
---

Security utilities should never force an app to ship WebAuthn, regex AST workers, or sanitization parsers it doesn't use.

`@angular-helpers/security@22.13.0` splits its API into dedicated domain entry points (`/crypto`, `/auth`, `/sanitization`, `/regex`, `/session`, `/forms`, `/signal-forms`), eliminates double sanitization passes, hardens DOM traversal with prototype-safe accessors, and includes an automated `ng update` migration (`v22-13-0`):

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

Highlights in `v22.13.0`:

- Import only the domain subpath you need (`/crypto`, `/auth`, `/sanitization`, `/regex`, `/session`) for minimal bundle footprint.
- Fixed signal helper lifecycle and DI teardown across session and rate-limiter primitives.
- Run `ng update @angular-helpers/security` to rewrite root imports to domain entry points automatically.

Explore `@angular-helpers/security` docs:
https://gaspar1992.github.io/angular-helpers/docs/security?utm_source=linkedin&utm_medium=social&utm_campaign=security-v22.13.0&utm_content=en

#Angular #Security #WebCrypto #TypeScript #TreeShaking
