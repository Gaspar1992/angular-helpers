import { makeEnvironmentProviders, type EnvironmentProviders, type Provider } from '@angular/core';
import { SessionIdleService } from './services/session-idle.service';
import {
  RateLimiterService,
  RATE_LIMITER_CONFIG,
  type RateLimiterConfig,
} from './services/rate-limiter.service';

export * from './services/session-idle.service';
export * from './fns/inject-session-idle';
export * from './services/rate-limiter.service';
export * from './fns/inject-rate-limiter';

export function withSessionIdle(): {
  readonly kind: 'session-idle';
  readonly providers: Provider[];
} {
  return { kind: 'session-idle', providers: [SessionIdleService] };
}

export function withRateLimiter(config?: RateLimiterConfig): {
  readonly kind: 'rate-limiter';
  readonly providers: Provider[];
} {
  return {
    kind: 'rate-limiter',
    providers: [
      RateLimiterService,
      ...(config ? [{ provide: RATE_LIMITER_CONFIG, useValue: config }] : []),
    ],
  };
}

export function provideSessionIdle(): EnvironmentProviders {
  return makeEnvironmentProviders(withSessionIdle().providers);
}

export function provideRateLimiter(config?: RateLimiterConfig): EnvironmentProviders {
  return makeEnvironmentProviders(withRateLimiter(config).providers);
}
