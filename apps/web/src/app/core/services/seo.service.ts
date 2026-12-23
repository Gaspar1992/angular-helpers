import { DOCUMENT, Injectable, inject } from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';
import { Router } from '@angular/router';

export interface SeoMetadata {
  title?: string;
  description?: string;
  keywords?: string;
  image?: string;
  url?: string;
  type?: string;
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

  updateMetadata(config: SeoMetadata): void {
    const fullTitle = config.title ? `${config.title} — ${this.baseTitle}` : this.baseTitle;
    const description =
      config.description ||
      'Nine focused Angular libraries for Browser Web APIs, Security, Storage, Worker HTTP, OpenLayers, Yjs CRDT, Core signals, Testing, and Schematics.';
    const url = this.resolveCanonicalUrl(config.url);
    const imageUrl = this.resolveImageUrl(config.image);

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
    this.meta.updateTag({ property: 'og:type', content: config.type || 'website' });
    this.meta.updateTag({ property: 'og:image', content: imageUrl });
    this.meta.updateTag({ property: 'og:image:width', content: this.defaultImageWidth });
    this.meta.updateTag({ property: 'og:image:height', content: this.defaultImageHeight });

    // 4. Twitter
    this.meta.updateTag({ name: 'twitter:title', content: fullTitle });
    this.meta.updateTag({ name: 'twitter:description', content: description });
    this.meta.updateTag({ name: 'twitter:url', content: url });
    this.meta.updateTag({ name: 'twitter:image', content: imageUrl });

    // 5. Canonical URL
    this.updateCanonicalUrl(url);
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

  private resolveImageUrl(image?: string): string {
    const imagePath = image || this.defaultImage;
    const normalizedPath = imagePath.startsWith('/') ? imagePath : `/${imagePath}`;
    return `${this.baseUrl}${normalizedPath}`;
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
