import { Component, ViewEncapsulation, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { SiteFooterComponent } from '../../../shared/components/site-footer/site-footer.component';
import type { BlogPostData } from '../../services/blog-post.resolver';

@Component({
  selector: 'app-blog-post',
  encapsulation: ViewEncapsulation.None,
  imports: [RouterLink, SiteFooterComponent],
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

          <header class="mb-20">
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

  private readonly route = inject(ActivatedRoute);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);

  private readonly routeDataPost = toSignal(
    this.route.data.pipe(map((d) => (d['post'] as BlogPostData | null) ?? null)),
  );

  readonly data = computed(() => this.post() ?? this.routeDataPost() ?? null);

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
