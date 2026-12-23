import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { map, merge, Subscription } from 'rxjs';
import { SecurityValidators } from '@angular-helpers/security/forms';
import {
  type CopyStatus,
  CsrfService,
  type HibpResult,
  HibpService,
  JwtService,
  RateLimiterService,
  SensitiveClipboardService,
} from '@angular-helpers/security';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoCardComponent } from '../shared/demo-card.component';
import { DemoFieldComponent } from '../shared/demo-field.component';
import { DemoStatusBannerComponent } from '../shared/demo-status-banner.component';
import { createAsyncAction } from '../shared/demo-async-action';
import { SECURITY_SNIPPETS } from '../security/security.snippets';

type ClipboardDemoStatus = 'idle' | 'copying' | 'cancelled' | CopyStatus;

const CLIPBOARD_STATUS_CLASSES: Record<ClipboardDemoStatus, string> = {
  idle: 'text-base-content',
  copying: 'text-info',
  copied: 'text-success',
  cleared: 'text-success',
  changed: 'text-warning',
  'read-denied': 'text-warning',
  cancelled: 'text-warning',
  error: 'text-error',
};

interface DemoLog {
  id: number;
  time: string;
  section: string;
  message: string;
  type: 'info' | 'success' | 'error';
}

@Component({
  selector: 'app-security-utilities-demo',
  imports: [
    DecimalPipe,
    FormsModule,
    ReactiveFormsModule,
    DemoHeroComponent,
    DemoCardComponent,
    DemoFieldComponent,
    DemoStatusBannerComponent,
  ],
  styleUrls: ['../services/demo.styles.css'],
  template: `
    <div class="demo-page">
      <app-demo-hero
        icon="🧰"
        eyebrow="@angular-helpers/security/forms"
        title="Security Utilities"
        subtitle="Reactive Forms validators, JWT, HIBP, CSRF, rate limiting, and sensitive clipboard."
        [tags]="[
          { label: 'Validators', tone: 'primary' },
          { label: 'JWT', tone: 'secondary' },
          { label: 'HIBP', tone: 'accent' },
          { label: 'Rate Limiter', tone: 'info' },
          { label: 'CSRF', tone: 'primary' },
          { label: 'Clipboard', tone: 'success' },
        ]"
      />

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <!-- Reactive Forms validators -->
        <app-demo-card
          [demo]="snippets.securityValidators"
          cardClass="svc-card"
          data-testid="validators-card"
        >
          <ng-container demo-badges>
            <span class="badge badge-outline border-primary/30 text-primary font-bold"
              >Reactive Forms</span
            >
          </ng-container>

          <form [formGroup]="form" class="space-y-6">
            <app-demo-field
              #passwordField
              fieldId="validators-password"
              label="Password (min score 3)"
              [errors]="passwordErrors()"
              errorTestId="validators-password-weak"
            >
              <input
                id="validators-password"
                type="password"
                formControlName="password"
                [attr.aria-invalid]="passwordField.hasError() ? 'true' : null"
                [attr.aria-describedby]="passwordField.describedBy()"
                class="demo-input w-full font-mono"
                data-testid="validators-password"
              />
            </app-demo-field>

            <app-demo-field
              #bioField
              fieldId="validators-bio"
              label="Bio (safe HTML only)"
              [errors]="bioErrors()"
              errorTestId="validators-bio-unsafe"
            >
              <input
                id="validators-bio"
                type="text"
                formControlName="bio"
                [attr.aria-invalid]="bioField.hasError() ? 'true' : null"
                [attr.aria-describedby]="bioField.describedBy()"
                class="demo-input w-full"
                data-testid="validators-bio"
              />
            </app-demo-field>

            <app-demo-field
              #homepageField
              fieldId="validators-homepage"
              label="Homepage (https only)"
              [errors]="homepageErrors()"
              errorTestId="validators-homepage-unsafe"
            >
              <input
                id="validators-homepage"
                type="url"
                formControlName="homepage"
                [attr.aria-invalid]="homepageField.hasError() ? 'true' : null"
                [attr.aria-describedby]="homepageField.describedBy()"
                class="demo-input w-full font-mono"
                data-testid="validators-homepage"
              />
            </app-demo-field>

            <div
              class="mt-10 p-5 bg-base-content/5 rounded-[2rem] border border-base-content/5 shadow-inner flex items-center justify-between"
              data-testid="validators-status"
            >
              <span class="text-[10px] font-black text-text-muted uppercase tracking-[0.2em]"
                >Form Status</span
              >
              <span
                class="badge font-black px-4"
                [class.badge-success]="form.valid"
                [class.badge-error]="!form.valid"
              >
                {{ form.valid ? 'VALID' : 'INVALID' }}
              </span>
            </div>
          </form>
        </app-demo-card>

        <!-- JWT -->
        <app-demo-card [demo]="snippets.jwt" cardClass="svc-card" data-testid="jwt-card">
          <ng-container demo-badges>
            <span class="badge badge-outline border-secondary/30 text-secondary font-bold"
              >Decode only</span
            >
          </ng-container>

          <app-demo-field fieldId="sec-util-jwt-input" label="JWT Token">
            <textarea
              id="sec-util-jwt-input"
              [(ngModel)]="jwtInput"
              placeholder="Paste a JWT here..."
              class="demo-input w-full font-mono text-xs leading-relaxed"
              rows="5"
              data-testid="jwt-input"
            ></textarea>
          </app-demo-field>
          <button
            type="button"
            class="btn btn-primary w-full mt-6 font-black"
            (click)="inspectJwt()"
            [disabled]="!jwtInput().trim()"
            data-testid="jwt-inspect"
          >
            Inspect Token
          </button>

          @if (jwtResult(); as r) {
            <div class="mt-8 svc-result space-y-4" data-testid="jwt-result">
              <div class="flex justify-between items-center">
                <span class="kv-key">Expired</span>
                <span
                  class="font-black text-sm uppercase tracking-tighter"
                  [class.text-error]="r.expired"
                  [class.text-success]="!r.expired"
                  >{{ r.expired }}</span
                >
              </div>
              <div class="flex justify-between items-center border-t border-base-content/5 pt-4">
                <span class="kv-key">Expires in</span>
                <span class="font-mono text-base-content font-black">{{ r.expiresIn }}ms</span>
              </div>
              <div class="flex justify-between items-center border-t border-base-content/5 pt-4">
                <span class="kv-key">Subject</span>
                <code class="text-secondary font-black tracking-tight">{{ r.sub ?? 'null' }}</code>
              </div>
            </div>
          }
          @if (jwtError(); as err) {
            <div
              class="mt-6 p-5 bg-error/10 rounded-2xl border border-error/20 flex items-center gap-3 text-xs text-error font-black"
              data-testid="jwt-error"
            >
              <span class="text-2xl">⚠️</span> {{ err }}
            </div>
          }
        </app-demo-card>

        <!-- HIBP -->
        <app-demo-card [demo]="snippets.hibp" cardClass="svc-card" data-testid="hibp-card">
          <ng-container demo-badges>
            <span class="badge badge-outline border-accent/30 text-accent font-bold"
              >k-anonymity</span
            >
          </ng-container>

          <div class="space-y-6">
            <div class="space-y-2">
              <label for="hibp-password-input">Password to check</label>
              <input
                id="hibp-password-input"
                type="password"
                [(ngModel)]="hibpInput"
                placeholder="Check your sensitive data..."
                class="demo-input w-full"
                data-testid="hibp-input"
              />
            </div>
            <button
              type="button"
              class="btn btn-accent w-full font-black shadow-xl shadow-accent/10"
              (click)="checkHibp()"
              [disabled]="!hibpInput() || hibpAction.isPending()"
              data-testid="hibp-check"
            >
              @if (hibpAction.isPending()) {
                <span class="spinner"></span>
              }
              Scan for Breaches
            </button>
          </div>

          @if (hibpAction.error(); as hibpError) {
            <app-demo-status-banner
              class="mt-6"
              tone="error"
              title="Breach check failed"
              [message]="hibpError"
              retryLabel="Retry"
              [retryDisabled]="!hibpInput() || hibpAction.isPending()"
              [dismissible]="true"
              testId="hibp-error-banner"
              (retry)="checkHibp()"
              (dismiss)="hibpAction.reset()"
            />
          }

          @if (hibpResult(); as r) {
            <div class="mt-10 svc-result space-y-4" data-testid="hibp-result">
              <div class="flex justify-between items-center">
                <span class="kv-key">Scan Status</span>
                <span
                  class="badge font-black px-4"
                  [class.badge-error]="r.leaked"
                  [class.badge-success]="!r.leaked"
                >
                  {{ r.leaked ? 'BREACHED' : 'SAFE' }}
                </span>
              </div>
              @if (r.leaked) {
                <div class="flex justify-between items-center border-t border-base-content/5 pt-4">
                  <span class="kv-key text-error/60">Incident Count</span>
                  <span class="text-error font-mono font-black text-lg tracking-tighter">{{
                    r.count | number
                  }}</span>
                </div>
              }
            </div>
          }
        </app-demo-card>

        <!-- Rate Limiter -->
        <app-demo-card
          [demo]="snippets.rateLimiter"
          cardClass="svc-card"
          data-testid="rate-limiter-card"
        >
          <ng-container demo-badges>
            <span class="badge badge-outline border-info/30 text-info font-bold">token-bucket</span>
          </ng-container>

          <div class="flex items-center gap-4 mb-8">
            <button
              class="btn btn-primary font-black flex-1 shadow-lg shadow-primary/20"
              (click)="consumeRate()"
              data-testid="rate-consume"
            >
              Consume 1 Token
            </button>
            <button
              class="btn btn-ghost border border-base-content/10 font-bold px-6"
              (click)="resetRate()"
              data-testid="rate-reset"
            >
              Reset
            </button>
          </div>

          <div class="svc-result">
            <div class="flex justify-between items-center mb-6">
              <span class="kv-key">Bucket Capacity</span>
              <span
                class="text-info font-mono font-black text-2xl tracking-tighter"
                data-testid="rate-remaining"
                >{{ rateRemaining() }}</span
              >
            </div>

            @if (rateAttempts().length) {
              <ul class="list-none p-0 m-0 space-y-3" data-testid="rate-log">
                @for (a of rateAttempts(); track a.id) {
                  <li
                    class="text-xs flex items-center gap-3 p-3 rounded-xl bg-base-content/5 border border-base-content/5 animate-in slide-in-from-left-2 duration-300"
                    [class.text-success]="a.ok"
                    [class.text-error]="!a.ok"
                  >
                    <span class="text-[10px] text-text-muted font-mono tracking-tighter">{{
                      a.time
                    }}</span>
                    <span class="font-bold flex-1 tracking-tight">{{ a.message }}</span>
                    @if (a.ok) {
                      <span class="text-lg">✅</span>
                    } @else {
                      <span class="text-lg">❌</span>
                    }
                  </li>
                }
              </ul>
            }
          </div>
        </app-demo-card>

        <!-- CSRF -->
        <app-demo-card [demo]="snippets.csrf" cardClass="svc-card" data-testid="csrf-card">
          <ng-container demo-badges>
            <span class="badge badge-outline border-warning/30 text-warning font-bold"
              >double-submit</span
            >
          </ng-container>

          <div class="flex flex-wrap gap-4 mb-8">
            <button
              class="btn btn-primary font-black flex-1 shadow-lg shadow-primary/20"
              (click)="generateCsrf()"
              data-testid="csrf-generate"
            >
              Generate Token
            </button>
            <button
              class="btn btn-secondary border-base-content/10 font-bold flex-1"
              (click)="clearCsrf()"
              data-testid="csrf-clear"
            >
              Clear Storage
            </button>
          </div>

          <div class="svc-result">
            <span class="kv-key block mb-3">Double-Submit Token</span>
            <div
              class="font-mono text-[10px] break-all text-base-content/70 leading-relaxed font-bold tracking-tight bg-base-content/5 p-4 rounded-xl shadow-inner border border-base-content/5"
              data-testid="csrf-token"
            >
              {{ csrfToken() || '(no token currently stored)' }}
            </div>
          </div>
        </app-demo-card>

        <!-- Sensitive Clipboard -->
        <app-demo-card
          [demo]="snippets.sensitiveClipboard"
          cardClass="svc-card"
          data-testid="clipboard-card"
        >
          <ng-container demo-badges>
            <span class="badge badge-outline border-success/30 text-success font-bold"
              >auto-clear</span
            >
          </ng-container>

          <div class="space-y-6">
            <div class="space-y-2">
              <label for="clipboard-secret-input">Secret Value</label>
              <input
                id="clipboard-secret-input"
                type="text"
                [(ngModel)]="clipboardInput"
                placeholder="Enter password to copy..."
                class="demo-input w-full font-mono"
                data-testid="clipboard-input"
              />
            </div>

            <div class="flex flex-wrap gap-4">
              <button
                type="button"
                class="btn btn-primary font-black flex-1 shadow-lg"
                (click)="copySensitive(3000)"
                [disabled]="!clipboardInput() || clipboardStatus() === 'copying'"
                data-testid="clipboard-copy-3s"
              >
                Copy (3s Delay)
              </button>
              <button
                type="button"
                class="btn btn-secondary border-base-content/10 font-bold flex-1"
                (click)="cancelClipboard()"
                [disabled]="!clipboardClearPending()"
                data-testid="clipboard-cancel"
              >
                Abort Clear
              </button>
            </div>
          </div>

          <div class="mt-8 svc-result flex items-center justify-between">
            <span class="kv-key">Status</span>
            <span
              class="text-xs font-mono font-black uppercase tracking-widest"
              [class]="clipboardStatusClass()"
              data-testid="clipboard-status"
              >{{ clipboardStatusLabel() }}</span
            >
          </div>
        </app-demo-card>
      </div>

      <!-- Activity log -->
      <section class="svc-card mt-16" data-testid="log-card">
        <div class="svc-card-head">
          <h2 class="svc-card-title">System Event Audit</h2>
          <button
            class="btn btn-secondary btn-xs font-black"
            (click)="clearLogs()"
            data-testid="log-clear"
            [disabled]="logs().length === 0"
          >
            Wipe Logs
          </button>
        </div>

        @if (logs().length) {
          <div class="svc-result no-scrollbar max-h-[400px]">
            <ul class="list-none p-0 m-0 space-y-4">
              @for (log of logs(); track log.id) {
                <li
                  class="text-xs flex gap-4 p-4 rounded-2xl hover:bg-base-content/5 transition-all group border border-transparent hover:border-base-content/5 shadow-sm"
                  [class.text-error]="log.type === 'error'"
                  [class.text-success]="log.type === 'success'"
                  [class.text-base-content/60]="log.type === 'info'"
                >
                  <span class="text-text-muted whitespace-nowrap font-mono tracking-tighter"
                    >[{{ log.time }}]</span
                  >
                  <span class="badge badge-primary font-black px-4 shadow-lg shadow-primary/10"
                    >[{{ log.section }}]</span
                  >
                  <span
                    class="flex-1 italic font-bold tracking-tight group-hover:opacity-100 transition-opacity"
                    >{{ log.message }}</span
                  >
                </li>
              }
            </ul>
          </div>
        } @else {
          <div
            class="py-20 text-center bg-base-content/5 rounded-[2.5rem] border border-dashed border-base-content/10 shadow-inner"
          >
            <p class="text-sm text-text-muted font-black uppercase tracking-[0.3em] italic">
              Audit log empty
            </p>
          </div>
        }
      </section>
    </div>
  `,
})
export class SecurityUtilitiesDemoComponent {
  readonly snippets = SECURITY_SNIPPETS;
  private readonly jwt = inject(JwtService);
  private readonly hibp = inject(HibpService);
  private readonly rateLimiter = inject(RateLimiterService);
  private readonly csrf = inject(CsrfService);
  private readonly sensitiveClipboard = inject(SensitiveClipboardService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  readonly form = this.fb.nonNullable.group({
    password: ['', [Validators.required, SecurityValidators.strongPassword({ minScore: 3 })]],
    bio: ['', [SecurityValidators.safeHtml()]],
    homepage: ['', [SecurityValidators.safeUrl({ schemes: ['https:'] })]],
  });

  private readonly formRevision = toSignal(
    merge(this.form.valueChanges, this.form.statusChanges).pipe(map((_, index) => index + 1)),
    { initialValue: 0 },
  );

  readonly passwordErrors = computed(() => {
    this.formRevision();
    const errors = this.form.controls.password.errors;
    if (!errors) return [];
    const messages: string[] = [];
    if (errors['required']) {
      messages.push('Password is required');
    }
    const weak = errors['weakPassword'] as { score: number; required: number } | undefined;
    if (weak) {
      messages.push(`Score ${weak.score} / required ${weak.required}`);
    }
    return messages;
  });

  readonly bioErrors = computed(() => {
    this.formRevision();
    return this.form.controls.bio.errors?.['unsafeHtml'] ? ['Unsafe HTML detected'] : [];
  });

  readonly homepageErrors = computed(() => {
    this.formRevision();
    return this.form.controls.homepage.errors?.['unsafeUrl'] ? ['Scheme not allowed'] : [];
  });

  readonly jwtInput = signal('');
  readonly jwtResult = signal<{ expired: boolean; expiresIn: number; sub: string | null } | null>(
    null,
  );
  readonly jwtError = signal<string | null>(null);

  readonly hibpInput = signal('');
  readonly hibpAction = createAsyncAction<HibpResult>();
  readonly hibpResult = signal<HibpResult | null>(null);

  readonly rateCanExecute = this.rateLimiter.canExecute('demo');
  readonly rateRemaining = this.rateLimiter.remaining('demo');
  readonly rateAttempts = signal<{ id: number; time: string; ok: boolean; message: string }[]>([]);

  readonly csrfToken = signal<string | null>(null);

  readonly clipboardInput = signal('');
  readonly clipboardStatus = signal<ClipboardDemoStatus>('idle');
  readonly clipboardClearPending = signal(false);
  private readonly clipboardClearDelayMs = signal(3000);

  readonly clipboardStatusClass = computed(() => CLIPBOARD_STATUS_CLASSES[this.clipboardStatus()]);
  readonly clipboardStatusLabel = computed(() => {
    const status = this.clipboardStatus();
    if (status === 'copied' && this.clipboardClearPending()) {
      return `copied — clearing in ${this.clipboardClearDelayMs()}ms`;
    }
    return status;
  });

  readonly logs = signal<DemoLog[]>([]);

  private logCounter = 0;
  private rateCounter = 0;
  private clipboardSub: Subscription | null = null;

  constructor() {
    this.rateLimiter.configure('demo', {
      type: 'token-bucket',
      capacity: 3,
      refillPerSecond: 0.05,
    });
    this.csrfToken.set(this.csrf.getToken());
    this.destroyRef.onDestroy(() => {
      this.hibpAction.cancel();
      this.clipboardSub?.unsubscribe();
      this.clipboardSub = null;
    });
  }

  inspectJwt(): void {
    const token = this.jwtInput().trim();
    if (!token) return;
    try {
      const claims = this.jwt.decode<Record<string, unknown>>(token);
      this.jwtResult.set({
        expired: this.jwt.isExpired(token),
        expiresIn: this.jwt.expiresIn(token),
        sub: typeof claims['sub'] === 'string' ? (claims['sub'] as string) : null,
      });
      this.jwtError.set(null);
      this.log('JWT', 'decoded token', 'success');
    } catch (err) {
      this.jwtResult.set(null);
      this.jwtError.set(err instanceof Error ? err.message : String(err));
      this.log('JWT', `decode error: ${err}`, 'error');
    }
  }

  async checkHibp(): Promise<void> {
    const password = this.hibpInput();
    if (!password) return;

    this.hibpResult.set(null);
    const result = await this.hibpAction.run(async () => {
      const response = await this.hibp.isPasswordLeaked(password);
      if (response.error) {
        throw new Error(this.formatHibpError(response.error));
      }
      return response;
    });

    if (result) {
      this.hibpResult.set(result);
      this.log('HIBP', `leaked=${result.leaked} count=${result.count}`, 'info');
    } else if (this.hibpAction.isError()) {
      this.log('HIBP', `error: ${this.hibpAction.error()}`, 'error');
    }
  }

  async consumeRate(): Promise<void> {
    const entryId = ++this.rateCounter;
    try {
      await this.rateLimiter.consume('demo');
      this.rateAttempts.update((entries) => [
        { id: entryId, time: this.timestamp(), ok: true, message: 'consumed 1' },
        ...entries.slice(0, 9),
      ]);
    } catch (err) {
      this.rateAttempts.update((entries) => [
        {
          id: entryId,
          time: this.timestamp(),
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        },
        ...entries.slice(0, 9),
      ]);
    }
  }

  resetRate(): void {
    this.rateLimiter.reset('demo');
    this.rateAttempts.set([]);
  }

  generateCsrf(): void {
    const token = this.csrf.generateToken();
    this.csrf.storeToken(token);
    this.csrfToken.set(token);
    this.log('CSRF', `token stored (${token.length} hex chars)`, 'success');
  }

  clearCsrf(): void {
    this.csrf.clearToken();
    this.csrfToken.set(null);
    this.log('CSRF', 'token cleared', 'info');
  }

  copySensitive(clearAfterMs: number): void {
    const value = this.clipboardInput();
    if (!value) return;

    this.clipboardSub?.unsubscribe();
    this.clipboardSub = null;
    this.clipboardClearDelayMs.set(clearAfterMs);
    this.clipboardClearPending.set(false);
    this.clipboardStatus.set('copying');

    const sub = this.sensitiveClipboard.copy$(value, { clearAfterMs }).subscribe({
      next: (status) => {
        this.clipboardStatus.set(status);
        if (status === 'copied') {
          this.clipboardClearPending.set(clearAfterMs > 0);
          this.log('Clipboard', `copied, auto-clear ${clearAfterMs}ms`, 'success');
        } else {
          this.clipboardClearPending.set(false);
          const logType = status === 'cleared' ? 'success' : status === 'error' ? 'error' : 'info';
          this.log('Clipboard', `status: ${status}`, logType);
        }
      },
      error: (err: unknown) => {
        this.clipboardSub = null;
        this.clipboardClearPending.set(false);
        this.clipboardStatus.set('error');
        this.log(
          'Clipboard',
          `error: ${err instanceof Error ? err.message : String(err)}`,
          'error',
        );
      },
      complete: () => {
        this.clipboardSub = null;
        this.clipboardClearPending.set(false);
      },
    });

    if (!sub.closed) {
      this.clipboardSub = sub;
    }
  }

  cancelClipboard(): void {
    if (!this.clipboardClearPending()) return;
    this.clipboardSub?.unsubscribe();
    this.clipboardSub = null;
    this.clipboardClearPending.set(false);
    this.clipboardStatus.set('cancelled');
    this.log('Clipboard', 'pending clear cancelled', 'info');
  }

  private formatHibpError(code: NonNullable<HibpResult['error']>): string {
    if (code === 'network') {
      return 'Unable to reach the Have I Been Pwned API. Check your connection and try again.';
    }
    return 'Breach check is unavailable in this browser context (requires Fetch and Web Crypto APIs).';
  }

  clearLogs(): void {
    this.logs.set([]);
  }

  private log(section: string, message: string, type: DemoLog['type']): void {
    this.logs.update((entries) =>
      [{ id: ++this.logCounter, time: this.timestamp(), section, message, type }, ...entries].slice(
        0,
        25,
      ),
    );
  }

  private timestamp(): string {
    return new Date().toISOString().slice(11, 19);
  }
}
