import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  FocusHandoffDirective,
  type FocusHandoffTarget,
} from '../../shared/directives/focus-handoff.directive';

export type DemoBannerTone = 'info' | 'success' | 'warning' | 'error';

const TONE_CONTAINER_CLASSES: Record<DemoBannerTone, string> = {
  info: 'bg-info/10 border-info/30 text-base-content',
  success: 'bg-success/10 border-success/30 text-base-content',
  warning: 'bg-warning/10 border-warning/35 text-base-content',
  error: 'bg-error/10 border-error/35 text-base-content',
};

const TONE_ACCENT_CLASSES: Record<DemoBannerTone, string> = {
  info: 'text-info',
  success: 'text-success',
  warning: 'text-warning',
  error: 'text-error',
};

const TONE_ICONS: Record<DemoBannerTone, string> = {
  info: 'ℹ️',
  success: '✓',
  warning: '⚠️',
  error: '✕',
};

@Component({
  selector: 'app-demo-status-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FocusHandoffDirective],
  template: `
    <div
      class="demo-status-banner rounded-xl border px-4 py-3 text-xs flex items-start justify-between gap-3"
      [class]="containerClass()"
      [attr.role]="ariaRole()"
      [attr.aria-live]="ariaLive()"
      [attr.data-testid]="testId() || null"
    >
      <div class="flex items-start gap-2.5 min-w-0 flex-1">
        <span
          class="font-black text-sm leading-5 shrink-0"
          [class]="accentClass()"
          aria-hidden="true"
        >
          {{ icon() }}
        </span>
        <div class="min-w-0 flex-1 space-y-0.5">
          @if (title()) {
            <p class="m-0 font-bold text-xs tracking-wide" [class]="accentClass()">
              {{ title() }}
            </p>
          }
          <p class="m-0 text-xs text-base-content/90 leading-relaxed break-words">
            {{ message() }}
          </p>
        </div>
      </div>

      @if (retryLabel() || dismissible()) {
        <div class="flex items-center gap-1.5 shrink-0">
          @if (retryLabel()) {
            <button
              type="button"
              class="btn btn-xs btn-outline font-bold"
              [disabled]="retryDisabled()"
              (click)="retry.emit()"
            >
              {{ retryLabel() }}
            </button>
          }
          @if (dismissible()) {
            <button
              type="button"
              class="btn btn-xs btn-ghost btn-square"
              aria-label="Dismiss message"
              [appFocusHandoff]="dismissFocusTarget()"
              [appFocusHandoffContainer]="dismissContainerSelectors"
              appFocusHandoffFallback="#main-content"
              (click)="dismiss.emit()"
            >
              <span aria-hidden="true">✕</span>
            </button>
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

      .demo-status-banner {
        animation: fade-in-up 200ms cubic-bezier(0.16, 1, 0.3, 1);
      }

      @media (prefers-reduced-motion: reduce) {
        .demo-status-banner {
          animation: none;
        }
      }
    `,
  ],
})
export class DemoStatusBannerComponent {
  readonly tone = input<DemoBannerTone>('info');
  readonly title = input<string>('');
  readonly message = input.required<string>();
  readonly dismissible = input<boolean>(false);
  readonly retryLabel = input<string>('');
  readonly retryDisabled = input<boolean>(false);
  readonly testId = input<string>('');
  readonly dismissFocusTarget = input<FocusHandoffTarget>(null);

  readonly dismiss = output<void>();
  readonly retry = output<void>();

  protected readonly dismissContainerSelectors: readonly string[] = [
    '[role="tabpanel"]',
    '.demo-viewer-card',
    '.card',
    'section',
  ];

  protected readonly ariaRole = computed(() => (this.tone() === 'error' ? 'alert' : 'status'));
  protected readonly ariaLive = computed(() => (this.tone() === 'error' ? 'assertive' : 'polite'));
  protected readonly containerClass = computed(() => TONE_CONTAINER_CLASSES[this.tone()]);
  protected readonly accentClass = computed(() => TONE_ACCENT_CLASSES[this.tone()]);
  protected readonly icon = computed(() => TONE_ICONS[this.tone()]);
}
