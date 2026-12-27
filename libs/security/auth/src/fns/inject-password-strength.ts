import { computed, inject, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import {
  PasswordStrengthService,
  type PasswordStrengthResult,
} from '../services/password-strength.service';

/**
 * Signal-first injection primitive for {@link PasswordStrengthService}.
 *
 * Returns a reactive {@link PasswordStrengthResult} signal derived from a password signal
 * or getter function. Uses the provided {@link PasswordStrengthService} when registered via
 * `provideSecurity(withPasswordStrength())`, or falls back to a local instance automatically.
 */
export function injectPasswordStrength(
  password: Signal<string | null | undefined> | (() => string | null | undefined),
  options?: InjectorOptions,
): Signal<PasswordStrengthResult> {
  return assertInjector(injectPasswordStrength, options?.injector, () => {
    const service =
      inject(PasswordStrengthService, { optional: true }) ?? new PasswordStrengthService();
    return computed(() => service.assess(password() ?? ''));
  });
}
