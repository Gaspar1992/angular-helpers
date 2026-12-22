import {
  Component,
  DestroyRef,
  ViewEncapsulation,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { PACKAGES } from '../../../core/config/packages.data';
import {
  PackageManagerSwitcherComponent,
  type PackageInstallOption,
} from '../../../shared/components/package-manager-switcher/package-manager-switcher.component';
import { SiteFooterComponent } from '../../../shared/components/site-footer/site-footer.component';
import type { BlogPostData } from '../../services/blog-post.resolver';

const SITE_BASE_URL = 'https://gaspar1992.github.io/angular-helpers';
const AUTHOR_NAME = 'Gaspar Rodriguez';
const AUTHOR_LINKEDIN_URL = 'https://www.linkedin.com/in/grodriguez1992';

@Component({
  selector: 'app-blog-post',
  encapsulation: ViewEncapsulation.None,
  imports: [RouterLink, SiteFooterComponent, PackageManagerSwitcherComponent],
  styleUrl: './blog-post.component.css',
  host: {
    '(click)': 'onArticleClick($event)',
  },
  template: `
    <main
      id="main-content"
      class="min-h-screen bg-base-100 text-base-content font-sans selection:bg-primary/30"
    >
      @if (data(); as d) {
        <article class="max-width-container py-16 sm:py-24 max-w-215">
          <nav class="mb-12" aria-label="Breadcrumb">
            <a
              routerLink="/blog"
              class="inline-flex items-center gap-2 text-sm font-bold text-text-muted no-underline hover:text-primary transition-colors"
            >
              <span>←</span> Back to Blog
            </a>
          </nav>

          <header
            [class.mb-10]="referencedPackages().length > 0"
            [class.mb-20]="referencedPackages().length === 0"
          >
            <div class="flex flex-wrap gap-2.5 mb-8">
              @for (tag of d.meta.tags; track tag) {
                @if (tag && tag.trim() !== '') {
                  <span class="badge badge-primary">{{ tag }}</span>
                }
              }
            </div>
            <h1
              class="text-[2.5rem] sm:text-[3.5rem] font-black text-base-content tracking-tighter leading-[1.1] m-0 mb-8"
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

              <div class="flex flex-wrap items-center gap-2">
                <a
                  [href]="linkedInShareUrl()"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="btn btn-sm bg-base-200 border border-base-content/15 text-base-content hover:border-primary hover:text-primary no-underline font-bold gap-1.5"
                  [attr.aria-label]="'Share on LinkedIn: ' + d.meta.title"
                >
                  <span>Share on LinkedIn</span>
                  <span aria-hidden="true" class="text-xs opacity-75">↗</span>
                </a>
                <button
                  type="button"
                  (click)="copyPostLink()"
                  class="btn btn-sm bg-base-200 border border-base-content/15 text-base-content hover:border-primary hover:text-primary font-bold"
                  [attr.aria-label]="
                    copiedLink()
                      ? 'Link copied! Article URL copied to clipboard'
                      : 'Copy link to this article'
                  "
                >
                  {{ copiedLink() ? 'Link copied!' : 'Copy link' }}
                </button>
              </div>
            </div>
          </header>

          @if (referencedPackages(); as pkgs) {
            @if (pkgs.length > 0) {
              <div class="mb-12">
                <app-package-manager-switcher
                  [pkg]="pkgs[0].npmPackage"
                  [packages]="pkgs.length > 1 ? pkgs : []"
                  [compact]="true"
                />
              </div>
            }
          }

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
                      [href]="'#' + heading.id"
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
              <a
                [href]="linkedInShareUrl()"
                target="_blank"
                rel="noopener noreferrer"
                class="btn btn-primary btn-sm font-bold no-underline gap-1.5"
                [attr.aria-label]="'Share on LinkedIn: ' + d.meta.title"
              >
                <span>Share on LinkedIn</span>
                <span aria-hidden="true" class="text-xs">↗</span>
              </a>
              <button
                type="button"
                (click)="copyPostLink()"
                class="btn btn-sm bg-base-200 border border-base-content/15 text-base-content hover:border-primary hover:text-primary font-bold"
                [attr.aria-label]="
                  copiedLink()
                    ? 'Link copied! Article URL copied to clipboard'
                    : 'Copy link to this article'
                "
              >
                {{ copiedLink() ? 'Link copied!' : 'Copy link' }}
              </button>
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
      } @else {
        <div class="max-width-container py-32 text-center flex flex-col items-center gap-8">
          <div
            class="w-20 h-20 rounded-3xl bg-base-200 flex items-center justify-center border border-base-content/5 shadow-inner"
          >
            <span class="text-3xl">📄</span>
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
  readonly post = input<BlogPostData | null>(null);
  readonly authorName = AUTHOR_NAME;
  readonly authorLinkedInUrl = AUTHOR_LINKEDIN_URL;
  readonly copiedLink = signal(false);

  private readonly route = inject(ActivatedRoute);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly destroyRef = inject(DestroyRef);
  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly routeDataPost = toSignal(
    this.route.data.pipe(map((d) => (d['post'] as BlogPostData | null) ?? null)),
  );

  readonly data = computed(() => this.post() ?? this.routeDataPost() ?? null);

  readonly referencedPackages = computed<readonly PackageInstallOption[]>(() => {
    const meta = this.data()?.meta;
    if (!meta) return [];

    const matched: PackageInstallOption[] = [];
    const seen = new Set<string>();

    for (const rawTag of meta.tags ?? []) {
      const normalized = rawTag.trim().toLowerCase();
      if (!normalized) continue;
      const pkg = PACKAGES.find(
        (p) => p.name === normalized || p.npmPackage.toLowerCase() === normalized,
      );
      if (pkg && !seen.has(pkg.npmPackage)) {
        seen.add(pkg.npmPackage);
        matched.push({ label: pkg.title ?? pkg.name, npmPackage: pkg.npmPackage });
      }
    }

    if (matched.length === 0) {
      const text = `${meta.title ?? ''} ${meta.excerpt ?? ''}`.toLowerCase();
      for (const pkg of PACKAGES) {
        if (text.includes(pkg.npmPackage.toLowerCase()) && !seen.has(pkg.npmPackage)) {
          seen.add(pkg.npmPackage);
          matched.push({ label: pkg.title ?? pkg.name, npmPackage: pkg.npmPackage });
        }
      }
    }

    return matched;
  });

  readonly canonicalUrl = computed(() => {
    const slug = this.data()?.meta.slug;
    return slug ? `${SITE_BASE_URL}/blog/${encodeURIComponent(slug)}` : '';
  });

  readonly linkedInShareUrl = computed(() => {
    const url = this.canonicalUrl();
    return url
      ? `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`
      : '';
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.copyResetTimer !== null) {
        clearTimeout(this.copyResetTimer);
      }
    });
  }

  copyPostLink(): void {
    const url = this.canonicalUrl();
    if (!url) return;

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(url).then(() => {
        this.copiedLink.set(true);
        if (this.copyResetTimer !== null) {
          clearTimeout(this.copyResetTimer);
        }
        this.copyResetTimer = setTimeout(() => {
          this.copiedLink.set(false);
          this.copyResetTimer = null;
        }, 2000);
      });
    }
  }

  onArticleClick(event: Event): void {
    const target = event.target as HTMLElement | null;
    const copyBtn = target?.closest('.copy-btn') as HTMLElement | null;
    if (!copyBtn) return;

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
  }
}
