import {
  ChangeDetectionStrategy,
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import {
  WebAuthnService,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@angular-helpers/security';
import { createAsyncAction } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { SECURITY_SNIPPETS } from '../security.snippets';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';

type WebAuthnOperation = 'register' | 'authenticate';

@Component({
  selector: 'app-security-web-authn-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, DemoStatusBannerComponent, ScrollableRegionDirective],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-success/30 text-success font-bold"
          >WebAuthn API</span
        >
      </ng-container>

      <div class="space-y-6">
        <div class="grid grid-cols-2 gap-4">
          <div class="p-4 bg-base-content/5 rounded-2xl border border-base-content/5 text-center">
            <span class="block text-xs text-text-muted font-bold uppercase tracking-wider"
              >Supported</span
            >
            <span
              class="text-lg font-black"
              [class.text-success]="webAuthnSupported()"
              [class.text-error]="!webAuthnSupported()"
            >
              {{ webAuthnSupported() ? 'YES' : 'NO' }}
            </span>
          </div>
          <div class="p-4 bg-base-content/5 rounded-2xl border border-base-content/5 text-center">
            <span class="block text-xs text-text-muted font-bold uppercase tracking-wider"
              >Platform Auth</span
            >
            <span
              class="text-lg font-black"
              [class.text-success]="webAuthnPlatformAvailable()"
              [class.text-error]="!webAuthnPlatformAvailable()"
            >
              {{ webAuthnPlatformAvailable() ? 'AVAILABLE' : 'UNAVAILABLE' }}
            </span>
          </div>
        </div>

        <div class="flex gap-4">
          <button
            type="button"
            (click)="triggerWebAuthnRegister()"
            [disabled]="!webAuthnSupported() || authAction.isPending()"
            class="btn btn-primary flex-1"
            data-testid="webauthn-register-btn"
          >
            @if (authAction.isPending() && lastOperation() === 'register') {
              <span class="spinner"></span>
            }
            Register Passkey
          </button>
          <button
            type="button"
            (click)="triggerWebAuthnAuthenticate()"
            [disabled]="!webAuthnSupported() || authAction.isPending()"
            class="btn btn-secondary flex-1"
            data-testid="webauthn-authenticate-btn"
          >
            @if (authAction.isPending() && lastOperation() === 'authenticate') {
              <span class="spinner"></span>
            }
            Authenticate
          </button>
        </div>

        @if (authAction.error(); as errorMessage) {
          <app-demo-status-banner
            tone="error"
            [title]="errorTitle()"
            [message]="errorMessage"
            retryLabel="Retry"
            [retryDisabled]="!webAuthnSupported() || authAction.isPending()"
            [dismissible]="true"
            testId="webauthn-error-banner"
            (retry)="retryLastOperation()"
            (dismiss)="dismissStatus()"
          />
        } @else if (authAction.isCancelled()) {
          <app-demo-status-banner
            tone="warning"
            title="Passkey request cancelled"
            message="The WebAuthn operation was cancelled before completion."
            retryLabel="Retry"
            [retryDisabled]="!webAuthnSupported() || authAction.isPending()"
            [dismissible]="true"
            testId="webauthn-cancelled-banner"
            (retry)="retryLastOperation()"
            (dismiss)="dismissStatus()"
          />
        }

        @if (webAuthnResult(); as result) {
          <div
            class="svc-result animate-in slide-in-from-bottom-2 duration-300"
            data-testid="webauthn-result"
          >
            <span class="kv-key block mb-2">WebAuthn Credential</span>
            <pre
              class="text-xs font-mono text-success overflow-x-auto overflow-y-auto max-h-48 p-4 bg-base-content/5 rounded-2xl border border-base-content/5 whitespace-pre-wrap break-all"
              [appScrollableRegion]="'WebAuthn credential output'"
              >{{ result }}</pre>
          </div>
        }
      </div>
    </app-demo-card>
  `,
})
export class WebAuthnCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.webAuthn;
  private readonly webAuthnService = inject(WebAuthnService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly webAuthnSupported = signal(false);
  readonly webAuthnPlatformAvailable = signal(false);
  readonly authAction = createAsyncAction<string>();
  readonly webAuthnResult = signal<string | null>(null);
  readonly lastOperation = signal<WebAuthnOperation | null>(null);

  protected readonly errorTitle = computed(() =>
    this.lastOperation() === 'authenticate'
      ? 'Passkey authentication failed'
      : 'Passkey registration failed',
  );

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.authAction.cancel();
    });

    afterNextRender(() => {
      this.webAuthnSupported.set(this.webAuthnService.isSupported());
      if (this.webAuthnSupported()) {
        void this.webAuthnService.isPlatformAuthenticatorAvailable().then((avail) => {
          this.webAuthnPlatformAvailable.set(avail);
        });
      }
    });
  }

  async triggerWebAuthnRegister(): Promise<void> {
    this.lastOperation.set('register');
    this.webAuthnResult.set(null);
    this.logService?.log('WebAuthn', 'Starting registration flow...');

    const formatted = await this.authAction.run(async () => {
      const challenge = this.webAuthnService.bufferToBase64url(
        crypto.getRandomValues(new Uint8Array(16)).buffer,
      );
      const userId = this.webAuthnService.bufferToBase64url(
        crypto.getRandomValues(new Uint8Array(16)).buffer,
      );

      const options: PublicKeyCredentialCreationOptionsJSON = {
        challenge,
        rp: {
          name: 'Angular Helpers Demo',
          id: window.location.hostname,
        },
        user: {
          id: userId,
          name: 'demo-user@example.com',
          displayName: 'Demo User',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'required',
        },
      };

      const credential = await this.webAuthnService.register(options);
      return JSON.stringify(credential, null, 2);
    });

    if (formatted !== undefined) {
      this.webAuthnResult.set(formatted);
      this.logService?.log('WebAuthn', 'Registration successful!', 'success');
    } else if (this.authAction.isError()) {
      this.logService?.log('WebAuthn', `Registration failed: ${this.authAction.error()}`, 'error');
    } else if (this.authAction.isCancelled()) {
      this.logService?.log('WebAuthn', 'Registration cancelled.', 'info');
    }
  }

  async triggerWebAuthnAuthenticate(): Promise<void> {
    this.lastOperation.set('authenticate');
    this.webAuthnResult.set(null);
    this.logService?.log('WebAuthn', 'Starting authentication flow...');

    const formatted = await this.authAction.run(async () => {
      const challenge = this.webAuthnService.bufferToBase64url(
        crypto.getRandomValues(new Uint8Array(16)).buffer,
      );

      const options: PublicKeyCredentialRequestOptionsJSON = {
        challenge,
        rpId: window.location.hostname,
        userVerification: 'required',
      };

      const credential = await this.webAuthnService.authenticate(options);
      return JSON.stringify(credential, null, 2);
    });

    if (formatted !== undefined) {
      this.webAuthnResult.set(formatted);
      this.logService?.log('WebAuthn', 'Authentication successful!', 'success');
    } else if (this.authAction.isError()) {
      this.logService?.log(
        'WebAuthn',
        `Authentication failed: ${this.authAction.error()}`,
        'error',
      );
    } else if (this.authAction.isCancelled()) {
      this.logService?.log('WebAuthn', 'Authentication cancelled.', 'info');
    }
  }

  retryLastOperation(): void {
    if (this.lastOperation() === 'authenticate') {
      void this.triggerWebAuthnAuthenticate();
    } else {
      void this.triggerWebAuthnRegister();
    }
  }

  dismissStatus(): void {
    this.authAction.reset();
    this.webAuthnResult.set(null);
  }
}
