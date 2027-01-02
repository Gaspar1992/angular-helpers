import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { AnalyticsService } from '../../../core/services/analytics.service';
import { LocaleService } from '../../../core/services/locale.service';
import { injectClipboardCopy } from '../../utils/clipboard-copy';
import { ExternalLinkIconComponent } from '../external-link-icon/external-link-icon.component';

const SITE_BASE_URL = 'https://gaspar1992.github.io/angular-helpers';
const TRACKING_PARAM_NAMES = new Set(['fbclid', 'gclid']);

function isTrackingParam(name: string): boolean {
  const normalized = name.toLowerCase();
  return normalized.startsWith('utm_') || TRACKING_PARAM_NAMES.has(normalized);
}

function sanitizeShareUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return SITE_BASE_URL;
  }

  let parsed: URL;
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      parsed = new URL(trimmed);
    } else {
      const relative = trimmed.replace(/^\/+/, '');
      parsed = new URL(relative, `${SITE_BASE_URL}/`);
    }
  } catch {
    return SITE_BASE_URL;
  }

  for (const key of Array.from(parsed.searchParams.keys())) {
    if (isTrackingParam(key)) {
      parsed.searchParams.delete(key);
    }
  }

  const cleanPathname = parsed.pathname.replace(/\/+$/, '');
  parsed.pathname = cleanPathname || '/';

  if (!cleanPathname && !parsed.search && !parsed.hash) {
    return parsed.origin;
  }

  return parsed.toString();
}

function toSpanishSubject(subject: string): string {
  const trimmed = subject.trim();
  if (!trimmed || trimmed === 'page') {
    return 'página';
  }
  if (trimmed === 'documentation page') {
    return 'página de documentación';
  }
  return trimmed;
}

@Component({
  selector: 'app-share-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ExternalLinkIconComponent],
  template: `
    <div
      [class]="
        layout() === 'menu'
          ? 'flex flex-col gap-1'
          : 'inline-flex flex-wrap items-center ' +
            (compact() || isIconOnly() ? 'gap-1.5' : 'gap-2')
      "
    >
      <a
        [href]="linkedInShareUrl()"
        target="_blank"
        rel="noopener noreferrer"
        (click)="onLinkedInShareClick()"
        [class]="linkedInClass()"
        [attr.role]="layout() === 'menu' ? 'menuitem' : null"
        [attr.tabindex]="layout() === 'menu' ? 0 : null"
        [attr.aria-label]="linkedInAriaLabel()"
        [attr.title]="isIconOnly() ? linkedInLabel() : null"
        data-testid="share-linkedin"
      >
        @if (!isIconOnly()) {
          <span>{{ linkedInLabel() }}</span>
        }
        <app-external-link-icon
          [size]="isIconOnly() ? 14 : compact() && layout() !== 'menu' ? 11 : 12"
          [class.opacity-75]="!isIconOnly() && linkedInVariant() !== 'primary'"
        />
      </a>
      <button
        type="button"
        (click)="copyLink()"
        [class]="copyButtonClass()"
        [attr.role]="layout() === 'menu' ? 'menuitem' : null"
        [attr.tabindex]="layout() === 'menu' ? -1 : null"
        [attr.aria-label]="copyAriaLabel()"
        [attr.title]="isIconOnly() ? copyButtonLabel() : null"
        data-testid="share-copy-link"
      >
        @if (isIconOnly()) {
          @if (copied()) {
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
              data-testid="share-copy-icon-copied"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
          } @else if (copyFailed()) {
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
              data-testid="share-copy-icon-failed"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          } @else {
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
              data-testid="share-copy-icon-link"
            >
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
          }
        } @else {
          {{ copyButtonLabel() }}
        }
      </button>
    </div>
  `,
})
export class ShareActionsComponent {
  readonly title = input.required<string>();
  readonly url = input<string>('');
  readonly subject = input<string>('page');
  readonly compact = input<boolean>(false);
  readonly iconOnly = input<boolean>(false);
  readonly layout = input<'row' | 'menu'>('row');
  readonly linkedInVariant = input<'default' | 'primary'>('default');
  readonly utmCampaign = input<string>('');
  readonly locale = input<'en' | 'es'>();
  readonly actionCompleted = output<'linkedin' | 'copy'>();

