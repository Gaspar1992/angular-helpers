import { Injectable, signal, computed, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, type ParamMap, Router } from '@angular/router';
import { filter } from 'rxjs';

import { AngularVersion } from '../models/angular-version.model';

export { AngularVersion };

export function parseDocsVersion(versionParam: string | null | undefined): AngularVersion {
  return versionParam === '21' ? AngularVersion.v21 : AngularVersion.v22;
}

export function resolveDocsVersion(
  source: Pick<ParamMap, 'get'> | string | null | undefined,
): AngularVersion {
  if (!source) {
    return AngularVersion.v22;
  }

  if (typeof source === 'string') {
    const hashIndex = source.indexOf('#');
    const urlWithoutHash = hashIndex === -1 ? source : source.slice(0, hashIndex);
    const queryIndex = urlWithoutHash.indexOf('?');
    if (queryIndex === -1) {
      return AngularVersion.v22;
    }
    const params = new URLSearchParams(urlWithoutHash.slice(queryIndex + 1));
    return parseDocsVersion(params.get('v'));
  }

  return parseDocsVersion(source.get('v'));
}

@Injectable({ providedIn: 'root' })
export class DocsVersionService {
  private readonly router = inject(Router);

  private readonly activeVersionSignal = signal<AngularVersion>(AngularVersion.v22);
  readonly version = computed(() => this.activeVersionSignal());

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
    this.activeVersionSignal.set(resolveDocsVersion(url));
  }

  setVersion(version: AngularVersion) {
    this.activeVersionSignal.set(version);
    const queryVal = version === AngularVersion.v21 ? '21' : '22';
    this.router.navigate([], {
      queryParams: { v: queryVal },
      queryParamsHandling: 'merge',
    });
  }
}
