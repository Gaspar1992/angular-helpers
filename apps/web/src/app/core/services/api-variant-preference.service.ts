import { Injectable, PLATFORM_ID, afterNextRender, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

export type ApiVariant = 'service' | 'fn';

const STORAGE_KEY = 'ah-preferred-api-variant';
const VALID_VARIANTS: readonly ApiVariant[] = ['service', 'fn'];

@Injectable({
  providedIn: 'root',
})
export class ApiVariantPreferenceService {
  private readonly platformId = inject(PLATFORM_ID);
  private hasUserSelection = false;
  readonly preferred = signal<ApiVariant | null>(null);

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      afterNextRender(() => {
        if (this.hasUserSelection) {
          return;
        }
        const saved = this.readSavedVariant();
        if (saved) {
          this.preferred.set(saved);
        }
      });
    }
  }

  private readSavedVariant(): ApiVariant | null {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY) as ApiVariant | null;
      return saved && VALID_VARIANTS.includes(saved) ? saved : null;
    } catch {
      return null;
    }
  }

  setVariant(variant: ApiVariant): void {
    this.hasUserSelection = true;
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
