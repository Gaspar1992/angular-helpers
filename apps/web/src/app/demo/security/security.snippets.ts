import type { DemoCardConfig } from '../shared/demo-card.component';

const PKG = '@angular-helpers/security';

export const SECURITY_SNIPPETS = {
  regexSecurity: {
    id: 'regex-security',
    title: 'RegexSecurity',
    icon: '🔒',
    description:
      'Safe regex execution in Web Workers to prevent main-thread freezing during complex pattern matching.',
    packageName: PKG,
    docsRoute: '/docs/security',
    sourcePath: 'libs/security/regex/src/services/regex-security.service.ts',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideSecurity', 'withRegexSecurity'],
        expression: 'provideSecurity(withRegexSecurity())',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { RegexSecurityService } from '@angular-helpers/security';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly regex = inject(RegexSecurityService);
  readonly result = signal<string>('');

  async test(pattern: string, input: string) {
    const res = await this.regex.testRegex(pattern, input, { timeout: 1000 });
    this.result.set(res.match ? 'Match found' : 'No match');
  }
}`,
    htmlCode: `<button (click)="test('^[a-z0-9._%+-]+@[a-z0-9-]+\\\\.[a-z]+$', 'user@example.com')">
  Run Safe Regex Test
</button>
<p>Result: {{ result() }}</p>`,
  },
  webCrypto: {
    id: 'web-crypto',
    title: 'WebCrypto',
    icon: '🔐',
    description:
      "Hardware-accelerated hashing, HMAC, and AES encryption using the browser's internal crypto engine.",
    packageName: PKG,
    docsRoute: '/docs/security',
    sourcePath: 'libs/security/crypto/src/services/web-crypto.service.ts',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideSecurity', 'withWebCrypto'],
        expression: 'provideSecurity(withWebCrypto())',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { WebCryptoService } from '@angular-helpers/security';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly crypto = inject(WebCryptoService);
  readonly hash = signal('');

  async sha256(text: string) {
    this.hash.set(await this.crypto.hash(text, 'SHA-256'));
  }
}`,
    htmlCode: `<button (click)="sha256('Hello Angular Helpers')">Compute SHA-256</button>
<code>{{ hash() }}</code>`,
  },
  secureStorage: {
    id: 'secure-storage',
    title: 'SecureStorage',
    icon: '🗄️',
    description:
      'Authenticated encryption for localStorage and sessionStorage to protect sensitive user preferences.',
    packageName: PKG,
    docsRoute: '/docs/security',
    sourcePath: 'libs/security/crypto/src/services/secure-storage.service.ts',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideSecurity', 'withSecureStorage'],
        expression: 'provideSecurity(withSecureStorage())',
      },
    ],
    tsCode: `import { JsonPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { SecureStorageService } from '@angular-helpers/security';

@Component({
  selector: 'app-demo',
  imports: [JsonPipe],
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly storage = inject(SecureStorageService);
  readonly loaded = signal<unknown>(null);

  async save() {
    await this.storage.set('profile', { role: 'admin' });
  }

  async load() {
    this.loaded.set(await this.storage.get('profile'));
  }
}`,
    htmlCode: `<button (click)="save()">Save Encrypted</button>
<button (click)="load()">Load &amp; Decrypt</button>
<pre>{{ loaded() | json }}</pre>`,
  },
  inputSanitizer: {
    id: 'input-sanitizer',
    title: 'InputSanitizer',
    icon: '🧹',
    description:
      'Advanced HTML sanitization and strict URL validation to prevent Cross-Site Scripting (XSS) attacks.',
    packageName: PKG,
    docsRoute: '/docs/security',
    sourcePath: 'libs/security/sanitization/src/services/input-sanitizer.service.ts',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideSecurity', 'withInputSanitizer'],
        expression: 'provideSecurity(withInputSanitizer())',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { InputSanitizerService, SafeHtmlDirective } from '@angular-helpers/security';

@Component({
  selector: 'app-demo',
  imports: [SafeHtmlDirective],
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly sanitizer = inject(InputSanitizerService);
  readonly rawHtml = signal('<b>Bold</b><script>alert(1)</script>');
  readonly safe = signal('');

  clean() {
    this.safe.set(this.sanitizer.sanitizeHtml(this.rawHtml()));
  }
}`,
    htmlCode: `<button (click)="clean()">Sanitize HTML</button>
<code>{{ safe() }}</code>
<div [safeHtml]="rawHtml()"></div>`,
  },
  passwordStrength: {
    id: 'password-strength',
    title: 'PasswordStrength',
    icon: '🔑',
    description:
      'Information-theoretic security assessment with zxcvbn-inspired entropy calculation and real-time security tips.',
    packageName: PKG,
    docsRoute: '/docs/security',
    sourcePath: 'libs/security/auth/src/services/password-strength.service.ts',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideSecurity', 'withPasswordStrength'],
        expression: 'provideSecurity(withPasswordStrength())',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { PasswordStrengthService } from '@angular-helpers/security';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly strength = inject(PasswordStrengthService);
  readonly assessment = signal(this.strength.assess('P@ssw0rd!2026'));
}`,
    htmlCode: `<p>Score: {{ assessment().score }}/4 ({{ assessment().label }})</p>
<p>Entropy: {{ assessment().entropy }} bits</p>`,
  },
  rateLimiter: {
    id: 'rate-limiter',
    title: 'RateLimiter',
    icon: '⏳',
    description:
      'Client-side rate limiting with persistent local storage. Refills smoothly over time and prevents spamming.',
    packageName: PKG,
    docsRoute: '/docs/security',
    sourcePath: 'libs/security/session/src/services/rate-limiter.service.ts',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideSecurity', 'withRateLimiter'],
        expression: 'provideSecurity(withRateLimiter())',
      },
    ],
    tsCode: `import { Component, inject } from '@angular/core';
import { RateLimiterService } from '@angular-helpers/security';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly limiter = inject(RateLimiterService);
  readonly remaining = this.limiter.remaining('api');

  constructor() {
    void this.limiter.configure('api', {
      type: 'token-bucket',
      capacity: 10,
      refillPerSecond: 0.2,
      storage: 'local',
    });
  }

  async consume() {
    await this.limiter.consume('api');
  }
}`,
    htmlCode: `<p>Remaining tokens: {{ remaining() }} / 10</p>
<button (click)="consume()">Consume 1 Token</button>`,
  },
  webAuthn: {
    id: 'web-authn',
    title: 'WebAuthn (Passkeys)',
    icon: '🔑',
    description:
      'Passwordless authentication via security keys or built-in platform authenticators (TouchID, Windows Hello).',
    packageName: PKG,
    docsRoute: '/docs/security',
    sourcePath: 'libs/security/auth/src/services/web-authn.service.ts',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideSecurity', 'withWebAuthn'],
        expression: 'provideSecurity(withWebAuthn())',
      },
    ],
    tsCode: `import { Component, inject } from '@angular/core';
import { WebAuthnService } from '@angular-helpers/security';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly webAuthn = inject(WebAuthnService);
  readonly supported = this.webAuthn.isSupported();
}`,
    htmlCode: `<p>WebAuthn supported: {{ supported ? 'Yes' : 'No' }}</p>`,
  },
  securityValidators: {
    id: 'security-validators',
    title: 'SecurityValidators',
    icon: '✅',
    description: 'Reactive Forms validators from @angular-helpers/security/forms.',
    packageName: PKG,
    docsRoute: '/docs/security/security-validators',
    sourcePath: 'libs/security/forms/src/security-validators.ts',
    tsCode: `import { Component, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { SecurityValidators } from '@angular-helpers/security/forms';

@Component({
  selector: 'app-demo',
  imports: [ReactiveFormsModule],
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly fb = inject(FormBuilder);
  readonly form = this.fb.group({
    password: ['', [Validators.required, SecurityValidators.strongPassword({ minScore: 3 })]],
    bio: ['', [SecurityValidators.safeHtml()]],
    homepage: ['', [SecurityValidators.safeUrl({ schemes: ['https:'] })]],
  });
}`,
    htmlCode: `<form [formGroup]="form">
  <input type="password" formControlName="password" />
  <input type="text" formControlName="bio" />
  <input type="url" formControlName="homepage" />
  <p>Status: {{ form.valid ? 'VALID' : 'INVALID' }}</p>
</form>`,
  },
  jwt: {
    id: 'jwt',
    title: 'JwtService',
    icon: '🔎',
    description: 'Decode JWT payload and inspect expiration. Does not verify signature.',
    packageName: PKG,
    docsRoute: '/docs/security/jwt',
    sourcePath: 'libs/security/auth/src/services/jwt.service.ts',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideSecurity', 'withJwt'],
        expression: 'provideSecurity(withJwt())',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { JwtService } from '@angular-helpers/security';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly jwt = inject(JwtService);
  readonly expired = signal(false);

  inspect(token: string) {
    this.expired.set(this.jwt.isExpired(token));
  }
}`,
    htmlCode: `<p>Expired: {{ expired() }}</p>`,
  },
  hibp: {
    id: 'hibp',
    title: 'HibpService',
    icon: '💧',
    description:
      'Privacy-preserving breach check. Only the first 5 hex chars of the SHA-1 hash leave the browser.',
    packageName: PKG,
    docsRoute: '/docs/security/hibp',
    sourcePath: 'libs/security/auth/src/services/hibp.service.ts',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideSecurity', 'withHibp'],
        expression: 'provideSecurity(withHibp())',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { HibpService } from '@angular-helpers/security';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly hibp = inject(HibpService);
  readonly count = signal<number | null>(null);

  async check(password: string) {
    const res = await this.hibp.isPasswordLeaked(password);
    this.count.set(res.count);
  }
}`,
    htmlCode: `<button (click)="check('password123')">Scan for Breaches</button>
<p>Breach count: {{ count() }}</p>`,
  },
  csrf: {
    id: 'csrf',
    title: 'CsrfService',
    icon: '🛡️',
    description: 'Pair with withCsrfHeader() interceptor for zero-config XSRF defense.',
    packageName: PKG,
    docsRoute: '/docs/security/csrf',
    sourcePath: 'libs/security/auth/src/services/csrf.service.ts',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideSecurity', 'withCsrf'],
        expression: 'provideSecurity(withCsrf())',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { CsrfService } from '@angular-helpers/security';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly csrf = inject(CsrfService);
  readonly token = signal(this.csrf.getToken() ?? '');

  generate() {
    this.token.set(this.csrf.generateToken());
  }
}`,
    htmlCode: `<button (click)="generate()">Generate CSRF Token</button>
