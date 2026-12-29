import '@angular/compiler';
import {
  Component,
  createEnvironmentInjector,
  EnvironmentInjector,
  NgZone,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { injectJwt, type JwtRef } from './inject-jwt';
import { JwtService } from '../services/jwt.service';

function createJwt(payload: Record<string, unknown>): string {
  const encode = (obj: object) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

describe('injectJwt', () => {
  let trackedInjectors: EnvironmentInjector[] = [];

  const createChildInjector = (
    providers: Parameters<typeof createEnvironmentInjector>[0] = [],
  ): EnvironmentInjector => {
    const child = createEnvironmentInjector(providers, TestBed.inject(EnvironmentInjector));
    trackedInjectors.push(child);
    return child;
  };

  beforeEach(() => {
    trackedInjectors = [];
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });

  afterEach(() => {
    for (const injector of trackedInjectors) {
      if (!injector.destroyed) {
        injector.destroy();
      }
    }
    trackedInjectors = [];
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shares a single out-of-zone setInterval across 10 authenticated consumers and decodes once per consumer over 60 ticks', () => {
    const expSeconds = Math.floor(Date.now() / 1000) + 120;
    const token = signal<string | null>(createJwt({ sub: 'user-1', exp: expSeconds }));

    const originalSetInterval = globalThis.setInterval.bind(globalThis);
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');

    TestBed.configureTestingModule({
      providers: [JwtService],
    });

    const jwtService = TestBed.inject(JwtService);
    const decodeSpy = vi.spyOn(jwtService, 'decode');
    const ngZone = TestBed.inject(NgZone);
    let insideRunOutside = false;
    let setIntervalCalledOutsideAngular = false;
    const originalRunOutside = ngZone.runOutsideAngular.bind(ngZone);
    vi.spyOn(ngZone, 'runOutsideAngular').mockImplementation((fn) => {
      insideRunOutside = true;
      try {
        return originalRunOutside(fn);
      } finally {
        insideRunOutside = false;
      }
    });
    setIntervalSpy.mockImplementation(((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      setIntervalCalledOutsideAngular = insideRunOutside;
      return originalSetInterval(handler, timeout, ...args);
    }) as typeof setInterval);
    const runInsideSpy = vi.spyOn(ngZone, 'run');

    const childInjectors: EnvironmentInjector[] = [];
    const consumers: JwtRef[] = [];

    for (let i = 0; i < 10; i++) {
      const childInjector = createChildInjector();
      childInjectors.push(childInjector);
      consumers.push(injectJwt(token, { injector: childInjector }));
    }

    // Only 1 shared interval registered outside NgZone across all 10 consumers
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(setIntervalCalledOutsideAngular).toBe(true);

    TestBed.flushEffects();
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);

    // Initial reads
    for (const jwt of consumers) {
      expect(jwt.isValid()).toBe(true);
      expect(jwt.isExpired()).toBe(false);
      expect(jwt.expiresIn()).toBe(120_000);
    }
    expect(decodeSpy).toHaveBeenCalledTimes(10);

    runInsideSpy.mockClear();

    // Advance 60 seconds (60 ticks at 1 Hz)
    for (let tick = 1; tick <= 60; tick++) {
      vi.advanceTimersByTime(1000);
      for (const jwt of consumers) {
        expect(jwt.isExpired()).toBe(false);
        expect(jwt.expiresIn()).toBe((120 - tick) * 1000);
      }
    }

    // No additional decode() calls over 60 ticks, and 0 NgZone.run() re-entries on unchanged ticks
    expect(decodeSpy).toHaveBeenCalledTimes(10);
    expect(runInsideSpy).not.toHaveBeenCalled();

    // Destroying 9 consumers keeps the shared timer alive
    for (let i = 0; i < 9; i++) {
      childInjectors[i].destroy();
    }
    expect(clearIntervalSpy).not.toHaveBeenCalled();

    // Destroying the 10th consumer clears the shared timer
    childInjectors[9].destroy();
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
  });

  it('re-enters NgZone only when isExpired transitions from false to true', () => {
    const expSeconds = Math.floor(Date.now() / 1000) + 3;
    const token = signal<string | null>(createJwt({ sub: 'user-exp', exp: expSeconds }));

    TestBed.configureTestingModule({});
    const ngZone = TestBed.inject(NgZone);
    const runInsideSpy = vi.spyOn(ngZone, 'run');

    const rootInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], rootInjector);
    const jwt = injectJwt(token, { injector: childInjector });
    TestBed.flushEffects();

    runInsideSpy.mockClear();

    // Tick 1 and 2: not expired yet -> no zone re-entry
    vi.advanceTimersByTime(2000);
    expect(jwt.isExpired()).toBe(false);
    expect(runInsideSpy).not.toHaveBeenCalled();

    // Tick 3: transitions false -> true -> zone re-entry happens once
    vi.advanceTimersByTime(1000);
    expect(jwt.isExpired()).toBe(true);
    expect(runInsideSpy).toHaveBeenCalledTimes(1);

    // Tick 4 and 5: remains expired -> no further zone re-entries
    vi.advanceTimersByTime(2000);
    expect(jwt.isExpired()).toBe(true);
    expect(runInsideSpy).toHaveBeenCalledTimes(1);

    childInjector.destroy();
  });

  it('re-enters NgZone on every tick when runOutsideAngular is explicitly false', () => {
    const expSeconds = Math.floor(Date.now() / 1000) + 60;
    const token = signal<string | null>(createJwt({ sub: 'user-zone', exp: expSeconds }));

    TestBed.configureTestingModule({});
    const ngZone = TestBed.inject(NgZone);
    const runInsideSpy = vi.spyOn(ngZone, 'run');

    const rootInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], rootInjector);
    const jwt = injectJwt(token, { injector: childInjector, runOutsideAngular: false });
    TestBed.flushEffects();

    runInsideSpy.mockClear();

    vi.advanceTimersByTime(3000);
    expect(jwt.isExpired()).toBe(false);
    expect(runInsideSpy).toHaveBeenCalledTimes(3);

    childInjector.destroy();
  });

  it('registers 0 timers across 10 logged-out, malformed, or exp-less consumers', () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const noExpToken = createJwt({ sub: 'static-user' });
    const nonNumericExpToken = createJwt({ sub: 'bad-exp', exp: '2026-01-02' });

    TestBed.configureTestingModule({});
    const rootInjector = TestBed.inject(EnvironmentInjector);
    const childInjectors: EnvironmentInjector[] = [];

    const inputs: Array<string | null | undefined> = [
      null,
      null,
      undefined,
      '',
      'not-a-jwt',
      'a.b',
      noExpToken,
      noExpToken,
      nonNumericExpToken,
      nonNumericExpToken,
    ];

    for (const initialValue of inputs) {
      const childInjector = createEnvironmentInjector([], rootInjector);
      childInjectors.push(childInjector);
      const token = signal<string | null | undefined>(initialValue);
      injectJwt(token, { injector: childInjector });
    }

    TestBed.flushEffects();
    expect(setIntervalSpy).not.toHaveBeenCalled();

    for (const injector of childInjectors) {
      injector.destroy();
    }
  });

  it('dynamically starts and stops clock leases on login and logout', () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');

    const token = signal<string | null>(null);

    @Component({ template: '' })
    class AuthCmp {
      jwt = injectJwt(token);
    }

    TestBed.configureTestingModule({ imports: [AuthCmp] });
    const fixture = TestBed.createComponent(AuthCmp);
    fixture.detectChanges();

    // Logged out: 0 timers
    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(fixture.componentInstance.jwt.isExpired()).toBe(true);
    expect(fixture.componentInstance.jwt.expiresIn()).toBeNull();

    // Login with valid token: acquires clock lease
    const expSeconds = Math.floor(Date.now() / 1000) + 10;
    token.set(createJwt({ sub: 'u1', exp: expSeconds }));
    fixture.detectChanges();

    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.jwt.isExpired()).toBe(false);
    expect(fixture.componentInstance.jwt.expiresIn()).toBe(10_000);

    vi.advanceTimersByTime(3000);
    expect(fixture.componentInstance.jwt.expiresIn()).toBe(7_000);

    // Logout: releases clock lease immediately
    token.set(null);
    fixture.detectChanges();

    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.jwt.isExpired()).toBe(true);
    expect(fixture.componentInstance.jwt.expiresIn()).toBeNull();

    fixture.destroy();
  });

  it('preserves exact expiresIn return values and leewaySeconds semantics', () => {
    const expSeconds = Math.floor(Date.now() / 1000) + 10;
    const validToken = createJwt({ sub: 'u1', exp: expSeconds });
    const noExpToken = createJwt({ sub: 'u1' });

    const token = signal<string | null | undefined>(null);
    TestBed.configureTestingModule({});
    const rootInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], rootInjector);

    const jwt = injectJwt(token, { injector: childInjector, leewaySeconds: 5 });

    // null / empty -> null
    expect(jwt.expiresIn()).toBeNull();
    expect(jwt.isExpired()).toBe(true);

    token.set('');
    expect(jwt.expiresIn()).toBeNull();
    expect(jwt.isExpired()).toBe(true);

    // malformed -> -1
    token.set('malformed.token');
    expect(jwt.expiresIn()).toBe(-1);
    expect(jwt.isExpired()).toBe(true);

    // valid without numeric exp -> 0
    token.set(noExpToken);
    expect(jwt.expiresIn()).toBe(0);
    expect(jwt.isExpired()).toBe(true);

    // valid with numeric exp -> positive
    token.set(validToken);
    TestBed.flushEffects();
    expect(jwt.expiresIn()).toBe(10_000);
    expect(jwt.isExpired()).toBe(false);

    // Advance 12s: expired by 2s, but within 5s leeway -> still not expired, expiresIn negative
    vi.advanceTimersByTime(12_000);
    expect(jwt.expiresIn()).toBe(-2_000);
    expect(jwt.isExpired()).toBe(false);

    // Advance 4s more (16s total): past 5s leeway -> expired
    vi.advanceTimersByTime(4_000);
    expect(jwt.expiresIn()).toBe(-6_000);
    expect(jwt.isExpired()).toBe(true);

    childInjector.destroy();
  });

  it('supports manual refresh() locally and refreshIntervalMs: 0 without registering timers', () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const expSeconds = Math.floor(Date.now() / 1000) + 10;
    const tokenA = signal(createJwt({ sub: 'a', exp: expSeconds }));
    const tokenB = signal(createJwt({ sub: 'b', exp: expSeconds }));

    TestBed.configureTestingModule({});
    const rootInjector = TestBed.inject(EnvironmentInjector);
    const injectorA = createEnvironmentInjector([], rootInjector);
    const injectorB = createEnvironmentInjector([], rootInjector);

    const jwtA = injectJwt(tokenA, { injector: injectorA, refreshIntervalMs: 0 });
    const jwtB = injectJwt(tokenB, { injector: injectorB, refreshIntervalMs: 0 });
    TestBed.flushEffects();

    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(jwtA.expiresIn()).toBe(10_000);
    expect(jwtB.expiresIn()).toBe(10_000);

    // Advance system clock without timers
    vi.setSystemTime(new Date('2026-01-01T00:00:04Z'));

    // Refresh only A
    jwtA.refresh();
    expect(jwtA.expiresIn()).toBe(6_000);
    // B remains memoized until its own refresh()
    expect(jwtB.expiresIn()).toBe(10_000);

    jwtB.refresh();
    expect(jwtB.expiresIn()).toBe(6_000);

    injectorA.destroy();
    injectorB.destroy();
  });

  it('works in zoneless environments (NgZone absent) and SSR without errors', () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    const expSeconds = Math.floor(Date.now() / 1000) + 5;
    const token = signal(createJwt({ sub: 'zoneless', exp: expSeconds }));

    // Zoneless browser injector (NgZone absent / null)
    const zonelessInjector = createChildInjector([
      { provide: PLATFORM_ID, useValue: 'browser' },
      { provide: NgZone, useValue: null },
    ]);

    const jwtBrowser = injectJwt(token, { injector: zonelessInjector });
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(jwtBrowser.isExpired()).toBe(false);

    vi.advanceTimersByTime(6_000);
    expect(jwtBrowser.isExpired()).toBe(true);

    zonelessInjector.destroy();
    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);

    // SSR injector
    setIntervalSpy.mockClear();
    const ssrInjector = createChildInjector([{ provide: PLATFORM_ID, useValue: 'server' }]);
    const jwtSsr = injectJwt(token, { injector: ssrInjector });
    expect(jwtSsr.isValid()).toBe(true);
    expect(setIntervalSpy).not.toHaveBeenCalled();
    ssrInjector.destroy();
  });

  it('reuses a single TextDecoder across JwtService.decode() calls', () => {
    const service = new JwtService();
    const token = createJwt({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 60 });

    const textDecoderSpy = vi.spyOn(globalThis, 'TextDecoder');
    for (let i = 0; i < 20; i++) {
      expect(service.decode(token).sub).toBe('u1');
    }
    expect(textDecoderSpy).not.toHaveBeenCalled();
  });
});
