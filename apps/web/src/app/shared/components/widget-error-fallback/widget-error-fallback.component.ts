import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { mapFriendlyError } from '../../utils/friendly-error';
import { PAGE_RELOAD_FN, reloadDocument } from '../../utils/page-reload';

export type WidgetErrorPreset = 'chunk-load';

@Component({
  selector: 'app-widget-error-fallback',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <div
      role="alert"
      class="bg-error/10 border border-error/25 rounded-2xl flex flex-col gap-3 text-base-content"
      [class.p-5]="compact()"
      [class.p-6]="!compact()"
    >
      <div class="flex items-start gap-3">
        <span
          class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-error/15 text-error text-lg"
          aria-hidden="true"
        >
          ⚠️
        </span>
        <div class="min-w-0 flex-1 flex flex-col gap-1">
          @if (widgetName(); as contextLabel) {
            <span class="text-[11px] font-black uppercase tracking-widest text-error/90">
              {{ contextLabel }}
            </span>
          }
          <h3 class="text-base sm:text-lg font-bold text-base-content m-0 leading-snug">
            {{ resolvedTitle() }}
          </h3>
          <p class="text-sm text-base-content/80 m-0 leading-relaxed">
            {{ friendly().message }}
          </p>
        </div>
      </div>

      @if (friendly().technicalDetails; as details) {
        <details
          class="rounded-xl bg-base-300/60 border border-base-content/10 px-3.5 py-2 text-xs text-base-content/80"
        >
          <summary
            class="cursor-pointer select-none font-semibold text-base-content/80 hover:text-base-content rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Technical details
          </summary>
          <code
            class="mt-2 block break-words rounded-lg bg-base-100/70 px-2.5 py-2 font-mono text-xs text-base-content/90"
            >{{ details }}</code
          >
        </details>
      }

      <div class="mt-1 flex flex-wrap items-center gap-3">
        @if (homeLink(); as targetLink) {
          <a
            [routerLink]="targetLink"
            (click)="homeClick.emit()"
            class="btn btn-sm btn-outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {{ homeLabel() }}
          </a>
        }
        <button
          type="button"
          (click)="retry.emit()"
          class="btn btn-sm btn-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          Retry
        </button>
        @if (isReloadVisible()) {
          <button
            type="button"
            (click)="onReloadPage()"
            class="btn btn-sm btn-outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {{ reloadLabel() }}
          </button>
        }
      </div>
    </div>
  `,
})
export class WidgetErrorFallbackComponent {
  readonly error = input<unknown>();
  readonly preset = input<WidgetErrorPreset | undefined>(undefined);
  readonly fallbackTitle = input<string | undefined>(undefined);
  readonly widgetName = input<string | undefined>(undefined);
  readonly homeLink = input<string | null>(null);
  readonly homeLabel = input<string>('Back to Home');
  readonly showReload = input<boolean>(false);
  readonly reloadLabel = input<string>('Reload Page');
  readonly compact = input<boolean>(false);

  readonly retry = output<void>();
  readonly homeClick = output<void>();
  readonly reloadPage = output<void>();

  private readonly document = inject(DOCUMENT);
  private readonly pageReload = inject(PAGE_RELOAD_FN, { optional: true });

  protected readonly isReloadVisible = computed(
    () => this.showReload() || this.preset() === 'chunk-load',
  );

  protected readonly friendly = computed(() => {
    const rawError = this.error();
    if (rawError === undefined && this.preset() === 'chunk-load') {
      const mapped = mapFriendlyError({ name: 'ChunkLoadError' });
      return { ...mapped, technicalDetails: null };
    }
    return mapFriendlyError(rawError);
  });

  protected readonly resolvedTitle = computed(() => {
    const mapped = this.friendly();
    if (mapped.kind === 'unknown') {
      const customFallback = this.fallbackTitle();
      if (customFallback) {
        return customFallback;
      }
    }
    return mapped.title;
  });

  protected onReloadPage(): void {
    this.reloadPage.emit();
    reloadDocument(this.document, this.pageReload);
  }
}
