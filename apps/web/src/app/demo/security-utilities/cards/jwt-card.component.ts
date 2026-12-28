import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { JwtService } from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoFieldComponent } from '../../shared/demo-field.component';
import { SECURITY_SNIPPETS } from '../../security/security.snippets';
import { SecurityDemoLogService } from '../../security/shared/security-demo-log.service';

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
  `,
})
export class JwtCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.jwt;
  private readonly jwt = inject(JwtService);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly jwtInput = signal('');
  readonly jwtResult = signal<{ expired: boolean; expiresIn: number; sub: string | null } | null>(
    null,
  );
  readonly jwtError = signal<string | null>(null);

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
