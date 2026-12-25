import { DOCUMENT, Injectable, inject } from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';
import { Router } from '@angular/router';

export interface SpotlightImageMetadata {
  readonly image: string;
  readonly imageWidth: string;
  readonly imageHeight: string;
  readonly imageAlt: string;
}

const PACKAGE_SPOTLIGHT_SLUGS = new Set([
  'core',
  'browser-web-apis',
  'security',
  'worker-http',
  'storage',
  'openlayers',
  'yjs',
  'testing',
  'schematics',
]);

const SPOTLIGHT_IMAGE_WIDTH = '2400';
const SPOTLIGHT_IMAGE_HEIGHT = '1350';

/**
 * Resolves a package slug or scoped npm name (`@angular-helpers/<pkg>`) to its
 * pre-generated spotlight Open Graph image metadata (`2400x1350`).
 * Returns `null` when the identifier does not map to one of the 9 packages so
 * callers fall back to the default `/og-card.png` (`1200x627`).
 */
export function getPackageSpotlightImage(
  packageIdentifier: string | null | undefined,
  imageAlt?: string,
): SpotlightImageMetadata | null {
  if (!packageIdentifier) return null;
  const normalized = packageIdentifier
    .trim()
    .toLowerCase()
    .replace(/^@angular-helpers\//, '')
    .split('/')[0];

  if (!PACKAGE_SPOTLIGHT_SLUGS.has(normalized)) {
    return null;
  }

  return {
    image: `/assets/social/spotlights/${normalized}.png`,
    imageWidth: SPOTLIGHT_IMAGE_WIDTH,
    imageHeight: SPOTLIGHT_IMAGE_HEIGHT,
    imageAlt: imageAlt?.trim() || `@angular-helpers/${normalized} — Angular Helpers`,
  };
}

export interface SeoAlternateLink {
  readonly hreflang: string;
  readonly url: string;
}

export interface SeoMetadata {
  title?: string;
  description?: string;
  keywords?: string;
  image?: string;
  imageWidth?: string;
  imageHeight?: string;
  imageAlt?: string;
  url?: string;
  type?: string;
  locale?: string;
  alternates?: readonly SeoAlternateLink[];
  publishedTime?: string;
  author?: string;
  tags?: readonly string[];
  jsonLd?: Record<string, unknown> | null;
  robots?: string;
}

@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router, { optional: true });

  private readonly baseTitle = 'Angular Helpers';
  private readonly baseUrl = 'https://gaspar1992.github.io/angular-helpers';
  private readonly defaultImage = '/og-card.png';
  private readonly defaultImageWidth = '1200';
  private readonly defaultImageHeight = '627';
  private readonly defaultLocale = 'en_US';

  updateMetadata(config: SeoMetadata): void {
    const fullTitle = config.title ? `${config.title} — ${this.baseTitle}` : this.baseTitle;
    const description =
      config.description ||
      'Nine focused Angular libraries for Browser Web APIs, Security, Storage, Worker HTTP, OpenLayers, Yjs CRDT, Core signals, Testing, and Schematics.';
    const url = this.resolveCanonicalUrl(config.url);
    const normalizedImage = this.normalizeImagePath(config.image);
    const imageUrl = `${this.baseUrl}${normalizedImage}`;
    const isDefaultImage = normalizedImage === this.defaultImage;
    const imageWidth = config.imageWidth ?? (isDefaultImage ? this.defaultImageWidth : undefined);
    const imageHeight =
      config.imageHeight ?? (isDefaultImage ? this.defaultImageHeight : undefined);
    const imageAlt = config.imageAlt?.trim() || fullTitle;
    const locale = config.locale?.trim() || this.defaultLocale;
    const htmlLang = this.resolveHtmlLang(locale);
    const ogType = config.type || 'website';

    // 0. Document language
    this.document.documentElement?.setAttribute('lang', htmlLang);

    // 1. Title
    this.title.setTitle(fullTitle);

    // 2. Standard Meta Tags
    this.meta.updateTag({ name: 'description', content: description });
    if (config.keywords) {
      this.meta.updateTag({ name: 'keywords', content: config.keywords });
    }
    if (config.robots) {
      this.meta.updateTag({ name: 'robots', content: config.robots });
    } else {
      this.clearRobots();
    }

    // 3. Open Graph
    this.meta.updateTag({ property: 'og:title', content: fullTitle });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ property: 'og:url', content: url });
    this.meta.updateTag({ property: 'og:type', content: ogType });
    this.meta.updateTag({ property: 'og:locale', content: locale });
    this.meta.updateTag({ property: 'og:image', content: imageUrl });
    if (imageWidth) {
      this.meta.updateTag({ property: 'og:image:width', content: imageWidth });
    } else {
      this.meta.removeTag('property="og:image:width"');
    }
    if (imageHeight) {
      this.meta.updateTag({ property: 'og:image:height', content: imageHeight });
    } else {
      this.meta.removeTag('property="og:image:height"');
    }
    this.meta.updateTag({ property: 'og:image:alt', content: imageAlt });

    // 4. Article Open Graph tags (always clean up stale tags on non-article routes)
    this.updateArticleTags(ogType === 'article', config);

    // 5. Twitter
    this.meta.updateTag({ name: 'twitter:title', content: fullTitle });
    this.meta.updateTag({ name: 'twitter:description', content: description });
    this.meta.updateTag({ name: 'twitter:url', content: url });
    this.meta.updateTag({ name: 'twitter:image', content: imageUrl });

    // 6. Canonical URL & hreflang alternates
    this.updateCanonicalUrl(url);
    this.updateAlternateLinks(config.alternates);

    // 7. Route-scoped JSON-LD (leaves static SoftwareApplication script in index.html intact)
    this.updateRouteJsonLd(config.jsonLd ?? null);
  }

  private updateArticleTags(isArticle: boolean, config: SeoMetadata): void {
    const existingArticleTags = this.document.head.querySelectorAll('meta[property="article:tag"]');
    existingArticleTags.forEach((el) => el.remove());

    if (!isArticle) {
      this.meta.removeTag('property="article:published_time"');
      this.meta.removeTag('property="article:author"');
      return;
    }

    const publishedTime = config.publishedTime?.trim();
    if (publishedTime) {
      this.meta.updateTag({ property: 'article:published_time', content: publishedTime });
    } else {
      this.meta.removeTag('property="article:published_time"');
    }

    const author = config.author?.trim();
    if (author) {
      this.meta.updateTag({ property: 'article:author', content: author });
    } else {
      this.meta.removeTag('property="article:author"');
    }

    if (config.tags?.length) {
      const seen = new Set<string>();
      for (const rawTag of config.tags) {
        const tag = rawTag.trim();
        if (!tag || seen.has(tag)) continue;
        seen.add(tag);
        this.meta.addTag({ property: 'article:tag', content: tag }, true);
      }
    }
  }

  private updateRouteJsonLd(payload: Record<string, unknown> | null): void {
    const selector = 'script[type="application/ld+json"][data-seo-jsonld="route"]';
    const existing = this.document.head.querySelector<HTMLScriptElement>(selector);

    if (!payload) {
      existing?.remove();
      return;
    }

    const script = existing ?? this.document.createElement('script');
    script.setAttribute('type', 'application/ld+json');
    script.setAttribute('data-seo-jsonld', 'route');
    script.textContent = JSON.stringify(payload);
    if (!existing) {
      this.document.head.appendChild(script);
    }
  }

  setNotFound(path?: string): void {
    this.updateMetadata({
      title: 'Not Found',
      description:
        'The requested page could not be found. Search the Angular Helpers documentation or browse a valid section.',
      url: path ?? this.router?.url ?? '/404',
      robots: 'noindex, nofollow',
    });
  }

  clearRobots(): void {
    this.meta.removeTag('name="robots"');
  }

  private resolveCanonicalUrl(explicitUrl?: string): string {
    const raw = explicitUrl ?? this.router?.url ?? '';
    const cleanPath = raw.split(/[?#]/, 1)[0].replace(/\/+$/, '');
    if (!cleanPath) {
      return this.baseUrl;
    }
    const normalizedPath = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
    return `${this.baseUrl}${normalizedPath}`;
  }

  private normalizeImagePath(image?: string): string {
    const imagePath = image || this.defaultImage;
    return imagePath.startsWith('/') ? imagePath : `/${imagePath}`;
  }

  private resolveHtmlLang(locale: string): string {
    const primarySubtag = locale.split(/[-_]/, 1)[0]?.trim().toLowerCase();
    return primarySubtag || 'en';
  }

  private updateAlternateLinks(alternates?: readonly SeoAlternateLink[]): void {
    const existingLinks = this.document.head.querySelectorAll('link[rel="alternate"][hreflang]');
    existingLinks.forEach((el) => el.remove());

    if (!alternates?.length) {
      return;
    }

    const seen = new Set<string>();
    for (const alternate of alternates) {
      const hreflang = alternate.hreflang.trim().toLowerCase();
      if (!hreflang || seen.has(hreflang)) continue;
      seen.add(hreflang);

      const link = this.document.createElement('link');
      link.setAttribute('rel', 'alternate');
      link.setAttribute('hreflang', hreflang);
      link.setAttribute('href', this.resolveCanonicalUrl(alternate.url));
      this.document.head.appendChild(link);
    }
  }

  private updateCanonicalUrl(url: string): void {
    let link: HTMLLinkElement | null = this.document.querySelector('link[rel="canonical"]');
    if (link) {
      link.setAttribute('href', url);
    } else {
      link = this.document.createElement('link');
      link.setAttribute('rel', 'canonical');
      link.setAttribute('href', url);
      this.document.head.appendChild(link);
    }
  }
}
