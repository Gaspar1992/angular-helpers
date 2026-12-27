import { makeEnvironmentProviders, type EnvironmentProviders, type Provider } from '@angular/core';
import {
  InputSanitizerService,
  SANITIZER_CONFIG,
  type SanitizerConfig,
} from './services/input-sanitizer.service';
import { CspService } from './services/csp.service';

export * from './services/input-sanitizer.service';
export * from './directives/safe-html.directive';
export * from './services/csp.service';
export {
  assessPasswordStrength,
  containsScriptInjection,
  containsSqlInjectionHints,
  isHtmlSafe,
  isUrlSafe,
  type HtmlSanitizerOptions,
  type PasswordScore,
  type PasswordAssessment,
} from './internal/validators-core';

export function withInputSanitizer(config?: SanitizerConfig): {
  readonly kind: 'input-sanitizer';
  readonly providers: Provider[];
} {
  return {
    kind: 'input-sanitizer',
    providers: [
      InputSanitizerService,
      ...(config ? [{ provide: SANITIZER_CONFIG, useValue: config }] : []),
    ],
  };
}

export function withCsp(): { readonly kind: 'csp'; readonly providers: Provider[] } {
  return { kind: 'csp', providers: [CspService] };
}

export function provideInputSanitizer(config?: SanitizerConfig): EnvironmentProviders {
  return makeEnvironmentProviders(withInputSanitizer(config).providers);
}

export function provideCsp(): EnvironmentProviders {
  return makeEnvironmentProviders(withCsp().providers);
}
