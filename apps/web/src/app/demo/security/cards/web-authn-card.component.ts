import { afterNextRender, Component, inject, signal } from '@angular/core';
import {
  WebAuthnService,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { SECURITY_SNIPPETS } from '../security.snippets';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';

@Component({
  selector: 'app-security-web-authn-card',
  imports: [DemoCardComponent],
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
            [disabled]="!webAuthnSupported()"
            class="btn btn-primary flex-1"
          >
            Register Passkey
          </button>
          <button
            type="button"
            (click)="triggerWebAuthnAuthenticate()"
            [disabled]="!webAuthnSupported()"
            class="btn btn-secondary flex-1"
          >
            Authenticate
          </button>
        </div>

        @if (webAuthnResult()) {
          <div class="svc-result animate-in slide-in-from-bottom-2 duration-300">
            <span class="kv-key block mb-2">WebAuthn Result</span>
            <pre
              class="text-xs font-mono text-success overflow-x-auto max-h-48 p-4 bg-base-content/5 rounded-2xl border border-base-content/5 whitespace-pre-wrap break-all"
              >{{ webAuthnResult() }}</pre>
          </div>
        }
      </div>
    </app-demo-card>
  `,
})
export class WebAuthnCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.webAuthn;
  private readonly webAuthnService = inject(WebAuthnService);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly webAuthnSupported = signal(false);
  readonly webAuthnPlatformAvailable = signal(false);
  readonly webAuthnResult = signal<string | null>(null);

  constructor() {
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
    try {
      this.logService?.log('WebAuthn', 'Starting registration flow...');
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
      this.webAuthnResult.set(JSON.stringify(credential, null, 2));
      this.logService?.log('WebAuthn', 'Registration successful!', 'success');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.webAuthnResult.set(`Error: ${message}`);
      this.logService?.log('WebAuthn', `Registration failed: ${message}`, 'error');
    }
  }

  async triggerWebAuthnAuthenticate(): Promise<void> {
    try {
      this.logService?.log('WebAuthn', 'Starting authentication flow...');
      const challenge = this.webAuthnService.bufferToBase64url(
        crypto.getRandomValues(new Uint8Array(16)).buffer,
      );

      const options: PublicKeyCredentialRequestOptionsJSON = {
        challenge,
        rpId: window.location.hostname,
        userVerification: 'required',
      };

      const credential = await this.webAuthnService.authenticate(options);
      this.webAuthnResult.set(JSON.stringify(credential, null, 2));
      this.logService?.log('WebAuthn', 'Authentication successful!', 'success');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.webAuthnResult.set(`Error: ${message}`);
      this.logService?.log('WebAuthn', `Authentication failed: ${message}`, 'error');
    }
  }
}
