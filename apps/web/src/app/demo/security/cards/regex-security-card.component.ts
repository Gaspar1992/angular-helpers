import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RegexSecurityService } from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { SECURITY_SNIPPETS } from '../security.snippets';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';

@Component({
  selector: 'app-security-regex-card',
  imports: [FormsModule, DemoCardComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-primary/30 text-primary font-bold"
          >ReDoS Protection</span
        >
      </ng-container>

      <div class="space-y-6">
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
        @if (regexResult()) {
          <div
            class="svc-result animate-in fade-in duration-300 flex items-center justify-between font-black"
            [class.text-success]="regexStatus() === 'done'"
            [class.text-error]="regexStatus() === 'error'"
          >
            <span class="tracking-tight">{{ regexResult() }}</span>
            @if (regexTime()) {
              <span class="text-[10px] text-text-muted font-black uppercase tracking-[0.2em]"
                >{{ regexTime() }}ms</span
              >
            }
          </div>
        }
      </div>
    </app-demo-card>
  `,
})
export class RegexSecurityCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.regexSecurity;
  private readonly regexService = inject(RegexSecurityService);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly regexPattern = signal('^([a-z0-9_\\.-]+)@([\\da-z\\.-]+)\\.([a-z\\.]{2,6})$');
  readonly regexInput = signal('test@example.com');
  readonly regexStatus = signal<'idle' | 'running' | 'done' | 'error'>('idle');
  readonly regexResult = signal<string | null>(null);
  readonly regexTime = signal<number | null>(null);

  async testRegex(): Promise<void> {
    this.regexStatus.set('running');
    this.regexResult.set(null);
    this.regexTime.set(null);
    this.logService?.log('Regex', `Testing pattern: ${this.regexPattern()}`);

    const result = await this.regexService.testRegex(this.regexPattern(), this.regexInput());

    this.regexTime.set(Math.round(result.executionTime * 100) / 100);

    if (result.error) {
      this.regexStatus.set('error');
      this.regexResult.set(`Error: ${result.error}`);
      this.logService?.log('Regex', `Test failed: ${result.error}`, 'error');
    } else {
      this.regexStatus.set('done');
      this.regexResult.set(result.match ? '✅ Match found' : '❌ No match');
      this.logService?.log(
        'Regex',
        `Test complete: ${result.match ? 'Match' : 'No match'}`,
        'success',
      );
    }
  }

  async analyzePattern(): Promise<void> {
    this.logService?.log('Regex', 'Analyzing pattern complexity...');
    const analysis = await this.regexService.analyzePatternSecurity(this.regexPattern());

    this.regexResult.set(
      `Complexity: ${analysis.complexity} | Risk: ${analysis.risk.toUpperCase()}`,
    );
    this.regexStatus.set('done');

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
