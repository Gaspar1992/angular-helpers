import { isPlatformBrowser } from '@angular/common';
import {
  DOCUMENT,
  DestroyRef,
  Injectable,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type DaisyTheme = 'angular-helpers-light' | 'angular-helpers';

export const THEME_STORAGE_KEY = 'ah-theme-preference';

const VALID_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];
const THEME_COLORS: Record<ResolvedTheme, string> = {
  dark: '#09090b',
  light: '#f9f9ff',
};

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _systemPrefersDark = signal<boolean>(this.readSystemPrefersDark());
  readonly systemPrefersDark = this._systemPrefersDark.asReadonly();

  private readonly _preference = signal<ThemePreference>(this.loadInitialPreference());
  readonly preference = this._preference.asReadonly();

  readonly resolvedTheme = computed<ResolvedTheme>(() => {
    const pref = this._preference();
    if (pref === 'light' || pref === 'dark') {
      return pref;
    }
    return this.systemPrefersDark() ? 'dark' : 'light';
  });

  readonly daisyTheme = computed<DaisyTheme>(() =>
    this.resolvedTheme() === 'light' ? 'angular-helpers-light' : 'angular-helpers',
  );

  constructor() {
    if (isPlatformBrowser(this.platformId) && typeof window.matchMedia === 'function') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      this._systemPrefersDark.set(mediaQuery.matches);

      const handleMediaChange = (event: MediaQueryListEvent) => {
        this._systemPrefersDark.set(event.matches);
      };
      mediaQuery.addEventListener('change', handleMediaChange);
      this.destroyRef.onDestroy(() => {
        mediaQuery.removeEventListener('change', handleMediaChange);
      });
    }

    effect(() => {
      const resolved = this.resolvedTheme();
      const daisy = this.daisyTheme();
      if (!isPlatformBrowser(this.platformId)) {
        return;
      }
      this.applyThemeToDocument(daisy, resolved);
    });
  }

  private readSystemPrefersDark(): boolean {
    if (!isPlatformBrowser(this.platformId) || typeof window.matchMedia !== 'function') {
      return true;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  setPreference(preference: ThemePreference): void {
    this._preference.set(preference);
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, preference);
    } catch {
      // Ignore storage errors in restricted environments
    }
  }

  private loadInitialPreference(): ThemePreference {
    if (!isPlatformBrowser(this.platformId)) {
      return 'system';
    }
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY) as ThemePreference | null;
      return saved && VALID_PREFERENCES.includes(saved) ? saved : 'system';
    } catch {
      return 'system';
    }
  }

  private applyThemeToDocument(daisyTheme: DaisyTheme, resolved: ResolvedTheme): void {
    this.document.documentElement.dataset['theme'] = daisyTheme;

    const colorSchemeMeta = this.document.querySelector('meta[name="color-scheme"]');
    if (colorSchemeMeta) {
      colorSchemeMeta.setAttribute('content', resolved);
    }

    const themeColorMeta = this.document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', THEME_COLORS[resolved]);
    }
  }
}
