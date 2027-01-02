import { isPlatformBrowser, Location } from '@angular/common';
import {
  ChangeDetectionStrategy,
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
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { injectClipboard } from '@angular-helpers/browser-web-apis/clipboard';
import {
  formatPackageWithChannel,
  resolveReleaseChannel,
  type ReleaseChannel,
} from '../../../core/config/release-channel';
import { LocaleService } from '../../../core/services/locale.service';
import { DocsTocScrollSpyService } from '../../../shared/components/toc/docs-toc-scroll-spy.service';
import { DocsTocComponent } from '../../../shared/components/toc/docs-toc.component';
import type { DocsTocItem } from '../../../shared/components/toc/docs-toc.utils';
import { ES_PACKAGES } from '../../../es/es-packages.data';
import { ExternalLinkIconComponent } from '../../../shared/components/external-link-icon/external-link-icon.component';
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
const HISTORICAL_POST_CUTOFF = '2026-12-01';

interface BlogPostCopy {
  readonly breadcrumbAriaLabel: string;
  readonly backToBlog: string;
  readonly publishedPrefix: string;
  readonly minReadSuffix: string;
  readonly byPrefix: string;
  readonly translationBannerAriaLabel: string;
  readonly translationLead: string;
  readonly translationCta: string;
  readonly historicalAriaLabel: string;
  readonly historicalLead: string;
  readonly historicalBodyPrefix: string;
  readonly historicalBodyMiddle: string;
  readonly historicalDocsPrefix: string;
  readonly historicalDocsSuffix: string;
  readonly historicalBodyEnd: string;
  readonly quickInstallAriaLabel: string;
  readonly tryInstall: string;
  readonly readDocs: string;
  readonly openLiveDemo: string;
  readonly exploreEyebrow: string;
  readonly exploreHeading: string;
  readonly exploreBody: string;
  readonly sidebarExploreBody: string;
  readonly shareAriaLabel: string;
  readonly writtenBy: string;
  readonly followSubtitle: string;
  readonly followOnLinkedIn: string;
  readonly linkCopiedAnnouncement: string;
  readonly continueReading: string;
  readonly allArticles: string;
  readonly asideAriaLabel: string;
  readonly errorHeading: string;
  readonly errorBody: string;
  readonly retry: string;
  readonly copyLabel: string;
  readonly copiedLabel: string;
  readonly copyFailedLabel: string;
  readonly codeCopiedAnnouncement: string;
  readonly codeCopyFailedAnnouncement: string;
}

const BLOG_POST_COPY: Readonly<Record<'en' | 'es', BlogPostCopy>> = {
  en: {
    breadcrumbAriaLabel: 'Breadcrumb',
    backToBlog: 'Back to Blog',
    publishedPrefix: 'Published',
    minReadSuffix: 'min read',
    byPrefix: 'By',
    translationBannerAriaLabel: 'Available translation',
    translationLead: 'Also available in Spanish',
    translationCta: 'Leer en español',
    historicalAriaLabel: 'Historical release notice',
    historicalLead: 'Historical release article:',
    historicalBodyPrefix: 'This post was published on',
    historicalBodyMiddle:
      'and covers an earlier release of Angular Helpers. Some APIs or paths may have evolved — see the',
    historicalDocsPrefix: 'current',
    historicalDocsSuffix: 'documentation',
    historicalBodyEnd: 'for the latest guidance.',
    quickInstallAriaLabel: 'Quick install',
    tryInstall: 'Try & Install',
    readDocs: 'Read Docs',
    openLiveDemo: 'Open Live Demo',
    exploreEyebrow: 'Explore Angular Helpers',
    exploreHeading: 'Ready to build with Angular Helpers?',
    exploreBody: 'Browse the documentation or try interactive demos across all packages.',
    sidebarExploreBody: 'Browse documentation and interactive demos across all packages.',
    shareAriaLabel: 'Share this article',
    writtenBy: 'Written by',
    followSubtitle: 'Follow on LinkedIn for Angular 22+ signals, workers, and architecture notes.',
    followOnLinkedIn: 'Follow on LinkedIn',
    linkCopiedAnnouncement: 'Article link copied to clipboard.',
    continueReading: 'Continue reading',
    allArticles: 'All articles',
    asideAriaLabel: 'Article tools and navigation',
    errorHeading: "Couldn't load this article",
    errorBody:
      'A network or server error prevented loading this post. Check your connection and try again.',
    retry: 'Retry',
    copyLabel: 'Copy',
    copiedLabel: 'Copied!',
    copyFailedLabel: 'Copy failed',
    codeCopiedAnnouncement: 'Code copied to clipboard',
    codeCopyFailedAnnouncement: 'Failed to copy code to clipboard',
  },
  es: {
    breadcrumbAriaLabel: 'Ruta de navegación',
    backToBlog: 'Volver al blog',
    publishedPrefix: 'Publicado el',
    minReadSuffix: 'min de lectura',
    byPrefix: 'Por',
    translationBannerAriaLabel: 'Traducción disponible',
    translationLead: 'También disponible en inglés',
    translationCta: 'Ver versión en inglés',
    historicalAriaLabel: 'Aviso de versión anterior',
    historicalLead: 'Artículo de versión anterior:',
    historicalBodyPrefix: 'Este artículo se publicó el',
    historicalBodyMiddle:
      'y cubre una versión anterior de Angular Helpers. Algunas APIs o rutas pueden haber cambiado; consulta la',
    historicalDocsPrefix: 'documentación actual de',
    historicalDocsSuffix: '',
    historicalBodyEnd: 'para ver la guía más reciente.',
    quickInstallAriaLabel: 'Instalación rápida',
    tryInstall: 'Probar e instalar',
    readDocs: 'Ver documentación',
    openLiveDemo: 'Abrir demo en vivo',
    exploreEyebrow: 'Explorar Angular Helpers',
    exploreHeading: '¿Listo para construir con Angular Helpers?',
    exploreBody: 'Explora la documentación o prueba las demos interactivas de todos los paquetes.',
    sidebarExploreBody: 'Explora la documentación y las demos interactivas de todos los paquetes.',
    shareAriaLabel: 'Compartir este artículo',
    writtenBy: 'Escrito por',
    followSubtitle:
      'Sígueme en LinkedIn para notas sobre Angular 22+, Signals, workers y arquitectura.',
    followOnLinkedIn: 'Seguir en LinkedIn',
    linkCopiedAnnouncement: 'Enlace del artículo copiado al portapapeles.',
    continueReading: 'Seguir leyendo',
    allArticles: 'Todos los artículos',
    asideAriaLabel: 'Herramientas y navegación del artículo',
    errorHeading: 'No se pudo cargar este artículo',
    errorBody:
      'Un error de red o del servidor impidió cargar este artículo. Comprueba tu conexión e inténtalo de nuevo.',
    retry: 'Reintentar',
    copyLabel: 'Copiar',
    copiedLabel: '¡Copiado!',
    copyFailedLabel: 'Error al copiar',
    codeCopiedAnnouncement: 'Código copiado al portapapeles',
    codeCopyFailedAnnouncement: 'No se pudo copiar el código al portapapeles',
  },
};

@Component({
  selector: 'app-blog-post',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [
    RouterLink,
    ExternalLinkIconComponent,
    SiteFooterComponent,
    PackageManagerSwitcherComponent,
    ShareActionsComponent,
    NotFoundComponent,
    DocsTocComponent,
  ],
  providers: [DocsTocScrollSpyService],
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
          <nav class="mb-5" [attr.aria-label]="copy().breadcrumbAriaLabel">
            <a
              [routerLink]="blogIndexPath()"
              class="inline-flex items-center min-h-6 gap-1.5 text-xs font-semibold text-text-muted no-underline hover:text-primary transition-colors"
            >
              <span aria-hidden="true">←</span>
              <span>{{ copy().backToBlog }}</span>
            </a>
          </nav>

          <div class="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
            <article class="lg:col-span-8 min-w-0">
              <header class="mb-6 pb-5 border-b border-border-subtle">
                <div class="flex flex-wrap items-center gap-2 mb-4" data-purpose="article-tags">
                  @if (d.meta.channel === 'experimental') {
                    <span
                      data-testid="article-channel-badge"
                      class="inline-flex items-center min-h-6 rounded-full border border-warning/30 bg-warning/15 px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-warning"
                    >
                      Experimental
                    </span>
                  } @else if (d.meta.channel === 'next') {
                    <span
                      data-testid="article-channel-badge"
                      class="inline-flex items-center min-h-6 rounded-full border border-info/30 bg-info/15 px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-info"
                    >
                      @next
                    </span>
                  }
                  @for (item of tagLinks(); track item.tag) {
                    <a
                      [routerLink]="blogIndexPath()"
                      [queryParams]="item.queryParams"
                      class="inline-flex items-center min-h-6 rounded-full border border-primary/25 bg-base-200/80 px-2.5 py-0.5 font-mono text-[11px] font-medium text-primary no-underline transition-colors hover:border-primary/60 hover:bg-primary/10"
                    >
                      {{ item.tag }}
                    </a>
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
                      {{ copy().publishedPrefix }} {{ d.meta.publishedAt }}
                    </time>
                    @if (d.readingTimeMinutes) {
                      <span aria-hidden="true">·</span>
                      <span>{{ d.readingTimeMinutes }} {{ copy().minReadSuffix }}</span>
                    }
                    <span aria-hidden="true">·</span>
                    <span>
                      {{ copy().byPrefix }}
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
                    [subject]="isSpanishPost() ? 'artículo' : 'article'"
                    [locale]="isSpanishPost() ? 'es' : 'en'"
                    utmCampaign="blog-share"
                  />
                </div>
              </header>

              @if (alternatePost(); as alt) {
                <nav
                  [attr.aria-label]="copy().translationBannerAriaLabel"
                  data-testid="translation-switcher"
                  class="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-sm text-base-content"
                >
                  <span class="font-medium text-base-content/90">
                    {{ copy().translationLead }}
                  </span>
                  <a
                    [routerLink]="['/blog', alt.slug]"
                    [attr.hreflang]="alt.hreflang"
                    [attr.lang]="alt.linkLang"
                    data-testid="translation-switcher-link"
                    class="inline-flex items-center gap-1.5 min-h-6 font-semibold text-primary hover:underline underline-offset-4 no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded"
                  >
                    <span>{{ copy().translationCta }}</span>
                    <span aria-hidden="true">→</span>
                  </a>
                </nav>
              }

              @if (isHistoricalPost()) {
                <div
                  role="note"
                  [attr.aria-label]="copy().historicalAriaLabel"
                  data-testid="historical-post-banner"
                  class="mb-6 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3.5 text-sm text-base-content"
                >
                  <p class="m-0 leading-relaxed">
                    <strong class="font-bold">{{ copy().historicalLead }}</strong>
                    {{ copy().historicalBodyPrefix }} {{ d.meta.publishedAt }}
                    {{ copy().historicalBodyMiddle }}
                    <a
                      [routerLink]="relatedPackage()?.docsLink ?? '/docs'"
                      class="font-semibold text-primary underline underline-offset-4 hover:text-primary/80"
                    >
                      {{ copy().historicalDocsPrefix }}
                      {{ relatedPackage()?.title ?? 'Angular Helpers' }}
                      @if (copy().historicalDocsSuffix) {
                        {{ copy().historicalDocsSuffix }}
                      }
                    </a>
                    {{ copy().historicalBodyEnd }}
                  </p>
                </div>
              }

              @if (relatedPackage(); as pkg) {
                <section
                  [attr.aria-label]="copy().quickInstallAriaLabel"
                  data-purpose="mobile-install-bar"
                  class="lg:hidden mb-4 rounded-xl border border-border-subtle bg-base-200/80 p-3 flex flex-col gap-2.5"
                >
                  <div class="flex items-center gap-2 min-w-0">
                    <span
                      class="font-mono text-[10px] font-bold uppercase tracking-widest text-primary shrink-0"
                    >
                      {{ copy().tryInstall }}
                    </span>
                    <code class="truncate font-mono text-xs text-base-content/90">
                      {{ installPackageName() }}
                    </code>
                  </div>
                  <app-package-manager-switcher
                    [pkg]="pkg.npmPackage"
                    [releaseChannel]="installReleaseChannel()"
                    [compact]="true"
                    [stacked]="true"
                    [embedded]="true"
                    commandTestId="mobile-install-command"
                  />
                  <div class="flex flex-wrap items-center gap-2">
                    <a
                      [routerLink]="pkg.docsLink"
                      class="btn btn-primary btn-xs font-bold no-underline"
                    >
                      {{ copy().readDocs }}
                    </a>
                    @if (pkg.demoLink) {
                      <a
                        [routerLink]="pkg.demoLink"
                        class="btn btn-xs bg-base-100 border border-border-subtle text-base-content hover:border-primary hover:text-primary no-underline font-bold"
                      >
                        {{ copy().openLiveDemo }}
                      </a>
                    }
                  </div>
                </section>
              }

              @if (tocItems().length > 0) {
                <app-docs-toc
                  variant="mobile"
                  mobileBreakpoint="lg"
                  [locale]="isSpanishPost() ? 'es' : 'en'"
                  [items]="tocItems()"
                  [activeId]="activeTocId()"
                  (itemSelect)="onTocItemSelect($event)"
                />
              }

              <div class="prose-angular" [innerHTML]="d.html"></div>

              <section
                aria-labelledby="try-install-heading"
                class="mt-14 p-6 sm:p-8 rounded-2xl bg-base-200 border border-border-subtle"
              >
                @if (relatedPackage(); as pkg) {
                  @let card = relatedPackageCard();
                  <div class="flex flex-col gap-5">
                    <div class="flex flex-col gap-1.5">
                      <span class="text-[11px] font-black uppercase tracking-[0.18em] text-primary">
                        {{ copy().tryInstall }}
                      </span>
                      <h2
                        id="try-install-heading"
                        class="text-xl sm:text-2xl font-black text-base-content tracking-tight m-0"
                      >
                        {{ card?.title ?? pkg.title ?? pkg.npmPackage }}
                      </h2>
                      <p
                        [attr.lang]="card?.isEnglishFallback ? 'en' : null"
                        class="text-sm text-text-muted m-0"
                      >
                        {{ card?.tagline ?? pkg.tagline }}
                      </p>
                    </div>

                    <app-package-manager-switcher
                      [pkg]="pkg.npmPackage"
                      [releaseChannel]="installReleaseChannel()"
                    />

                    <div class="flex flex-wrap items-center gap-3">
                      <a
                        [routerLink]="pkg.docsLink"
                        class="btn btn-primary btn-sm font-bold no-underline"
                      >
                        {{ copy().readDocs }}
                      </a>
                      @if (pkg.demoLink) {
                        <a
                          [routerLink]="pkg.demoLink"
                          class="btn btn-sm bg-base-100 border border-border-subtle text-base-content hover:border-primary hover:text-primary no-underline font-bold"
                        >
                          {{ copy().openLiveDemo }}
                        </a>
                      }
                    </div>
                  </div>
                } @else {
                  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                    <div class="flex flex-col gap-1.5">
                      <span class="text-[11px] font-black uppercase tracking-[0.18em] text-primary">
                        {{ copy().exploreEyebrow }}
                      </span>
                      <h2
                        id="try-install-heading"
                        class="text-xl sm:text-2xl font-black text-base-content tracking-tight m-0"
                      >
                        {{ copy().exploreHeading }}
                      </h2>
                      <p class="text-sm text-text-muted m-0">
                        {{ copy().exploreBody }}
                      </p>
                    </div>

                    <div class="flex flex-wrap items-center gap-3 shrink-0">
                      <a routerLink="/docs" class="btn btn-primary btn-sm font-bold no-underline">
                        {{ copy().readDocs }}
                      </a>
                      <a
                        routerLink="/demo"
                        class="btn btn-sm bg-base-100 border border-border-subtle text-base-content hover:border-primary hover:text-primary no-underline font-bold"
                      >
                        {{ copy().openLiveDemo }}
                      </a>
                    </div>
                  </div>
                }
              </section>

              <section
                [attr.aria-label]="copy().shareAriaLabel"
                class="mt-12 pt-8 border-t border-border-subtle flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p class="text-sm font-bold text-base-content m-0">
                    {{ copy().writtenBy }}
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
                    {{ copy().followSubtitle }}
                  </p>
                </div>

                <div class="flex flex-wrap items-center gap-3">
                  <app-share-actions
                    [attr.lang]="d.meta.lang === 'es' ? 'es' : null"
                    [title]="d.meta.title"
                    [url]="canonicalUrl()"
                    [subject]="isSpanishPost() ? 'artículo' : 'article'"
                    [locale]="isSpanishPost() ? 'es' : 'en'"
                    linkedInVariant="primary"
                    utmCampaign="blog-share"
                  />
                  <a
                    [href]="authorLinkedInUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="btn btn-sm bg-base-200 border border-border-subtle text-base-content hover:border-primary hover:text-primary no-underline font-bold gap-1.5"
                  >
                    <span>{{ copy().followOnLinkedIn }}</span>
                    <app-external-link-icon class="opacity-75" />
                  </a>
                </div>

                <span class="sr-only" role="status" aria-live="polite">
                  {{ copiedLink() ? copy().linkCopiedAnnouncement : '' }}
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
                      {{ copy().continueReading }}
                    </h2>
                    <a
                      [routerLink]="blogIndexPath()"
                      class="inline-flex items-center min-h-6 text-xs font-semibold text-primary hover:underline underline-offset-4 no-underline"
                    >
                      {{ copy().allArticles }} →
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
                            [attr.lang]="continueReadingHeadingLang(item.post.lang)"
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
                              · {{ item.post.readingTimeMinutes }} {{ copy().minReadSuffix }}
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
              [attr.aria-label]="copy().asideAriaLabel"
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
                      {{ copy().tryInstall }}
                    </span>
                  </div>
                  <p class="mb-3 font-mono text-xs font-semibold text-base-content m-0">
                    {{ installPackageName() }}
                  </p>
                  <div class="mb-3.5">
                    <app-package-manager-switcher
                      [pkg]="pkg.npmPackage"
                      [releaseChannel]="installReleaseChannel()"
                      [compact]="true"
                      [stacked]="true"
                      [embedded]="true"
                      commandTestId="sidebar-install-command"
                    />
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
                      {{ copy().readDocs }}
                    </a>
                    @if (pkg.demoLink) {
                      <a
                        [routerLink]="pkg.demoLink"
                        class="btn btn-sm bg-base-100 border border-border-subtle text-base-content hover:border-primary hover:text-primary no-underline font-bold w-full"
                      >
                        {{ copy().openLiveDemo }}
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
                      {{ copy().exploreEyebrow }}
                    </span>
                  </div>
                  <p class="mb-3.5 text-xs text-text-muted leading-relaxed m-0">
                    {{ copy().sidebarExploreBody }}
                  </p>
                  <div class="grid grid-cols-2 gap-2">
                    <a
                      routerLink="/docs"
                      class="btn btn-primary btn-sm font-bold no-underline w-full"
                    >
                      {{ copy().readDocs }}
                    </a>
                    <a
                      routerLink="/demo"
                      class="btn btn-sm bg-base-100 border border-border-subtle text-base-content hover:border-primary hover:text-primary no-underline font-bold w-full"
                    >
                      {{ copy().openLiveDemo }}
                    </a>
                  </div>
                </div>
              }

              @if (tocItems().length > 0) {
                <app-docs-toc
                  variant="desktop"
                  desktopMaxHeight="calc(100dvh - 22rem)"
                  [locale]="isSpanishPost() ? 'es' : 'en'"
                  [items]="tocItems()"
                  [activeId]="activeTocId()"
                  (itemSelect)="onTocItemSelect($event)"
                />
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
            {{ copy().errorHeading }}
          </h1>
          <p class="text-text-muted m-0 max-w-md font-medium">
            {{ copy().errorBody }}
          </p>
          <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              data-testid="blog-post-retry-btn"
              (click)="retryLoad()"
              class="btn btn-primary font-bold px-8 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {{ copy().retry }}
            </button>
            <a
              [routerLink]="blogIndexPath()"
              class="btn bg-base-200 border border-border text-base-content hover:border-primary/40 font-bold px-6 rounded-xl no-underline"
            >
              {{ copy().backToBlog }}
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

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly injector = inject(Injector);
  private readonly localeService = inject(LocaleService);
  private readonly clipboard = injectClipboard({ legacy: true });
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly tocScrollSpy = inject(DocsTocScrollSpyService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly responseInit = inject(RESPONSE_INIT, { optional: true });
  private readonly shareActions = viewChild(ShareActionsComponent);
  private readonly codeCopyStates = new WeakMap<
    HTMLElement,
    { timer: ReturnType<typeof setTimeout>; originalText: string }
  >();
  private readonly activeCodeCopyTimers = new Set<ReturnType<typeof setTimeout>>();
  private isDestroyed = false;

  readonly copiedLink = computed(() => this.shareActions()?.copied() ?? false);
  protected readonly activeTocId = this.tocScrollSpy.activeId;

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

  readonly isSpanishPost = computed<boolean>(() => {
    const post = this.data();
    if (post) {
      return post.meta.lang === 'es';
    }
    return this.localeService.isSpanish();
  });

  readonly copy = computed<BlogPostCopy>(() => BLOG_POST_COPY[this.isSpanishPost() ? 'es' : 'en']);

  readonly blogIndexPath = computed<'/es/blog' | '/blog'>(() => {
    const post = this.data();
    if (post) {
      return post.meta.lang === 'es' ? '/es/blog' : '/blog';
    }
    return this.localeService.blogIndexPath();
  });

  readonly alternatePost = computed<{
    readonly slug: string;
    readonly hreflang: 'en' | 'es';
    readonly linkLang: 'en' | 'es';
  } | null>(() => {
    const meta = this.data()?.meta;
    const altSlug =
      meta?.alternateSlug?.trim() ||
      BLOG_POSTS.find((entry) => entry.slug === meta?.slug)?.alternateSlug?.trim();
    if (!altSlug) {
      return null;
    }
    const isSpanish = meta?.lang === 'es';
    return {
      slug: altSlug,
      hreflang: isSpanish ? 'en' : 'es',
      linkLang: 'es',
    };
  });

  readonly tagLinks = computed<
    readonly { readonly tag: string; readonly queryParams: { topic: string } | { q: string } }[]
  >(() => {
    const tags = this.data()?.meta.tags ?? [];
    return tags
      .filter((tag) => Boolean(tag && tag.trim() !== ''))
      .map((tag) => ({
        tag,
        queryParams: getTagFilterQueryParams(tag),
      }));
  });

  readonly tocItems = computed<readonly DocsTocItem[]>(() => {
    const toc = this.data()?.toc;
    if (!toc || toc.length <= 1) {
      return [];
    }
    return toc.map((heading) => ({
      id: heading.id,
      label: heading.text,
      level: heading.level,
    }));
  });

  readonly relatedPackage = computed(() => resolveRelatedPackage(this.data()?.meta));

  readonly relatedPackageCard = computed<{
    readonly title: string;
    readonly tagline: string;
    readonly isEnglishFallback: boolean;
  } | null>(() => {
    const pkg = this.relatedPackage();
    if (!pkg) return null;

    if (!this.isSpanishPost()) {
      return {
        title: pkg.title ?? pkg.npmPackage,
        tagline: pkg.tagline,
        isEnglishFallback: false,
      };
    }

    const localized = ES_PACKAGES.find((entry) => entry.name === pkg.name);
    if (localized?.isLocalized) {
      return {
        title: localized.title,
        tagline: localized.tagline,
        isEnglishFallback: false,
      };
    }

    return {
      title: pkg.title ?? pkg.npmPackage,
      tagline: pkg.tagline,
      isEnglishFallback: true,
    };
  });

  readonly installReleaseChannel = computed<ReleaseChannel>(() => {
    const pkg = this.relatedPackage();
    if (!pkg) return 'latest';
    const explicitChannel = this.data()?.meta.channel === 'next' ? 'next' : undefined;
    return resolveReleaseChannel(explicitChannel, pkg.npmPackage);
  });

  readonly installPackageName = computed(() => {
    const pkg = this.relatedPackage();
    if (!pkg) return '';
    return formatPackageWithChannel(pkg.npmPackage, this.installReleaseChannel());
  });

  readonly isHistoricalPost = computed(() => {
    const publishedAt = this.data()?.meta.publishedAt;
    return Boolean(publishedAt && publishedAt < HISTORICAL_POST_CUTOFF);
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

    this.tocScrollSpy.connect(this.tocItems);

    effect(() => {
      const postData = this.data();
      const fragment = this.routeFragment();
      if (!postData || !fragment || !isPlatformBrowser(this.platformId)) return;
      afterNextRender(
        () => {
          this.tocScrollSpy.selectHeading(fragment);
        },
        { injector: this.injector },
      );
    });

    this.destroyRef.onDestroy(() => {
      this.isDestroyed = true;
      for (const timer of this.activeCodeCopyTimers) {
        clearTimeout(timer);
      }
      this.activeCodeCopyTimers.clear();
    });
  }

  protected continueReadingHeadingLang(postLang?: 'en' | 'es'): 'en' | 'es' | null {
    const cardLang = postLang === 'es' ? 'es' : 'en';
    const currentLang = this.isSpanishPost() ? 'es' : 'en';
    return cardLang === currentLang ? null : cardLang;
  }

  protected onTocItemSelect(id: string): void {
    this.tocScrollSpy.selectHeading(id);
  }

  retryLoad(): void {
    const targetUrl = this.router.url || '/blog';
    void this.router.navigateByUrl(targetUrl, { onSameUrlNavigation: 'reload' });
  }

  copyPostLink(): void {
    this.shareActions()?.copyLink();
  }

  onArticleClick(event: Event): void {
    const target = event.target as HTMLElement | null;
    const copyBtn = target?.closest('.copy-btn') as HTMLElement | null;
    if (copyBtn) {
      if (!this.clipboard.isSupported()) {
        return;
      }
      const preEl = copyBtn.parentElement?.nextElementSibling;
      const lineContents = preEl?.querySelectorAll('.code-line-content');
      const codeText =
        lineContents && lineContents.length > 0
          ? Array.from(lineContents, (el) => el.textContent ?? '').join('\n')
          : (preEl?.textContent ?? '');
      void this.clipboard.writeText(codeText).then((ok) => {
        if (this.isDestroyed) return;
        const copyStrings = this.copy();
        const existing = this.codeCopyStates.get(copyBtn);
        const originalText = existing?.originalText ?? copyBtn.textContent ?? copyStrings.copyLabel;
        if (existing) {
          clearTimeout(existing.timer);
          this.activeCodeCopyTimers.delete(existing.timer);
        }
        if (ok) {
          copyBtn.classList.remove('copy-failed');
          copyBtn.textContent = copyStrings.copiedLabel;
          this.liveAnnouncer.announce(copyStrings.codeCopiedAnnouncement);
        } else {
          copyBtn.classList.add('copy-failed');
          copyBtn.textContent = copyStrings.copyFailedLabel;
          this.liveAnnouncer.announce(copyStrings.codeCopyFailedAnnouncement);
        }
        const timer = setTimeout(() => {
          copyBtn.textContent = originalText;
          copyBtn.classList.remove('copy-failed');
          this.codeCopyStates.delete(copyBtn);
          this.activeCodeCopyTimers.delete(timer);
        }, 2000);
        this.activeCodeCopyTimers.add(timer);
        this.codeCopyStates.set(copyBtn, { timer, originalText });
      });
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

    const anchorTarget = anchor.getAttribute('target');
    if ((anchorTarget && anchorTarget !== '_self') || anchor.hasAttribute('download')) {
      return;
    }

    const rawHref = anchor.getAttribute('href')?.trim();
    if (!rawHref) return;

    if (rawHref.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(rawHref)) {
      return;
    }

    const normalizedHref = this.stripBaseHref(rawHref);
    const hashIdx = normalizedHref.indexOf('#');

    if (hashIdx !== -1) {
      const pathPart = normalizedHref.slice(0, hashIdx);
      const rawFragment = normalizedHref.slice(hashIdx + 1);
      if (pathPart === '' && !rawFragment) return;

      const slug = this.data()?.meta.slug;
      const isHeadingAnchor = anchor.classList.contains('heading-anchor');
      const isBareFragment = pathPart === '';
      const isCurrentPostAnchor =
        Boolean(slug) &&
        (pathPart === `/blog/${slug}` ||
          pathPart === `blog/${slug}` ||
          pathPart === `/blog/${encodeURIComponent(slug ?? '')}` ||
          pathPart === `blog/${encodeURIComponent(slug ?? '')}`);

      if (rawFragment && (isHeadingAnchor || isBareFragment || isCurrentPostAnchor)) {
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
              this.tocScrollSpy.selectHeading(fragment);
            }
          });
        return;
      }
    }

    if (!normalizedHref.startsWith('/') || normalizedHref.startsWith('//')) {
      return;
    }

    event.preventDefault();
    void this.router.navigateByUrl(normalizedHref);
  }

  private stripBaseHref(href: string): string {
    const basePrefix = this.location.prepareExternalUrl('/').replace(/\/+$/, '');
    if (!basePrefix || basePrefix === '/' || !href.startsWith(basePrefix)) {
      return href;
    }
    if (href.length === basePrefix.length) {
      return '/';
    }
    const nextChar = href[basePrefix.length];
    if (nextChar === '/') {
      return href.slice(basePrefix.length) || '/';
    }
    if (nextChar === '?' || nextChar === '#') {
      return `/${href.slice(basePrefix.length)}`;
    }
    return href;
  }
}
