import {
  ChangeDetectionStrategy,
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { ExternalLinkIconComponent } from '../shared/components/external-link-icon/external-link-icon.component';
import { SiteFooterComponent } from '../shared/components/site-footer/site-footer.component';
import { HorizontalScrollStripDirective } from '../shared/directives/horizontal-scroll-strip.directive';
import { RovingFocusDirective } from '../shared/directives/roving-focus.directive';
import { SeoService } from '../core/services/seo.service';
import { BLOG_POSTS } from './config/posts.data';
import { BLOG_TOPICS, normalizeTopic, type BlogTopic } from './utils/blog-topics';

export { BLOG_TOPICS, type BlogTopic };

const MAX_VISIBLE_TAGS = 4;

const CHIP_BASE_CLASS =
  'inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';
const CHIP_ACTIVE_CLASS = `${CHIP_BASE_CLASS} bg-primary text-primary-content border-primary font-bold`;
const CHIP_INACTIVE_CLASS = `${CHIP_BASE_CLASS} bg-base-200 text-base-content border-border-subtle hover:border-primary font-medium`;
const CHIP_COUNT_ACTIVE_CLASS = 'font-mono text-[11px] tabular-nums opacity-80';
const CHIP_COUNT_INACTIVE_CLASS = 'font-mono text-[11px] tabular-nums text-text-muted';

export type BlogLanguageFilter = 'all' | 'en' | 'es';

export interface BlogLanguageOption {
  readonly label: string;
  readonly value: BlogLanguageFilter;
  readonly count: number;
}

export function normalizeLanguage(raw: string | null): BlogLanguageFilter {
  if (!raw) return 'all';
  const normalized = raw.trim().toLowerCase();
  return normalized === 'en' || normalized === 'es' ? normalized : 'all';
}

function buildBlogLanguageOptions(): readonly BlogLanguageOption[] {
  const spanishCount = BLOG_POSTS.filter((post) => post.lang === 'es').length;
  const englishCount = BLOG_POSTS.length - spanishCount;
  return [
    { label: 'All', value: 'all', count: BLOG_POSTS.length },
    { label: 'EN', value: 'en', count: englishCount },
    { label: 'ES', value: 'es', count: spanishCount },
  ];
}

@Component({
  selector: 'app-blog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ExternalLinkIconComponent,
    SiteFooterComponent,
    RovingFocusDirective,
    HorizontalScrollStripDirective,
  ],
  template: `
    <main
      id="main-content"
      class="min-h-screen bg-base-100 text-base-content font-sans selection:bg-primary/30 relative overflow-x-clip"
    >
      <!-- Decorative Background Glows -->
      <div
        aria-hidden="true"
        class="blog-glow-primary absolute top-[-300px] left-[-300px] w-[600px] h-[600px] rounded-full pointer-events-none"
      ></div>
      <div
        aria-hidden="true"
        class="blog-glow-secondary absolute top-[400px] right-[-200px] w-[500px] h-[500px] rounded-full pointer-events-none"
      ></div>

      <div class="max-width-container py-12 sm:py-16 max-w-6xl relative z-10">
        <header class="mb-8 animate-in fade-in slide-in-from-top-6 duration-700">
          <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1
                class="text-4xl sm:text-5xl font-black text-base-content tracking-tight leading-tight m-0 mb-3"
              >
                Insights &amp;
                <span class="text-gradient-display">Engineering</span>
              </h1>
              <p class="text-base sm:text-lg text-text-muted leading-relaxed m-0 max-w-2xl">
                Deep dives into Angular architecture, high-fidelity library design, and the latest
                advancements in the web platform.
              </p>
            </div>

            <nav
              aria-label="Blog syndication feeds"
              class="flex flex-wrap items-center gap-2 shrink-0"
            >
              <a
                href="rss.xml"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Subscribe via RSS feed"
                class="inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl text-xs font-semibold bg-base-200 border border-border-subtle text-base-content/85 no-underline transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary whitespace-nowrap"
              >
                <svg
                  aria-hidden="true"
                  class="w-3.5 h-3.5 text-primary shrink-0"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M4 11a9 9 0 019 9M4 4a16 16 0 0116 16"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <circle cx="5" cy="19" r="1.5" fill="currentColor" stroke="none" />
                </svg>
                <span>RSS Feed</span>
                <app-external-link-icon class="opacity-75" />
              </a>
              <a
                href="feed.json"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Subscribe via JSON Feed"
                class="inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl text-xs font-semibold bg-base-200 border border-border-subtle text-base-content/85 no-underline transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary whitespace-nowrap"
              >
                <svg
                  aria-hidden="true"
                  class="w-3.5 h-3.5 text-primary shrink-0"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M8 4a2 2 0 00-2 2v3a2 2 0 01-2 2 2 2 0 012 2v3a2 2 0 002 2m8-14a2 2 0 012 2v3a2 2 0 002 2 2 2 0 00-2 2v3a2 2 0 01-2 2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                <span>JSON Feed</span>
                <app-external-link-icon class="opacity-75" />
              </a>
              <a
                href="rss-es.xml"
                hreflang="es"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Subscribe via Spanish RSS feed"
                class="inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl text-xs font-semibold bg-base-200 border border-border-subtle text-base-content/85 no-underline transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary whitespace-nowrap"
              >
                <svg
                  aria-hidden="true"
                  class="w-3.5 h-3.5 text-primary shrink-0"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M4 11a9 9 0 019 9M4 4a16 16 0 0116 16"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                  <circle cx="5" cy="19" r="1.5" fill="currentColor" stroke="none" />
                </svg>
                <span>RSS (ES)</span>
                <app-external-link-icon class="opacity-75" />
              </a>
              <a
                href="feed-es.json"
                hreflang="es"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Subscribe via Spanish JSON Feed"
                class="inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 py-2 rounded-xl text-xs font-semibold bg-base-200 border border-border-subtle text-base-content/85 no-underline transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary whitespace-nowrap"
              >
                <svg
                  aria-hidden="true"
                  class="w-3.5 h-3.5 text-primary shrink-0"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M8 4a2 2 0 00-2 2v3a2 2 0 01-2 2 2 2 0 012 2v3a2 2 0 002 2m8-14a2 2 0 012 2v3a2 2 0 002 2 2 2 0 00-2 2v3a2 2 0 01-2 2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                <span>JSON (ES)</span>
                <app-external-link-icon class="opacity-75" />
              </a>
            </nav>
          </div>
        </header>

        <!-- Discovery Toolbar -->
        <section aria-label="Filter articles" class="mb-8 space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="relative w-full sm:max-w-md">
              <label for="blog-article-search" class="sr-only">
                Filter articles by title, tag, or package
              </label>
              <svg
                aria-hidden="true"
                class="w-4 h-4 text-text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path
                  d="M21 21l-4.35-4.35m1.85-5.15a7 7 0 11-14 0 7 7 0 0114 0z"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <input
                id="blog-article-search"
                type="search"
                [value]="searchQuery()"
                (input)="onSearchInput($event)"
                placeholder="Filter articles by title, tag, or package..."
                class="w-full pl-10 pr-4 py-2 text-sm bg-base-200 border border-border-control rounded-xl text-base-content placeholder:text-text-muted focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors"
              />
            </div>

            <div class="flex flex-wrap items-center justify-between sm:justify-end gap-3">
              <div
                role="group"
                aria-label="Filter articles by language"
                appRovingFocus="horizontal"
                itemSelector="button"
                [manageTabindex]="true"
                (activeIndexChange)="selectLanguage(languages[$event].value)"
                class="inline-flex items-center gap-1.5"
              >
                @for (lang of languages; track lang.value) {
                  <button
                    type="button"
                    [attr.data-lang]="lang.value"
                    [attr.aria-pressed]="selectedLanguage() === lang.value"
                    [attr.tabindex]="selectedLanguage() === lang.value ? 0 : -1"
                    (click)="selectLanguage(lang.value)"
                    [attr.class]="
                      selectedLanguage() === lang.value ? chipActiveClass : chipInactiveClass
                    "
                  >
                    <span>{{ lang.label }}</span>
                    <span
                      [attr.class]="
                        selectedLanguage() === lang.value
                          ? chipCountActiveClass
                          : chipCountInactiveClass
                      "
                      >{{ lang.count }}</span
                    >
                  </button>
                }
              </div>

              <p
                class="text-xs sm:text-sm text-text-muted font-medium shrink-0 m-0"
                role="status"
                aria-live="polite"
              >
                Showing {{ filteredPosts().length }}
                {{ filteredPosts().length === 1 ? 'article' : 'articles' }}
              </p>
            </div>
          </div>

          <div class="relative -mx-1 sm:mx-0">
            <div
              #topicChipStrip
              appHorizontalScroll
              #topicScroll="appHorizontalScroll"
              role="group"
              aria-label="Filter articles by topic"
              appRovingFocus="horizontal"
              itemSelector="button"
              [manageTabindex]="true"
              (activeIndexChange)="selectTopic(topics[$event].value)"
              (focusin)="onChipFocusIn($event)"
              class="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar py-1 px-1 scroll-px-12 sm:flex-wrap sm:overflow-visible sm:py-0 sm:px-0 sm:scroll-px-0"
            >
              @for (topic of topics; track topic.value) {
                <button
                  type="button"
                  [attr.data-topic]="topic.value"
                  [attr.aria-pressed]="selectedTopic() === topic.value"
                  [attr.tabindex]="selectedTopic() === topic.value ? 0 : -1"
                  (click)="selectTopic(topic.value)"
                  class="inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  [class.bg-primary]="selectedTopic() === topic.value"
                  [class.text-primary-content]="selectedTopic() === topic.value"
                  [class.border-primary]="selectedTopic() === topic.value"
                  [class.font-bold]="selectedTopic() === topic.value"
                  [class.bg-base-200]="selectedTopic() !== topic.value"
                  [class.text-base-content]="selectedTopic() !== topic.value"
                  [class.border-border-subtle]="selectedTopic() !== topic.value"
                  [class.hover:border-primary]="selectedTopic() !== topic.value"
                  [class.font-medium]="selectedTopic() !== topic.value"
                >
                  <span>{{ topic.label }}</span>
                  <span
                    class="font-mono text-[11px] tabular-nums"
                    [class.opacity-80]="selectedTopic() === topic.value"
                    [class.text-text-muted]="selectedTopic() !== topic.value"
                    >{{ topic.count }}</span
                  >
                </button>
              }
            </div>

            @if (topicScroll.canScrollLeft()) {
              <div
                aria-hidden="true"
                data-scroll-fade="left"
                class="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-base-100 via-base-100/80 to-transparent sm:hidden"
              ></div>
            }

            @if (topicScroll.canScrollRight()) {
              <div
                aria-hidden="true"
                data-scroll-fade="right"
                class="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-base-100 via-base-100/80 to-transparent sm:hidden"
              ></div>
            }
          </div>
        </section>

        @if (filteredPosts().length > 0) {
          <ul role="list" class="list-none p-0 m-0 grid grid-cols-1 md:grid-cols-2 gap-6">
            @for (post of filteredPosts(); track post.slug; let isFirst = $first) {
              <li
                class="min-w-0 animate-in fade-in slide-in-from-bottom-4 duration-300"
                [class.md:col-span-2]="isFirst && isUnfiltered()"
              >
                <article
                  class="demo-card demo-card-interactive h-full p-6 group flex flex-col justify-between bg-base-200 border rounded-2xl overflow-hidden"
                  [class.sm:p-8]="isFirst && isUnfiltered()"
                  [class.border-primary/40]="isFirst && isUnfiltered()"
                  [class.border-border-subtle]="!(isFirst && isUnfiltered())"
                  [attr.data-featured]="isFirst && isUnfiltered() ? 'true' : null"
                >
                  <div>
                    @if (
                      (isFirst && isUnfiltered()) ||
                      post.channel === 'experimental' ||
                      post.channel === 'next'
                    ) {
                      <div class="flex items-center gap-2 mb-3">
                        @if (isFirst && isUnfiltered()) {
                          <span
                            class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold uppercase tracking-wider bg-primary/15 text-primary border border-primary/30"
                          >
                            <span
                              aria-hidden="true"
                              class="w-1.5 h-1.5 rounded-full bg-primary"
                            ></span>
                            Latest release &amp; featured
                          </span>
                        }
                        @if (post.channel === 'experimental') {
                          <span
                            data-testid="blog-channel-badge"
                            class="px-2.5 py-0.5 text-[11px] font-mono font-bold uppercase tracking-wider rounded-full bg-warning/15 text-warning border border-warning/30"
                            >Experimental</span
                          >
                        } @else if (post.channel === 'next') {
                          <span
                            data-testid="blog-channel-badge"
                            class="px-2.5 py-0.5 text-[11px] font-mono font-bold uppercase tracking-wider rounded-full bg-info/15 text-info border border-info/30"
                            >@next</span
                          >
                        }
                      </div>
                    }

                    <div class="flex flex-wrap items-center gap-1.5 mb-4">
                      @for (tag of post.tags.slice(0, maxVisibleTags); track tag) {
                        <span
                          class="px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider rounded-full bg-base-300/80 text-primary border border-border-subtle"
                          >{{ tag }}</span
                        >
                      }
                      @if (post.tags.length > maxVisibleTags) {
                        <span
                          class="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-base-300/60 text-text-muted border border-border-subtle"
                          [attr.title]="post.tags.slice(maxVisibleTags).join(', ')"
                          >+{{ post.tags.length - maxVisibleTags }}</span
                        >
                      }
                    </div>

                    <h2
                      [attr.lang]="post.lang === 'es' ? 'es' : null"
                      class="font-bold text-base-content m-0 mb-3 leading-snug tracking-tight group-hover:text-primary transition-colors duration-200"
                      [class.text-2xl]="isFirst && isUnfiltered()"
                      [class.sm:text-3xl]="isFirst && isUnfiltered()"
                      [class.text-xl]="!(isFirst && isUnfiltered())"
                    >
                      <a
                        [routerLink]="['/blog', post.slug]"
                        class="block no-underline text-inherit before:content-[''] before:absolute before:inset-0"
                      >
                        {{ post.title }}
                      </a>
                    </h2>

                    <p
                      [attr.lang]="post.lang === 'es' ? 'es' : null"
                      class="text-text-muted leading-relaxed m-0 mb-6"
                      [class.text-base]="isFirst && isUnfiltered()"
                      [class.max-w-3xl]="isFirst && isUnfiltered()"
                      [class.text-sm]="!(isFirst && isUnfiltered())"
                      [class.line-clamp-3]="!(isFirst && isUnfiltered())"
                    >
                      {{ post.excerpt }}
                    </p>
                  </div>

                  <div
                    class="flex items-center justify-between w-full mt-auto pt-4 border-t border-border-subtle text-xs gap-3"
                  >
                    <div class="flex items-center gap-2 text-text-muted font-mono tracking-tight">
                      <time [attr.datetime]="post.publishedAt">
                        {{ post.publishedAt }}
                      </time>
                      @if (post.readingTimeMinutes) {
                        <span aria-hidden="true">·</span>
                        <span>{{ post.readingTimeMinutes }} min read</span>
                      }
                    </div>
                    <span
                      aria-hidden="true"
                      class="text-primary font-semibold group-hover:text-primary-active transition-colors flex items-center gap-1.5 shrink-0"
                    >
                      <span>Read article</span>
                      <span class="transition-transform duration-200 group-hover:translate-x-1"
                        >→</span
                      >
                    </span>
                  </div>
                </article>
              </li>
            }
          </ul>
        } @else {
          <section
            aria-label="No matching articles"
            class="p-10 rounded-2xl bg-base-200 border border-border-subtle text-center flex flex-col items-center gap-4"
          >
            <h2 class="text-xl font-bold text-base-content m-0">No matching articles</h2>
            <p class="text-sm text-text-muted m-0 max-w-md">
              No articles matched your current search or topic filter. Try another keyword or clear
              active filters to browse all {{ posts.length }} articles.
            </p>
            <button type="button" (click)="clearFilters()" class="btn btn-primary btn-sm font-bold">
              Clear filters
            </button>
          </section>
        }
      </div>
    </main>

    <app-site-footer />
  `,
  styles: `
    .blog-glow-primary {
      background: radial-gradient(
        circle at center,
        color-mix(in oklab, var(--ah-primary) 10%, transparent) 0%,
        transparent 70%
      );
    }
    .blog-glow-secondary {
      background: radial-gradient(
        circle at center,
        color-mix(in oklab, var(--ah-accent) 10%, transparent) 0%,
        transparent 70%
      );
    }
  `,
})
export class BlogComponent {
  private readonly seo = inject(SeoService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);