  protected readonly isIconOnly = computed(() => this.iconOnly() && this.layout() !== 'menu');

  private readonly clipboardCopy = injectClipboardCopy({ legacy: true, resetMs: 2000 });
  readonly copyFailed = this.clipboardCopy.copyFailed;
  readonly copied = this.clipboardCopy.copied;

  private readonly router = inject(Router, { optional: true });
  private readonly localeService = inject(LocaleService, { optional: true });
  private readonly analytics = inject(AnalyticsService);

  readonly effectiveLocale = computed<'en' | 'es'>(() => {
    const explicit = this.locale();
    if (explicit) {
      return explicit;
    }
    return this.localeService?.isSpanish() || this.localeService?.hasSpanishOrigin() ? 'es' : 'en';
  });

  private readonly routerUrl = this.router?.events
    ? toSignal(
        this.router.events.pipe(
          filter((event): event is NavigationEnd => event instanceof NavigationEnd),
          map((event) => event.urlAfterRedirects),
        ),
        { initialValue: this.router.url },
      )
    : computed(() => this.router?.url ?? '');

  readonly canonicalUrl = computed(() => {
    const raw = this.url().trim() || this.routerUrl();
    return sanitizeShareUrl(raw);
  });

  readonly linkedInShareUrl = computed(() => {
    const targetUrl = this.canonicalUrl();
    if (!targetUrl) return '';
    const campaign = this.utmCampaign().trim();
    const isSpanish = this.effectiveLocale() === 'es';
    if (campaign || isSpanish) {
      const shareTarget = new URL(targetUrl);
      if (campaign) {
        shareTarget.searchParams.set('utm_source', 'linkedin');
        shareTarget.searchParams.set('utm_medium', 'social');
        shareTarget.searchParams.set('utm_campaign', campaign);
      }
      if (isSpanish) {
        shareTarget.searchParams.set('utm_content', 'es');
      }
      return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareTarget.toString())}`;
    }
    return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(targetUrl)}`;
  });

  readonly linkedInLabel = computed(() => {
    if (this.effectiveLocale() === 'es') {
      return this.compact() ? 'Compartir' : 'Compartir en LinkedIn';
    }
    return this.compact() ? 'Share' : 'Share on LinkedIn';
  });

  readonly linkedInAriaLabel = computed(() =>
    this.effectiveLocale() === 'es'
      ? `Compartir en LinkedIn: ${this.title()}`
      : `Share on LinkedIn: ${this.title()}`,
  );

  readonly copyButtonLabel = computed(() => {
    if (this.effectiveLocale() === 'es') {
      if (this.copied()) {
        return this.compact() ? '¡Copiado!' : '¡Enlace copiado!';
      }
      if (this.copyFailed()) {
        return 'Error al copiar';
      }
      return 'Copiar enlace';
    }
    if (this.copied()) {
      return this.compact() ? 'Copied!' : 'Link copied!';
    }
    if (this.copyFailed()) {
      return 'Copy failed';
    }
    return 'Copy link';
  });

  readonly copyAriaLabel = computed(() => {
    if (this.effectiveLocale() === 'es') {
      const subj = toSpanishSubject(this.subject());
      if (this.copied()) {
        return `¡Enlace copiado! URL de ${subj} copiada al portapapeles`;
      }
      if (this.copyFailed()) {
        return `Error al copiar el enlace de esta ${subj}`;
      }
      return `Copiar enlace de esta ${subj}`;
    }
    const subj = this.subject().trim() || 'page';
    const capitalized = subj.charAt(0).toUpperCase() + subj.slice(1);
    if (this.copied()) {
      return `Link copied! ${capitalized} URL copied to clipboard`;
    }
    if (this.copyFailed()) {
      return `Copy failed. Could not copy link to this ${subj}`;
    }
    return `Copy link to this ${subj}`;
  });

  protected readonly linkedInClass = computed(() => {
    if (this.layout() === 'menu') {
      return 'flex w-full items-center justify-between gap-2 min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold text-base-content/90 hover:bg-base-content/5 hover:text-primary no-underline transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2';
    }
    if (this.isIconOnly()) {
      return 'inline-flex items-center justify-center w-8 h-8 rounded-full bg-base-200/80 border border-border-control text-base-content/85 hover:border-primary hover:text-primary no-underline transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2';
    }
    if (this.compact()) {
      return 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-base-200/80 border border-border-control text-base-content/85 hover:border-primary hover:text-primary no-underline transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2';
    }
    if (this.linkedInVariant() === 'primary') {
      return 'btn btn-primary btn-sm font-bold no-underline gap-1.5';
    }
    return 'btn btn-sm bg-base-200 border border-border-control text-base-content hover:border-primary hover:text-primary no-underline font-bold gap-1.5';
  });

  protected readonly copyButtonClass = computed(() => {
    if (this.layout() === 'menu') {
      const tone = this.copyFailed() ? 'text-error' : 'text-base-content/90';
      return `flex w-full items-center justify-between gap-2 min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold ${tone} hover:bg-base-content/5 hover:text-primary transition-colors whitespace-nowrap cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2`;
    }
    if (this.isIconOnly()) {
      const tone = this.copyFailed()
        ? 'border-error/40 text-error'
        : this.copied()
          ? 'border-primary text-primary'
          : 'border-border-control text-base-content/85';
      return `inline-flex items-center justify-center w-8 h-8 rounded-full bg-base-200/80 border ${tone} hover:border-primary hover:text-primary transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2`;
    }
    if (this.compact()) {
      const tone = this.copyFailed()
        ? 'border-error/40 text-error'
        : 'border-border-control text-base-content/85';
      return `inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-base-200/80 border ${tone} hover:border-primary hover:text-primary transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2`;
    }
    const tone = this.copyFailed()
      ? 'border-error/40 text-error'
      : 'border-border-control text-base-content';
    return `btn btn-sm bg-base-200 border ${tone} hover:border-primary hover:text-primary font-bold`;
  });

  protected onLinkedInShareClick(): void {
    const props: Record<string, string> = {
      channel: 'linkedin',
      locale: this.effectiveLocale(),
      title: this.title(),
      subject: this.subject().trim() || 'page',
      url: this.canonicalUrl(),
    };
    const campaign = this.utmCampaign().trim();
    if (campaign) {
      props['campaign'] = campaign;
    }
    this.analytics.trackEvent('share_linkedin', props);
    this.actionCompleted.emit('linkedin');
  }

  copyLink(): void {
    const targetUrl = this.canonicalUrl();
    if (!targetUrl) return;

    const subj = this.subject().trim() || 'page';
    const effectiveLocale = this.effectiveLocale();
    const isSpanish = effectiveLocale === 'es';
    const esSubj = toSpanishSubject(subj);
    const capitalized = subj.charAt(0).toUpperCase() + subj.slice(1);

    void this.clipboardCopy.copy({
      text: targetUrl,
      successAnnouncement: isSpanish
        ? `Enlace de ${esSubj} copiado al portapapeles.`
        : `${capitalized} link copied to clipboard.`,
      failureAnnouncement: isSpanish
        ? `Error al copiar el enlace de ${esSubj} al portapapeles.`
        : `Failed to copy ${subj} link to clipboard.`,
      onSuccess: () => {
        this.analytics.trackEvent('share_copy_link', {
          channel: 'copy_link',
          locale: effectiveLocale,
          title: this.title(),
          subject: subj,
          url: targetUrl,
        });
        this.actionCompleted.emit('copy');
      },
    });
  }
}
