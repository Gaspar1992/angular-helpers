import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RegexSecurityService } from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import {
  DemoStatusBannerComponent,
  type DemoBannerTone,
} from '../../shared/demo-status-banner.component';
import { SECURITY_SNIPPETS } from '../security.snippets';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';

interface RegexPreset {
  id: string;
  label: string;
  testId: string;
  pattern: string;
  input: string;
}

const SAFE_EMAIL_PATTERN = '^[a-z0-9._%+-]+@[a-z0-9-]+\\.[a-z]+$';

const REGEX_PRESETS: readonly RegexPreset[] = [
  {
    id: 'safe-email',
    label: 'Safe Email',
    testId: 'sec-regex-preset-safe-email',
    pattern: SAFE_EMAIL_PATTERN,
    input: 'test@example.com',
  },
  {
    id: 'redos-demo',
    label: 'ReDoS Demo Pattern',
    testId: 'sec-regex-preset-redos',
    pattern: '^(a+)+$',
    input: 'aaaaaaaaaaaaaaaaaaaa!',
  },
];

@Component({
  selector: 'app-security-regex-card',
  imports: [FormsModule, DemoCardComponent, DemoStatusBannerComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-primary/30 text-primary font-bold"
          >ReDoS Protection</span
        >
      </ng-container>

      <div class="space-y-6">
        <div class="space-y-2">
          <span class="text-[10px] text-text-muted uppercase font-black tracking-widest block">
            Quick Presets
          </span>
          <div class="flex flex-wrap gap-2" data-testid="sec-regex-presets">
            @for (preset of regexPresets; track preset.id) {
              <button
                type="button"
                class="btn btn-sm btn-outline border-base-content/20 hover:border-primary/50 font-bold"
                [attr.data-testid]="preset.testId"
                (click)="applyRegexPreset(preset)"
              >
                {{ preset.label }}
              </button>
            }
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div class="space-y-2">
            <label for="sec-regex-pattern">Pattern</label>
            <input
              id="sec-regex-pattern"
              type="text"
              [(ngModel)]="regexPattern"
              placeholder="Pattern"
              class="demo-input w-full font-mono text-xs"
            />
          </div>
          <div class="space-y-2">
            <label for="sec-regex-input">Test Input</label>
            <input
              id="sec-regex-input"
              type="text"
              [(ngModel)]="regexInput"
              placeholder="Test input"
              class="demo-input w-full"
            />
          </div>
        </div>
        <div class="flex gap-4">
          <button
            type="button"
            (click)="testRegex()"
            [disabled]="regexStatus() === 'running'"
            class="btn btn-primary flex-1"
          >
            @if (regexStatus() === 'running') {
              <span class="spinner"></span>
            }
            Run Safe Test
          </button>
          <button type="button" (click)="analyzePattern()" class="btn btn-secondary flex-1">
            Analyze Pattern
          </button>
        </div>
        <app-demo-status-banner
          [tone]="regexTone()"
          [message]="regexResult() ?? ''"
          [meta]="regexMeta()"
          testId="regex-status-banner"
        />
      </div>
    </app-demo-card>
  `,
})
export class RegexSecurityCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.regexSecurity;
  private readonly regexService = inject(RegexSecurityService);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly regexPresets = REGEX_PRESETS;
  readonly regexPattern = signal(SAFE_EMAIL_PATTERN);
  readonly regexInput = signal('test@example.com');
  readonly regexStatus = signal<'idle' | 'running' | 'done' | 'error'>('idle');
  readonly regexTone = signal<DemoBannerTone>('info');
  readonly regexResult = signal<string | null>(null);
  readonly regexTime = signal<number | null>(null);
  protected readonly regexMeta = computed(() =>
    this.regexTime() !== null ? `${this.regexTime()}ms` : '',
  );

  applyRegexPreset(preset: RegexPreset): void {
    this.regexPattern.set(preset.pattern);
    this.regexInput.set(preset.input);
    this.regexResult.set(null);
    this.regexTime.set(null);
    this.regexStatus.set('idle');
    this.regexTone.set('info');
  }

  async testRegex(): Promise<void> {
    this.regexStatus.set('running');
    this.regexResult.set(null);
    this.regexTime.set(null);
    this.logService?.log('Regex', `Testing pattern: ${this.regexPattern()}`);

    const result = await this.regexService.testRegex(this.regexPattern(), this.regexInput());

    this.regexTime.set(Math.round(result.executionTime * 100) / 100);

    if (result.error) {
      this.regexStatus.set('error');
      this.regexTone.set('error');
      this.regexResult.set(`Error: ${result.error}`);
      this.logService?.log('Regex', `Test failed: ${result.error}`, 'error');
    } else {
      this.regexStatus.set('done');
      this.regexTone.set(result.match ? 'success' : 'info');
      this.regexResult.set(result.match ? 'Match found' : 'No match');
      this.logService?.log(
        'Regex',
        `Test complete: ${result.match ? 'Match' : 'No match'}`,
        'success',
      );
    }
  }

  async analyzePattern(): Promise<void> {
    this.regexTime.set(null);
    this.logService?.log('Regex', 'Analyzing pattern complexity...');
    const analysis = await this.regexService.analyzePatternSecurity(this.regexPattern());

    this.regexResult.set(
      `Complexity: ${analysis.complexity} | Risk: ${analysis.risk.toUpperCase()}`,
    );
    this.regexStatus.set('done');
    this.regexTone.set(
      analysis.warnings.length > 0 || analysis.risk !== 'low' ? 'warning' : 'info',
    );

    if (analysis.warnings.length > 0) {
      this.logService?.log('Regex', `Warnings found: ${analysis.warnings.join(', ')}`, 'error');
    } else {
      this.logService?.log(
        'Regex',
        'Pattern analysis: No immediate ReDoS risks detected.',
        'success',
      );
    }
  }
}