  private readonly topicChipStrip = viewChild<ElementRef<HTMLElement>>('topicChipStrip');
  private readonly topicScroll = viewChild<HorizontalScrollStripDirective>('topicScroll');

  protected readonly posts = BLOG_POSTS;
  protected readonly topics = BLOG_TOPICS;
  protected readonly languages = buildBlogLanguageOptions();
  protected readonly maxVisibleTags = MAX_VISIBLE_TAGS;
  protected readonly chipActiveClass = CHIP_ACTIVE_CLASS;
  protected readonly chipInactiveClass = CHIP_INACTIVE_CLASS;
  protected readonly chipCountActiveClass = CHIP_COUNT_ACTIVE_CLASS;
  protected readonly chipCountInactiveClass = CHIP_COUNT_INACTIVE_CLASS;

  readonly searchQuery = signal<string>(this.route.snapshot.queryParamMap.get('q') ?? '');
  readonly selectedTopic = signal<BlogTopic>(
    normalizeTopic(this.route.snapshot.queryParamMap.get('topic')),
  );
  readonly selectedLanguage = signal<BlogLanguageFilter>(
    normalizeLanguage(this.route.snapshot.queryParamMap.get('lang')),
  );
  readonly isUnfiltered = computed(
    () =>
      this.selectedTopic() === 'all' &&
      this.selectedLanguage() === 'all' &&
      this.searchQuery().trim() === '',
  );

