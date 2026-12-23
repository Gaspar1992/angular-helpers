import { Injectable, PLATFORM_ID, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

export type ApiVariant = 'service' | 'fn';

const STORAGE_KEY = 'ah-preferred-api-variant';
const VALID_VARIANTS: readonly ApiVariant[] = ['service', 'fn'];

@Injectable({
  providedIn: 'root',
})
export class ApiVariantPreferenceService {
  private readonly platformId = inject(PLATFORM_ID);
  readonly preferred = signal<ApiVariant | null>(this.loadInitial());

  private loadInitial(): ApiVariant | null {
    if (!isPlatformBrowser(this.platformId)) {
      return null;
    }
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY) as ApiVariant | null;
      return saved && VALID_VARIANTS.includes(saved) ? saved : null;
    } catch {
      return null;
    }
  }

  setVariant(variant: ApiVariant): void {
    this.preferred.set(variant);
    if (isPlatformBrowser(this.platformId)) {
      try {
        window.localStorage.setItem(STORAGE_KEY, variant);
      } catch {
        // Ignore storage errors in restricted environments
      }
    }
  }
}
