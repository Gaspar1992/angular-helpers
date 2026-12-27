import { Injectable, signal, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, type ParamMap, Router } from '@angular/router';
import { filter } from 'rxjs';

import { AngularVersion } from '../models/angular-version.model';

export { AngularVersion };

export function parseDocsVersion(versionParam: string | null | undefined): AngularVersion {
  return versionParam === '21' ? AngularVersion.v21 : AngularVersion.v22;
}

type ExplicitDocsVersionParam = '21' | '22';

function extractExplicitDocsVersionParam(
  source: Pick<ParamMap, 'get'> | string | null | undefined,
): ExplicitDocsVersionParam | null {
  if (!source) {
    return null;
  }

  let raw: string | null = null;
  if (typeof source === 'string') {
    const hashIndex = source.indexOf('#');
    const urlWithoutHash = hashIndex === -1 ? source : source.slice(0, hashIndex);
    const queryIndex = urlWithoutHash.indexOf('?');
    if (queryIndex === -1) {
      return null;
    }
    const params = new URLSearchParams(urlWithoutHash.slice(queryIndex + 1));
    raw = params.get('v');
  } else {
    raw = source.get('v');
  }

  return raw === '21' || raw === '22' ? raw : null;
}

export function resolveDocsVersion(
  source: Pick<ParamMap, 'get'> | string | null | undefined,
): AngularVersion {
  return parseDocsVersion(extractExplicitDocsVersionParam(source));
}

@Injectable({ providedIn: 'root' })
export class DocsVersionService {
  private readonly router = inject(Router);

  private readonly activeVersionSignal = signal<AngularVersion>(AngularVersion.v22);
  private readonly explicitVersionParamSignal = signal<ExplicitDocsVersionParam | null>(null);
  readonly version = computed(() => this.activeVersionSignal());
  readonly versionQueryParams = computed<Record<string, string> | null>(() => {
    const v = this.explicitVersionParamSignal();
    return v ? { v } : null;
  });

  constructor() {
    this.syncFromUrl(this.router.url);
    this.router.events
      ?.pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.syncFromUrl(event.urlAfterRedirects);
      });
  }

  private syncFromUrl(url: string | undefined): void {
    if (!url) return;
    const explicit = extractExplicitDocsVersionParam(url);
    this.explicitVersionParamSignal.set(explicit);
    this.activeVersionSignal.set(parseDocsVersion(explicit));
  }

  setVersion(version: AngularVersion) {
    const queryVal: ExplicitDocsVersionParam = version === AngularVersion.v21 ? '21' : '22';
    this.activeVersionSignal.set(version);
    this.explicitVersionParamSignal.set(queryVal);
    this.router.navigate([], {
      queryParams: { v: queryVal },
      queryParamsHandling: 'merge',
    });
  }
}