  readonly filteredPosts = computed(() => {
    const topic = this.selectedTopic();
    const lang = this.selectedLanguage();
    const query = this.searchQuery().trim().toLowerCase();

    return this.posts.filter((post) => {
      const postLang = post.lang ?? 'en';
      const matchesLanguage = lang === 'all' || postLang === lang;
      if (!matchesLanguage) return false;

      const matchesTopic = topic === 'all' || post.tags.some((tag) => tag.toLowerCase() === topic);
      if (!matchesTopic) return false;

      if (!query) return true;

      return (
        post.title.toLowerCase().includes(query) ||
        post.excerpt.toLowerCase().includes(query) ||
        post.tags.some((tag) => tag.toLowerCase().includes(query))
      );
    });
  });

  constructor() {
    this.seo.updateMetadata({
      title: 'Blog — Technical Insights & Engineering',
      description:
        'Deep dives into Angular architecture, high-fidelity library design, and the latest advancements in the web platform.',
      keywords: 'Angular, Blog, Architecture, Web Development, Performance',
      url: '/blog',
    });

    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const q = params.get('q') ?? '';
      const topic = normalizeTopic(params.get('topic'));
      const lang = normalizeLanguage(params.get('lang'));
      if (this.searchQuery() !== q) {
        this.searchQuery.set(q);
      }
      if (this.selectedTopic() !== topic) {
        this.selectedTopic.set(topic);
        this.scrollTopicIntoView(topic);
      }
      if (this.selectedLanguage() !== lang) {
        this.selectedLanguage.set(lang);
      }
    });

    afterNextRender(() => {
      if (this.selectedTopic() !== 'all') {
        this.scrollTopicIntoView(this.selectedTopic());
      }
    });
  }

  protected onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchQuery.set(value);
    this.syncQueryParams();
  }

  protected selectTopic(topic: BlogTopic): void {
    this.selectedTopic.set(topic);
    this.syncQueryParams();
    this.scrollTopicIntoView(topic);
    const count = this.filteredPosts().length;
    const topicLabel = topic === 'all' ? 'All topics' : topic;
    this.liveAnnouncer.announce(
      `Filtered by ${topicLabel}. Showing ${count} ${count === 1 ? 'article' : 'articles'}.`,
    );
  }

  protected selectLanguage(lang: BlogLanguageFilter): void {
    this.selectedLanguage.set(lang);
    this.syncQueryParams();
    const count = this.filteredPosts().length;
    const langLabel =
      lang === 'all' ? 'All languages' : lang === 'es' ? 'Spanish (ES)' : 'English (EN)';
    this.liveAnnouncer.announce(
      `Filtered by ${langLabel}. Showing ${count} ${count === 1 ? 'article' : 'articles'}.`,
    );
  }

  protected clearFilters(): void {
    this.searchQuery.set('');
    this.selectedTopic.set('all');
    this.selectedLanguage.set('all');
    this.syncQueryParams();
    this.scrollTopicIntoView('all');
    this.liveAnnouncer.announce(`Filters cleared. Showing all ${this.posts.length} articles.`);
  }

  protected onChipFocusIn(event: FocusEvent): void {
    const target = event.target;
    if (target instanceof HTMLElement && target.matches('button[data-topic]')) {
      this.topicScroll()?.scrollElementIntoView(target, { smooth: true });
    }
  }

  private scrollTopicIntoView(topic: BlogTopic): void {
    const strip = this.topicChipStrip()?.nativeElement;
    if (!strip) return;

    const chip = Array.from(strip.querySelectorAll<HTMLButtonElement>('button[data-topic]')).find(
      (btn) => btn.getAttribute('data-topic') === topic,
    );
    this.topicScroll()?.scrollElementIntoView(chip, { smooth: true });
  }

  private syncQueryParams(): void {
    const q = this.searchQuery().trim();
    const topic = this.selectedTopic();
    const lang = this.selectedLanguage();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        q: q || null,
        topic: topic === 'all' ? null : topic,
        lang: lang === 'all' ? null : lang,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
