import { computed, DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { JwtService, type JwtStandardClaims } from '../services/jwt.service';

export interface InjectJwtOptions extends InjectorOptions {
  /**
   * Optional clock-skew tolerance in seconds passed to {@link JwtService.isExpired}.
   * Default: `0`.
   */
  leewaySeconds?: number;
  /**
   * Interval in milliseconds for refreshing expiration signals (`isExpired`, `expiresIn`)
   * in the browser. Set to `0` to disable periodic ticking. Default: `1000`.
   */
  refreshIntervalMs?: number;
}

export interface JwtRef<T extends JwtStandardClaims = JwtStandardClaims> {
  /** Decoded payload claims, or `null` when the token is empty or malformed. */
  readonly claims: Signal<T | null>;
  /** `true` when the current token is structurally valid and decoded without error. */
  readonly isValid: Signal<boolean>;
  /** `true` when the token is missing, malformed, lacks `exp`, or is expired. */
  readonly isExpired: Signal<boolean>;
  /**
   * Milliseconds until token expiration (`null` when token is nullish/empty,
   * `-1` when malformed, `0` when `exp` is absent, negative when expired).
   */
  readonly expiresIn: Signal<number | null>;
  /** Returns a reactive signal for a single named claim from the decoded payload. */
  claim: <V = unknown>(name: string) => Signal<V | null>;
  /** Decodes an arbitrary JWT string synchronously via {@link JwtService.decode}. */
  decode: <U extends JwtStandardClaims = T>(token: string) => U;
  /** Forces an immediate recalculation of `isExpired` and `expiresIn`. */
  refresh: () => void;
}

/**
 * Signal-first injection primitive for {@link JwtService}.
 *
 * Uses the provided {@link JwtService} when registered via `provideSecurity(withJwt())`,
 * or falls back to a local instance with zero DI boilerplate.
 */
export function injectJwt<T extends JwtStandardClaims = JwtStandardClaims>(
  token: Signal<string | null | undefined> | (() => string | null | undefined),
  options?: InjectJwtOptions,
): JwtRef<T> {
  return assertInjector(injectJwt, options?.injector, () => {
    const service = inject(JwtService, { optional: true }) ?? new JwtService();
    const destroyRef = inject(DestroyRef);
    const platformId = inject(PLATFORM_ID);
    const leewaySeconds = options?.leewaySeconds ?? 0;
    const refreshIntervalMs = options?.refreshIntervalMs ?? 1000;

    const tick = signal(Date.now());

    if (isPlatformBrowser(platformId) && refreshIntervalMs > 0) {
      const intervalId = setInterval(() => {
        tick.set(Date.now());
      }, refreshIntervalMs);
      destroyRef.onDestroy(() => clearInterval(intervalId));
    }

    const claims = computed<T | null>(() => {
      const current = token();
      if (!current) {
        return null;
      }
      try {
        return service.decode<T>(current);
      } catch {
        return null;
      }
    });

    const isValid = computed<boolean>(() => claims() !== null);

    const isExpired = computed<boolean>(() => {
      tick();
      const current = token();
      if (!current) {
        return true;
      }
      return service.isExpired(current, leewaySeconds);
    });

    const expiresIn = computed<number | null>(() => {
      tick();
      const current = token();
      if (!current) {
        return null;
      }
      return service.expiresIn(current);
    });

    return {
      claims,
      isValid,
      isExpired,
      expiresIn,
      claim: <V = unknown>(name: string): Signal<V | null> =>
        computed(() => {
          const decoded = claims();
          if (!decoded) {
            return null;
          }
          return ((decoded as Record<string, unknown>)[name] as V | undefined) ?? null;
        }),
      decode: <U extends JwtStandardClaims = T>(rawToken: string): U => service.decode<U>(rawToken),
      refresh: () => tick.set(Date.now()),
    };
  });
}
