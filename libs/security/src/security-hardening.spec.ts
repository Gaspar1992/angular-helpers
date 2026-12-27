import {
  Component,
  Injector,
  PLATFORM_ID,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  provideSecurity,
  withWebCrypto,
  withRateLimiter,
  withSessionIdle,
  injectRateLimiter,
  injectSessionIdle,
  injectJwt,
  injectPasswordStrength,
  injectSensitiveClipboard,
  injectWebAuthn,
  injectHibp,
  WebCryptoService,
  JwtService,
  PasswordStrengthService,
  SensitiveClipboardService,
  RateLimiterService,
  SessionIdleService,
  WebAuthnService,
  HibpService,
} from './index';

function createJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

describe('Security DX Hardening (T1)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('provideSecurity(with*()) registers only selected features for tree-shaking', () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideSecurity(withWebCrypto(), withRateLimiter(), withSessionIdle()),
      ],
    });

    expect(TestBed.inject(WebCryptoService)).toBeTruthy();
    expect(TestBed.inject(SessionIdleService)).toBeTruthy();
    expect(TestBed.inject(JwtService, null, { optional: true })).toBeNull();
    expect(TestBed.inject(PasswordStrengthService, null, { optional: true })).toBeNull();
    expect(TestBed.inject(SensitiveClipboardService, null, { optional: true })).toBeNull();
  });

  it('injectRateLimiter configures defaults and updates remaining signal', async () => {
    @Component({
      template: '',
    })
    class TestCmp {
      limiter = injectRateLimiter({
        defaults: {
          login: { type: 'sliding-window', max: 2, windowMs: 60_000 },
        },
      });
    }

    TestBed.configureTestingModule({
      imports: [TestCmp],
      providers: [provideZonelessChangeDetection(), provideSecurity(withRateLimiter())],
    });

    const fixture = TestBed.createComponent(TestCmp);
    const cmp = fixture.componentInstance;

    expect(cmp.limiter.remaining('login')()).toBe(2);
    expect(await cmp.limiter.tryConsume('login')).toBe(true);
    expect(cmp.limiter.remaining('login')()).toBe(1);
    expect(await cmp.limiter.tryConsume('login')).toBe(true);
    expect(cmp.limiter.remaining('login')()).toBe(0);
    expect(await cmp.limiter.tryConsume('login')).toBe(false);

    await cmp.limiter.reset('login');
    expect(cmp.limiter.remaining('login')()).toBe(2);
  });

  it('injectSessionIdle works zoneless and cleans up on component destroy', () => {
    @Component({
      template: '',
    })
    class IdleCmp {
      idle = injectSessionIdle({ timeoutMs: 3000, warningThresholdMs: 1500 });
    }

    TestBed.configureTestingModule({
      imports: [IdleCmp],
      providers: [provideZonelessChangeDetection(), provideSecurity(withSessionIdle())],
    });

    const fixture = TestBed.createComponent(IdleCmp);
    const cmp = fixture.componentInstance;
    const service = TestBed.inject(SessionIdleService);
    const stopSpy = vi.spyOn(service, 'stop');

    expect(cmp.idle.isIdle()).toBe(false);
    expect(cmp.idle.isWarning()).toBe(false);

    vi.advanceTimersByTime(2000);
    expect(cmp.idle.isWarning()).toBe(true);

    cmp.idle.reset();
    expect(cmp.idle.isWarning()).toBe(false);

    vi.advanceTimersByTime(3000);
    expect(cmp.idle.isIdle()).toBe(true);

    fixture.destroy();
    expect(stopSpy).toHaveBeenCalled();
  });

  describe('injectSessionIdle multi-consumer lease lifecycle', () => {
    it('keeps root SessionIdleService running when a child observer unmounts', () => {
      @Component({ selector: 'test-idle-shell', template: '' })
      class ShellCmp {
        idle = injectSessionIdle({ timeoutMs: 4000, warningThresholdMs: 2000 });
      }

      @Component({ selector: 'test-idle-banner', template: '' })
      class BannerCmp {
        idle = injectSessionIdle();
      }

      TestBed.configureTestingModule({
        imports: [ShellCmp, BannerCmp],
        providers: [provideZonelessChangeDetection()],
      });

      const shellFixture = TestBed.createComponent(ShellCmp);
      const bannerFixture = TestBed.createComponent(BannerCmp);
      const service = TestBed.inject(SessionIdleService);
      const stopSpy = vi.spyOn(service, 'stop');

      vi.advanceTimersByTime(2000);
      expect(bannerFixture.componentInstance.idle.isWarning()).toBe(true);

      // Unmounting observer must NOT stop the singleton
      bannerFixture.destroy();
      expect(stopSpy).not.toHaveBeenCalled();
      expect(shellFixture.componentInstance.idle.isWarning()).toBe(true);

      // Timer keeps ticking until timeout
      vi.advanceTimersByTime(2000);
      expect(shellFixture.componentInstance.idle.isIdle()).toBe(true);

      // Unmounting the sole owning shell stops the singleton
      shellFixture.destroy();
      expect(stopSpy).toHaveBeenCalledTimes(1);
    });

    it('stops SessionIdleService only when the last active owner unmounts', () => {
      @Component({ selector: 'test-idle-owner-a', template: '' })
      class OwnerACmp {
        idle = injectSessionIdle({ timeoutMs: 5000 });
      }

      @Component({ selector: 'test-idle-owner-b', template: '' })
      class OwnerBCmp {
        idle = injectSessionIdle();
      }

      TestBed.configureTestingModule({
        imports: [OwnerACmp, OwnerBCmp],
        providers: [provideZonelessChangeDetection()],
      });

      const fixtureA = TestBed.createComponent(OwnerACmp);
      const fixtureB = TestBed.createComponent(OwnerBCmp);
      const service = TestBed.inject(SessionIdleService);
      const stopSpy = vi.spyOn(service, 'stop');

      // Promote OwnerB to an active owner via explicit start()
      fixtureB.componentInstance.idle.start({ timeoutMs: 6000 });

      fixtureA.destroy();
      expect(stopSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(2000);
      expect(service.timeRemaining()).toBe(4000);

      fixtureB.destroy();
      expect(stopSpy).toHaveBeenCalledTimes(1);
    });

    it('stops SessionIdleService on observer destroy when stopOnDestroy is enabled', () => {
      @Component({ selector: 'test-idle-shell-force', template: '' })
      class ShellCmp {
        idle = injectSessionIdle({ timeoutMs: 5000 });
      }

      @Component({ selector: 'test-idle-force-stop', template: '' })
      class ForceStopCmp {
        idle = injectSessionIdle(undefined, { stopOnDestroy: true });
      }

      TestBed.configureTestingModule({
        imports: [ShellCmp, ForceStopCmp],
        providers: [provideZonelessChangeDetection()],
      });

      const shellFixture = TestBed.createComponent(ShellCmp);
      const forceFixture = TestBed.createComponent(ForceStopCmp);
      const service = TestBed.inject(SessionIdleService);
      const stopSpy = vi.spyOn(service, 'stop');

      forceFixture.destroy();
      expect(stopSpy).toHaveBeenCalledTimes(1);
      shellFixture.destroy();
    });

    it('supports custom injector outside constructor', () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection()],
      });
      const injector = TestBed.inject(Injector);
      const idle = injectSessionIdle({ timeoutMs: 3000 }, { injector });

      expect(idle.timeRemaining()).toBe(3000);
      idle.stop();
      expect(idle.timeRemaining()).toBeNull();
    });
  });

  describe('injectRateLimiter zero-config and shared DI', () => {
    it('works zero-config without provideSecurity(withRateLimiter()) and cleans up timers on destroy', async () => {
      @Component({ template: '' })
      class LoginCmp {
        limiter = injectRateLimiter({
          defaults: {
            submit: { type: 'sliding-window', max: 2, windowMs: 10_000 },
          },
        });
      }

      TestBed.configureTestingModule({
        imports: [LoginCmp],
        providers: [provideZonelessChangeDetection()],
      });

      // Tree-shaking preserved: RateLimiterService is NOT provided at root
      expect(TestBed.inject(RateLimiterService, null, { optional: true })).toBeNull();

      const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
      const fixture = TestBed.createComponent(LoginCmp);
      const cmp = fixture.componentInstance;

      expect(cmp.limiter.canExecute('submit')()).toBe(true);
      expect(await cmp.limiter.tryConsume('submit')).toBe(true);
      expect(cmp.limiter.remaining('submit')()).toBe(1);

      fixture.destroy();
      expect(clearTimeoutSpy).toHaveBeenCalled();
    });

    it('shares the configured singleton across components when provideSecurity(withRateLimiter()) is registered', async () => {
      @Component({ selector: 'test-rate-limiter-a', template: '' })
      class CmpA {
        limiter = injectRateLimiter();
      }

      @Component({ selector: 'test-rate-limiter-b', template: '' })
      class CmpB {
        limiter = injectRateLimiter();
      }

      TestBed.configureTestingModule({
        imports: [CmpA, CmpB],
        providers: [
          provideZonelessChangeDetection(),
          provideSecurity(
            withRateLimiter({
              defaults: {
                shared: { type: 'sliding-window', max: 3, windowMs: 30_000 },
              },
            }),
          ),
        ],
      });

      const fixtureA = TestBed.createComponent(CmpA);
      const fixtureB = TestBed.createComponent(CmpB);

      expect(fixtureA.componentInstance.limiter.remaining('shared')()).toBe(3);
      expect(fixtureB.componentInstance.limiter.remaining('shared')()).toBe(3);

      await fixtureA.componentInstance.limiter.consume('shared');
      expect(fixtureB.componentInstance.limiter.remaining('shared')()).toBe(2);
    });

    it('supports custom injector outside constructor', async () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection()],
      });
      const injector = TestBed.inject(Injector);
      const limiter = injectRateLimiter({
        injector,
        defaults: { api: { type: 'sliding-window', max: 1, windowMs: 5000 } },
      });

      expect(await limiter.tryConsume('api')).toBe(true);
      expect(await limiter.tryConsume('api')).toBe(false);
    });
  });

  describe('injectJwt', () => {
    it('decodes reactive token signals zero-config and updates expiration over time', () => {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const expSeconds = Math.floor(Date.now() / 1000) + 5;
      const validToken = createJwt({ sub: 'user-42', role: 'admin', exp: expSeconds });

      @Component({ template: '' })
      class TokenCmp {
        token = signal<string | null>(validToken);
        jwt = injectJwt<{ sub?: string; role?: string; exp?: number }>(this.token);
        role = this.jwt.claim<string>('role');
      }

      TestBed.configureTestingModule({
        imports: [TokenCmp],
        providers: [provideZonelessChangeDetection()],
      });

      expect(TestBed.inject(JwtService, null, { optional: true })).toBeNull();

      const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
      const fixture = TestBed.createComponent(TokenCmp);
      const cmp = fixture.componentInstance;

      expect(cmp.jwt.isValid()).toBe(true);
      expect(cmp.jwt.claims()?.sub).toBe('user-42');
      expect(cmp.role()).toBe('admin');
      expect(cmp.jwt.isExpired()).toBe(false);
      expect(cmp.jwt.expiresIn()).toBe(5000);

      vi.advanceTimersByTime(6000);
      expect(cmp.jwt.isExpired()).toBe(true);
      expect(cmp.jwt.expiresIn()).toBe(-1000);

      // Malformed token
      cmp.token.set('not-a-jwt');
      expect(cmp.jwt.isValid()).toBe(false);
      expect(cmp.jwt.claims()).toBeNull();
      expect(cmp.role()).toBeNull();
      expect(cmp.jwt.isExpired()).toBe(true);

      // Null token
      cmp.token.set(null);
      expect(cmp.jwt.expiresIn()).toBeNull();

      fixture.destroy();
      expect(clearIntervalSpy).toHaveBeenCalled();
    });

    it('is SSR-safe without starting browser intervals', () => {
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
      const token = signal(createJwt({ sub: 'ssr-user', exp: Math.floor(Date.now() / 1000) + 60 }));

      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection(), { provide: PLATFORM_ID, useValue: 'server' }],
      });

      const injector = TestBed.inject(Injector);
      const jwt = injectJwt(token, { injector });

      expect(jwt.isValid()).toBe(true);
      expect(jwt.claims()?.sub).toBe('ssr-user');
      expect(jwt.isExpired()).toBe(false);
      expect(setIntervalSpy).not.toHaveBeenCalled();
    });
  });

  describe('injectPasswordStrength', () => {
    it('reactively evaluates password strength zero-config and in SSR', () => {
      @Component({ template: '' })
      class SignupCmp {
        password = signal('1234');
        strength = injectPasswordStrength(this.password);
      }

      TestBed.configureTestingModule({
        imports: [SignupCmp],
        providers: [provideZonelessChangeDetection(), { provide: PLATFORM_ID, useValue: 'server' }],
      });

      expect(TestBed.inject(PasswordStrengthService, null, { optional: true })).toBeNull();

      const fixture = TestBed.createComponent(SignupCmp);
      const cmp = fixture.componentInstance;

      expect(cmp.strength().score).toBeLessThanOrEqual(1);

      cmp.password.set('C0rrect!Horse#Battery$Staple99');
      expect(cmp.strength().score).toBeGreaterThanOrEqual(3);
    });

    it('supports getter functions and custom injector', () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection()],
      });

      const raw = signal<string | null>(null);
      const injector = TestBed.inject(Injector);
      const strength = injectPasswordStrength(() => raw(), { injector });

      expect(strength().score).toBe(0);
      raw.set('V3ry$tr0ngP@ssphrase!2026');
      expect(strength().score).toBe(4);
    });
  });

  describe('injectSensitiveClipboard', () => {
    it('copies secrets zero-config, auto-clears, and cleans up timers on destroy', async () => {
      let clipboardText = '';
      const writeText = vi.fn(async (val: string) => {
        clipboardText = val;
      });
      const readText = vi.fn(async () => clipboardText);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText, readText },
        configurable: true,
      });

      @Component({ template: '' })
      class SecretCmp {
        clipboard = injectSensitiveClipboard();
      }

      TestBed.configureTestingModule({
        imports: [SecretCmp],
        providers: [provideZonelessChangeDetection()],
      });

      expect(TestBed.inject(SensitiveClipboardService, null, { optional: true })).toBeNull();

      const fixture = TestBed.createComponent(SecretCmp);
      const cmp = fixture.componentInstance;

      expect(cmp.clipboard.isSupported()).toBe(true);
      expect(cmp.clipboard.status()).toBe('idle');

      const copied = await cmp.clipboard.copy('super-secret', { clearAfterMs: 5000 });
      expect(copied).toBe(true);
      expect(cmp.clipboard.status()).toBe('copied');
      expect(cmp.clipboard.busy()).toBe(false);
      expect(clipboardText).toBe('super-secret');

      await vi.advanceTimersByTimeAsync(5000);
      expect(cmp.clipboard.status()).toBe('cleared');
      expect(clipboardText).toBe('');

      // Copy again and cancel pending clear before destroy
      await cmp.clipboard.copy('another-secret', { clearAfterMs: 5000 });
      cmp.clipboard.cancelPendingClear();
      await vi.advanceTimersByTimeAsync(6000);
      expect(clipboardText).toBe('another-secret');

      await cmp.clipboard.clear();
      expect(clipboardText).toBe('');
      expect(cmp.clipboard.status()).toBe('cleared');

      // Pending clear is cancelled on component destroy
      await cmp.clipboard.copy('destroy-secret', { clearAfterMs: 5000 });
      fixture.destroy();
      await vi.advanceTimersByTimeAsync(6000);
      expect(clipboardText).toBe('destroy-secret');
    });

    it('handles SSR safely without throwing', async () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection(), { provide: PLATFORM_ID, useValue: 'server' }],
      });

      const injector = TestBed.inject(Injector);
      const clipboard = injectSensitiveClipboard({ injector });

      expect(clipboard.isSupported()).toBe(false);
      expect(await clipboard.copy('secret')).toBe(false);
      expect(clipboard.status()).toBe('error');
      await expect(clipboard.clear()).resolves.toBeUndefined();
    });
  });

  describe('injectWebAuthn', () => {
    it('wraps WebAuthnService with reactive busy, error, and support signals', async () => {
      const mockService = {
        isSupported: vi.fn(() => true),
        isPlatformAuthenticatorAvailable: vi.fn(async () => true),
        register: vi.fn(async () => ({
          id: 'cred-1',
          rawId: 'cred-1',
          type: 'public-key' as const,
          response: { clientDataJSON: 'abc', attestationObject: 'def' },
          clientExtensionResults: {},
        })),
        authenticate: vi.fn(async () => {
          throw new Error('User cancelled');
        }),
      };

      @Component({ template: '' })
      class PasskeyCmp {
        webAuthn = injectWebAuthn();
      }

      TestBed.configureTestingModule({
        imports: [PasskeyCmp],
        providers: [
          provideZonelessChangeDetection(),
          { provide: WebAuthnService, useValue: mockService },
        ],
      });

      const fixture = TestBed.createComponent(PasskeyCmp);
      const cmp = fixture.componentInstance;

      expect(cmp.webAuthn.isSupported()).toBe(true);
      await Promise.resolve();
      expect(cmp.webAuthn.isPlatformAvailable()).toBe(true);

      const reg = await cmp.webAuthn.register({
        challenge: 'YWJj',
        rp: { name: 'App' },
        user: { id: 'dXNlcg', name: 'a@b.com', displayName: 'User' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      });
      expect(reg?.id).toBe('cred-1');
      expect(cmp.webAuthn.busy()).toBe(false);
      expect(cmp.webAuthn.error()).toBeNull();

      const auth = await cmp.webAuthn.authenticate({ challenge: 'YWJj' });
      expect(auth).toBeNull();
      expect(cmp.webAuthn.busy()).toBe(false);
      expect(cmp.webAuthn.error()).toBe('User cancelled');
    });

    it('handles SSR safely without throwing', async () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection(), { provide: PLATFORM_ID, useValue: 'server' }],
      });

      const injector = TestBed.inject(Injector);
      const webAuthn = injectWebAuthn({ injector });

      expect(webAuthn.isSupported()).toBe(false);
      expect(webAuthn.isPlatformAvailable()).toBe(false);
      expect(await webAuthn.authenticate({ challenge: 'YWJj' })).toBeNull();
      expect(webAuthn.error()).toBe('WebAuthn is not supported in this browser.');
    });
  });

  describe('injectHibp', () => {
    it('exposes reactive result, loading, and isSupported signals and guards stale responses', async () => {
      let resolveFirst!: (val: { leaked: boolean; count: number }) => void;
      const firstPromise = new Promise<{ leaked: boolean; count: number }>((resolve) => {
        resolveFirst = resolve;
      });
      const mockHibp = {
        isSupported: vi.fn(() => true),
        isPasswordLeaked: vi
          .fn()
          .mockReturnValueOnce(firstPromise)
          .mockResolvedValueOnce({ leaked: false, count: 0 }),
      };

      @Component({ template: '' })
      class BreachCmp {
        hibp = injectHibp();
      }

      TestBed.configureTestingModule({
        imports: [BreachCmp],
        providers: [provideZonelessChangeDetection(), { provide: HibpService, useValue: mockHibp }],
      });

      const fixture = TestBed.createComponent(BreachCmp);
      const cmp = fixture.componentInstance;

      expect(cmp.hibp.isSupported()).toBe(true);
      expect(cmp.hibp.result()).toBeNull();

      const p1 = cmp.hibp.check('password123');
      expect(cmp.hibp.loading()).toBe(true);

      const secondRes = await cmp.hibp.check('unique-passphrase-2026');
      expect(secondRes).toEqual({ leaked: false, count: 0 });
      expect(cmp.hibp.result()).toEqual({ leaked: false, count: 0 });
      expect(cmp.hibp.loading()).toBe(false);

      // Resolving the older request must not overwrite the newer result
      resolveFirst({ leaked: true, count: 99999 });
      await p1;
      expect(cmp.hibp.result()).toEqual({ leaked: false, count: 0 });

      cmp.hibp.reset();
      expect(cmp.hibp.result()).toBeNull();
    });

    it('handles SSR safely without throwing', async () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection(), { provide: PLATFORM_ID, useValue: 'server' }],
      });

      const injector = TestBed.inject(Injector);
      const hibp = injectHibp({ injector });

      expect(hibp.isSupported()).toBe(false);
      const res = await hibp.check('secret');
      expect(res).toEqual({ leaked: false, count: 0, error: 'unsupported' });
      expect(hibp.result()).toEqual(res);
    });
  });
});
