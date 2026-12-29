import {
  computed,
  DestroyRef,
  effect,
  inject,
  NgZone,
  PLATFORM_ID,
  signal,
  type Signal,
  untracked,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { JwtService, type JwtStandardClaims } from '../services/jwt.service';
import { claimsExpiresIn, isClaimsExpired } from '../services/jwt-claims.internal';
import { acquireJwtClock } from './jwt-clock.internal';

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
  /**
   * Run the shared clock outside `NgZone` and only re-enter `NgZone` when `isExpired`
   * transitions. Set to `false` to re-enter `NgZone` on every clock tick. Default: `true`.
   */
  runOutsideAngular?: boolean;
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
    const ngZone = inject(NgZone, { optional: true });
    const leewaySeconds = options?.leewaySeconds ?? 0;
    const refreshIntervalMs = options?.refreshIntervalMs ?? 1000;
    const runOutsideAngular = options?.runOutsideAngular !== false;

    const manualTick = signal(0);
    const sharedClockSignal = signal<Signal<number> | null>(null);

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

    if (
      isPlatformBrowser(platformId) &&
      Number.isFinite(refreshIntervalMs) &&
      refreshIntervalMs > 0
    ) {
      let activeRelease: (() => void) | null = null;
      let destroyed = false;
      let lastExpired = true;

      const acquireLease = (): void => {
        if (activeRelease || destroyed) {
          return;
        }
        lastExpired = isClaimsExpired(untracked(claims), leewaySeconds, Date.now());
        const lease = acquireJwtClock(refreshIntervalMs, {
          ngZone,
          runOutsideAngular,
          checkTransition: (nowMs) => {
            const nextExpired = isClaimsExpired(untracked(claims), leewaySeconds, nowMs);
            if (nextExpired !== lastExpired) {
              lastExpired = nextExpired;
              return true;
            }
            return false;
          },
        });
        activeRelease = lease.release;
        sharedClockSignal.set(lease.tick);
      };

      const releaseLease = (): void => {
        if (!activeRelease) {
          return;
        }
        const release = activeRelease;
        activeRelease = null;
        sharedClockSignal.set(null);
        release();
      };

      let initialHasExp = false;
      try {
        initialHasExp = typeof untracked(claims)?.exp === 'number';
      } catch {
        // Input signals (e.g. input.required()) may not be bound during construction;
        // the reactive effect below acquires the lease once available.
      }
      if (initialHasExp) {
        acquireLease();
      }

      effect((onCleanup) => {
        const currentClaims = claims();
        if (typeof currentClaims?.exp === 'number') {
          acquireLease();
          onCleanup(() => {
            releaseLease();
          });
        } else {
          releaseLease();
        }
      });

      destroyRef.onDestroy(() => {
        destroyed = true;
        releaseLease();
      });
    }

    const isValid = computed<boolean>(() => claims() !== null);

    const isExpired = computed<boolean>(() => {
      sharedClockSignal()?.();
      manualTick();
      return isClaimsExpired(claims(), leewaySeconds, Date.now());
    });

    const expiresIn = computed<number | null>(() => {
      sharedClockSignal()?.();
      manualTick();
      const current = token();
      if (!current) {
        return null;
      }
      const decoded = claims();
      if (!decoded) {
        return -1;
      }
      return claimsExpiresIn(decoded, Date.now());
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
      refresh: () => manualTick.update((count) => count + 1),
    };
  });
}
