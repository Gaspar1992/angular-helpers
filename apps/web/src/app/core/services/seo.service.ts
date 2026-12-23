import { DOCUMENT, Injectable, inject } from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';
import { Router } from '@angular/router';

export interface SeoMetadata {
  title?: string;
  description?: string;
  keywords?: string;
  image?: string;
  imageWidth?: string;
  imageHeight?: string;
  url?: string;
  type?: string;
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
    const normalizedImage = this.normalizeImagePath(config.image);
    const imageUrl = `${this.baseUrl}${normalizedImage}`;
    const isDefaultImage = normalizedImage === this.defaultImage;
    const imageWidth = config.imageWidth ?? (isDefaultImage ? this.defaultImageWidth : undefined);
    const imageHeight =
      config.imageHeight ?? (isDefaultImage ? this.defaultImageHeight : undefined);

    // 1. Title
    this.title.setTitle(fullTitle);

    // 2. Standard Meta Tags
    this.meta.updateTag({ name: 'description', content: description });
    if (config.keywords) {
      this.meta.updateTag({ name: 'keywords', content: config.keywords });
    }

    // 3. Open Graph
    this.meta.updateTag({ property: 'og:title', content: fullTitle });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ property: 'og:url', content: url });
    this.meta.updateTag({ property: 'og:type', content: config.type || 'website' });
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

    // 4. Twitter
    this.meta.updateTag({ name: 'twitter:title', content: fullTitle });
    this.meta.updateTag({ name: 'twitter:description', content: description });
    this.meta.updateTag({ name: 'twitter:url', content: url });
    this.meta.updateTag({ name: 'twitter:image', content: imageUrl });

    // 5. Canonical URL
    this.updateCanonicalUrl(url);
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
