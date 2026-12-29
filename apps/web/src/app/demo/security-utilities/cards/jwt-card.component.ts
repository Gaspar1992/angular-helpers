import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { JwtService } from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoFieldComponent } from '../../shared/demo-field.component';
import { SECURITY_SNIPPETS } from '../../security/security.snippets';
import { SecurityDemoLogService } from '../../security/shared/security-demo-log.service';

interface JwtPreset {
  id: 'active' | 'expired' | 'malformed';
  label: string;
  testId: string;
  buildToken: () => string;
}

function toBase64Url(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function createSampleJwt(payload: Record<string, unknown>): string {
  const header = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = toBase64Url(JSON.stringify(payload));
  return `${header}.${body}.demo-signature-not-verified`;
}

const ONE_HOUR_SECONDS = 3600;

const JWT_PRESETS: readonly JwtPreset[] = [
  {
    id: 'active',
    label: 'Active Token',
    testId: 'jwt-preset-active',
    buildToken: () => {
      const nowSec = Math.floor(Date.now() / 1000);
      return createSampleJwt({
        sub: 'demo-user-01',
        name: 'Demo Developer',
        role: 'viewer',
        iat: nowSec,
        exp: nowSec + ONE_HOUR_SECONDS,
      });
    },
  },
  {
    id: 'expired',
    label: 'Expired Token',
    testId: 'jwt-preset-expired',
    buildToken: () => {
      const nowSec = Math.floor(Date.now() / 1000);
      return createSampleJwt({
        sub: 'demo-user-01',
        name: 'Demo Developer',
        role: 'viewer',
        iat: nowSec - ONE_HOUR_SECONDS * 2,
        exp: nowSec - ONE_HOUR_SECONDS,
      });
    },
  },
  {
    id: 'malformed',
    label: 'Malformed Token',
    testId: 'jwt-preset-malformed',
    buildToken: () => 'not-a-valid-jwt.missing-third-segment',
  },
];

@Component({
  selector: 'app-security-jwt-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, DemoCardComponent, DemoFieldComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card" data-testid="jwt-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-secondary/30 text-secondary font-bold"
          >Decode only</span
        >
      </ng-container>

      <div class="space-y-6">
        <div class="space-y-2">
          <span class="text-[10px] text-text-muted uppercase font-black tracking-widest block">
            Quick Presets
          </span>
          <div class="flex flex-wrap gap-2" data-testid="jwt-presets">
            @for (preset of presets; track preset.id) {
              <button
                type="button"
                class="btn btn-sm font-bold"
                [class.btn-primary]="activePresetId() === preset.id"
                [class.btn-outline]="activePresetId() !== preset.id"
                [attr.aria-pressed]="activePresetId() === preset.id"
                [attr.data-testid]="preset.testId"
                (click)="applyPreset(preset)"
              >
                {{ preset.label }}
              </button>
            }
          </div>
        </div>

        <app-demo-field fieldId="sec-util-jwt-input" label="JWT Token">
          <textarea
            id="sec-util-jwt-input"
            [ngModel]="jwtInput()"
            (ngModelChange)="onJwtInputChange($event)"
            placeholder="Paste a JWT here..."
            class="demo-input w-full font-mono text-xs leading-relaxed"
            rows="5"
            data-testid="jwt-input"
          ></textarea>
        </app-demo-field>

        <button
          type="button"
          class="btn btn-primary w-full font-black"
          (click)="inspectJwt()"
          [disabled]="!jwtInput().trim()"
          data-testid="jwt-inspect"
        >
          Inspect Token
        </button>
      </div>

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
  `,
})
export class JwtCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.jwt;
  private readonly jwt = inject(JwtService);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly presets = JWT_PRESETS;
  readonly activePresetId = signal<JwtPreset['id'] | null>(null);
  readonly jwtInput = signal('');
  readonly jwtResult = signal<{ expired: boolean; expiresIn: number; sub: string | null } | null>(
    null,
  );
  readonly jwtError = signal<string | null>(null);

  applyPreset(preset: JwtPreset): void {
    this.activePresetId.set(preset.id);
    this.jwtInput.set(preset.buildToken());
    this.inspectJwt();
  }

  onJwtInputChange(value: string): void {
    this.jwtInput.set(value);
    this.activePresetId.set(null);
  }

  inspectJwt(): void {
    const token = this.jwtInput().trim();
    if (!token) return;
    try {
      const claims = this.jwt.decode<Record<string, unknown>>(token);
      this.jwtResult.set({
        expired: this.jwt.isExpired(token),
        expiresIn: this.jwt.expiresIn(token),
        sub: typeof claims['sub'] === 'string' ? claims['sub'] : null,
      });
      this.jwtError.set(null);
      this.logService?.log('JWT', 'decoded token', 'success', { maxEntries: 25, isoTime: true });
    } catch (err) {
      this.jwtResult.set(null);
      this.jwtError.set(err instanceof Error ? err.message : String(err));
      this.logService?.log('JWT', `decode error: ${err}`, 'error', {
        maxEntries: 25,
        isoTime: true,
      });
    }
  }
}
