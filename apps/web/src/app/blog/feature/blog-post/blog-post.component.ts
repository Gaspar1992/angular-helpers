import { isPlatformBrowser } from '@angular/common';
import {
  Component,
  DestroyRef,
  Injector,
  PLATFORM_ID,
  RESPONSE_INIT,
  ViewEncapsulation,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { PackageManagerService } from '../../../core/services/package-manager.service';
import { NotFoundComponent } from '../../../shared/components/not-found/not-found.component';
import { PackageManagerSwitcherComponent } from '../../../shared/components/package-manager-switcher/package-manager-switcher.component';
import { ShareActionsComponent } from '../../../shared/components/share-actions/share-actions.component';
import { SiteFooterComponent } from '../../../shared/components/site-footer/site-footer.component';
import { BLOG_POSTS } from '../../config/posts.data';
import type { BlogPostData, BlogPostResolution } from '../../services/blog-post.resolver';
import { getTagFilterQueryParams } from '../../utils/blog-topics';
import { getContinueReadingPosts } from '../../utils/related-posts';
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
    NotFoundComponent,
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
        <div class="max-width-container pt-6 pb-16 sm:pt-8 sm:pb-20 max-w-7xl">
          <nav class="mb-5" aria-label="Breadcrumb">
            <a
              routerLink="/blog"
              class="inline-flex items-center min-h-6 gap-1.5 text-xs font-semibold text-text-muted no-underline hover:text-primary transition-colors"
            >
              <span aria-hidden="true">←</span>
              <span>Back to Blog</span>
            </a>
          </nav>

          <div class="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
            <article class="lg:col-span-8 min-w-0">
              <header class="mb-6 pb-5 border-b border-border-subtle">
                <div class="flex flex-wrap items-center gap-2 mb-4" data-purpose="article-tags">
                  @for (tag of d.meta.tags; track tag) {
                    @if (tag && tag.trim() !== '') {
                      <a
                        [routerLink]="['/blog']"
                        [queryParams]="getTagQueryParams(tag)"
                        class="inline-flex items-center min-h-6 rounded-full border border-primary/25 bg-base-200/80 px-2.5 py-0.5 font-mono text-[11px] font-medium text-primary no-underline transition-colors hover:border-primary/60 hover:bg-primary/10"
                      >
                        {{ tag }}
                      </a>
                    }
                  }
                </div>

                <h1
                  class="text-2xl sm:text-4xl font-black text-base-content tracking-tight leading-[1.15] m-0 mb-4 break-words"
                >
                  {{ d.meta.title }}
                </h1>

                <div class="flex flex-wrap items-center justify-between gap-3">
                  <div
                    class="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-text-muted"
                  >
                    <time
                      [attr.datetime]="d.meta.publishedAt"
                      class="inline-flex items-center gap-2"
                    >
                      <span
                        aria-hidden="true"
                        class="w-2 h-2 rounded-full bg-primary shadow-[0_0_8px_rgba(59,130,246,0.5)]"
                      ></span>
                      Published {{ d.meta.publishedAt }}
                    </time>
                    @if (d.readingTimeMinutes) {
                      <span aria-hidden="true">·</span>
                      <span>{{ d.readingTimeMinutes }} min read</span>
                    }
                    <span aria-hidden="true">·</span>
                    <span>
                      By
                      <a
                        [href]="authorLinkedInUrl"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="text-base-content/90 hover:text-primary underline underline-offset-4 transition-colors"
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

              @if (relatedPackage(); as pkg) {
                <section
                  aria-label="Quick install"
                  data-purpose="mobile-install-bar"
                  class="lg:hidden mb-4 rounded-xl border border-border-subtle bg-base-200/80 p-3 flex flex-col gap-2.5"
                >
                  <div class="flex items-center justify-between gap-2 min-w-0">
                    <div class="flex items-center gap-2 min-w-0">
                      <span
                        class="font-mono text-[10px] font-bold uppercase tracking-widest text-primary shrink-0"
                      >
                        Try &amp; Install
                      </span>
                      <code class="truncate font-mono text-xs text-base-content/90">
                        {{ activeInstallCommand() }}
                      </code>
                    </div>
                    <button
                      type="button"
                      (click)="copyInstallCommand(pkg.npmPackage)"
                      class="btn btn-xs bg-base-100 border border-border-subtle text-base-content hover:border-primary hover:text-primary font-mono shrink-0"
                      [class.text-success]="copiedInstall()"
                      [attr.aria-label]="
                        copiedInstall()
                          ? 'Install command copied'
                          : 'Copy ' +
                            activePackageManager() +
                            ' install command for ' +
                            pkg.npmPackage
                      "
                    >
                      {{ copiedInstall() ? 'Copied' : 'Copy ' + activePackageManager() }}
                    </button>
                  </div>
                  <div class="flex flex-wrap items-center gap-2">
                    <a
                      [routerLink]="pkg.docsLink"
                      class="btn btn-primary btn-xs font-bold no-underline"
                    >
                      Read Docs
                    </a>
                    @if (pkg.demoLink) {
                      <a
                        [routerLink]="pkg.demoLink"
                        class="btn btn-xs bg-base-100 border border-border-subtle text-base-content hover:border-primary hover:text-primary no-underline font-bold"
                      >
                        Open Live Demo
                      </a>
                    }
                  </div>
                </section>
              }

              @if (d.toc && d.toc.length > 1) {
                <details
                  class="lg:hidden mb-6 rounded-xl border border-border-subtle bg-base-200/60 group"
                  data-purpose="mobile-toc"
                >
                  <summary
                    class="flex items-center justify-between cursor-pointer list-none px-4 py-2.5 text-xs font-mono font-bold uppercase tracking-widest text-text-muted hover:text-base-content select-none min-h-10"
                  >
                    <span>On this page ({{ d.toc.length }})</span>
                    <span
                      aria-hidden="true"
                      class="transition-transform duration-200 group-open:rotate-180"
                    >
                      ▾
                    </span>
                  </summary>
                  <ul
                    class="list-none px-4 pb-3 pt-1 m-0 flex flex-col gap-1 text-xs border-t border-border-subtle"
                  >
                    @for (heading of d.toc; track heading.id) {
                      <li [class.pl-3.5]="heading.level === 3">
                        <a
                          [routerLink]="[]"
                          [fragment]="heading.id"
                          queryParamsHandling="preserve"
                          class="block py-1 text-base-content/80 hover:text-primary no-underline font-medium transition-colors"
                        >
                          {{ heading.text }}
                        </a>
                      </li>
                    }
                  </ul>
                </details>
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
                class="mt-12 pt-8 border-t border-border-subtle flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between"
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
                    class="btn btn-sm bg-base-200 border border-border-subtle text-base-content hover:border-primary hover:text-primary no-underline font-bold gap-1.5"
                  >
                    <span>Follow on LinkedIn</span>
                    <span aria-hidden="true" class="text-xs opacity-75">↗</span>
                  </a>
                </div>

                <span class="sr-only" role="status" aria-live="polite">
                  {{ copiedLink() ? 'Article link copied to clipboard.' : '' }}
                </span>
              </section>

              @if (continueReadingPosts().length > 0) {
                <section
                  aria-labelledby="continue-reading-heading"
                  class="mt-12 pt-8 border-t border-border-subtle"
                >
                  <div class="flex items-center justify-between gap-4 mb-5">
                    <h2
                      id="continue-reading-heading"
                      class="text-lg sm:text-xl font-black text-base-content tracking-tight m-0"
                    >
                      Continue reading
                    </h2>
                    <a
                      routerLink="/blog"
                      class="inline-flex items-center min-h-6 text-xs font-semibold text-primary hover:underline underline-offset-4 no-underline"
                    >
                      All articles →
                    </a>
                  </div>

                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    @for (item of continueReadingPosts(); track item.post.slug) {
                      <a
                        [routerLink]="['/blog', item.post.slug]"
                        class="group flex flex-col justify-between gap-3 rounded-2xl border border-border-subtle bg-base-200 p-5 no-underline transition-colors hover:border-primary/60"
                      >
                        <div>
                          <span
                            class="inline-block font-mono text-[10px] font-bold uppercase tracking-widest text-primary mb-2"
                          >
                            {{ item.label }}
                          </span>
                          <h3
                            class="text-base font-bold text-base-content leading-snug m-0 group-hover:text-primary transition-colors"
                          >
                            {{ item.post.title }}
                          </h3>
                        </div>

                        <div
                          class="flex items-center justify-between gap-2 text-xs text-text-muted font-mono pt-3 border-t border-border-subtle"
                        >
                          <span>
                            {{ item.post.publishedAt }}
                            @if (item.post.readingTimeMinutes) {
                              · {{ item.post.readingTimeMinutes }} min read
                            }
                          </span>
                          <span aria-hidden="true" class="text-primary font-sans font-semibold">
                            →
                          </span>
                        </div>
                      </a>
                    }
                  </div>
                </section>
              }
            </article>

            <aside
              aria-label="Article tools and navigation"
              class="hidden lg:block lg:col-span-4 lg:sticky lg:top-20 space-y-4"
            >
              @if (relatedPackage(); as pkg) {
                <div
                  class="rounded-xl border border-border-subtle bg-base-200 p-4"
                  data-purpose="install-card"
                >
                  <div class="mb-2.5 flex items-center justify-between">
                    <span
                      class="font-mono text-[10px] font-bold uppercase tracking-widest text-text-muted"
                    >
                      Try &amp; Install
                    </span>
                    <span
                      class="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary"
                    >
                      {{ activePackageManager() }}
                    </span>
                  </div>
                  <p class="mb-3 font-mono text-xs font-semibold text-base-content m-0">
                    {{ pkg.npmPackage }}
                  </p>
                  <div
                    class="mb-3.5 flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-base-100 px-3 py-2"
                  >
                    <code class="truncate font-mono text-xs text-base-content/85">
                      {{ activeInstallCommand() }}
                    </code>
                    <button
                      type="button"
                      (click)="copyInstallCommand(pkg.npmPackage)"
                      class="shrink-0 min-h-6 rounded border border-border-subtle bg-base-200 px-2.5 py-0.5 text-[11px] font-semibold text-base-content hover:border-primary hover:text-primary transition-colors"
                      [class.text-success]="copiedInstall()"
                      [attr.aria-label]="
                        copiedInstall()
                          ? 'Install command copied'
                          : 'Copy ' +
                            activePackageManager() +
                            ' install command for ' +
                            pkg.npmPackage
                      "
                    >
                      {{ copiedInstall() ? 'Copied' : 'Copy' }}
                    </button>
                  </div>
                  <div
                    class="grid gap-2"
                    [class.grid-cols-2]="pkg.demoLink"
                    [class.grid-cols-1]="!pkg.demoLink"
                  >
                    <a
                      [routerLink]="pkg.docsLink"
                      class="btn btn-primary btn-sm font-bold no-underline w-full"
                    >
                      Read Docs
                    </a>
                    @if (pkg.demoLink) {
                      <a
                        [routerLink]="pkg.demoLink"
                        class="btn btn-sm bg-base-100 border border-border-subtle text-base-content hover:border-primary hover:text-primary no-underline font-bold w-full"
                      >
                        Open Live Demo
                      </a>
                    }
                  </div>
                </div>
              } @else {
                <div
                  class="rounded-xl border border-border-subtle bg-base-200 p-4"
                  data-purpose="install-card"
                >
                  <div class="mb-2">
                    <span
                      class="font-mono text-[10px] font-bold uppercase tracking-widest text-text-muted"
                    >
                      Explore Angular Helpers
                    </span>
                  </div>
                  <p class="mb-3.5 text-xs text-text-muted leading-relaxed m-0">
                    Browse documentation and interactive demos across all packages.
                  </p>
                  <div class="grid grid-cols-2 gap-2">
                    <a
                      routerLink="/docs"
                      class="btn btn-primary btn-sm font-bold no-underline w-full"
                    >
                      Read Docs
                    </a>
                    <a
                      routerLink="/demo"
                      class="btn btn-sm bg-base-100 border border-border-subtle text-base-content hover:border-primary hover:text-primary no-underline font-bold w-full"
                    >
                      Open Live Demo
                    </a>
                  </div>
                </div>
              }

              @if (d.toc && d.toc.length > 1) {
                <nav
                  aria-label="On this page"
                  class="rounded-xl border border-border-subtle bg-base-200 p-4"
                  data-purpose="table-of-contents"
                >
                  <h2
                    class="mb-3 font-mono text-[10px] font-bold uppercase tracking-widest text-text-muted m-0"
                  >
                    On this page
                  </h2>
                  <ul
                    class="list-none p-0 m-0 space-y-1 text-xs max-h-[calc(100vh-22rem)] overflow-y-auto"
                  >
                    @for (heading of d.toc; track heading.id) {
                      <li [class.pl-3.5]="heading.level === 3">
                        <a
                          [routerLink]="[]"
                          [fragment]="heading.id"
                          queryParamsHandling="preserve"
                          class="block py-1 border-l-2 border-transparent hover:border-primary pl-2.5 no-underline hover:text-primary transition-colors"
                          [class.text-base-content/85]="heading.level === 2"
                          [class.font-medium]="heading.level === 2"
                          [class.text-text-muted]="heading.level === 3"
                        >
                          {{ heading.text }}
                        </a>
                      </li>
                    }
                  </ul>
                </nav>
              }
            </aside>
          </div>
        </div>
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
        <app-not-found [scoped]="true" [requestedPathOverride]="notFoundPath()" />
      }
    </main>

    <app-site-footer />
  `,
})
export class BlogPostComponent {
  readonly post = input<BlogPostResolution | BlogPostData | null>(null);
  readonly authorName = AUTHOR_NAME;
  readonly authorLinkedInUrl = AUTHOR_LINKEDIN_URL;
  readonly copiedInstall = signal(false);

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly pmService = inject(PackageManagerService);
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });
  private readonly shareActions = viewChild(ShareActionsComponent);
  private installCopyResetTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly codeCopyStates = new WeakMap<
    HTMLElement,
    { timer: ReturnType<typeof setTimeout>; originalText: string }
  >();
  private readonly activeCodeCopyTimers = new Set<ReturnType<typeof setTimeout>>();
  private isDestroyed = false;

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

  readonly activePackageManager = computed(() => this.pmService.current());

  readonly activeInstallCommand = computed(() => {
    const pkg = this.relatedPackage();
    return pkg ? this.pmService.getInstallCommand(pkg.npmPackage) : '';
  });

  readonly notFoundPath = computed(() => {
    const res = this.resolution();
    if (res.status !== 'not-found') return undefined;
    return res.slug ? `/blog/${res.slug}` : undefined;
  });

  readonly continueReadingPosts = computed(() => {
    const meta = this.data()?.meta;
    if (!meta) return [];
    return getContinueReadingPosts(meta, BLOG_POSTS);
  });

  readonly canonicalUrl = computed(() => {
    const slug = this.data()?.meta.slug;
    return slug ? `${SITE_BASE_URL}/blog/${encodeURIComponent(slug)}` : '';
  });

  readonly linkedInShareUrl = computed(() => {
    const url = this.canonicalUrl();
    if (!url) return '';
    const shareTarget = new URL(url);
    shareTarget.searchParams.set('utm_source', 'linkedin');
    shareTarget.searchParams.set('utm_medium', 'social');
    shareTarget.searchParams.set('utm_campaign', 'blog-share');
    return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareTarget.toString())}`;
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

    effect(() => {
      this.pmService.current();
      this.relatedPackage();
      this.resetCopiedInstallState();
    });

    this.destroyRef.onDestroy(() => {
      this.isDestroyed = true;
      this.resetCopiedInstallState();
      for (const timer of this.activeCodeCopyTimers) {
        clearTimeout(timer);
      }
      this.activeCodeCopyTimers.clear();
    });
  }

  protected getTagQueryParams(tag: string): { topic: string } | { q: string } {
    return getTagFilterQueryParams(tag);
  }

  retryLoad(): void {
    const targetUrl = this.router.url || '/blog';
    void this.router.navigateByUrl(targetUrl, { onSameUrlNavigation: 'reload' });
  }

  copyInstallCommand(npmPackage: string): void {
    const manager = this.pmService.current();
    const command = this.pmService.getInstallCommand(npmPackage);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(command).then(() => {
        if (this.isDestroyed) return;
        this.copiedInstall.set(true);
        this.liveAnnouncer.announce(`${manager} install command copied to clipboard`);
        if (this.installCopyResetTimer !== null) {
          clearTimeout(this.installCopyResetTimer);
        }
        this.installCopyResetTimer = setTimeout(() => {
          this.copiedInstall.set(false);
          this.installCopyResetTimer = null;
        }, 2000);
      });
    }
  }

  private resetCopiedInstallState(): void {
    if (this.installCopyResetTimer !== null) {
      clearTimeout(this.installCopyResetTimer);
      this.installCopyResetTimer = null;
    }
    this.copiedInstall.set(false);
  }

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
          if (this.isDestroyed) return;
          const existing = this.codeCopyStates.get(copyBtn);
          const originalText = existing?.originalText ?? copyBtn.textContent ?? 'Copy';
          if (existing) {
            clearTimeout(existing.timer);
            this.activeCodeCopyTimers.delete(existing.timer);
          }
          copyBtn.textContent = 'Copied!';
          this.liveAnnouncer.announce('Code copied to clipboard');
          const timer = setTimeout(() => {
            copyBtn.textContent = originalText;
            this.codeCopyStates.delete(copyBtn);
            this.activeCodeCopyTimers.delete(timer);
          }, 2000);
          this.activeCodeCopyTimers.add(timer);
          this.codeCopyStates.set(copyBtn, { timer, originalText });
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
