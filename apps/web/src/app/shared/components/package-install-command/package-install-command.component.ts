import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import type { AppLocale } from '../../../core/services/locale.service';
import { PackageManagerService } from '../../../core/services/package-manager.service';
import { injectPackageInstallCopy } from '../../utils/package-install-copy';

export type PackageInstallCommandVariant = 'card' | 'button';

@Component({
  selector: 'app-package-install-command',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'block w-full min-w-0 max-w-full',
  },
  template: `
    @if (variant() === 'button') {
      <button
        type="button"
        [attr.data-testid]="buttonTestId()"
        class="flex items-start justify-between gap-2.5 w-full min-h-11 sm:min-h-8 max-w-full rounded-xl border border-border-control bg-primary/10 px-3 py-2 text-left font-mono text-[11px] sm:text-xs text-primary hover:border-primary hover:bg-primary/15 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
        [class.text-success]="copied()"
        [class.border-border-control-success]="copied()"
        [class.bg-success/10]="copied()"
        [class.text-error]="copyFailed()"
        [class.border-border-control-error]="copyFailed()"
        [class.bg-error/10]="copyFailed()"
        [attr.title]="command()"
        (click)="copy()"
      >
        <code
          [attr.data-testid]="commandTestId()"
          class="block min-w-0 flex-1 whitespace-normal break-words leading-snug"
        >
          {{ command() }}
        </code>
        <span
          class="inline-flex items-center gap-1 shrink-0 pt-0.5 text-[10px] font-sans font-bold uppercase tracking-wider"
        >
          @if (copied()) {
            <svg
              aria-hidden="true"
              class="w-3.5 h-3.5"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            <span>{{ copiedLabel() }}</span>
          } @else if (copyFailed()) {
            <svg
              aria-hidden="true"
              class="w-3.5 h-3.5"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
            <span>{{ copyFailedLabel() }}</span>
          } @else {
            <svg
              aria-hidden="true"
              class="w-3.5 h-3.5"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              viewBox="0 0 24 24"
            >
              <rect height="13" rx="2" width="13" x="9" y="9" />
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
            </svg>
            <span>{{ copyLabel() }}</span>
          }
        </span>
      </button>
    } @else {
      <div
        class="flex items-start justify-between gap-2.5 rounded-xl border border-base-300 bg-base-100 p-2.5 sm:p-3 min-w-0 max-w-full"
      >
        <code
          [attr.data-testid]="commandTestId()"
          class="block min-w-0 flex-1 whitespace-normal break-words leading-snug select-all font-mono text-[11px] sm:text-xs text-base-content/85 pt-0.5 sm:pt-1"
          [title]="command()"
        >
          {{ command() }}
        </code>
        <button
          type="button"
          [attr.data-testid]="buttonTestId()"
          class="inline-flex items-center justify-center min-h-11 sm:min-h-8 px-2.5 py-1 rounded-lg border border-border-control bg-base-content/5 hover:border-primary hover:bg-base-content/10 text-xs font-bold text-base-content/85 hover:text-base-content shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1"
          [class.text-success]="copied()"
          [class.border-border-control-success]="copied()"
          [class.text-error]="copyFailed()"
          [class.border-border-control-error]="copyFailed()"
          [class.bg-error/10]="copyFailed()"
          [attr.aria-label]="ariaLabel()"
          (click)="copy()"
        >
          {{ copied() ? copiedLabel() : copyFailed() ? copyFailedLabel() : copyLabel() }}
        </button>
      </div>
    }
  `,
})
export class PackageInstallCommandComponent {
  readonly npmPackage = input.required<string>();
  readonly packageLabel = input<string | undefined>(undefined);
  readonly variant = input<PackageInstallCommandVariant>('card');
  readonly locale = input<AppLocale>('en');
  readonly commandTestId = input<string>('package-install-cmd');
  readonly buttonTestId = input<string>('package-copy-btn');
  readonly resetMs = input<number>(1800);
  readonly analyticsSource = input<string | undefined>(undefined);

  private readonly pmService = inject(PackageManagerService);
  private readonly installCopy = injectPackageInstallCopy({
    resetMs: this.resetMs,
    analyticsSource: this.analyticsSource,
    legacy: true,
  });

  protected readonly copied = this.installCopy.copied;
  protected readonly copyFailed = this.installCopy.copyFailed;
  protected readonly command = computed(() => this.pmService.getInstallCommand(this.npmPackage()));
  protected readonly copyLabel = computed(() => (this.locale() === 'es' ? 'Copiar' : 'Copy'));
  protected readonly copiedLabel = computed(() => (this.locale() === 'es' ? 'Copiado' : 'Copied!'));
  protected readonly copyFailedLabel = computed(() =>
    this.locale() === 'es' ? 'Error al copiar' : 'Copy failed',
  );
  protected readonly ariaLabel = computed(() => {
    const pkg = this.npmPackage();
    if (this.locale() === 'es') {
      if (this.copied()) {
        return `Comando de instalación copiado para ${pkg}`;
      }
      if (this.copyFailed()) {
        return `No se pudo copiar el comando de instalación para ${pkg}`;
      }
      return `Copiar comando de instalación para ${pkg}`;
    }
    if (this.copied()) {
      return `Install command copied for ${pkg}`;
    }
    if (this.copyFailed()) {
      return `Copy failed for ${pkg} install command`;
    }
    return `Copy install command for ${pkg}`;
  });

  constructor() {
    effect(() => {
      this.pmService.current();
      this.npmPackage();
      this.installCopy.reset();
    });
  }

  copy(): Promise<boolean> {
    const pkg = this.npmPackage();
    const label = this.packageLabel() ?? pkg;
    const isSpanish = this.locale() === 'es';
    return this.installCopy.copy({
      key: pkg,
      npmPackage: pkg,
      successAnnouncement: (pm) =>
        isSpanish
          ? `Comando de instalación de ${pm} copiado al portapapeles`
          : `Install command for ${label} copied to clipboard`,
      failureAnnouncement: (pm) =>
        isSpanish
          ? `No se pudo copiar el comando de instalación de ${pm} al portapapeles`
          : `Failed to copy install command for ${label} to clipboard`,
    });
  }
}
