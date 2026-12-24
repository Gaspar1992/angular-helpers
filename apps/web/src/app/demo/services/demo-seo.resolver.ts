import { inject } from '@angular/core';
import type { ActivatedRouteSnapshot, ResolveFn } from '@angular/router';
import { SeoService } from '../../core/services/seo.service';
import { type DemoRouteMetadata, getDemoRouteMetadata } from '../config/demo.config';

export function resolveDemoPath(route: ActivatedRouteSnapshot): string {
  const segment = route.routeConfig?.path ?? '';
  return segment ? `/demo/${segment}` : '/demo';
}

export const demoSeoResolver: ResolveFn<DemoRouteMetadata | null> = (route) => {
  const seo = inject(SeoService);
  const path = resolveDemoPath(route);
  const metadata = getDemoRouteMetadata(path);

  if (metadata) {
    seo.updateMetadata({
      title: metadata.title,
      description: metadata.description,
      url: metadata.path,
      image: metadata.image,
      imageWidth: metadata.imageWidth,
      imageHeight: metadata.imageHeight,
      imageAlt: metadata.imageAlt,
      keywords: metadata.keywords,
    });
  }

  return metadata;
};
