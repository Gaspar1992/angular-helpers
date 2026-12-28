import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { AnalyticsService } from '../../../core/services/analytics.service';

const SITE_BASE_URL = 'https://gaspar1992.github.io/angular-helpers';

@Component({
  selector: 'app-share-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="inline-flex flex-wrap items-center"
      [class.gap-1.5]="compact()"
      [class.gap-2]="!compact()"
    >
      <a
        [href]="linkedInShareUrl()"
        target="_blank"
        rel="noopener noreferrer"
        (click)="onLinkedInShareClick()"
        [class]="linkedInClass()"
        [attr.aria-label]="linkedInAriaLabel()"
        data-testid="share-linkedin"
      >
        <span>{{ linkedInLabel() }}</span>
        <span
          aria-hidden="true"
          [class.text-[10px]]="compact()"
          [class.text-xs]="!compact()"
          [class.opacity-75]="linkedInVariant() !== 'primary'"
          >↗</span
        >
      </a>
      <button
        type="button"
        (click)="copyLink()"
        [class]="copyButtonClass()"
        [attr.aria-label]="copyAriaLabel()"
        data-testid="share-copy-link"
      >
        {{ copyButtonLabel() }}
      </button>
    </div>
  `,
})
export class ShareActionsComponent {
  readonly title = input.required<string>();
  readonly url = input<string>('');
  readonly subject = input<string>('page');
  readonly compact = input<boolean>(false);
  readonly linkedInVariant = input<'default' | 'primary'>('default');
  readonly utmCampaign = input<string>('');
  readonly locale = input<'en' | 'es'>('en');

  readonly copied = signal(false);

  private readonly router = inject(Router, { optional: true });
  private readonly analytics = inject(AnalyticsService);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly destroyRef = inject(DestroyRef);
  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  readonly canonicalUrl = computed(() => {
    const raw = this.url().trim() || this.router?.url || '';
    if (/^https?:\/\//i.test(raw)) {
      return raw.replace(/\/+$/, '');
    }
    const cleanPath = raw.split(/[?#]/, 1)[0].replace(/\/+$/, '');
    if (!cleanPath) {
      return SITE_BASE_URL;
    }
    const normalizedPath = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
    return `${SITE_BASE_URL}${normalizedPath}`;
  });

  readonly linkedInShareUrl = computed(() => {
    const targetUrl = this.canonicalUrl();
    if (!targetUrl) return '';
    const campaign = this.utmCampaign().trim();
    if (campaign) {
      const shareTarget = new URL(targetUrl);
      shareTarget.searchParams.set('utm_source', 'linkedin');
      shareTarget.searchParams.set('utm_medium', 'social');
      shareTarget.searchParams.set('utm_campaign', campaign);
      return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareTarget.toString())}`;
    }
    return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(targetUrl)}`;
  });

  readonly linkedInLabel = computed(() => {
    if (this.locale() === 'es') {
      return this.compact() ? 'Compartir' : 'Compartir en LinkedIn';
    }
    return this.compact() ? 'Share' : 'Share on LinkedIn';
  });

  readonly linkedInAriaLabel = computed(() =>
    this.locale() === 'es'
      ? `Compartir en LinkedIn: ${this.title()}`
      : `Share on LinkedIn: ${this.title()}`,
  );

  readonly copyButtonLabel = computed(() => {
    if (this.locale() === 'es') {
      return this.copied() ? (this.compact() ? '¡Copiado!' : '¡Enlace copiado!') : 'Copiar enlace';
    }
    return this.copied() ? (this.compact() ? 'Copied!' : 'Link copied!') : 'Copy link';
  });

  readonly copyAriaLabel = computed(() => {
    if (this.locale() === 'es') {
      const rawSubj = this.subject().trim();
      const subj = !rawSubj || rawSubj === 'page' ? 'página' : rawSubj;
      return this.copied()
        ? `¡Enlace copiado! URL de ${subj} copiada al portapapeles`
        : `Copiar enlace de esta ${subj}`;
    }
    const subj = this.subject().trim() || 'page';
    const capitalized = subj.charAt(0).toUpperCase() + subj.slice(1);
    return this.copied()
      ? `Link copied! ${capitalized} URL copied to clipboard`
      : `Copy link to this ${subj}`;
  });

  protected readonly linkedInClass = computed(() => {
    if (this.compact()) {
      return 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-base-200/80 border border-border-control text-base-content/85 hover:border-primary hover:text-primary no-underline transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2';
    }
    if (this.linkedInVariant() === 'primary') {
      return 'btn btn-primary btn-sm font-bold no-underline gap-1.5';
    }
    return 'btn btn-sm bg-base-200 border border-border-control text-base-content hover:border-primary hover:text-primary no-underline font-bold gap-1.5';
  });

  protected readonly copyButtonClass = computed(() => {
    if (this.compact()) {
      return 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-base-200/80 border border-border-control text-base-content/85 hover:border-primary hover:text-primary transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2';
    }
    return 'btn btn-sm bg-base-200 border border-border-control text-base-content hover:border-primary hover:text-primary font-bold';
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.copyResetTimer !== null) {
        clearTimeout(this.copyResetTimer);
      }
    });
  }

  protected onLinkedInShareClick(): void {
    const props: Record<string, string> = {
      channel: 'linkedin',
      title: this.title(),
      subject: this.subject().trim() || 'page',
      url: this.canonicalUrl(),
    };
    const campaign = this.utmCampaign().trim();
    if (campaign) {
      props['campaign'] = campaign;
    }
    this.analytics.trackEvent('share_linkedin', props);
  }

  copyLink(): void {
    const targetUrl = this.canonicalUrl();
    if (!targetUrl) return;

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(targetUrl)
        .then(() => {
          this.copied.set(true);
          const subj = this.subject().trim() || 'page';
          this.analytics.trackEvent('share_copy_link', {
            channel: 'copy_link',
            title: this.title(),
            subject: subj,
            url: targetUrl,
          });
          if (this.locale() === 'es') {
            const esSubj = subj === 'page' ? 'página' : subj;
            this.liveAnnouncer.announce(`Enlace de ${esSubj} copiado al portapapeles.`);
          } else {
            const capitalized = subj.charAt(0).toUpperCase() + subj.slice(1);
            this.liveAnnouncer.announce(`${capitalized} link copied to clipboard.`);
          }
          if (this.copyResetTimer !== null) {
            clearTimeout(this.copyResetTimer);
          }
          this.copyResetTimer = setTimeout(() => {
            this.copied.set(false);
            this.copyResetTimer = null;
          }, 2000);
        })
        .catch(() => undefined);
    }
  }
}
