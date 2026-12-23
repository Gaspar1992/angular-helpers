import { isPlatformBrowser } from '@angular/common';
import {
  Component,
  Injector,
  PLATFORM_ID,
  RESPONSE_INIT,
  ViewEncapsulation,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { PackageManagerSwitcherComponent } from '../../../shared/components/package-manager-switcher/package-manager-switcher.component';
import { ShareActionsComponent } from '../../../shared/components/share-actions/share-actions.component';
import { SiteFooterComponent } from '../../../shared/components/site-footer/site-footer.component';
import type { BlogPostData, BlogPostResolution } from '../../services/blog-post.resolver';
import { resolveRelatedPackage } from '../../utils/resolve-related-package';

const SITE_BASE_URL = 'https://gaspar1992.github.io/angular-helpers';
const AUTHOR_NAME = 'Gaspar Rodriguez';
const AUTHOR_LINKEDIN_URL = 'https://www.linkedin.com/in/grodriguez1992';

@Component({
  selector: 'app-blog-post',
  encapsulation: ViewEncapsulation.None,
  imports: [
    RouterLink,
    SiteFooterComponent,
    PackageManagerSwitcherComponent,
    ShareActionsComponent,
  ],
  styleUrl: './blog-post.component.css',
  host: {
    '(click)': 'onArticleClick($event)',
  },
  template: `
    <main
      id="main-content"
      class="min-h-screen overflow-x-clip bg-base-100 text-base-content font-sans selection:bg-primary/30"
    >
      @if (data(); as d) {
        <article class="max-width-container min-w-0 py-16 sm:py-24 max-w-215">
          <nav class="mb-12" aria-label="Breadcrumb">
            <a
              routerLink="/blog"
              class="inline-flex items-center gap-2 text-sm font-bold text-text-muted no-underline hover:text-primary transition-colors"
            >
              <span>←</span> Back to Blog
            </a>
          </nav>

          <header class="mb-20">
            <div class="flex flex-wrap gap-2.5 mb-8">
              @for (tag of d.meta.tags; track tag) {
                @if (tag && tag.trim() !== '') {
                  <span class="badge badge-primary">{{ tag }}</span>
                }
              }
            </div>
            <h1
              class="text-3xl sm:text-[3.5rem] font-black text-base-content tracking-tighter leading-[1.1] m-0 mb-8 break-words"
            >
              {{ d.meta.title }}
            </h1>
            <div class="flex flex-wrap items-center justify-between gap-4">
              <div class="flex flex-wrap items-center gap-4">
                <time
                  [attr.datetime]="d.meta.publishedAt"
                  class="text-[10px] font-black text-text-muted uppercase tracking-[0.2em] flex items-center gap-3"
                >
                  <span
                    class="w-1.5 h-1.5 rounded-full bg-primary shadow-[0_0_8px_rgba(59,130,246,0.5)]"
                  ></span>
                  Published {{ d.meta.publishedAt }}
                </time>
                @if (d.readingTimeMinutes) {
                  <span class="text-[10px] font-black text-text-muted uppercase tracking-[0.2em]">
                    · {{ d.readingTimeMinutes }} min read
                  </span>
                }
                <span class="text-[10px] font-black text-text-muted uppercase tracking-[0.2em]">
                  · By
                  <a
                    [href]="authorLinkedInUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-base-content/85 hover:text-primary underline underline-offset-4 transition-colors"
                  >
                    {{ authorName }}
                  </a>
                </span>
              </div>

              <app-share-actions
                [title]="d.meta.title"
                [url]="canonicalUrl()"
                subject="article"
                utmCampaign="blog-share"
              />
            </div>
          </header>

          @if (d.toc && d.toc.length > 1) {
            <nav
              aria-label="Table of contents"
              class="mb-12 p-5 rounded-2xl bg-base-200/60 border border-base-content/10"
            >
              <div class="text-xs font-black uppercase tracking-[0.18em] text-base-content/60 mb-3">
                On this page
              </div>
              <ul class="list-none p-0 m-0 flex flex-col gap-1.5 text-sm">
                @for (heading of d.toc; track heading.id) {
                  <li [class.pl-4]="heading.level === 3">
                    <a
                      [routerLink]="[]"
                      [fragment]="heading.id"
                      queryParamsHandling="preserve"
                      class="text-base-content/75 hover:text-primary no-underline font-medium transition-colors"
                    >
                      {{ heading.text }}
                    </a>
                  </li>
                }
              </ul>
            </nav>
          }

          <div class="prose-angular" [innerHTML]="d.html"></div>

          <section
            aria-labelledby="try-install-heading"
            class="mt-14 p-6 sm:p-8 rounded-2xl bg-base-200 border border-border-subtle"
          >
            @if (relatedPackage(); as pkg) {
              <div class="flex flex-col gap-5">
                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] font-black uppercase tracking-[0.18em] text-primary">
                    Try &amp; Install
                  </span>
                  <h2
                    id="try-install-heading"
                    class="text-xl sm:text-2xl font-black text-base-content tracking-tight m-0"
                  >
                    {{ pkg.title ?? pkg.npmPackage }}
                  </h2>
                  <p class="text-sm text-text-muted m-0">
                    {{ pkg.tagline }}
                  </p>
                </div>

                <app-package-manager-switcher [pkg]="pkg.npmPackage" />

                <div class="flex flex-wrap items-center gap-3">
                  <a
                    [routerLink]="pkg.docsLink"
                    class="btn btn-primary btn-sm font-bold no-underline"
                  >
                    Read Docs
                  </a>
                  @if (pkg.demoLink) {
                    <a
                      [routerLink]="pkg.demoLink"
                      class="btn btn-sm bg-base-100 border border-border-subtle text-base-content hover:border-primary hover:text-primary no-underline font-bold"
                    >
                      Open Live Demo
                    </a>
                  }
                </div>
              </div>
            } @else {
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] font-black uppercase tracking-[0.18em] text-primary">
                    Explore Angular Helpers
                  </span>
                  <h2
                    id="try-install-heading"
                    class="text-xl sm:text-2xl font-black text-base-content tracking-tight m-0"
                  >
                    Ready to build with Angular Helpers?
                  </h2>
                  <p class="text-sm text-text-muted m-0">
                    Browse the documentation or try interactive demos across all packages.
                  </p>
                </div>

                <div class="flex flex-wrap items-center gap-3 shrink-0">
                  <a routerLink="/docs" class="btn btn-primary btn-sm font-bold no-underline">
                    Read Docs
                  </a>
                  <a
                    routerLink="/demo"
                    class="btn btn-sm bg-base-100 border border-border-subtle text-base-content hover:border-primary hover:text-primary no-underline font-bold"
                  >
                    Open Live Demo
                  </a>
                </div>
              </div>
            }
          </section>

          <section
            aria-label="Share this article"
            class="mt-16 pt-8 border-t border-base-content/10 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p class="text-sm font-bold text-base-content m-0">
                Written by
                <a
                  [href]="authorLinkedInUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-primary hover:underline underline-offset-4"
                >
                  {{ authorName }}
                </a>
              </p>
              <p class="text-sm text-base-content/75 m-0 mt-1">
                Follow on LinkedIn for Angular 22+ signals, workers, and architecture notes.
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-3">
              <app-share-actions
                [title]="d.meta.title"
                [url]="canonicalUrl()"
                subject="article"
                linkedInVariant="primary"
                utmCampaign="blog-share"
              />
              <a
                [href]="authorLinkedInUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="btn btn-sm bg-base-200 border border-base-content/15 text-base-content hover:border-primary hover:text-primary no-underline font-bold gap-1.5"
              >
                <span>Follow on LinkedIn</span>
                <span aria-hidden="true" class="text-xs opacity-75">↗</span>
              </a>
            </div>

            <span class="sr-only" role="status" aria-live="polite">
              {{ copiedLink() ? 'Article link copied to clipboard.' : '' }}
            </span>
          </section>
        </article>
      } @else if (resolution().status === 'error') {
        <div
          role="alert"
          data-testid="blog-post-error"
          class="max-width-container py-32 text-center flex flex-col items-center gap-6"
        >
          <div
            class="w-20 h-20 rounded-3xl bg-error/10 flex items-center justify-center border border-error/25 shadow-inner"
          >
            <span class="text-3xl" aria-hidden="true">⚠️</span>
          </div>
          <h1 class="text-3xl font-black text-base-content m-0 tracking-tight">
            Couldn't load this article
          </h1>
          <p class="text-text-muted m-0 max-w-md font-medium">
            A network or server error prevented loading this post. Check your connection and try
            again.
          </p>
          <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              data-testid="blog-post-retry-btn"
              (click)="retryLoad()"
              class="btn btn-primary font-bold px-8 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Retry
            </button>
            <a
              routerLink="/blog"
              class="btn bg-base-200 border border-border text-base-content hover:border-primary/40 font-bold px-6 rounded-xl no-underline"
            >
              Back to Blog
            </a>
          </div>
        </div>
      } @else {
        <div
          data-testid="blog-post-not-found"
          class="max-width-container py-32 text-center flex flex-col items-center gap-8"
        >
          <div
            class="w-20 h-20 rounded-3xl bg-base-200 flex items-center justify-center border border-base-content/5 shadow-inner"
          >
            <span class="text-3xl" aria-hidden="true">📄</span>
          </div>
          <h1 class="text-3xl font-black text-base-content m-0 tracking-tight">
            Article not found
          </h1>
          <p class="text-text-muted m-0 max-w-md font-medium">
            The post you are looking for doesn't exist or has been moved.
          </p>
          <a routerLink="/blog" class="btn btn-primary font-bold px-8 rounded-xl">Back to Blog</a>
        </div>
      }
    </main>

    <app-site-footer />
  `,
})
export class BlogPostComponent {
  readonly post = input<BlogPostResolution | BlogPostData | null>(null);
  readonly authorName = AUTHOR_NAME;
  readonly authorLinkedInUrl = AUTHOR_LINKEDIN_URL;

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly injector = inject(Injector);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });
  private readonly shareActions = viewChild(ShareActionsComponent);

  readonly copiedLink = computed(() => this.shareActions()?.copied() ?? false);

  private readonly routeDataPost = toSignal(
    this.route.data.pipe(
      map((d) => (d['post'] as BlogPostResolution | BlogPostData | null) ?? null),
    ),
  );

  private readonly routeFragment = toSignal(this.route.fragment, {
    initialValue: this.route.snapshot.fragment,
  });

  readonly resolution = computed<BlogPostResolution>(() => {
    const raw = this.post() ?? this.routeDataPost() ?? null;
    if (!raw) {
      return { status: 'not-found', slug: this.route.snapshot.paramMap.get('slug') ?? '' };
    }
    if ('status' in raw) {
      return raw;
    }
    return { status: 'found', post: raw };
  });

  readonly data = computed<BlogPostData | null>(() => {
    const res = this.resolution();
    return res.status === 'found' ? res.post : null;
  });

  readonly relatedPackage = computed(() => resolveRelatedPackage(this.data()?.meta));

  readonly canonicalUrl = computed(() => {
    const slug = this.data()?.meta.slug;
    return slug ? `${SITE_BASE_URL}/blog/${encodeURIComponent(slug)}` : '';
  });

  constructor() {
    effect(() => {
      if (this.responseInit && this.resolution().status === 'not-found') {
        this.responseInit.status = 404;
      }
    });

    effect(() => {
      const postData = this.data();
      const fragment = this.routeFragment();
      if (!postData || !fragment || !isPlatformBrowser(this.platformId)) return;
      afterNextRender(
        () => {
          this.scrollToHeading(fragment);
        },
        { injector: this.injector },
      );
    });
  }

  retryLoad(): void {
    const targetUrl = this.router.url || '/blog';
    void this.router.navigateByUrl(targetUrl, { onSameUrlNavigation: 'reload' });
  }

  readonly linkedInShareUrl = computed(() => {
    const url = this.canonicalUrl();
    if (!url) return '';
    const shareTarget = new URL(url);
    shareTarget.searchParams.set('utm_source', 'linkedin');
    shareTarget.searchParams.set('utm_medium', 'social');
    shareTarget.searchParams.set('utm_campaign', 'blog-share');
    return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareTarget.toString())}`;
  });
  copyPostLink(): void {
    this.shareActions()?.copyLink();
  }

  onArticleClick(event: Event): void {
    const target = event.target as HTMLElement | null;
    const copyBtn = target?.closest('.copy-btn') as HTMLElement | null;
    if (copyBtn) {
      const codeText = copyBtn.parentElement?.nextElementSibling?.textContent ?? '';
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        void navigator.clipboard.writeText(codeText).then(() => {
          const originalText = copyBtn.textContent ?? 'Copy';
          copyBtn.textContent = 'Copied!';
          this.liveAnnouncer.announce('Code copied to clipboard');
          setTimeout(() => {
            copyBtn.textContent = originalText;
          }, 2000);
        });
      }
      return;
    }

    if (
      event instanceof MouseEvent &&
      (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    ) {
      return;
    }

    const anchor = target?.closest('.prose-angular a') as HTMLAnchorElement | null;
    if (!anchor) return;

    const rawHref = anchor.getAttribute('href');
    if (!rawHref) return;

    const hashIdx = rawHref.indexOf('#');
    if (hashIdx === -1) return;

    const pathPart = rawHref.slice(0, hashIdx);
    const rawFragment = rawHref.slice(hashIdx + 1);
    if (!rawFragment) return;

    const slug = this.data()?.meta.slug;
    const isHeadingAnchor = anchor.classList.contains('heading-anchor');
    const isBareFragment = pathPart === '';
    const isCurrentPostAnchor =
      Boolean(slug) &&
      (pathPart === `/blog/${slug}` ||
        pathPart === `blog/${slug}` ||
        pathPart === `/blog/${encodeURIComponent(slug ?? '')}` ||
        pathPart === `blog/${encodeURIComponent(slug ?? '')}`);

    if (!isHeadingAnchor && !isBareFragment && !isCurrentPostAnchor) return;

    event.preventDefault();

    let fragment: string;
    try {
      fragment = decodeURIComponent(rawFragment);
    } catch {
      fragment = rawFragment;
    }

    const isSameFragment = this.route.snapshot.fragment === fragment;
    void this.router
      .navigate([], {
        relativeTo: this.route,
        fragment,
        queryParamsHandling: 'preserve',
      })
      .then((navigated) => {
        if (isSameFragment || !navigated) {
          this.scrollToHeading(fragment);
        }
      });
  }

  private scrollToHeading(fragment: string): void {
    if (typeof document === 'undefined') return;
    const target = document.getElementById(fragment);
    if (!target) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  }
}
