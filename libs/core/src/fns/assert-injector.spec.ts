import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { InjectionToken, Injector, inject } from '@angular/core';
import { assertInjector } from './assert-injector';

describe('assertInjector', () => {
  const SAMPLE_TOKEN = new InjectionToken<string>('SAMPLE_TOKEN');

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: SAMPLE_TOKEN, useValue: 'hello-di' }],
    });
  });

  it('should resolve the active Injector when called inside an injection context without an explicit injector', () => {
    function myHelper() {
      return assertInjector(myHelper);
    }

    const injector = TestBed.runInInjectionContext(() => myHelper());
    expect(injector).toBe(TestBed.inject(Injector));
    expect(injector.get(SAMPLE_TOKEN)).toBe('hello-di');
  });

  it('should return the explicit injector when called outside an injection context', () => {
    const expectedInjector = TestBed.inject(Injector);

    function myHelper(injector?: Injector) {
      return assertInjector(myHelper, injector);
    }

    const resolved = myHelper(expectedInjector);
    expect(resolved).toBe(expectedInjector);
  });

  it('should throw an error mentioning the helper name when called outside an injection context without an injector', () => {
    function myNamedHelper() {
      return assertInjector(myNamedHelper);
    }

    expect(() => myNamedHelper()).toThrow('myNamedHelper');
  });

  it('should execute runner inside the active injection context and return its result', () => {
    function myRunnerHelper() {
      return assertInjector(myRunnerHelper, undefined, () => inject(SAMPLE_TOKEN));
    }

    const result = TestBed.runInInjectionContext(() => myRunnerHelper());
    expect(result).toBe('hello-di');
  });

  it('should execute runner inside an explicit injector outside an injection context and return its result', () => {
    const explicitInjector = TestBed.inject(Injector);

    function myRunnerHelper(injector?: Injector) {
      return assertInjector(myRunnerHelper, injector, () => inject(SAMPLE_TOKEN));
    }

    const result = myRunnerHelper(explicitInjector);
    expect(result).toBe('hello-di');
  });

  it('should throw mentioning the helper name when runner is provided outside an injection context without an injector', () => {
    function myMissingContextRunner() {
      return assertInjector(myMissingContextRunner, undefined, () => inject(SAMPLE_TOKEN));
    }

    expect(() => myMissingContextRunner()).toThrow('myMissingContextRunner');
  });
});
