import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { AnalyticsService } from '../../../core/services/analytics.service';

const SITE_BASE_URL = 'https://gaspar1992.github.io/angular-helpers';

@Component({
  selector: 'app-share-actions',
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
        [attr.aria-label]="'Share on LinkedIn: ' + title()"
        [attr.title]="'Share on LinkedIn: ' + title()"
        data-testid="share-linkedin"
      >
        @if (iconOnlyBelowXl()) {
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="xl:hidden"
            aria-hidden="true"
            data-testid="share-linkedin-icon"
          >
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            <polyline points="15 3 21 3 21 9" />
            <line x1="10" x2="21" y1="14" y2="3" />
          </svg>
          <span class="hidden xl:inline">{{ compact() ? 'Share' : 'Share on LinkedIn' }}</span>
          <span
            aria-hidden="true"
            class="hidden xl:inline"
            [class.text-[10px]]="compact()"
            [class.text-xs]="!compact()"
            [class.opacity-75]="linkedInVariant() !== 'primary'"
            >↗</span
          >
        } @else {
          <span>{{ compact() ? 'Share' : 'Share on LinkedIn' }}</span>
          <span
            aria-hidden="true"
            [class.text-[10px]]="compact()"
            [class.text-xs]="!compact()"
            [class.opacity-75]="linkedInVariant() !== 'primary'"
            >↗</span
          >
        }
      </a>
      <button
        type="button"
        (click)="copyLink()"
        [class]="copyButtonClass()"
        [attr.aria-label]="copyAriaLabel()"
        [attr.title]="copyAriaLabel()"
        data-testid="share-copy-link"
      >
        @if (iconOnlyBelowXl()) {
          @if (copied()) {
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
              class="xl:hidden"
              aria-hidden="true"
              data-testid="share-copied-icon"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
          } @else {
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
              class="xl:hidden"
              aria-hidden="true"
              data-testid="share-copy-icon"
            >
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
          }
          <span class="hidden xl:inline">{{
            copied() ? (compact() ? 'Copied!' : 'Link copied!') : 'Copy link'
          }}</span>
        } @else {
          {{ copied() ? (compact() ? 'Copied!' : 'Link copied!') : 'Copy link' }}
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
  readonly iconOnlyBelowXl = input<boolean>(false);
  readonly linkedInVariant = input<'default' | 'primary'>('default');
  readonly utmCampaign = input<string>('');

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

  readonly copyAriaLabel = computed(() => {
    const subj = this.subject().trim() || 'page';
    const capitalized = subj.charAt(0).toUpperCase() + subj.slice(1);
    return this.copied()
      ? `Link copied! ${capitalized} URL copied to clipboard`
      : `Copy link to this ${subj}`;
  });

  protected readonly linkedInClass = computed(() => {
    if (this.compact()) {
      const sizing = this.iconOnlyBelowXl()
        ? 'justify-center w-7 h-7 p-0 xl:w-auto xl:h-auto xl:px-2.5 xl:py-1'
        : 'px-2.5 py-1';
      return `inline-flex items-center gap-1 ${sizing} rounded-full text-xs font-semibold bg-base-200/80 border border-border-control text-base-content/85 hover:border-primary hover:text-primary no-underline transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2`;
    }
    if (this.linkedInVariant() === 'primary') {
      return 'btn btn-primary btn-sm font-bold no-underline gap-1.5';
    }
    return 'btn btn-sm bg-base-200 border border-border-control text-base-content hover:border-primary hover:text-primary no-underline font-bold gap-1.5';
  });

  protected readonly copyButtonClass = computed(() => {
    if (this.compact()) {
      const sizing = this.iconOnlyBelowXl()
        ? 'justify-center w-7 h-7 p-0 xl:w-auto xl:h-auto xl:px-2.5 xl:py-1'
        : 'px-2.5 py-1';
      return `inline-flex items-center gap-1 ${sizing} rounded-full text-xs font-semibold bg-base-200/80 border border-border-control text-base-content/85 hover:border-primary hover:text-primary transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2`;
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
          const capitalized = subj.charAt(0).toUpperCase() + subj.slice(1);
          this.liveAnnouncer.announce(`${capitalized} link copied to clipboard.`);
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
