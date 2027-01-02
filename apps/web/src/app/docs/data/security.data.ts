import type { ServiceDoc } from '../models/doc-meta.model';

export const SECURITY_SERVICES: ServiceDoc[] = [
  {
    id: 'regex-security',
    name: 'RegexSecurityService',
    symbolKind: 'service',
    description:
      'Executes regular expressions safely in a Web Worker to prevent ReDoS (Regular Expression Denial of Service) attacks. Provides timeout protection, complexity analysis, and safe mode enforcement.',
    scope: 'provided',
    importPath: '@angular-helpers/security/regex',
    requiresSecureContext: false,
    browserSupport: 'All browsers with Web Workers support',
    ssrSupport: 'ssr-noop',
    related: ['regex-security-builder', 'core/worker-pool'],
    notes: [
      'Use safeMode: true in production to block dangerous patterns.',
      'Always handle timeout: true in the result to detect potential attacks.',
      'Pair with RegexSecurityBuilder for complex pattern construction.',
    ],
    methods: [
      {
        name: 'testRegex',
        signature:
          'testRegex(pattern: string, text: string, config: RegexSecurityConfig): Promise<RegexTestResult>',
        description: 'Executes a regular expression safely with a timeout',
        returns: 'Promise<RegexTestResult>',
      },
      {
        name: 'analyzePatternSecurity',
        signature: 'analyzePatternSecurity(pattern: string): Promise<RegexSecurityResult>',
        description: 'Analyzes the security of a regular expression pattern',
        returns: 'Promise<RegexSecurityResult>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { RegexSecurityService } from '@angular-helpers/security/regex';

@Component({
  selector: 'app-regex-security-demo',
  template: \`<section><h2>RegexSecurityService</h2></section>\`,
})
export class ValidationComponent {
  private regexSecurity = inject(RegexSecurityService);

  async validate(email: string): Promise<boolean> {
    const analysis = await this.regexSecurity.analyzePatternSecurity(
      '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$'
    );

    if (!analysis.safe) {
      console.warn('Unsafe pattern:', analysis.warnings);
      return false;
    }

    const result = await this.regexSecurity.testRegex(
      '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$',
      email,
      { timeout: 3000, safeMode: true }
    );

    if (result.timeout) throw new Error('Possible ReDoS attack detected');
    return result.match;
  }
}`,
    guides: [
      {
        title: 'Off-Thread ReDoS-Safe Input Validation',
        description: `This guide details how to leverage RegexSecurityService inside an Angular reactive form to delegate heavy regular expression validations to a background WorkerPool.

This protects your main UI thread (preventing freezing and dropped frames at 60 FPS) and implements strict timeout protections to prevent Regular Expression Denial of Service (ReDoS) vulnerabilities.`,
        files: [
          {
            name: 'secure-validator.component.ts',
            language: 'ts',
            content: `import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RegexSecurityService } from '@angular-helpers/security/regex';

@Component({
  selector: 'app-secure-validator',
  imports: [ReactiveFormsModule],
  templateUrl: './secure-validator.component.html'
})
export class SecureValidatorComponent {
  private readonly securityService = inject(RegexSecurityService);

  protected readonly isProcessing = signal<boolean>(false);
  protected readonly evaluationResult = signal<any | null>(null);

  protected readonly form = new FormGroup({
    pattern: new FormControl('^(a+)+$', [Validators.required]),
    payload: new FormControl('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!123', [Validators.required])
  });

  async evaluateInput() {
    const val = this.form.value;
    if (!val.pattern || !val.payload) return;

    this.isProcessing.set(true);
    this.evaluationResult.set(null);

    try {
      // 1. Analyze regular expression pattern for structural ReDoS vulnerabilities without executing it
      const analysis = await this.securityService.analyzePatternSecurity(val.pattern);

      if (!analysis.safe && analysis.risk === 'high') {
        this.evaluationResult.set({
          safe: false,
          timeout: false,
          executionTime: 0,
          warnings: ['Blocked pattern prior to execution: High ReDoS risk detected.']
        });
        return;
      }

      // 2. Safely execute regex off the main thread inside the background WorkerPool
      // Automatically enforces a strict 2-second timeout, returning 'timeout: true' to prevent event loop hanging.
      const testResult = await this.securityService.testRegex(val.pattern, val.payload, {
        timeout: 2000,
        safeMode: true
      });

      this.evaluationResult.set({
        safe: testResult.match,
        timeout: testResult.timeout,
        executionTime: testResult.executionTime,
        warnings: testResult.timeout ? ['Regular expression took too long to run. Terminated safely.'] : []
      });

    } catch (err: any) {
      this.evaluationResult.set({
        safe: false,
        timeout: false,
        warnings: [err.message || 'Worker runtime execution error']
      });
    } finally {
      this.isProcessing.set(false);
    }
  }
}`,
          },
          {
            name: 'secure-validator.component.html',
            language: 'html',
            content: `<form [formGroup]="form" class="flex flex-col gap-4 max-w-125 p-6 bg-base-200/50 backdrop-blur-md rounded-3xl border border-border-subtle shadow-sm">
  <div class="form-control">
    <label class="label">
      <span class="label-text font-bold">Pattern to test (e.g. ^(a+)+$)</span>
    </label>
    <input type="text" class="input input-bordered" formControlName="pattern" />
  </div>

  <div class="form-control">
    <label class="label">
      <span class="label-text font-bold">Text payload</span>
    </label>
    <textarea class="textarea textarea-bordered h-24" formControlName="payload"></textarea>
  </div>

  <button type="button" class="btn btn-primary w-full"
          [disabled]="form.invalid || isProcessing()"
          (click)="evaluateInput()">
    {{ isProcessing() ? 'Running in Web Worker...' : 'Run Security Evaluation' }}
  </button>

  @if (evaluationResult(); as res) {
    <div class="alert mt-4 shadow-sm"
         [class.alert-error]="!res.safe || res.timeout"
         [class.alert-success]="res.safe && !res.timeout">
      <div>
        <h4 class="font-bold">{{ res.safe ? 'Safe Pattern' : 'ReDoS Risk Detected!' }}</h4>
        <p class="text-sm">
          Execution Time: {{ res.executionTime?.toFixed(2) }}ms |
          Timeout triggered: {{ res.timeout ? 'YES' : 'NO' }}
        </p>
        @if (res.warnings?.length) {
          <ul class="text-xs list-disc pl-4 mt-2">
            @for (w of res.warnings; track w) {
              <li>{{ w }}</li>
            }
          </ul>
        }
      </div>
    </div>
  }
</form>`,
          },
        ],
      },
    ],
  },
  {
    id: 'regex-security-builder',
    name: 'RegexSecurityBuilder',
    symbolKind: 'class',
    description:
      'Fluent builder for constructing regular expressions with built-in security analysis. Supports method chaining for readable pattern construction. Obtain an instance via RegexSecurityService.builder().',
    scope: 'root',
    importPath: '@angular-helpers/security/regex',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'ssr-safe',
    related: ['regex-security', 'security-validators'],
    notes: [
      'Obtain an instance via RegexSecurityService.builder() — the static builder() method is on the service.',
      'Call build() to get { pattern, options, security }, or execute() to run it directly.',
      'safeMode() in the chain blocks execution if the pattern is unsafe.',
    ],
    methods: [
      {
        name: 'pattern',
        signature: 'pattern(pattern: string): RegexSecurityBuilder',
        description: 'Defines the base pattern',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'append',
        signature: 'append(text: string): RegexSecurityBuilder',
        description: 'Appends text to the current pattern',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'group',
        signature: 'group(content: string, name?: string): RegexSecurityBuilder',
        description: 'Adds a capturing group',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'nonCapturingGroup',
        signature: 'nonCapturingGroup(content: string): RegexSecurityBuilder',
        description: 'Adds a non-capturing group',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'or',
        signature: 'or(alternative: string): RegexSecurityBuilder',
        description: 'Adds an alternative',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'quantifier',
        signature:
          "quantifier(quantifier: '*' | '+' | '?' | '{n}' | '{n,}' | '{n,m}'): RegexSecurityBuilder",
        description: 'Adds a quantifier',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'characterSet',
        signature: 'characterSet(chars: string, negate: any): RegexSecurityBuilder',
        description: 'Adds a character set',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'startOfLine',
        signature: 'startOfLine(): RegexSecurityBuilder',
        description: 'Adds a start of line anchor',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'endOfLine',
        signature: 'endOfLine(): RegexSecurityBuilder',
        description: 'Adds an end of line anchor',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'options',
        signature: 'options(options: RegexBuilderOptions): RegexSecurityBuilder',
        description: 'Configures regular expression options',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'security',
        signature: 'security(config: RegexSecurityConfig): RegexSecurityBuilder',
        description: 'Configures security options',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'timeout',
        signature: 'timeout(ms: number): RegexSecurityBuilder',
        description: 'Configures timeout',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'safeMode',
        signature: 'safeMode(): RegexSecurityBuilder',
        description: 'Activates safe mode',
        returns: 'RegexSecurityBuilder',
      },
      {
        name: 'build',
        signature:
          'build(): { pattern: string; options: RegexBuilderOptions; security: RegexSecurityConfig }',
        description: 'Builds the final regular expression',
        returns: '{ pattern: string; options: RegexBuilderOptions; security: RegexSecurityConfig }',
      },
      {
        name: 'execute',
        signature: 'execute(text: string, service: RegexSecurityService): Promise<RegexTestResult>',
        description: 'Builds and executes the regular expression',
        returns: 'Promise<RegexTestResult>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { RegexSecurityService } from '@angular-helpers/security/regex';

@Component({
  selector: 'app-regex-security-builder-demo',
  template: \`<section><h2>RegexSecurityBuilder</h2></section>\`,
})
export class PatternComponent {
  private regexSecurity = inject(RegexSecurityService);

  async validateUsername(username: string): Promise<boolean> {
    const result = await this.regexSecurity.testRegex(
      '^[a-zA-Z][a-zA-Z0-9_]{2,19}$',
      username,
      { timeout: 2000, safeMode: true },
    );

    return result.match;
  }
}`,
  },
  {
    id: 'web-crypto',
    name: 'WebCryptoService',
    symbolKind: 'service',
    description:
      'Provides cryptographic operations using the Web Crypto API (SubtleCrypto). Supports hashing, AES-GCM encryption/decryption, key generation, key import/export, and secure random generation.',
    scope: 'provided',
    importPath: '@angular-helpers/security/crypto',
    requiresSecureContext: true,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    related: ['secure-storage', 'worker-http/crypto'],
    notes: [
      'Requires a secure context (HTTPS).',
      'All crypto operations are async and return Promises.',
      'Keys are exportable as JWK for persistence or transfer.',
    ],
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when the Web Crypto SubtleCrypto API is available in the current environment.',
        returns: 'boolean',
      },
      {
        name: 'hash',
        signature: 'hash(data: string | ArrayBuffer, algorithm: HashAlgorithm): Promise<string>',
        description:
          'Computes a hex-encoded cryptographic digest of a string or ArrayBuffer using the specified hash algorithm (default SHA-256).',
        returns: 'Promise<string>',
      },
      {
        name: 'generateAesKey',
        signature: 'generateAesKey(length: AesKeyLength): Promise<CryptoKey>',
        description:
          'Generates a new AES-GCM CryptoKey with the specified key length (default 256 bits).',
        returns: 'Promise<CryptoKey>',
      },
      {
        name: 'encryptAes',
        signature:
          'encryptAes(key: CryptoKey, data: string | ArrayBuffer): Promise<AesEncryptResult>',
        description:
          'Encrypts a string or ArrayBuffer using AES-GCM with a freshly generated random IV.',
        returns: 'Promise<AesEncryptResult>',
      },
      {
        name: 'decryptAes',
        signature:
          'decryptAes(key: CryptoKey, ciphertext: ArrayBuffer, iv: Uint8Array<ArrayBuffer>): Promise<string>',
        description:
          'Decrypts an AES-GCM ciphertext ArrayBuffer with the given key and IV back to a UTF-8 string.',
        returns: 'Promise<string>',
      },
      {
        name: 'exportKey',
        signature: 'exportKey(key: CryptoKey): Promise<JsonWebKey>',
        description: 'Exports a CryptoKey in JSON Web Key (JWK) format.',
        returns: 'Promise<JsonWebKey>',
      },
      {
        name: 'importAesKey',
        signature: 'importAesKey(jwk: JsonWebKey): Promise<CryptoKey>',
        description:
          'Imports a JSON Web Key (JWK) as an AES-GCM CryptoKey for encryption and decryption.',
        returns: 'Promise<CryptoKey>',
      },
      {
        name: 'generateRandomBytes',
        signature: 'generateRandomBytes(length: number): Uint8Array',
        description:
          'Fills and returns a cryptographically secure random Uint8Array of the requested byte length.',
        returns: 'Uint8Array',
      },
      {
        name: 'randomUUID',
        signature: 'randomUUID(): string',
        description: 'Generates a cryptographically strong RFC 4122 version 4 UUID string.',
        returns: 'string',
      },
      {
        name: 'generateHmacKey',
        signature: 'generateHmacKey(algorithm: HmacAlgorithm): Promise<CryptoKey>',
        description:
          'Generates an HMAC CryptoKey for signing and verifying messages with the specified hash algorithm.',
        returns: 'Promise<CryptoKey>',
      },
      {
        name: 'sign',
        signature: 'sign(key: CryptoKey, data: string | ArrayBuffer): Promise<string>',
        description: 'Signs data with an HMAC key. Returns a hex-encoded signature.',
        returns: 'Promise<string>',
      },
      {
        name: 'verify',
        signature:
          'verify(key: CryptoKey, data: string | ArrayBuffer, signature: string): Promise<boolean>',
        description:
          'Verifies an HMAC signature (hex-encoded). Returns false for malformed input — never throws.',
        returns: 'Promise<boolean>',
      },
      {
        name: 'importHmacKey',
        signature: 'importHmacKey(jwk: JsonWebKey, algorithm: HmacAlgorithm): Promise<CryptoKey>',
        description:
          'Imports a JSON Web Key (JWK) as an HMAC CryptoKey for signing and verifying messages.',
        returns: 'Promise<CryptoKey>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { WebCryptoService } from '@angular-helpers/security/crypto';

@Component({
  selector: 'app-web-crypto-demo',
  providers: [WebCryptoService],
  template: \`<section><h2>WebCryptoService</h2></section>\`,
})
export class CryptoComponent {
  private crypto = inject(WebCryptoService);

  async hashPassword(password: string): Promise<string> {
    return this.crypto.hash(password, 'SHA-256');
  }

  async encryptMessage(message: string): Promise<{ ciphertext: ArrayBuffer; iv: Uint8Array; key: JsonWebKey }> {
    const key = await this.crypto.generateAesKey();
    const { ciphertext, iv } = await this.crypto.encryptAes(key, message);
    const exportedKey = await this.crypto.exportKey(key);
    return { ciphertext, iv, key: exportedKey };
  }

  async decryptMessage(
    ciphertext: ArrayBuffer,
    iv: Uint8Array<ArrayBuffer>,
    jwk: JsonWebKey,
  ): Promise<string> {
    const key = await this.crypto.importAesKey(jwk);
    return this.crypto.decryptAes(key, ciphertext, iv);
  }

  async signAndVerify(data: string): Promise<boolean> {
    const key = await this.crypto.generateHmacKey('HMAC-SHA-256');
    const signature = await this.crypto.sign(key, data);
    return await this.crypto.verify(key, data, signature);
  }
}`,
  },
  {
    id: 'secure-storage',
    name: 'SecureStorageService',
    symbolKind: 'service',
    description:
      'Transparent AES-GCM encrypted storage on top of localStorage/sessionStorage. Supports ephemeral in-memory keys for single-session security or passphrase-derived keys via PBKDF2 for cross-session persistence.',
    scope: 'provided',
    importPath: '@angular-helpers/security/crypto',
    requiresSecureContext: true,
    browserSupport: 'All modern browsers with Web Crypto API',
    ssrSupport: 'browser-only',
    related: ['web-crypto', 'storage/inject-storage-signal'],
    notes: [
      'Requires a secure context (HTTPS) for Web Crypto API.',
      'Ephemeral mode (default): data is lost when the page reloads.',
      'Use initWithPassphrase() for data that must survive page reloads.',
      'PBKDF2 uses 600,000 iterations by default (OWASP 2023 recommendation).',
    ],
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when both Web Crypto and Web Storage APIs are available in the current environment.',
        returns: 'boolean',
      },
      {
        name: 'initWithPassphrase',
        signature: 'initWithPassphrase(passphrase: string, explicitSalt?: string): Promise<void>',
        description: `Initializes the service with a passphrase-derived key (PBKDF2 + AES-GCM).
The salt is automatically persisted in storage on first call and reused on subsequent calls.
Calling this again replaces the active key.`,
        returns: 'Promise<void>',
      },
      {
        name: 'set',
        signature: 'set(key: string, value: T, namespace?: string): Promise<void>',
        description: `Encrypts and stores a value.
A fresh random IV is generated for every write.`,
        returns: 'Promise<void>',
      },
      {
        name: 'get',
        signature: 'get(key: string, namespace?: string): Promise<T | null>',
        description: `Decrypts and returns a stored value.
Returns \`null\` if the key does not exist, was written without encryption,
or the ciphertext is corrupted.`,
        returns: 'Promise<T | null>',
      },
      {
        name: 'remove',
        signature: 'remove(key: string, namespace?: string): void',
        description: 'Removes a single entry from storage.',
        returns: 'void',
      },
      {
        name: 'clear',
        signature: 'clear(namespace?: string): void',
        description: `Clears all entries belonging to a namespace.
When called without arguments, clears the entire storage target.`,
        returns: 'void',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { SecureStorageService } from '@angular-helpers/security/crypto';

@Component({
  selector: 'app-secure-storage-demo',
  template: \`<section><h2>SecureStorageService</h2></section>\`,
})
export class UserSettingsComponent {
  private storage = inject(SecureStorageService);

  async saveUserToken(token: string): Promise<void> {
    // Ephemeral mode: data survives only this session
    await this.storage.set('authToken', { token, createdAt: Date.now() });
  }

  async getUserToken(): Promise<{ token: string; createdAt: number } | null> {
    return await this.storage.get<{ token: string; createdAt: number }>('authToken');
  }

  async initWithPassphrase(passphrase: string): Promise<void> {
    // Passphrase mode: data survives page reloads
    await this.storage.initWithPassphrase(passphrase);
  }

  async saveWithNamespace(userId: string, data: unknown): Promise<void> {
    // Namespace isolation
    await this.storage.set('profile', data, \`user:\${userId}\`);
  }

  clearUserData(userId: string): void {
    // Clear only this user's data
    this.storage.clear(\`user:\${userId}\`);
  }
}`,
  },
  {
    id: 'input-sanitizer',
    name: 'InputSanitizerService',
    symbolKind: 'service',
    description:
      'Structured input sanitization to defend against XSS, URL injection, and unsafe HTML. This is defense-in-depth and does NOT replace a Content Security Policy (CSP).',
    scope: 'provided',
    importPath: '@angular-helpers/security/sanitization',
    requiresSecureContext: false,
    browserSupport: 'All browsers with DOMParser support',
    ssrSupport: 'browser-only',
    related: ['security-validators', 'signal-forms-validators'],
    notes: [
      'Always configure a proper CSP alongside using this service.',
      'sanitizeHtml uses DOMParser, not innerHTML assignment, to prevent script execution.',
      'Allowed tags and attributes are configurable via SANITIZER_CONFIG injection token.',
    ],
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description: `Returns true when HTML sanitization can operate via browser DOMParser
or an injected Angular DOCUMENT (including SSR).`,
        returns: 'boolean',
      },
      {
        name: 'sanitizeHtml',
        signature: 'sanitizeHtml(input: string): string',
        description: `Parses and sanitizes an HTML string, keeping only allowed tags and attributes.
Leverages the native browser Sanitizer API (e.g. Element.prototype.setHTML) if available
on browser platforms, falling back to a DOMParser or injected Document allowlist sanitizer
on unsupported browsers and SSR.`,
        returns: 'string',
      },
      {
        name: 'getTrustedHtml',
        signature: 'getTrustedHtml(input: string): TrustedHTML | string',
        description: `Returns a TrustedHTML object if a Trusted Types policy is available,
otherwise returns the sanitized HTML string.`,
        returns: 'TrustedHTML | string',
      },
      {
        name: 'sanitizeUrl',
        signature: 'sanitizeUrl(input: string): string | null',
        description: `Validates and normalizes a URL string.
Returns the normalized URL only for \`http:\` and \`https:\` schemes.
Returns \`null\` for \`javascript:\`, \`data:\`, \`vbscript:\`, relative URLs, or malformed input.`,
        returns: 'string | null',
      },
      {
        name: 'escapeHtml',
        signature: 'escapeHtml(input: string): string',
        description: `Escapes HTML special characters for safe text interpolation.
Use this when inserting user content into HTML text nodes or attributes.`,
        returns: 'string',
      },
      {
        name: 'sanitizeJson',
        signature: 'sanitizeJson(input: string): unknown | null',
        description: `Safely parses a JSON string. Returns the parsed value on success, \`null\` on any error.
Does NOT use \`eval\` or \`Function\` — uses JSON.parse only.`,
        returns: 'unknown | null',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { InputSanitizerService } from '@angular-helpers/security/sanitization';

@Component({
  selector: 'app-input-sanitizer-demo',
  template: \`<section><h2>InputSanitizerService</h2></section>\`,
})
export class CommentComponent {
  private sanitizer = inject(InputSanitizerService);

  sanitizeUserComment(html: string): string {
    // Strip dangerous tags, keep safe ones (b, i, em, a, etc.)
    return this.sanitizer.sanitizeHtml(html);
    // Example: '<b>Hello</b><script>alert(1)</script>' → '<b>Hello</b>'
  }

  validateUserLink(url: string): string | null {
    // Only allow http/https URLs
    return this.sanitizer.sanitizeUrl(url);
    // Example: 'javascript:alert(1)' → null
    // Example: 'https://example.com' → 'https://example.com/'
  }

  escapeForDisplay(text: string): string {
    // Safe for HTML text nodes
    return this.sanitizer.escapeHtml(text);
    // Example: '<b>hello</b>' → '&lt;b&gt;hello&lt;/b&gt;'
  }

  parseUserJson(json: string): unknown | null {
    // Safe JSON parsing without eval
    return this.sanitizer.sanitizeJson(json);
  }
}`,
  },
  {
    id: 'password-strength',
    name: 'PasswordStrengthService',
    symbolKind: 'service',
    description:
      'Entropy-based password strength evaluation. All methods are synchronous and side-effect free — safely wrappable in Angular computed(). Detects sequences, repetitions, keyboard walks, and common passwords.',
    scope: 'provided',
    importPath: '@angular-helpers/security/auth',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers (pure TypeScript, no external deps)',
    ssrSupport: 'ssr-safe',
    related: ['hibp', 'security-validators', 'signal-forms-validators'],
    notes: [
      'Score thresholds: <28 bits=0, <36=1, <50=2, <70=3, >=70=4',
      'Entropy penalties applied for sequences (abc, 123), repetitions (aaa), and keyboard walks (qwerty).',
      'Common passwords (password, 123456, qwerty, etc.) are capped at score 1.',
    ],
    methods: [
      {
        name: 'assess',
        signature: 'assess(password: string): PasswordStrengthResult',
        description: `Evaluates the strength of a password.
Never throws — returns score 0 for empty or null-like input.`,
        returns: 'PasswordStrengthResult',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { PasswordStrengthService } from '@angular-helpers/security/auth';

@Component({
  selector: 'app-password-strength-demo',
  template: \`<section><h2>PasswordStrengthService</h2></section>\`,
})
export class RegistrationComponent {
  private passwordStrength = inject(PasswordStrengthService);

  checkPasswordStrength(password: string): void {
    const result = this.passwordStrength.assess(password);

    console.log(\`Score: \${result.score}/4\`);        // 0-4
    console.log(\`Label: \${result.label}\`);           // 'very-weak' to 'very-strong'
    console.log(\`Entropy: \${result.entropy} bits\`);  // calculated entropy
    console.log('Feedback:', result.feedback);       // improvement suggestions

    // Example results:
    // 'password' → score: 0, label: 'very-weak', feedback: ['This is a commonly used password']
    // 'P@ssw0rd!' → score: 2, label: 'fair', feedback: ['Avoid keyboard patterns']
    // 'xK#9mZ$vLq2@rBnT7' → score: 4, label: 'very-strong', feedback: []
  }
}`,
  },
  {
    id: 'jwt',
    name: 'JwtService',
    symbolKind: 'service',
    description:
      'Client-side JWT decode and inspection utilities. Explicitly NON-verifying — signature validation must happen server-side. Use for reading expiration, extracting claims for UX, or detecting expired tokens to redirect to login.',
    scope: 'provided',
    importPath: '@angular-helpers/security/auth',
    requiresSecureContext: false,
    browserSupport: 'All browsers (pure TypeScript, no external deps)',
    ssrSupport: 'ssr-safe',
    related: ['csrf', 'web-crypto'],
    notes: [
      'NEVER use for authorization decisions — verify signatures server-side.',
      'decode() throws InvalidJwtError for malformed tokens; isExpired() returns true on malformed input (fail-secure).',
      'claim<T>() returns null when the claim is absent or the token is invalid.',
    ],
    methods: [
      {
        name: 'decode',
        signature: 'decode(token: string): T',
        description: 'Decodes the payload segment of a JWT and returns it typed.',
        returns: 'T',
      },
      {
        name: 'isExpired',
        signature: 'isExpired(token: string, leewaySeconds: any): boolean',
        description: `Returns \`true\` when the token is expired relative to \`Date.now()\`.
Missing or non-numeric \`exp\` counts as expired (fail-secure).`,
        returns: 'boolean',
      },
      {
        name: 'expiresIn',
        signature: 'expiresIn(token: string): number',
        description: `Returns milliseconds until the token expires.
Negative when already expired. \`0\` when \`exp\` is missing.`,
        returns: 'number',
      },
      {
        name: 'claim',
        signature: 'claim(token: string, name: string): T | null',
        description: `Extracts a single claim from the payload. Returns \`null\` when the claim is absent
or the token is malformed.`,
        returns: 'T | null',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { JwtService } from '@angular-helpers/security/auth';

@Component({
  selector: 'app-jwt-demo',
  template: \`<section><h2>JwtService</h2></section>\`,
})
export class SessionGuard {
  private jwt = inject(JwtService);

  isAuthenticated(): boolean {
    const token = localStorage.getItem('access_token');
    if (!token) return false;
    return !this.jwt.isExpired(token, 30); // 30s leeway
  }

  currentUserId(): string | null {
    const token = localStorage.getItem('access_token');
    return token ? this.jwt.claim<string>(token, 'sub') : null;
  }
}`,
  },
  {
    id: 'hibp',
    name: 'HibpService',
    symbolKind: 'service',
    description:
      'Have I Been Pwned k-anonymity leaked-password check. Only the first 5 hex chars of the SHA-1 hash leave the browser; the full password is never transmitted. Fail-open on network errors.',
    scope: 'provided',
    importPath: '@angular-helpers/security/auth',
    requiresSecureContext: true,
    browserSupport: 'All modern browsers with Web Crypto API and fetch',
    ssrSupport: 'browser-only',
    related: ['password-strength', 'security-validators'],
    notes: [
      'Complements PasswordStrengthService — entropy says "is it strong?", HIBP says "is it already leaked?".',
      'Returns { leaked: false, error: "network" } on failures — never throws, never blocks form submission.',
      'HIBP_CONFIG injection token overrides the endpoint for enterprise proxies or test fixtures.',
    ],
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when Fetch and Web Crypto APIs required for k-anonymity password checks are available.',
        returns: 'boolean',
      },
      {
        name: 'isPasswordLeaked',
        signature:
          'isPasswordLeaked(password: string, options?: HibpCheckOptions): Promise<HibpResult>',
        description: `Returns whether the given password is present in the HIBP breach corpus.
Never throws: network failures return \`{ leaked: false, error: 'network' }\`,
unsupported environments return \`{ leaked: false, error: 'unsupported' }\`.`,
        returns: 'Promise<HibpResult>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { HibpService } from '@angular-helpers/security/auth';

@Component({
  selector: 'app-hibp-demo',
  template: \`<section><h2>HibpService</h2></section>\`,
})
export class RegistrationComponent {
  private hibp = inject(HibpService);

  async checkPassword(password: string) {
    const { leaked, count, error } = await this.hibp.isPasswordLeaked(password);
    if (error) return; // fail-open
    if (leaked) alert(\`This password has appeared in \${count} data breaches.\`);
  }
}`,
  },
  {
    id: 'csrf',
    name: 'CsrfService',
    symbolKind: 'service',
    description:
      'Double-submit CSRF token helper. Generates cryptographically secure tokens via WebCryptoService and persists them in the configured storage. Pair with withCsrfHeader() functional interceptor for automatic header injection.',
    scope: 'provided',
    importPath: '@angular-helpers/security/auth',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'ssr-safe',
    related: ['jwt', 'rate-limiter'],
    notes: [
      'Default header is X-CSRF-Token to avoid collisions with Angular HttpClientXsrfModule (X-XSRF-TOKEN).',
      'Token lifecycle (create, rotate, clear) is the application responsibility — typically issued by the backend at login.',
      'withCsrfHeader() only injects the header on same-origin POST/PUT/PATCH/DELETE requests by default to prevent leaking the token to third-party origins.',
      'Pass allowedOrigins to withCsrfHeader({ allowedOrigins: ["https://api.example.com"] }) when calling a separate trusted cross-origin API.',
    ],
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when running in a browser environment with cookie and DOM access.',
        returns: 'boolean',
      },
      {
        name: 'generateToken',
        signature: 'generateToken(): string',
        description: `Generates a new CSRF token as a 32-byte hex string. The token is NOT persisted
automatically — call  to save it.`,
        returns: 'string',
      },
      {
        name: 'storeToken',
        signature: 'storeToken(token: string): void',
        description: 'Persists the token to the configured storage.',
        returns: 'void',
      },
      {
        name: 'getToken',
        signature: 'getToken(): string | null',
        description: `Returns the stored token, or \`null\` when unset or outside a browser environment.`,
        returns: 'string | null',
      },
      {
        name: 'clearToken',
        signature: 'clearToken(): void',
        description: 'Removes the stored token.',
        returns: 'void',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { CsrfService } from '@angular-helpers/security/auth';

@Component({
  selector: 'app-csrf-demo',
  template: \`
    <button (click)="saveToken()">Store CSRF Token</button>
    <p>Current token: {{ token() ?? 'none' }}</p>
  \`,
})
export class CsrfDemoComponent {
  private readonly csrf = inject(CsrfService);
  protected readonly token = signal<string | null>(this.csrf.getToken());

  saveToken(): void {
    this.csrf.storeToken('demo-csrf-token');
    this.token.set(this.csrf.getToken());
  }
}`,
  },
  {
    id: 'oauth-pkce',
    name: 'OAuthPkceService',
    symbolKind: 'service',
    description:
      'Modular RFC 7636 OAuth 2.0 PKCE helper for browser SPAs. Generates high-entropy code_verifier and state tokens via WebCryptoService, derives S256 code_challenge digests, stores single-use state in sessionStorage, and pairs with injectOAuthPkce() and the origin-scoped withBearerToken() HTTP interceptor.',
    scope: 'provided',
    importPath: '@angular-helpers/security/auth',
    requiresSecureContext: true,
    browserSupport: 'All modern browsers with Web Crypto API and sessionStorage',
    ssrSupport: 'ssr-safe',
    related: ['csrf', 'jwt', 'web-crypto'],
    notes: [
      'Register via provideSecurity(withOAuthPkce()) or provideOAuthPkce() — or use injectOAuthPkce() for a signal-first handle.',
      'Pair with withBearerToken(getToken, { allowedOrigins }) in provideHttpClient(withInterceptors([...])) to attach Authorization headers only to same-origin or explicitly allowlisted HTTP(S) origins.',
      'consumeCallback() enforces single-use consumption by removing the stored sessionStorage entry on lookup to prevent replay attacks.',
    ],
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when running in a browser environment with sessionStorage and Web Crypto support.',
        returns: 'boolean',
      },
      {
        name: 'generateCodeVerifier',
        signature: 'generateCodeVerifier(byteLength?: number): string',
        description:
          'Generates an RFC 7636 compliant base64url code_verifier (32–96 bytes, default 32 bytes -> 43 chars). Returns empty string in SSR.',
        returns: 'string',
      },
      {
        name: 'generateCodeChallenge',
        signature: 'generateCodeChallenge(codeVerifier: string): Promise<string>',
        description:
          'Derives an RFC 7636 S256 code_challenge from codeVerifier using Web Crypto SHA-256. Returns empty string in SSR.',
        returns: 'Promise<string>',
      },
      {
        name: 'generateState',
        signature: 'generateState(byteLength?: number): string',
        description:
          'Generates a high-entropy base64url OAuth state parameter (>= 16 bytes, default 32). Returns empty string in SSR.',
        returns: 'string',
      },
      {
        name: 'createAuthorizationUrl',
        signature:
          'createAuthorizationUrl(params: OAuthPkceAuthorizationParams): Promise<OAuthPkceAuthorizationResult | null>',
        description:
          'Builds an OAuth 2.0 PKCE (S256) authorization URL and stores the ephemeral verifier and state in sessionStorage. Returns null in SSR.',
        returns: 'Promise<OAuthPkceAuthorizationResult | null>',
      },
      {
        name: 'consumeCallback',
        signature: 'consumeCallback(input: OAuthPkceCallbackInput): OAuthPkceCallbackResult',
        description:
          'Validates an OAuth 2.0 callback against sessionStorage, deletes the stored entry (single-use), and returns the code and codeVerifier.',
        returns: 'OAuthPkceCallbackResult',
      },
      {
        name: 'clearPendingState',
        signature: 'clearPendingState(state: string): void',
        description:
          'Removes a pending PKCE state entry from sessionStorage without consuming a callback.',
        returns: 'void',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectOAuthPkce } from '@angular-helpers/security/auth';

@Component({
  selector: 'app-oauth-pkce-demo',
  template: \`
    <button (click)="startLogin()" [disabled]="pkce.busy()">Sign in with OAuth PKCE</button>
    @if (pkce.authorizationUrl(); as url) {
      <p>Ready to redirect: {{ url }}</p>
    }
  \`,
})
export class OAuthPkceDemoComponent {
  protected readonly pkce = injectOAuthPkce();

  async startLogin(): Promise<void> {
    await this.pkce.createAuthorizationUrl({
      authorizationEndpoint: 'https://idp.example.com/oauth2/authorize',
      clientId: 'demo-spa-client',
      redirectUri: 'https://app.example.com/auth/callback',
      scope: ['openid', 'profile'],
    });
  }
}`,
    fnVersion: {
      name: 'injectOAuthPkce',
      importPath: '@angular-helpers/security/auth',
      returnType: 'OAuthPkceRef',
      description:
        'Signal-first injection primitive wrapping OAuthPkceService. Exposes reactive isSupported, busy, authorizationUrl, callbackResult, and error signals along with createAuthorizationUrl(), consumeCallback(), and reset().',
      fields: [
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when running in a browser with sessionStorage and Web Crypto support.',
        },
        {
          name: 'busy',
          type: 'Signal<boolean>',
          description: 'True while an authorization URL and PKCE challenge are being generated.',
        },
        {
          name: 'authorizationUrl',
          type: 'Signal<string | null>',
          description: 'Most recently created authorization URL, or null.',
        },
        {
          name: 'callbackResult',
          type: 'Signal<OAuthPkceCallbackResult | null>',
          description: 'Result of the most recent consumeCallback() call, or null.',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error message from a failed PKCE operation, or null.',
        },
        {
          name: 'createAuthorizationUrl',
          type: '(params: OAuthPkceAuthorizationParams) => Promise<OAuthPkceAuthorizationResult | null>',
          description:
            'Builds an OAuth 2.0 PKCE authorization URL and persists ephemeral state in sessionStorage.',
        },
        {
          name: 'consumeCallback',
          type: '(input: OAuthPkceCallbackInput) => OAuthPkceCallbackResult',
          description: 'Validates and consumes a single-use OAuth callback.',
        },
        {
          name: 'reset',
          type: '() => void',
          description: 'Resets reactive authorizationUrl, callbackResult, and error signals.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectOAuthPkce } from '@angular-helpers/security/auth';

@Component({
  selector: 'app-oauth-pkce-fn-demo',
  template: \`
    <button (click)="startLogin()" [disabled]="pkce.busy()">Sign in</button>
    @if (pkce.error(); as err) {
      <p>{{ err }}</p>
    }
  \`,
})
export class OAuthPkceFnDemoComponent {
  protected readonly pkce = injectOAuthPkce();

  async startLogin(): Promise<void> {
    await this.pkce.createAuthorizationUrl({
      authorizationEndpoint: 'https://idp.example.com/oauth2/authorize',
      clientId: 'demo-spa-client',
      redirectUri: 'https://app.example.com/auth/callback',
    });
  }
}`,
    },
  },
  {
    id: 'rate-limiter',
    name: 'RateLimiterService',
    symbolKind: 'service',
    description:
      'Client-side rate limiter with per-key policies. Supports token-bucket (smooth limiting with burst capacity) and sliding-window (strict max operations per time window). Signal-based state for reactive UIs.',
    scope: 'provided',
    importPath: '@angular-helpers/security/session',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'ssr-safe',
    related: ['csrf', 'core/throttled-signal'],
    notes: [
      "Use to protect the user's own backend from accidental bursts (typeahead, button mashing, retries).",
      'Unknown keys are fail-open: canExecute returns signal(true), consume is a no-op.',
      'All state is in-memory for the service instance lifetime; cross-tab sync is out of scope for v1.',
    ],
    methods: [
      {
        name: 'configure',
        signature: 'configure(key: string, policy: RateLimitPolicy): Promise<void>',
        description: `Registers or updates the policy for \`key\`. Re-configuring an existing key resets its state.`,
        returns: 'Promise<void>',
      },
      {
        name: 'consume',
        signature: 'consume(key: string, tokens: any): Promise<void>',
        description: `Attempts to consume \`tokens\` units from the bucket. Resolves on success; rejects with
 when the bucket is exhausted.

For undeclared keys, this method resolves immediately without consuming anything
(fail-open behaviour — intentional to avoid silent failures when a policy is missing).`,
        returns: 'Promise<void>',
      },
      {
        name: 'canExecute',
        signature: 'canExecute(key: string): Signal<boolean>',
        description: `Reactive signal indicating whether a single unit can be consumed from \`key\` right now.
For undeclared keys, returns \`signal(true)\`.`,
        returns: 'Signal<boolean>',
      },
      {
        name: 'remaining',
        signature: 'remaining(key: string): Signal<number>',
        description: `Reactive signal holding the remaining capacity for \`key\`.
For undeclared keys, returns \`signal(Infinity)\`.`,
        returns: 'Signal<number>',
      },
      {
        name: 'flush',
        signature: 'flush(key?: string): Promise<void>',
        description: `Flushes pending background persistence writes for \`key\`, or for all configured keys
when \`key\` is omitted.`,
        returns: 'Promise<void>',
      },
      {
        name: 'reset',
        signature: 'reset(key: string): Promise<void>',
        description: `Resets the counter for \`key\` to its maximum. No-op for undeclared keys.`,
        returns: 'Promise<void>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { RateLimiterService, RateLimitExceededError } from '@angular-helpers/security/session';

@Component({
  selector: 'app-rate-limiter-demo',
  template: \`<section><h2>RateLimiterService</h2></section>\`,
})
export class SearchComponent {
  private rateLimiter = inject(RateLimiterService);

  constructor() {
    this.rateLimiter.configure('search', {
      type: 'token-bucket',
      capacity: 5,
      refillPerSecond: 1,
    });
  }

  canSearch = this.rateLimiter.canExecute('search');   // Signal<boolean>
  remaining = this.rateLimiter.remaining('search');    // Signal<number>

  async search(query: string): Promise<string[]> {
    try {
      await this.rateLimiter.consume('search');
      return [query];
    } catch (err) {
      if (err instanceof RateLimitExceededError) {
        // show countdown using err.retryAfterMs
      }
      return [];
    }
  }
}`,
  },
  {
    id: 'session-idle',
    name: 'SessionIdleService',
    symbolKind: 'service',
    description:
      'Tracks user inactivity with signal-based state (`isIdle`, `isWarning`, `timeRemaining`) and `onTimeout` notifications. Supports optional `SessionIdleConfig.crossTab` synchronization across browser tabs via `BroadcastChannel` with an automatic `localStorage` / `storage` event fallback, plus optional auto-clearing of `SecureStorageService` and `SensitiveClipboardService`.',
    scope: 'provided',
    importPath: '@angular-helpers/security/session',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers (BroadcastChannel with localStorage fallback)',
    ssrSupport: 'ssr-noop',
    related: ['inject-session-idle', 'secure-storage', 'sensitive-clipboard', 'rate-limiter'],
    notes: [
      'Register via provideSecurity(withSessionIdle()) or provideSessionIdle() from @angular-helpers/security/session.',
      'Set crossTab: true or pass a SessionIdleCrossTabConfig ({ channelName, throttleMs }) to synchronize activity, manual reset(), and timeout events across browser tabs using BroadcastChannel with an automatic localStorage / storage event fallback.',
      'Runs DOM event listeners and timers outside NgZone to avoid unnecessary change detection cycles.',
      'Supports reference-counted owner leases (acquireLease / releaseLease) used by injectSessionIdle() so observer components do not stop monitoring when destroyed.',
      'SSR-safe: start() initializes signals and exits cleanly on the server without registering browser listeners or timers.',
    ],
    methods: [
      {
        name: 'start',
        signature: 'start(config: SessionIdleConfig): void',
        description:
          'Starts idle monitoring with the given timeout, warning threshold, tracked DOM events, auto-clear flags, and optional crossTab BroadcastChannel / localStorage fallback sync.',
        returns: 'void',
      },
      {
        name: 'stop',
        signature: 'stop(): void',
        description:
          'Stops idle monitoring, tears down DOM listeners, timers, and cross-tab channels, clears active leases, and resets signals.',
        returns: 'void',
      },
      {
        name: 'reset',
        signature: 'reset(): void',
        description:
          'Resets the inactivity timer back to timeoutMs, clears warning/idle flags, and broadcasts a reset event to peer tabs when crossTab is enabled.',
        returns: 'void',
      },
      {
        name: 'acquireLease',
        signature: 'acquireLease(owner: symbol): void',
        description:
          'Registers an active owner lease for reference-counted teardown (used internally by injectSessionIdle).',
        returns: 'void',
      },
      {
        name: 'releaseLease',
        signature: 'releaseLease(owner: symbol): void',
        description:
          'Releases an owner lease and stops monitoring only when the last active owner lease is released.',
        returns: 'void',
      },
    ],
    fnVersion: {
      name: 'injectSessionIdle',
      importPath: '@angular-helpers/security/session',
      returnType: 'SessionIdleRef',
      description:
        'Signal-first injection primitive wrapping SessionIdleService with reference-counted owner leases and automatic DestroyRef cleanup.',
      fields: [
        {
          name: 'isIdle',
          type: 'Signal<boolean>',
          description:
            'Read-only signal indicating whether the session has timed out due to inactivity.',
        },
        {
          name: 'isWarning',
          type: 'Signal<boolean>',
          description:
            'Read-only signal indicating whether remaining time is within warningThresholdMs.',
        },
        {
          name: 'timeRemaining',
          type: 'Signal<number | null>',
          description:
            'Read-only signal exposing milliseconds remaining until timeout, or null when stopped.',
        },
        {
          name: 'start',
          type: '(config: SessionIdleConfig) => void',
          description:
            'Acquires an owner lease if needed and starts monitoring with the given SessionIdleConfig.',
        },
        {
          name: 'stop',
          type: '() => void',
          description: 'Stops idle monitoring immediately and releases ownership.',
        },
        {
          name: 'reset',
          type: '() => void',
          description: 'Resets the inactivity timer and broadcasts a cross-tab reset when enabled.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectSessionIdle } from '@angular-helpers/security/session';

@Component({
  selector: 'app-session-idle-fn-demo',
  template: \`
    @if (session.isWarning()) {
      <p>Session expiring soon ({{ session.timeRemaining() }} ms left)</p>
      <button type="button" (click)="session.reset()">Stay signed in</button>
    }
  \`,
})
export class SessionIdleFnDemoComponent {
  protected readonly session = injectSessionIdle({
    timeoutMs: 15 * 60 * 1000,
    warningThresholdMs: 60 * 1000,
    crossTab: { channelName: 'app:session-idle', throttleMs: 1000 },
  });
}`,
    },
    example: `import { Component, inject, type OnInit } from '@angular/core';
import { SessionIdleService } from '@angular-helpers/security/session';

@Component({
  selector: 'app-session-idle-demo',
  providers: [SessionIdleService],
  template: \`
    <section>
      <p>Idle: {{ sessionIdle.isIdle() }}</p>
      <p>Warning: {{ sessionIdle.isWarning() }}</p>
      <p>Remaining: {{ sessionIdle.timeRemaining() ?? 0 }} ms</p>
      <button type="button" (click)="sessionIdle.reset()">Extend Session</button>
    </section>
  \`,
})
export class SessionIdleDemoComponent implements OnInit {
  protected readonly sessionIdle = inject(SessionIdleService);

  ngOnInit(): void {
    this.sessionIdle.start({
      timeoutMs: 15 * 60 * 1000,
      warningThresholdMs: 60 * 1000,
      autoClearStorage: true,
      autoClearClipboard: true,
      crossTab: true, // BroadcastChannel sync with automatic localStorage fallback
    });
  }
}`,
  },
  {
    id: 'inject-session-idle',
    name: 'injectSessionIdle',
    symbolKind: 'function',
    description:
      'Signal-first injection primitive for `SessionIdleService`. Uses reference-counted owner leases so observer components do not stop the shared singleton when destroyed, and supports `SessionIdleConfig.crossTab` BroadcastChannel sync with `localStorage` fallback.',
    scope: 'injection-context',
    importPath: '@angular-helpers/security/session',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers (BroadcastChannel with localStorage fallback)',
    ssrSupport: 'ssr-noop',
    related: ['session-idle', 'secure-storage', 'sensitive-clipboard'],
    notes: [
      'Calling injectSessionIdle() without initialConfig creates an observer handle that reads isIdle(), isWarning(), and timeRemaining() without stopping the shared service on destroy.',
      'Passing initialConfig (or calling start()) registers a reference-counted owner lease; monitoring stops only when the last active owner unmounts, unless options.stopOnDestroy is true.',
      'Enable crossTab: true or crossTab: { channelName, throttleMs } to synchronize activity, reset(), and timeout events across browser tabs via BroadcastChannel with automatic localStorage fallback.',
    ],
    methods: [
      {
        name: 'injectSessionIdle',
        signature:
          'injectSessionIdle(initialConfig?: SessionIdleConfig, options?: SessionIdleOptions): SessionIdleRef',
        description:
          'Injects SessionIdleService in the current (or provided) injector and returns a reactive SessionIdleRef handle.',
        returns: 'SessionIdleRef',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectSessionIdle, SessionIdleService } from '@angular-helpers/security/session';

@Component({
  selector: 'app-inject-session-idle-demo',
  providers: [SessionIdleService],
  template: \`
    <p>Status: {{ session.isIdle() ? 'Timed out' : session.isWarning() ? 'Warning' : 'Active' }}</p>
    <button type="button" (click)="session.reset()">Reset Timer</button>
  \`,
})
export class InjectSessionIdleDemoComponent {
  protected readonly session = injectSessionIdle(
    {
      timeoutMs: 10 * 60 * 1000,
      warningThresholdMs: 30 * 1000,
      crossTab: { channelName: 'workspace:idle', throttleMs: 1000 },
    },
    { stopOnDestroy: false },
  );
}`,
  },
  {
    id: 'sensitive-clipboard',
    name: 'SensitiveClipboardService',
    symbolKind: 'service',
    description:
      'Copies sensitive strings to the clipboard with verified automatic clearing. Mirrors password-manager behaviour: reads the clipboard before clearing and skips when the content no longer matches what was written, preventing clobbering of unrelated user copies.',
    scope: 'provided',
    importPath: '@angular-helpers/security/crypto',
    requiresSecureContext: true,
    browserSupport: 'Browsers with navigator.clipboard (modern Chromium, Firefox, Safari)',
    ssrSupport: 'browser-only',
    related: ['browser-web-apis/clipboard', 'web-crypto'],
    notes: [
      'Default clearAfterMs is 15 seconds; set 0 to disable auto-clear.',
      'Read permission may be required to verify the clipboard before clearing — on denial, the clear is skipped.',
      'Pending clear timers are cancelled automatically when the owning injector is destroyed.',
    ],
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when the Async Clipboard API is available in the current environment.',
        returns: 'boolean',
      },
      {
        name: 'copy',
        signature: 'copy(text: string, options: SensitiveCopyOptions): Promise<void>',
        description: `Writes \`text\` to the clipboard and schedules an auto-clear.`,
        returns: 'Promise<void>',
      },
      {
        name: 'copy$',
        signature: 'copy$(text: string, options: SensitiveCopyOptions): Observable<CopyStatus>',
        description: `Reactive variant of . Emits \`'copied'\` immediately after writing, then
\`'cleared'\` | \`'read-denied'\` | \`'error'\` once the auto-clear completes (or is skipped).`,
        returns: 'Observable<CopyStatus>',
      },
      {
        name: 'cancelPendingClear',
        signature: 'cancelPendingClear(): void',
        description: 'Cancels any pending auto-clear timer. The clipboard content is not modified.',
        returns: 'void',
      },
      {
        name: 'clear',
        signature: 'clear(): Promise<void>',
        description: 'Forcefully clears the clipboard unconditionally.',
        returns: 'Promise<void>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { SensitiveClipboardService } from '@angular-helpers/security/crypto';

@Component({
  selector: 'app-sensitive-clipboard-demo',
  template: \`<section><h2>SensitiveClipboardService</h2></section>\`,
})
export class ApiKeyPanel {
  private sensitiveClipboard = inject(SensitiveClipboardService);

  async copyKey(value: string) {
    await this.sensitiveClipboard.copy(value, { clearAfterMs: 15_000 });
  }
}`,
  },
  {
    id: 'security-validators',
    name: 'SecurityValidators (Reactive Forms)',
    symbolKind: 'class',
    description:
      'Static factory class exposing Reactive Forms validators that bridge the shared security helpers into Angular ValidatorFn contracts. Lives in the @angular-helpers/security/forms sub-entry so consumers not using Reactive Forms do not pay a bundle cost.',
    scope: 'root',
    importPath: '@angular-helpers/security/forms',
    requiresSecureContext: false,
    browserSupport: 'All browsers (DOMParser required for safeHtml)',
    ssrSupport: 'ssr-safe',
    related: ['signal-forms-validators', 'input-sanitizer', 'password-strength'],
    notes: [
      'Install @angular/forms. The main @angular-helpers/security entry has zero runtime dependency on @angular/forms.',
      'Validators are pure factory functions — no provider registration required.',
      'safeHtml() returns null (no error) in SSR contexts to avoid blocking server-rendered forms.',
    ],
    methods: [
      {
        name: 'strongPassword',
        signature: 'strongPassword(options: StrongPasswordOptions): ValidatorFn',
        description: `Validates password strength using the shared entropy-based scoring logic.
Returns \`{ weakPassword: { score, required } }\` when the score is below \`minScore\`.`,
        returns: 'ValidatorFn',
      },
      {
        name: 'safeHtml',
        signature: 'safeHtml(options: SafeHtmlOptions): ValidatorFn',
        description: `Validates that the given HTML string contains no tags or attributes outside the allowlist.
Returns \`{ unsafeHtml: true }\` when sanitization would alter the value.

Requires a browser environment (DOMParser). In SSR contexts the validator returns \`null\`
(no error) to avoid blocking forms server-side; re-validation happens automatically on
hydration.`,
        returns: 'ValidatorFn',
      },
      {
        name: 'safeUrl',
        signature: 'safeUrl(options: SafeUrlOptions): ValidatorFn',
        description: `Validates that the given URL is well-formed and uses an allowed scheme.
Returns \`{ unsafeUrl: true }\` for \`javascript:\`, \`data:\`, relative URLs, and other
non-allowlisted protocols.`,
        returns: 'ValidatorFn',
      },
      {
        name: 'noScriptInjection',
        signature: 'noScriptInjection(): ValidatorFn',
        description: `Rejects values that look like script injection attempts (\`<script>\`, \`javascript:\`,
or inline event handlers). Lightweight pattern check — NOT a substitute for a full
HTML sanitizer.`,
        returns: 'ValidatorFn',
      },
      {
        name: 'noSqlInjectionHints',
        signature: 'noSqlInjectionHints(): ValidatorFn',
        description: `Heuristic check for common SQL-injection sentinel strings. Intended as defense-in-depth
for user-facing inputs. Use parameterized queries on the server as the primary defense.`,
        returns: 'ValidatorFn',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { SecurityValidators } from '@angular-helpers/security/forms';

@Component({
  selector: 'app-security-validators-demo',
  template: \`<section><h2>SecurityValidators (Reactive Forms)</h2></section>\`,
})
export class SignupFormComponent {
  form = new FormGroup({
    password: new FormControl('', [
      Validators.required,
      SecurityValidators.strongPassword({ minScore: 3 }),
    ]),
    bio: new FormControl('', [SecurityValidators.safeHtml()]),
    homepage: new FormControl('', [SecurityValidators.safeUrl({ schemes: ['https:'] })]),
  });
}`,
  },
  {
    id: 'signal-forms-validators',
    name: 'Signal Forms validators',
    symbolKind: 'utility',
    description:
      'Angular v21 Signal Forms rule functions mirroring the Reactive Forms validators, plus an async hibpPassword() rule. Lives in the @angular-helpers/security/signal-forms sub-entry. Both paradigms delegate to the same shared core helpers, guaranteeing behavioural parity for the same input.',
    scope: 'root',
    importPath: '@angular-helpers/security/signal-forms',
    requiresSecureContext: false,
    browserSupport: 'Angular v21+ (Signal Forms API)',
    ssrSupport: 'ssr-safe',
    related: ['security-validators', 'password-strength', 'input-sanitizer'],
    notes: [
      'Install @angular/forms v21+. The main @angular-helpers/security entry has zero dependency on @angular/forms.',
      'Rule functions are idiomatic: form(model, (p) => { strongPassword(p.password); }).',
      'hibpPassword() requires provideHibp() in the injector hierarchy and fails open on network errors.',
    ],
    methods: [
      {
        name: 'strongPassword',
        signature: 'strongPassword(path, options?): void',
        description:
          "Sync rule — returns { kind: 'weakPassword', message } when entropy score is below minScore (default 2).",
        returns: 'void',
      },
      {
        name: 'safeHtml',
        signature: 'safeHtml(path, options?): void',
        description:
          "Sync rule — returns { kind: 'unsafeHtml', message } when sanitization alters the input. No-op on SSR.",
        returns: 'void',
      },
      {
        name: 'safeUrl',
        signature: 'safeUrl(path, options?): void',
        description:
          "Sync rule — returns { kind: 'unsafeUrl', message } for malformed URLs or blocked schemes.",
        returns: 'void',
      },
      {
        name: 'noScriptInjection',
        signature: 'noScriptInjection(path, options?): void',
        description: "Sync rule — returns { kind: 'scriptInjection', message }.",
        returns: 'void',
      },
      {
        name: 'noSqlInjectionHints',
        signature: 'noSqlInjectionHints(path, options?): void',
        description: "Sync rule — returns { kind: 'sqlInjectionHint', message }.",
        returns: 'void',
      },
      {
        name: 'hibpPassword',
        signature: 'hibpPassword(path, options?): void',
        description:
          "Async rule using validateAsync. Debounces changes (default 300ms), injects HibpService, returns { kind: 'leakedPassword', message, count } on match. Fails open on network errors.",
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { form, required } from '@angular/forms/signals';
import {
  strongPassword,
  hibpPassword,
  safeHtml,
  safeUrl,
} from '@angular-helpers/security/signal-forms';

@Component({
  selector: 'app-signal-forms-validators-demo',
  template: \`<section><h2>Signal Forms validators</h2></section>\`,
})
export class SignupSignalFormsComponent {
  model = signal({ email: '', password: '', bio: '', homepage: '' });

  f = form(this.model, (p) => {
    required(p.email);
    required(p.password);
    strongPassword(p.password, { minScore: 3 });
    hibpPassword(p.password); // async — validateAsync with debounce + abort
    safeHtml(p.bio);
    safeUrl(p.homepage, { schemes: ['https:'] });
  });
}`,
  },
  {
    id: 'router-guards',
    name: 'Router Auth & Role Guards',
    symbolKind: 'utility',
    description:
      'Optional functional Angular Router CanActivateFn and CanMatchFn guard factories in @angular-helpers/security/router for authentication, role/claim checks, safe open-redirect-protected return URLs, optional JwtService integration, and explicit SSR policies.',
    scope: 'injection-context',
    importPath: '@angular-helpers/security/router',
    requiresSecureContext: false,
    browserSupport: 'Angular 20–22 with @angular/router + SSR (configurable ssrPolicy)',
    ssrSupport: 'ssr-safe',
    related: ['jwt', 'oauth-pkce'],
    notes: [
      'Imported from the optional @angular-helpers/security/router entry point so apps without @angular/router pay zero bundle cost and receive no peer warnings.',
      'Redirects via Router.createUrlTree() and validates return URLs with sanitizeReturnUrl() to block external and protocol-relative open redirects.',
      'Defaults to ssrPolicy: "deny" (fail-closed) so server renders never access client-only token stores.',
    ],
    methods: [
      {
        name: 'authGuard',
        signature: 'authGuard(options: AuthGuardOptions): CanActivateFn',
        description:
          'Creates a functional CanActivateFn that checks authentication via sync/Promise/Observable predicates or JwtService expiry checks.',
        returns: 'CanActivateFn',
      },
      {
        name: 'authMatchGuard',
        signature: 'authMatchGuard(options: AuthGuardOptions): CanMatchFn',
        description:
          'Creates a functional CanMatchFn for lazy routes using the same authentication and safe redirect options as authGuard.',
        returns: 'CanMatchFn',
      },
      {
        name: 'roleGuard',
        signature: 'roleGuard<TClaims>(options: RoleGuardOptions<TClaims>): CanActivateFn',
        description:
          'Creates a functional CanActivateFn that enforces role lists (any/all) or custom claim predicates with optional JwtService decoding.',
        returns: 'CanActivateFn',
      },
      {
        name: 'roleMatchGuard',
        signature: 'roleMatchGuard<TClaims>(options: RoleGuardOptions<TClaims>): CanMatchFn',
        description:
          'Creates a functional CanMatchFn for lazy routes using the same role/claim checks as roleGuard.',
        returns: 'CanMatchFn',
      },
      {
        name: 'sanitizeReturnUrl',
        signature: 'sanitizeReturnUrl(url: string | null | undefined): string | null',
        description:
          'Validates and normalizes an app-relative return URL, rejecting external origins, protocol-relative URLs, backslashes, dangerous schemes, and control characters.',
        returns: 'string | null',
      },
    ],
    example: `import { Component } from '@angular/core';
import type { Routes } from '@angular/router';
import { authGuard, roleGuard } from '@angular-helpers/security/router';

@Component({
  selector: 'app-admin-page',
  template: \`<section><h2>Admin</h2></section>\`,
})
export class AdminPageComponent {}

export const routes: Routes = [
  {
    path: 'admin',
    component: AdminPageComponent,
    canActivate: [
      authGuard({
        getToken: () => sessionStorage.getItem('access_token'),
        redirectTo: '/login',
      }),
      roleGuard({
        roles: ['admin'],
        getToken: () => sessionStorage.getItem('access_token'),
        redirectTo: '/unauthorized',
      }),
    ],
  },
];`,
  },
];

export const SECURITY_INTERFACES = [
  {
    name: 'RegexSecurityConfig',
    description: 'Options for testRegex() execution.',
    fields: [
      { name: 'timeout?', type: 'number', description: 'Timeout in ms (default: 5000)' },
      {
        name: 'maxComplexity?',
        type: 'number',
        description: 'Max allowed complexity (default: 10)',
      },
      {
        name: 'allowBacktracking?',
        type: 'boolean',
        description: 'Allow backtracking (default: false)',
      },
      { name: 'safeMode?', type: 'boolean', description: 'Block unsafe patterns (default: false)' },
    ],
  },
  {
    name: 'RegexTestResult',
    description: 'Result returned by testRegex().',
    fields: [
      { name: 'match', type: 'boolean', description: 'Whether the pattern matched' },
      { name: 'matches?', type: 'RegExpMatchArray[]', description: 'All matches found' },
      { name: 'groups?', type: 'Record<string, string>', description: 'Captured groups' },
      { name: 'executionTime', type: 'number', description: 'Execution time in ms' },
      { name: 'timeout', type: 'boolean', description: 'True if execution timed out' },
      { name: 'error?', type: 'string', description: 'Error message if one occurred' },
    ],
  },
  {
    name: 'RegexSecurityResult',
    description: 'Result returned by analyzePatternSecurity().',
    fields: [
      { name: 'safe', type: 'boolean', description: 'Whether the pattern is considered safe' },
      { name: 'complexity', type: 'number', description: 'Pattern complexity score (0–∞)' },
      { name: 'risk', type: "'low' | 'medium' | 'high' | 'critical'", description: 'Risk level' },
      { name: 'warnings', type: 'string[]', description: 'Security warnings' },
      { name: 'recommendations', type: 'string[]', description: 'Improvement suggestions' },
    ],
  },
  {
    name: 'SecureStorageConfig',
    description: 'Configuration options for SecureStorageService.',
    fields: [
      {
        name: 'storage?',
        type: "'local' | 'session'",
        description: 'Storage target (default: local)',
      },
      {
        name: 'pbkdf2Iterations?',
        type: 'number',
        description: 'PBKDF2 iterations (default: 600,000)',
      },
    ],
  },
  {
    name: 'SanitizerConfig',
    description: 'Configuration options for InputSanitizerService.',
    fields: [
      {
        name: 'allowedTags?',
        type: 'string[]',
        description: 'HTML tags to allow (default: b, i, em, strong, a, p, br, ul, ol, li, span)',
      },
      {
        name: 'allowedAttributes?',
        type: 'Record<string, string[]>',
        description: 'Attributes allowed per tag (default: a[href])',
      },
    ],
  },
  {
    name: 'SessionIdleConfig',
    description: 'Configuration options for SessionIdleService.start() and injectSessionIdle().',
    fields: [
      {
        name: 'timeoutMs',
        type: 'number',
        description: 'Inactivity duration in milliseconds before the session times out.',
      },
      {
        name: 'warningThresholdMs?',
        type: 'number',
        description: 'Remaining time in milliseconds at or below which isWarning() becomes true.',
      },
      {
        name: 'autoClearStorage?',
        type: 'boolean',
        description:
          'When true, clears SecureStorageService automatically when a local timeout occurs.',
      },
      {
        name: 'autoClearClipboard?',
        type: 'boolean',
        description:
          'When true, clears SensitiveClipboardService automatically when the session times out.',
      },
      {
        name: 'events?',
        type: 'string[]',
        description:
          'DOM event names tracked as user activity (default: mousemove, keydown, mousedown, touchstart, scroll).',
      },
      {
        name: 'crossTab?',
        type: 'boolean | SessionIdleCrossTabConfig',
        description:
          'Synchronizes activity, manual reset(), and timeout events across browser tabs via BroadcastChannel with automatic localStorage / storage event fallback (default: false).',
      },
    ],
  },
  {
    name: 'SessionIdleCrossTabConfig',
    description:
      'Fine-grained cross-tab synchronization options for SessionIdleConfig.crossTab (BroadcastChannel with localStorage fallback).',
    fields: [
      {
        name: 'channelName?',
        type: 'string',
        description:
          "Channel name used for BroadcastChannel and as the localStorage fallback key (default: 'angular-helpers:session-idle').",
      },
      {
        name: 'throttleMs?',
        type: 'number',
        description:
          'Minimum interval in milliseconds between outbound cross-tab activity broadcasts (default: 1000).',
      },
    ],
  },
  {
    name: 'PasswordStrengthResult',
    description: 'Result returned by PasswordStrengthService.assess().',
    fields: [
      {
        name: 'score',
        type: '0 | 1 | 2 | 3 | 4',
        description: 'Strength score from 0 (very weak) to 4 (very strong)',
      },
      {
        name: 'label',
        type: "'very-weak' | 'weak' | 'fair' | 'strong' | 'very-strong'",
        description: 'Human-readable strength label',
      },
      { name: 'entropy', type: 'number', description: 'Calculated entropy in bits' },
      { name: 'feedback', type: 'string[]', description: 'Improvement suggestions' },
    ],
  },
];
