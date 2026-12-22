import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import type { SecurityFeature } from './features';

/**
 * Configures `@angular-helpers/security` using tree-shakable `with*()` feature functions.
 *
 * Only the passed `SecurityFeature` provider arrays are included in the bundle.
 */
export function provideSecurity(...features: SecurityFeature[]): EnvironmentProviders {
  return makeEnvironmentProviders(features.flatMap((feature) => feature.providers));
}
