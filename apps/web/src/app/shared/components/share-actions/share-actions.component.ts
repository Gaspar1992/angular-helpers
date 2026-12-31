import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { injectClipboard } from '@angular-helpers/browser-web-apis/clipboard';
import { AnalyticsService } from '../../../core/services/analytics.service';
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

@Component({
  selector: 'app-share-actions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ExternalLinkIconComponent],
  template: `
    <div
      [class]="
        layout() === 'menu'
          ? 'flex flex-col gap-1'
          : 'inline-flex flex-wrap items-center ' + (compact() ? 'gap-1.5' : 'gap-2')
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
        data-testid="share-linkedin"
      >
        <span>{{ linkedInLabel() }}</span>
        <app-external-link-icon
          [size]="compact() && layout() !== 'menu' ? 11 : 12"
          [class.opacity-75]="linkedInVariant() !== 'primary'"
        />
      </a>
      <button
        type="button"
        (click)="copyLink()"
        [class]="copyButtonClass()"
        [attr.role]="layout() === 'menu' ? 'menuitem' : null"
        [attr.tabindex]="layout() === 'menu' ? -1 : null"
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
  readonly layout = input<'row' | 'menu'>('row');
  readonly linkedInVariant = input<'default' | 'primary'>('default');
  readonly utmCampaign = input<string>('');
  readonly locale = input<'en' | 'es'>('en');
  readonly actionCompleted = output<'linkedin' | 'copy'>();

  private readonly clipboard = injectClipboard({ legacy: true, copiedDuring: 2000 });
  readonly copyFailed = signal(false);
  readonly copied = computed(() => this.clipboard.copied() && !this.copyFailed());

  private readonly router = inject(Router, { optional: true });
  private readonly analytics = inject(AnalyticsService);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly destroyRef = inject(DestroyRef);
  private failureResetTimer: ReturnType<typeof setTimeout> | null = null;
  private isDestroyed = false;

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
    if (this.locale() === 'es') {
      const rawSubj = this.subject().trim();
      const subj = !rawSubj || rawSubj === 'page' ? 'página' : rawSubj;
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

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.isDestroyed = true;
      this.clearFailureResetTimer();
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
    this.actionCompleted.emit('linkedin');
  }

  copyLink(): void {
    const targetUrl = this.canonicalUrl();
    if (!targetUrl || !this.clipboard.isSupported()) return;

    void this.clipboard.writeText(targetUrl).then((ok) => {
      if (this.isDestroyed) return;
      const subj = this.subject().trim() || 'page';
      if (ok) {
        this.clearFailureResetTimer();
        this.copyFailed.set(false);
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
        this.actionCompleted.emit('copy');
        return;
      }

      this.showCopyFailure();
      if (this.locale() === 'es') {
        const esSubj = subj === 'page' ? 'página' : subj;
        this.liveAnnouncer.announce(`Error al copiar el enlace de ${esSubj} al portapapeles.`);
      } else {
        this.liveAnnouncer.announce(`Failed to copy ${subj} link to clipboard.`);
      }
    });
  }

  private showCopyFailure(): void {
    this.clearFailureResetTimer();
    this.copyFailed.set(true);
    this.failureResetTimer = setTimeout(() => {
      this.copyFailed.set(false);
      this.failureResetTimer = null;
    }, 2000);
  }

  private clearFailureResetTimer(): void {
    if (this.failureResetTimer !== null) {
      clearTimeout(this.failureResetTimer);
      this.failureResetTimer = null;
    }
  }
}
