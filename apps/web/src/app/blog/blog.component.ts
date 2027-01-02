import {
  ChangeDetectionStrategy,
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationStart, Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { ExternalLinkIconComponent } from '../shared/components/external-link-icon/external-link-icon.component';
import { SiteFooterComponent } from '../shared/components/site-footer/site-footer.component';
import { HorizontalScrollButtonDirective } from '../shared/directives/horizontal-scroll-button.directive';
import { HorizontalScrollStripDirective } from '../shared/directives/horizontal-scroll-strip.directive';
import { PopupDismissDirective } from '../shared/directives/popup-dismiss.directive';
import { RovingFocusDirective } from '../shared/directives/roving-focus.directive';
import { SeoService } from '../core/services/seo.service';
import { BLOG_POSTS } from './config/posts.data';
import {
  BLOG_TOPICS,
  buildBlogTopics,
  normalizeTopic,
  type BlogTopic,
  type BlogTopicItem,
} from './utils/blog-topics';

export { BLOG_TOPICS, type BlogTopic };

const MAX_VISIBLE_TAGS = 4;

const SEGMENT_BASE_CLASS =
  'inline-flex shrink-0 items-center justify-center px-3 py-1 rounded-full text-xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';
const SEGMENT_ACTIVE_CLASS = `${SEGMENT_BASE_CLASS} bg-base-100 text-base-content font-bold shadow-xs`;
const SEGMENT_INACTIVE_CLASS = `${SEGMENT_BASE_CLASS} text-text-muted hover:text-base-content font-medium`;

const FEED_MENU_ITEM_CLASS =
  'flex items-center justify-between gap-3 min-h-11 px-3 py-2 rounded-lg text-xs font-semibold text-base-content no-underline transition-colors hover:bg-base-200 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary whitespace-nowrap';

export type BlogLanguageFilter = 'all' | 'en' | 'es';

export interface BlogLanguageOption {
  readonly label: string;
  readonly value: BlogLanguageFilter;
  readonly count: number;
}

export interface BlogFeedLink {
  readonly href: string;
  readonly label: string;
  readonly ariaLabel: string;
  readonly icon: 'rss' | 'json';
  readonly hreflang?: string;
}

interface BlogCopy {
  readonly headingPrefix: string;
  readonly headingHighlight: string;
  readonly subtitle: string;
  readonly feedsNavAriaLabel: string;
  readonly feedsButtonLabel: string;
  readonly feedLinks: readonly BlogFeedLink[];
  readonly filterSectionAriaLabel: string;
  readonly searchLabel: string;
  readonly searchPlaceholder: string;
  readonly languageGroupAriaLabel: string;
  readonly allLanguagesLabel: string;
  readonly showingCount: (count: number) => string;
  readonly topicGroupAriaLabel: string;
  readonly allTopicsLabel: string;
  readonly scrollTopicsLeftAriaLabel: string;
  readonly scrollTopicsRightAriaLabel: string;
  readonly featuredBadge: string;
  readonly minReadSuffix: string;
  readonly readArticle: string;
  readonly emptySectionAriaLabel: string;
  readonly emptyHeading: string;
  readonly emptyBody: (total: number) => string;
  readonly clearFilters: string;
  readonly announceTopicFilter: (topicLabel: string, count: number) => string;
  readonly announceLanguageFilter: (
    lang: BlogLanguageFilter,
    topicReset: boolean,
    count: number,
  ) => string;
  readonly announceClearFilters: (total: number) => string;
  readonly seoTitle: string;
  readonly seoDescription: string;
  readonly seoKeywords: string;
  readonly seoLocale: 'en_US' | 'es_ES';
  readonly seoImageAlt?: string;
}

const BLOG_ALTERNATES = [
  { hreflang: 'en', url: '/blog' },
  { hreflang: 'es', url: '/es/blog' },
  { hreflang: 'x-default', url: '/blog' },
] as const;

const BLOG_COPY: Readonly<Record<'en' | 'es', BlogCopy>> = {
  en: {
    headingPrefix: 'Insights &',
    headingHighlight: 'Engineering',
    subtitle:
      'Deep dives into Angular architecture, high-fidelity library design, and the latest advancements in the web platform.',
    feedsNavAriaLabel: 'Blog syndication feeds',
    feedsButtonLabel: 'Feeds',
    feedLinks: [
      {
        href: 'rss.xml',
        label: 'RSS Feed',
        ariaLabel: 'RSS Feed, subscribe',
        icon: 'rss',
      },
      {
        href: 'feed.json',
        label: 'JSON Feed',
        ariaLabel: 'JSON Feed, subscribe',
        icon: 'json',
      },
      {
        href: 'rss-es.xml',
        label: 'RSS (ES)',
        ariaLabel: 'RSS (ES), subscribe via Spanish RSS feed',
        icon: 'rss',
        hreflang: 'es',
      },
      {
        href: 'feed-es.json',
        label: 'JSON (ES)',
        ariaLabel: 'JSON (ES), subscribe via Spanish JSON Feed',
        icon: 'json',
        hreflang: 'es',
      },
    ],
    filterSectionAriaLabel: 'Filter articles',
    searchLabel: 'Filter articles by title, tag, or package',
    searchPlaceholder: 'Filter articles by title, tag, or package...',
    languageGroupAriaLabel: 'Filter articles by language',
    allLanguagesLabel: 'All languages',
    showingCount: (count) => `Showing ${count} ${count === 1 ? 'article' : 'articles'}`,
    topicGroupAriaLabel: 'Filter articles by topic',
    allTopicsLabel: 'All topics',
    scrollTopicsLeftAriaLabel: 'Scroll topics left',
    scrollTopicsRightAriaLabel: 'Scroll topics right',
    featuredBadge: 'Latest release & featured',
    minReadSuffix: 'min read',
    readArticle: 'Read article',
    emptySectionAriaLabel: 'No matching articles',
    emptyHeading: 'No matching articles',
    emptyBody: (total) =>
      `No articles matched your current search or topic filter. Try another keyword or clear active filters to browse all ${total} articles.`,
    clearFilters: 'Clear filters',
    announceTopicFilter: (topicLabel, count) =>
      `Filtered by ${topicLabel}. Showing ${count} ${count === 1 ? 'article' : 'articles'}.`,
    announceLanguageFilter: (lang, topicReset, count) => {
      const langLabel =
        lang === 'all' ? 'All languages' : lang === 'es' ? 'Spanish (ES)' : 'English (EN)';
      const resetNotice = topicReset ? ' Topic reset to All topics.' : '';
      return `Filtered by ${langLabel}.${resetNotice} Showing ${count} ${count === 1 ? 'article' : 'articles'}.`;
    },
    announceClearFilters: (total) => `Filters cleared. Showing all ${total} articles.`,
    seoTitle: 'Blog — Technical Insights & Engineering',
    seoDescription:
      'Deep dives into Angular architecture, high-fidelity library design, and the latest advancements in the web platform.',
    seoKeywords: 'Angular, Blog, Architecture, Web Development, Performance',
    seoLocale: 'en_US',
  },
  es: {
    headingPrefix: 'Artículos e',
    headingHighlight: 'Ingeniería',
    subtitle:
      'Análisis en profundidad sobre arquitectura Angular, diseño de librerías de alta fidelidad y los últimos avances de la plataforma web.',
    feedsNavAriaLabel: 'Feeds de sindicación del blog',
    feedsButtonLabel: 'Feeds',
    feedLinks: [
      {
        href: 'rss.xml',
        label: 'Feed RSS (EN)',
        ariaLabel: 'Feed RSS (EN), suscribirse al feed RSS en inglés',
        icon: 'rss',
        hreflang: 'en',
      },
      {
        href: 'feed.json',
        label: 'Feed JSON (EN)',
        ariaLabel: 'Feed JSON (EN), suscribirse al feed JSON en inglés',
        icon: 'json',
        hreflang: 'en',
      },
      {
        href: 'rss-es.xml',
        label: 'Feed RSS (ES)',
        ariaLabel: 'Feed RSS (ES), suscribirse al feed RSS en español',
        icon: 'rss',
        hreflang: 'es',
      },
      {
        href: 'feed-es.json',
        label: 'Feed JSON (ES)',
        ariaLabel: 'Feed JSON (ES), suscribirse al feed JSON en español',
        icon: 'json',
        hreflang: 'es',
      },
    ],
    filterSectionAriaLabel: 'Filtrar artículos',
    searchLabel: 'Filtrar artículos por título, etiqueta o paquete',
    searchPlaceholder: 'Filtrar artículos por título, etiqueta o paquete...',
    languageGroupAriaLabel: 'Filtrar artículos por idioma',
    allLanguagesLabel: 'Todos los idiomas',
    showingCount: (count) => `Mostrando ${count} ${count === 1 ? 'artículo' : 'artículos'}`,
    topicGroupAriaLabel: 'Filtrar artículos por tema',
    allTopicsLabel: 'Todos los temas',
    scrollTopicsLeftAriaLabel: 'Desplazar temas a la izquierda',
    scrollTopicsRightAriaLabel: 'Desplazar temas a la derecha',
    featuredBadge: 'Último lanzamiento y destacado',
    minReadSuffix: 'min de lectura',
    readArticle: 'Leer artículo',
    emptySectionAriaLabel: 'No hay artículos que coincidan',
    emptyHeading: 'No hay artículos que coincidan',
    emptyBody: (total) =>
      `Ningún artículo coincide con tu búsqueda o filtro de tema actual. Prueba con otra palabra clave o limpia los filtros activos para explorar los ${total} artículos.`,
    clearFilters: 'Limpiar filtros',
    announceTopicFilter: (topicLabel, count) =>
      `Filtrado por ${topicLabel}. Mostrando ${count} ${count === 1 ? 'artículo' : 'artículos'}.`,
    announceLanguageFilter: (lang, topicReset, count) => {
      const langLabel =
        lang === 'all' ? 'Todos los idiomas' : lang === 'es' ? 'Español (ES)' : 'Inglés (EN)';
      const resetNotice = topicReset ? ' Tema restablecido a Todos los temas.' : '';
      return `Filtrado por ${langLabel}.${resetNotice} Mostrando ${count} ${count === 1 ? 'artículo' : 'artículos'}.`;
    },
    announceClearFilters: (total) => `Filtros limpiados. Mostrando los ${total} artículos.`,
    seoTitle: 'Blog — Artículos Técnicos e Ingeniería',
    seoDescription:
      'Análisis en profundidad sobre arquitectura Angular, diseño de librerías de alta fidelidad y los últimos avances de la plataforma web.',
    seoKeywords: 'Angular, Blog, Arquitectura, Desarrollo Web, Rendimiento, Signals',
    seoLocale: 'es_ES',
    seoImageAlt:
      'Angular Helpers — Blog técnico en español sobre arquitectura Angular, Signals y plataforma web',
  },
};

export function normalizeLanguage(raw: string | null): BlogLanguageFilter {
  if (!raw) return 'all';
  const normalized = raw.trim().toLowerCase();
  return normalized === 'en' || normalized === 'es' ? normalized : 'all';
}

function buildBlogLanguageOptions(allLanguagesLabel: string): readonly BlogLanguageOption[] {
  const spanishCount = BLOG_POSTS.filter((post) => post.lang === 'es').length;
  const englishCount = BLOG_POSTS.length - spanishCount;
  return [
    { label: allLanguagesLabel, value: 'all', count: BLOG_POSTS.length },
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
    HorizontalScrollButtonDirective,
    PopupDismissDirective,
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

      <div class="max-width-container py-8 sm:py-16 max-w-6xl relative z-10">
        <header
          class="relative z-20 mb-6 sm:mb-8 animate-in fade-in slide-in-from-top-6 duration-700"
        >
          <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1
                class="text-4xl sm:text-5xl font-black text-base-content tracking-tight leading-tight m-0 mb-3"
              >
                {{ copy().headingPrefix }}
                <span class="text-gradient-display">{{ copy().headingHighlight }}</span>
              </h1>
              <p class="text-base sm:text-lg text-text-muted leading-relaxed m-0 max-w-2xl">
                {{ copy().subtitle }}
              </p>
            </div>

            <nav
              [attr.aria-label]="copy().feedsNavAriaLabel"
              class="relative self-start sm:self-auto shrink-0"
              [appPopupDismiss]="feedsMenuOpen()"
              [restoreFocusTarget]="feedsTrigger"
              (popupDismiss)="closeFeedsMenu(false)"
            >
              <button
                #feedsTrigger
                type="button"
                data-testid="blog-feeds-trigger"
                aria-haspopup="menu"
                [attr.aria-expanded]="feedsMenuOpen()"
                [attr.aria-controls]="feedsMenuOpen() ? 'blog-feeds-menu' : null"
                (click)="toggleFeedsMenu()"
                (keydown)="onFeedsTriggerKeydown($event)"
                class="inline-flex items-center justify-center gap-2 min-h-11 px-3.5 py-2 rounded-xl text-xs font-semibold bg-base-200 border border-border-control text-base-content transition-colors hover:border-primary hover:text-primary cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary whitespace-nowrap"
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
                <span>{{ copy().feedsButtonLabel }}</span>
                <svg
                  aria-hidden="true"
                  class="w-3.5 h-3.5 text-text-muted transition-transform duration-150 shrink-0"
                  [class.rotate-180]="feedsMenuOpen()"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  viewBox="0 0 24 24"
                >
                  <path d="M6 9l6 6 6-6" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>

              @if (feedsMenuOpen()) {
                <div
                  #feedsMenu
                  id="blog-feeds-menu"
                  role="menu"
                  [attr.aria-label]="copy().feedsNavAriaLabel"
                  appRovingFocus="vertical"
                  [manageTabindex]="true"
                  itemSelector="[role='menuitem']"
                  class="absolute left-0 sm:left-auto sm:right-0 mt-2 w-56 rounded-xl bg-bg-elevated border border-border p-1.5 shadow-[var(--ah-shadow-elevated)] z-50"
                >
                  @for (feed of feedLinks(); track feed.href) {
                    <a
                      role="menuitem"
                      [attr.tabindex]="$first ? 0 : -1"
                      [attr.href]="feed.href"
                      [attr.hreflang]="feed.hreflang ?? null"
                      target="_blank"
                      rel="noopener noreferrer"
                      [attr.aria-label]="feed.ariaLabel"
                      (click)="closeFeedsMenu(false)"
                      [attr.class]="feedMenuItemClass"
                    >
                      <span class="inline-flex items-center gap-2">
                        @if (feed.icon === 'rss') {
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
                        } @else {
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
                        }
                        <span>{{ feed.label }}</span>
                      </span>
                      <app-external-link-icon class="text-text-muted" />
                    </a>
                  }
                </div>
              }
            </nav>
          </div>
        </header>

        <!-- Discovery Toolbar -->
        <section
          [attr.aria-label]="copy().filterSectionAriaLabel"
          class="mb-6 sm:mb-8 space-y-3 sm:space-y-4"
        >
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="relative w-full sm:max-w-md">
              <label for="blog-article-search" class="sr-only">
                {{ copy().searchLabel }}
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
                [attr.placeholder]="copy().searchPlaceholder"
                class="w-full pl-10 pr-4 py-2 text-sm bg-base-200 border border-border-control rounded-full sm:rounded-xl text-base-content placeholder:text-text-muted focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-colors"
              />
            </div>

            <div class="flex items-center justify-between sm:justify-end gap-2 sm:gap-3">
              <div
                role="group"
                [attr.aria-label]="copy().languageGroupAriaLabel"
                data-testid="language-segmented-control"
                appRovingFocus="horizontal"
                itemSelector="button"
                [manageTabindex]="true"
                (activeIndexChange)="selectLanguage(languages()[$event].value)"
                class="inline-flex items-center p-0.5 rounded-full bg-base-300/70 border border-border-control"
              >
                @for (lang of languages(); track lang.value) {
                  <button
                    type="button"
                    [attr.data-lang]="lang.value"
                    [attr.aria-pressed]="selectedLanguage() === lang.value"
                    [attr.tabindex]="selectedLanguage() === lang.value ? 0 : -1"
                    (click)="selectLanguage(lang.value)"
                    [attr.class]="
                      selectedLanguage() === lang.value ? segmentActiveClass : segmentInactiveClass
                    "
                  >
                    <span>{{ lang.label }}</span>
                  </button>
                }
              </div>

              <p
                class="text-xs sm:text-sm text-text-muted font-medium shrink-0 whitespace-nowrap m-0"
                role="status"
                aria-live="polite"
              >
                {{ copy().showingCount(filteredPosts().length) }}
              </p>
            </div>
          </div>

          <div class="flex items-center gap-1 sm:block">
            @if (topicScroll.hasOverflow()) {
              <button
                type="button"
                data-scroll-arrow="left"
                [attr.aria-label]="copy().scrollTopicsLeftAriaLabel"
                [appHorizontalScrollButton]="topicScroll"
                direction="left"
                class="group shrink-0 min-w-11 min-h-11 inline-flex items-center justify-center rounded-full sm:hidden cursor-pointer aria-disabled:opacity-35 aria-disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span
                  aria-hidden="true"
                  class="w-7 h-7 rounded-full bg-base-200 border border-border-control shadow-sm inline-flex items-center justify-center text-base-content group-not-aria-disabled:group-hover:border-primary group-not-aria-disabled:group-hover:text-primary group-aria-disabled:bg-base-200/40 transition-colors"
                >
                  <svg
                    class="w-3.5 h-3.5"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.25"
                    viewBox="0 0 24 24"
                  >
                    <path d="m15 18-6-6 6-6" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </span>
              </button>
            }

            <div class="relative flex-1 min-w-0">
              <div
                #topicChipStrip
                appHorizontalScroll
                #topicScroll="appHorizontalScroll"
                role="group"
                [attr.aria-label]="copy().topicGroupAriaLabel"
                appRovingFocus="horizontal"
                itemSelector="button"
                [manageTabindex]="true"
                (activeIndexChange)="onTopicIndexChange($event)"
                (focusin)="onChipFocusIn($event)"
                class="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar py-1 px-1 scroll-px-2 sm:flex-wrap sm:overflow-visible sm:py-0 sm:px-0 sm:scroll-px-0"
              >
                @for (topic of topics(); track topic.value) {
                  <button
                    type="button"
                    [attr.data-topic]="topic.value"
                    [attr.aria-pressed]="selectedTopic() === topic.value"
                    [attr.tabindex]="focusableTopic() === topic.value ? 0 : -1"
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
                  class="pointer-events-none absolute inset-y-0 left-0 w-7 bg-gradient-to-r from-base-100 via-base-100/85 to-transparent sm:hidden"
                ></div>
              }

              @if (topicScroll.canScrollRight()) {
                <div
                  aria-hidden="true"
                  data-scroll-fade="right"
                  class="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-base-100 via-base-100/85 to-transparent sm:hidden"
                ></div>
              }
            </div>

            @if (topicScroll.hasOverflow()) {
              <button
                type="button"
                data-scroll-arrow="right"
                [attr.aria-label]="copy().scrollTopicsRightAriaLabel"
                [appHorizontalScrollButton]="topicScroll"
                direction="right"
                class="group shrink-0 min-w-11 min-h-11 inline-flex items-center justify-center rounded-full sm:hidden cursor-pointer aria-disabled:opacity-35 aria-disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span
                  aria-hidden="true"
                  class="w-7 h-7 rounded-full bg-base-200 border border-border-control shadow-sm inline-flex items-center justify-center text-base-content group-not-aria-disabled:group-hover:border-primary group-not-aria-disabled:group-hover:text-primary group-aria-disabled:bg-base-200/40 transition-colors"
                >
                  <svg
                    class="w-3.5 h-3.5"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.25"
                    viewBox="0 0 24 24"
                  >
                    <path d="m9 18 6-6-6-6" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </span>
              </button>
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
                            {{ copy().featuredBadge }}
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
                        <span>{{ post.readingTimeMinutes }} {{ copy().minReadSuffix }}</span>
                      }
                    </div>
                    <span
                      aria-hidden="true"
                      class="text-primary font-semibold group-hover:text-primary-active transition-colors flex items-center gap-1.5 shrink-0"
                    >
                      <span>{{ copy().readArticle }}</span>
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
            [attr.aria-label]="copy().emptySectionAriaLabel"
            class="p-10 rounded-2xl bg-base-200 border border-border-subtle text-center flex flex-col items-center gap-4"
          >
            <h2 class="text-xl font-bold text-base-content m-0">{{ copy().emptyHeading }}</h2>
            <p class="text-sm text-text-muted m-0 max-w-md">
              {{ copy().emptyBody(activeLanguagePostCount()) }}
            </p>
            <button type="button" (click)="clearFilters()" class="btn btn-primary btn-sm font-bold">
              {{ copy().clearFilters }}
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
  private readonly injector = inject(Injector);

  private readonly topicChipStrip = viewChild<ElementRef<HTMLElement>>('topicChipStrip');
  private readonly topicScroll = viewChild<HorizontalScrollStripDirective>('topicScroll');
  private readonly feedsTrigger = viewChild<ElementRef<HTMLButtonElement>>('feedsTrigger');
  private readonly feedsMenu = viewChild('feedsMenu', { read: RovingFocusDirective });
  private readonly canonicalTopicValues = new Set(BLOG_TOPICS.map((topic) => topic.value));

  protected readonly posts = BLOG_POSTS;
  protected readonly maxVisibleTags = MAX_VISIBLE_TAGS;
  protected readonly segmentActiveClass = SEGMENT_ACTIVE_CLASS;
  protected readonly segmentInactiveClass = SEGMENT_INACTIVE_CLASS;
  protected readonly feedMenuItemClass = FEED_MENU_ITEM_CLASS;
  protected readonly feedsMenuOpen = signal(false);

  readonly searchQuery = signal<string>(this.route.snapshot.queryParamMap.get('q') ?? '');
  readonly selectedLanguage = signal<BlogLanguageFilter>(
    this.resolveLanguage(this.route.snapshot.queryParamMap.get('lang')),
  );
  protected readonly isSpanish = computed(() => this.selectedLanguage() === 'es');
  protected readonly activeLanguagePostCount = computed(() => {
    const lang = this.selectedLanguage();
    return lang === 'all'
      ? this.posts.length
      : this.posts.filter((post) => (post.lang ?? 'en') === lang).length;
  });
  protected readonly copy = computed<BlogCopy>(() => BLOG_COPY[this.isSpanish() ? 'es' : 'en']);
  protected readonly languages = computed<readonly BlogLanguageOption[]>(() =>
    buildBlogLanguageOptions(this.copy().allLanguagesLabel),
  );
  protected readonly feedLinks = computed<readonly BlogFeedLink[]>(() => this.copy().feedLinks);
  readonly topics = computed<readonly BlogTopicItem[]>(() =>
    this.getTopicsForLanguage(this.selectedLanguage(), this.copy().allTopicsLabel),
  );
  readonly selectedTopic = signal<BlogTopic>(
    this.resolveTopicForLanguage(
      normalizeTopic(this.route.snapshot.queryParamMap.get('topic')),
      this.selectedLanguage(),
    ),
  );
  readonly focusableTopic = computed<BlogTopic>(() => {
    const selected = this.selectedTopic();
    return this.topics().some((topic) => topic.value === selected) ? selected : 'all';
  });
  readonly isUnfiltered = computed(
    () =>
      this.selectedTopic() === 'all' &&
      this.selectedLanguage() === this.getDefaultLanguage() &&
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
    effect(() => {
      const copy = this.copy();
      const isSpanish = this.isSpanish();
      this.seo.updateMetadata({
        title: copy.seoTitle,
        description: copy.seoDescription,
        keywords: copy.seoKeywords,
        url: isSpanish ? '/es/blog' : '/blog',
        locale: copy.seoLocale,
        alternates: BLOG_ALTERNATES,
        ...(isSpanish
          ? {
              image: '/og-card-es.png',
              imageWidth: '1200',
              imageHeight: '627',
              imageAlt: copy.seoImageAlt,
            }
          : {}),
      });
    });

    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const q = params.get('q') ?? '';
      const lang = this.resolveLanguage(params.get('lang'));
      const rawTopic = params.get('topic');
      const normalizedTopic = normalizeTopic(rawTopic);

      if (this.searchQuery() !== q) {
        this.searchQuery.set(q);
      }
      if (this.selectedLanguage() !== lang) {
        this.selectedLanguage.set(lang);
      }

      const topic = this.resolveTopicForLanguage(normalizedTopic, lang);
      if (this.selectedTopic() !== topic) {
        this.selectedTopic.set(topic);
        this.scrollTopicIntoView(topic);
      }

      if (normalizedTopic !== topic || (rawTopic !== null && topic === 'all')) {
        this.syncQueryParams();
      }
    });

    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationStart),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.feedsMenuOpen.set(false);
      });

    effect(() => {
      this.topics();
      this.topicScroll()?.refresh();
    });

    afterNextRender(() => {
      if (this.selectedTopic() !== 'all') {
        this.scrollTopicIntoView(this.selectedTopic());
      }
    });
  }

  protected toggleFeedsMenu(): void {
    if (this.feedsMenuOpen()) {
      this.closeFeedsMenu(false);
      return;
    }
    this.openFeedsMenuAndFocus(0);
  }

  protected closeFeedsMenu(restoreFocus = false): void {
    if (!this.feedsMenuOpen()) {
      return;
    }
    this.feedsMenuOpen.set(false);
    if (restoreFocus) {
      this.feedsTrigger()?.nativeElement.focus();
    }
  }

  protected onFeedsTriggerKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.openFeedsMenuAndFocus(0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.openFeedsMenuAndFocus(this.feedLinks().length - 1);
    }
  }

  protected onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchQuery.set(value);
    this.syncQueryParams();
  }

  protected onTopicIndexChange(index: number): void {
    const topic = this.topics()[index];
    if (topic) {
      this.selectTopic(topic.value);
    }
  }

  protected selectTopic(topic: BlogTopic): void {
    this.selectedTopic.set(topic);
    this.syncQueryParams();
    this.scrollTopicIntoView(topic);
    const count = this.filteredPosts().length;
    const copy = this.copy();
    const topicLabel = topic === 'all' ? copy.allTopicsLabel : topic;
    this.liveAnnouncer.announce(copy.announceTopicFilter(topicLabel, count));
  }

  protected selectLanguage(lang: BlogLanguageFilter): void {
    this.selectedLanguage.set(lang);
    const currentTopic = this.selectedTopic();
    const resolvedTopic = this.resolveTopicForLanguage(currentTopic, lang);
    const topicReset = resolvedTopic !== currentTopic;
    if (topicReset) {
      this.selectedTopic.set(resolvedTopic);
    }
    this.navigateForLanguage(lang);
    if (topicReset) {
      this.scrollTopicIntoView('all');
    }
    const count = this.filteredPosts().length;
    this.liveAnnouncer.announce(this.copy().announceLanguageFilter(lang, topicReset, count));
  }

  protected clearFilters(): void {
    this.searchQuery.set('');
    this.selectedTopic.set('all');
    this.syncQueryParams();
    this.scrollTopicIntoView('all');
    this.liveAnnouncer.announce(this.copy().announceClearFilters(this.filteredPosts().length));
  }

  protected onChipFocusIn(event: FocusEvent): void {
    const target = event.target;
    if (target instanceof HTMLElement && target.matches('button[data-topic]')) {
      this.topicScroll()?.scrollElementIntoView(target, { smooth: true });
    }
  }

  private openFeedsMenuAndFocus(targetIndex: number): void {
    this.feedsMenuOpen.set(true);
    afterNextRender(
      () => {
        if (!this.feedsMenuOpen()) {
          return;
        }
        this.feedsMenu()?.focusItem(targetIndex);
      },
      { injector: this.injector },
    );
  }

  private scrollTopicIntoView(topic: BlogTopic): void {
    const strip = this.topicChipStrip()?.nativeElement;
    if (!strip) return;

    if (topic === 'all') {
      strip.scrollLeft = 0;
      this.topicScroll()?.refresh();
      return;
    }

    const chip = Array.from(strip.querySelectorAll<HTMLButtonElement>('button[data-topic]')).find(
      (btn) => btn.getAttribute('data-topic') === topic,
    );
    this.topicScroll()?.scrollElementIntoView(chip, { smooth: true });
  }

  private getTopicsForLanguage(
    lang: BlogLanguageFilter,
    allTopicsLabel = BLOG_COPY[lang === 'es' ? 'es' : 'en'].allTopicsLabel,
  ): readonly BlogTopicItem[] {
    const languagePosts =
      lang === 'all' ? this.posts : this.posts.filter((post) => (post.lang ?? 'en') === lang);

    return buildBlogTopics(languagePosts)
      .filter(
        (topic) =>
          topic.value === 'all' || (this.canonicalTopicValues.has(topic.value) && topic.count > 0),
      )
      .map((topic) => (topic.value === 'all' ? { ...topic, label: allTopicsLabel } : topic));
  }

  private resolveTopicForLanguage(topic: BlogTopic, lang: BlogLanguageFilter): BlogTopic {
    if (topic === 'all') {
      return 'all';
    }
    const availableTopics =
      lang === this.selectedLanguage() ? this.topics() : this.getTopicsForLanguage(lang);
    return availableTopics.some((item) => item.value === topic) ? topic : 'all';
  }

  private getDefaultLanguage(): BlogLanguageFilter {
    const raw = this.route.snapshot.data?.['defaultLang'];
    if (typeof raw === 'string') {
      return normalizeLanguage(raw);
    }
    const cleanPath = this.router.url.split(/[?#]/, 1)[0].replace(/\/+$/, '');
    return cleanPath === '/es/blog' ? 'es' : 'all';
  }

  private resolveLanguage(rawLang: string | null): BlogLanguageFilter {
    return rawLang !== null ? normalizeLanguage(rawLang) : this.getDefaultLanguage();
  }

  private navigateForLanguage(lang: BlogLanguageFilter): void {
    const q = this.searchQuery().trim();
    const topic = this.selectedTopic();
    const targetRoute = lang === 'es' ? '/es/blog' : '/blog';
    void this.router.navigate([targetRoute], {
      queryParams: {
        q: q || null,
        topic: topic === 'all' ? null : topic,
        lang: lang === 'en' ? 'en' : null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private syncQueryParams(): void {
    const q = this.searchQuery().trim();
    const topic = this.selectedTopic();
    const lang = this.selectedLanguage();
    const isSpanishRoute = this.getDefaultLanguage() === 'es';
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        q: q || null,
        topic: topic === 'all' ? null : topic,
        lang: lang === 'all' || (isSpanishRoute && lang === 'es') ? null : lang,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