<code>{{ token() }}</code>`,
  },
  sensitiveClipboard: {
    id: 'sensitive-clipboard',
    title: 'SensitiveClipboard',
    icon: '📋',
    description:
      'Copies and clears the clipboard after a delay, skipping the clear if third party content was detected.',
    packageName: PKG,
    docsRoute: '/docs/security/sensitive-clipboard',
    sourcePath: 'libs/security/crypto/src/services/sensitive-clipboard.service.ts',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideSecurity', 'withSensitiveClipboard'],
        expression: 'provideSecurity(withSensitiveClipboard())',
      },
    ],
    tsCode: `import { Component, inject } from '@angular/core';
import { SensitiveClipboardService } from '@angular-helpers/security';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly clipboard = inject(SensitiveClipboardService);

  async copySecret(secret: string) {
    await this.clipboard.copy(secret, { clearAfterMs: 3000 });
  }
}`,
    htmlCode: `<button (click)="copySecret('s3cr3t-token')">Copy (Auto-Clear 3s)</button>`,
  },
  signalForms: {
    id: 'signal-forms-validators',
    title: 'Secure Registration Form',
    icon: '🧪',
    description:
      'Angular Signal Forms bridge from @angular-helpers/security/signal-forms with entropy and HIBP validators.',
    packageName: PKG,
    docsRoute: '/docs/security/signal-forms-validators',
    sourcePath: 'libs/security/signal-forms/src/index.ts',
    tsCode: `import { Component, signal } from '@angular/core';
import { FormField, form, required } from '@angular/forms/signals';
import { strongPassword, hibpPassword, safeHtml, safeUrl } from '@angular-helpers/security/signal-forms';

@Component({
  selector: 'app-demo',
  imports: [FormField],
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly model = signal({ email: '', password: '', bio: '', homepage: '' });
  readonly f = form(this.model, (p) => {
    required(p.email);
    strongPassword(p.password, { minScore: 3 });
    hibpPassword(p.password);
    safeHtml(p.bio);
    safeUrl(p.homepage, { schemes: ['https:'] });
  });
}`,
    htmlCode: `<input type="email" [formField]="f.email" />
<input type="password" [formField]="f.password" />
<p>Valid: {{ f().valid() }}</p>`,
  },
} satisfies Record<string, DemoCardConfig>;
