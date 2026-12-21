import { Component, input, output } from '@angular/core';
import type { DemoActionFeedback } from './format-browser-api-error';

@Component({
  selector: 'app-demo-action-feedback',
  styleUrls: ['../services/demo.styles.css'],
  template: `
    @if (feedback(); as fb) {
      <div
        [class]="fb.kind === 'error' ? 'feedback feedback-error' : 'feedback feedback-info'"
        [attr.role]="fb.kind === 'error' ? 'alert' : 'status'"
        [attr.aria-live]="fb.kind === 'error' ? null : 'polite'"
      >
        <span class="text-lg shrink-0" aria-hidden="true">
          {{ fb.kind === 'error' ? '⚠️' : 'ℹ️' }}
        </span>
        <div class="flex-1 min-w-0 space-y-0.5">
          <p class="m-0 font-bold">{{ fb.message }}</p>
          @if (fb.guidance) {
            <p class="m-0 text-xs font-medium opacity-90">{{ fb.guidance }}</p>
          }
        </div>
        @if (dismissible()) {
          <button
            type="button"
            class="btn btn-xs btn-secondary shrink-0"
            (click)="dismissed.emit()"
            aria-label="Dismiss message"
          >
            ✕
          </button>
        }
      </div>
    }
  `,
})
export class DemoActionFeedbackComponent {
  readonly feedback = input<DemoActionFeedback | null>(null);
  readonly dismissible = input(true);
  readonly dismissed = output<void>();
}
