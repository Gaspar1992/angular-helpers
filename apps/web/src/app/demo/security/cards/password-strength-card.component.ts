import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PasswordStrengthService } from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoFieldComponent } from '../../shared/demo-field.component';
import {
  DemoStatusBannerComponent,
  type DemoBannerTone,
} from '../../shared/demo-status-banner.component';
import { SECURITY_SNIPPETS } from '../security.snippets';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';

interface PasswordStatusBanner {
  readonly tone: DemoBannerTone;
  readonly title: string;
  readonly message: string;
}

@Component({
  selector: 'app-security-password-strength-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    FormsModule,
    DemoCardComponent,
    DemoFieldComponent,
    DemoStatusBannerComponent,
  ],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-success/30 text-success font-bold"
          >Entropy Analysis</span
        >
      </ng-container>

      <div class="space-y-8">
        <div class="flex flex-col sm:flex-row sm:items-end gap-4">
          <app-demo-field
            fieldId="sec-password-strength-input"
            label="Password to Analyze"
            class="flex-1"
          >
            <input
              id="sec-password-strength-input"
              type="text"
              autocomplete="new-password"
              [(ngModel)]="passwordInput"
              placeholder="Enter password to analyze..."
              class="demo-input w-full font-mono text-xl shadow-2xl"
            />
          </app-demo-field>
          <button type="button" (click)="checkPassword()" class="btn btn-primary px-12 text-sm">
            Assess Strength
          </button>
        </div>

        @if (statusBanner(); as banner) {
          <app-demo-status-banner
            [tone]="banner.tone"
            [title]="banner.title"
            [message]="banner.message"
            [dismissible]="passwordScore() === null"
            testId="password-strength-status-banner"
            (dismiss)="emptyInputWarning.set(false)"
          />
        }

        @if (passwordScore() !== null) {
          @let score = passwordScore() ?? 0;
          <div
            class="svc-result animate-in zoom-in-95 duration-500"
            data-testid="password-strength-result"
          >
            <div class="flex flex-col md:flex-row md:items-center gap-12">
              <div class="flex-1 space-y-6">
                <div class="flex justify-between items-end">
                  <span class="kv-key">Security Score</span>
                  <span
                    class="font-black text-2xl tracking-tighter"
                    [class.text-success]="score >= 3"
                    [class.text-warning]="score === 2"
                    [class.text-error]="score <= 1"
                    data-testid="password-strength-score"
                  >
                    {{ passwordLabel() }}
                    <span class="text-text-muted text-lg">({{ score }}/4)</span>
                  </span>
                </div>
                <div class="flex gap-3 h-5" data-testid="password-strength-meter">
                  @for (i of meterSegments; track i) {
                    <div
                      class="flex-1 rounded-full transition-all duration-700 shadow-lg shadow-black/40"
                      [class.bg-success]="i < score && score >= 3"
                      [class.bg-warning]="i < score && score === 2"
                      [class.bg-error]="i < score && score <= 1"
                      [class.bg-base-content/5]="i >= score"
                      data-testid="password-strength-meter-segment"
                    ></div>
                  }
                </div>
                <p
                  class="text-base text-text-muted m-0 font-bold"
                  data-testid="password-strength-entropy"
                >
                  Estimated Entropy:
                  <span class="text-base-content tracking-tighter"
                    >{{ passwordEntropy() | number: '1.0-2' }} bits</span
                  >
                </p>
              </div>

              @if (passwordFeedback().length > 0) {
                <div
                  class="md:w-1/2 p-8 bg-base-content/5 rounded-[2rem] border border-base-content/5 shadow-inner"
                  data-testid="password-strength-recommendations"
                >
                  <span class="kv-key block mb-6">Security Recommendations</span>
                  <ul class="list-none p-0 m-0 space-y-4">
                    @for (tip of passwordFeedback(); track tip) {
                      <li class="flex gap-4 text-sm font-bold text-base-content/80">
                        <span class="text-primary font-black text-lg leading-none">•</span>
                        <span>{{ tip }}</span>
                      </li>
                    }
                  </ul>
                </div>
              }
            </div>
          </div>
        }
      </div>
    </app-demo-card>
  `,
})
export class PasswordStrengthCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.passwordStrength;
  protected readonly meterSegments = [0, 1, 2, 3] as const;
  private readonly passwordService = inject(PasswordStrengthService);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly passwordInput = signal('');
  readonly passwordScore = signal<number | null>(null);
  readonly passwordLabel = signal<string | null>(null);
  readonly passwordEntropy = signal<number | null>(null);
  readonly passwordFeedback = signal<string[]>([]);
  readonly emptyInputWarning = signal(false);

  readonly statusBanner = computed<PasswordStatusBanner | null>(() => {
    if (this.emptyInputWarning()) {
      return {
        tone: 'warning',
        title: 'Password required',
        message: 'Enter a password above to calculate its entropy and strength score.',
      };
    }

    const score = this.passwordScore();
    if (score === null) {
      return null;
    }

    const label = this.passwordLabel() ?? 'unknown';
    if (score <= 1) {
      return {
        tone: 'error',
        title: 'Weak password detected',
        message: `Scored ${score}/4 (${label}). Review the recommendations below to improve password strength.`,
      };
    }

    if (score === 2) {
      return {
        tone: 'warning',
        title: 'Fair password strength',
        message: `Scored ${score}/4 (${label}). Consider adding length or character variety.`,
      };
    }

    return {
      tone: 'success',
      title: 'Strong password',
      message: `Scored ${score}/4 (${label}). Meets recommended entropy thresholds.`,
    };
  });

  checkPassword(): void {
    if (!this.passwordInput()) {
      this.passwordScore.set(null);
      this.passwordLabel.set(null);
      this.passwordEntropy.set(null);
      this.passwordFeedback.set([]);
      this.emptyInputWarning.set(true);
      return;
    }

    this.emptyInputWarning.set(false);
    const assessment = this.passwordService.assess(this.passwordInput());
    this.passwordScore.set(assessment.score);
    this.passwordLabel.set(assessment.label);
    this.passwordEntropy.set(assessment.entropy);
    this.passwordFeedback.set(assessment.feedback);

    const type = assessment.score >= 3 ? 'success' : assessment.score === 2 ? 'info' : 'error';
    this.logService?.log(
      'Password',
      `Assessment complete. Score: ${assessment.score}/4 (${assessment.label})`,
      type,
    );
  }
}
