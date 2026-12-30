import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-demo-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div [class]="layout() === 'inline' ? 'flex items-center gap-3' : 'flex flex-col gap-2'">
      @if (valueText()) {
        <div class="flex items-center justify-between gap-2">
          <label [attr.for]="fieldId()" class="demo-field__label" [class]="labelClass()">
            {{ label() }}
          </label>
          <span
            class="text-[10px] font-black uppercase tracking-widest text-base-content font-mono"
            [class]="valueClass()"
          >
            {{ valueText() }}
          </span>
        </div>
      } @else {
        <label [attr.for]="fieldId()" class="demo-field__label" [class]="labelClass()">
          {{ label() }}
        </label>
      }

      <ng-content />

      @if (status()) {
        <p
          [id]="statusId()"
          role="status"
          aria-live="polite"
          class="text-[11px] text-info font-black uppercase tracking-widest mt-1 flex items-center gap-2 m-0"
          [attr.data-testid]="statusTestId() || null"
        >
          <span class="demo-field__spinner" aria-hidden="true"></span>
          {{ status() }}
        </p>
      }

      @if (hasError()) {
        <div [id]="errorId()" role="alert" class="space-y-1">
          @for (err of errors(); track err) {
            <p
              class="text-[11px] text-error font-black uppercase tracking-widest mt-1 flex items-center gap-2 m-0"
              [attr.data-testid]="errorTestId() || null"
            >
              <span class="w-1.5 h-1.5 rounded-full bg-error shrink-0" aria-hidden="true"></span>
              {{ err }}
            </p>
          }
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .demo-field__label {
        display: block;
        font-size: 0.75rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--ah-text-secondary);
        margin: 0;
        transition: color 200ms ease;
      }

      .demo-field__spinner {
        width: 0.75rem;
        height: 0.75rem;
        border: 2px solid currentColor;
        border-top-color: transparent;
        border-radius: 9999px;
        animation: demo-field-spin 0.6s cubic-bezier(0.4, 0, 0.2, 1) infinite;
      }

      @keyframes demo-field-spin {
        to {
          transform: rotate(360deg);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .demo-field__label {
          transition: none;
        }

        .demo-field__spinner {
          animation: none;
        }
      }
    `,
  ],
})
export class DemoFieldComponent {
  readonly fieldId = input.required<string>();
  readonly label = input.required<string>();
  readonly valueText = input<string>('');
  readonly valueClass = input<string>('');
  readonly layout = input<'stack' | 'inline'>('stack');
  readonly labelClass = input<string>('');
  readonly status = input<string>('');
  readonly statusTestId = input<string>('');
  readonly errors = input<readonly string[]>([]);
  readonly errorTestId = input<string>('');
  readonly hintId = input<string>('');

  readonly errorId = computed(() => `${this.fieldId()}-error`);
  readonly statusId = computed(() => `${this.fieldId()}-status`);
  readonly hasError = computed(() => this.errors().length > 0);
  readonly describedBy = computed(() => {
    const ids: string[] = [];
    const hintId = this.hintId().trim();
    if (hintId) {
      ids.push(hintId);
    }
    if (this.status()) {
      ids.push(this.statusId());
    }
    if (this.hasError()) {
      ids.push(this.errorId());
    }
    return ids.length > 0 ? ids.join(' ') : null;
  });
}
