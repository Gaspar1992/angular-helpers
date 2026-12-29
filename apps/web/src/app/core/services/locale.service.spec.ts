import { Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocaleService, SPANISH_ORIGIN_STORAGE_KEY } from './locale.service';

@Component({ template: '' })
class DummyRouteComponent {}

describe('LocaleService', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: DummyRouteComponent },
          { path: 'es', component: DummyRouteComponent },
          { path: 'docs', component: DummyRouteComponent },
          { path: 'docs/:pkg', component: DummyRouteComponent },
          { path: 'demo', component: DummyRouteComponent },
        ]),
      ],
    });
  });

  afterEach(() => {
    window.sessionStorage.clear();
    TestBed.resetTestingModule();
  });

  it('defaults to English locale and dictionary on non-Spanish routes', () => {
    const service = TestBed.inject(LocaleService);

    expect(service.locale()).toBe('en');
    expect(service.isSpanish()).toBe(false);
    expect(service.hasSpanishOrigin()).toBe(false);
    expect(service.messages().nav.docs).toBe('Docs');
    expect(service.messages().nav.searchPlaceholder).toBe('Search...');
    expect(service.messages().footer.languageLabel).toBe('Español');
    expect(service.messages().footer.languagePath).toBe('/es');
  });

  it('switches to Spanish locale and dictionary on /es and records Spanish origin in sessionStorage', async () => {
    const router = TestBed.inject(Router);
    const service = TestBed.inject(LocaleService);

    await router.navigateByUrl('/es');

    expect(service.locale()).toBe('es');
    expect(service.isSpanish()).toBe(true);
    expect(service.hasSpanishOrigin()).toBe(true);
    expect(window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY)).toBe('1');
    expect(service.messages().nav.searchPlaceholder).toBe('Buscar...');
    expect(service.messages().nav.docs).toBe('Documentación');
    expect(service.messages().nav.demo).toBe('Demos');
    expect(service.messages().footer.languageLabel).toBe('English');
    expect(service.messages().footer.languagePath).toBe('/');
    expect(service.messages().footer.license).toBe('Licencia MIT');

    // Navigating from /es to /docs switches locale back to en while preserving Spanish origin
    await router.navigateByUrl('/docs/security');
    expect(service.locale()).toBe('en');
    expect(service.isSpanish()).toBe(false);
    expect(service.hasSpanishOrigin()).toBe(true);
  });

  it('records Spanish origin when arriving on an English route with utm_content=es', async () => {
    const router = TestBed.inject(Router);
    const service = TestBed.inject(LocaleService);

    await router.navigateByUrl('/docs/security?utm_content=es');

    expect(service.locale()).toBe('en');
    expect(service.hasSpanishOrigin()).toBe(true);
    expect(window.sessionStorage.getItem(SPANISH_ORIGIN_STORAGE_KEY)).toBe('1');
  });

  it('restores Spanish origin from sessionStorage on initialization', () => {
    window.sessionStorage.setItem(SPANISH_ORIGIN_STORAGE_KEY, '1');

    const service = TestBed.inject(LocaleService);
    expect(service.hasSpanishOrigin()).toBe(true);
  });

  it('is SSR-safe and does not access sessionStorage on server platform', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: PLATFORM_ID, useValue: 'server' }],
    });

    const service = TestBed.inject(LocaleService);
    expect(service.locale()).toBe('en');
    expect(service.hasSpanishOrigin()).toBe(false);
  });
});
