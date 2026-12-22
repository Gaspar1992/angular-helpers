import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { InjectionToken, Injector } from '@angular/core';
import { createInjectionToken } from './create-injection-token';

describe('createInjectionToken', () => {
  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('should create a root-provided token by default and infer its type', () => {
    const [injectConfig, provideConfig, CONFIG_TOKEN] = createInjectionToken(() => ({
      apiUrl: 'https://api.example.com',
      retries: 3,
    }));

    expect(CONFIG_TOKEN).toBeInstanceOf(InjectionToken);

    const config = TestBed.runInInjectionContext(() => injectConfig());
    expect(config).toEqual({ apiUrl: 'https://api.example.com', retries: 3 });

    // Override with provideFn
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideConfig({ apiUrl: 'https://override.example.com', retries: 1 })],
    });
    const overridden = TestBed.runInInjectionContext(() => injectConfig());
    expect(overridden).toEqual({ apiUrl: 'https://override.example.com', retries: 1 });
  });

  it('should support explicit injector option outside an injection context', () => {
    const [injectGreeting, provideGreeting] = createInjectionToken(() => 'default-greeting', {
      isRoot: false,
    });

    TestBed.configureTestingModule({
      providers: [provideGreeting('custom-greeting')],
    });
    const injector = TestBed.inject(Injector);

    expect(injectGreeting({ injector })).toBe('custom-greeting');
  });

  it('should throw when injectFn is called outside an injection context without an injector', () => {
    const [injectValue] = createInjectionToken(() => 42);
    expect(() => injectValue()).toThrow(/injection context/i);
  });

  it('should support non-root tokens and optional injection', () => {
    const [injectSecret, provideSecret] = createInjectionToken(() => 'generated-secret', {
      isRoot: false,
    });

    TestBed.configureTestingModule({});
    const injector = TestBed.inject(Injector);

    expect(injectSecret({ injector, optional: true })).toBeNull();
    expect(() => injectSecret({ injector })).toThrow();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideSecret()],
    });
    const providedInjector = TestBed.inject(Injector);
    expect(injectSecret({ injector: providedInjector })).toBe('generated-secret');
  });

  it('should resolve factory dependencies via deps option in root and provided modes', () => {
    const BASE_URL = new InjectionToken<string>('BASE_URL', {
      providedIn: 'root',
      factory: () => 'https://base.example.com',
    });

    const [injectEndpoint] = createInjectionToken((baseUrl: string) => `${baseUrl}/v2`, {
      deps: [BASE_URL],
    });

    const endpoint = TestBed.runInInjectionContext(() => injectEndpoint());
    expect(endpoint).toBe('https://base.example.com/v2');

    // Non-root with deps via provideFn()
    const [injectScopedEndpoint, provideScopedEndpoint] = createInjectionToken(
      (baseUrl: string) => `${baseUrl}/scoped`,
      {
        isRoot: false,
        deps: [BASE_URL],
      },
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideScopedEndpoint()],
    });
    expect(TestBed.runInInjectionContext(() => injectScopedEndpoint())).toBe(
      'https://base.example.com/scoped',
    );
  });

  it('should support extraProviders returned by provideFn', () => {
    const EXTRA_TOKEN = new InjectionToken<number>('EXTRA_TOKEN');
    const [injectFeature, provideFeature] = createInjectionToken(() => 'feature-enabled', {
      isRoot: false,
      extraProviders: [{ provide: EXTRA_TOKEN, useValue: 99 }],
    });

    TestBed.configureTestingModule({
      providers: [provideFeature()],
    });
    const injector = TestBed.inject(Injector);

    expect(injectFeature({ injector })).toBe('feature-enabled');
    expect(injector.get(EXTRA_TOKEN)).toBe(99);
  });

  it('should support multi providers', () => {
    const [injectPlugins, providePlugin] = createInjectionToken(() => 'default-plugin', {
      isRoot: false,
      multi: true,
    });

    TestBed.configureTestingModule({
      providers: [providePlugin(), providePlugin('custom-plugin')],
    });
    const injector = TestBed.inject(Injector);

    expect(injectPlugins({ injector })).toEqual(['default-plugin', 'custom-plugin']);
  });
});
