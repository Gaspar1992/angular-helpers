import { makeEnvironmentProviders, type EnvironmentProviders, type Provider } from '@angular/core';
import {
  RegexSecurityService,
  REGEX_SECURITY_DEFAULTS,
  type RegexSecurityDefaults,
} from './services/regex-security.service';
import { RegexAnalyzerService } from './services/regex-analyzer.service';
import { RegexWorkerPoolService } from './services/regex-worker-pool.service';

export * from './services/regex-security.service';
export * from './services/regex-analyzer.service';
export * from './services/regex-worker-pool.service';

export function withRegexSecurity(config?: RegexSecurityDefaults): {
  readonly kind: 'regex-security';
  readonly providers: Provider[];
} {
  return {
    kind: 'regex-security',
    providers: [
      RegexAnalyzerService,
      RegexWorkerPoolService,
      RegexSecurityService,
      ...(config ? [{ provide: REGEX_SECURITY_DEFAULTS, useValue: config }] : []),
    ],
  };
}

export function provideRegexSecurity(config?: RegexSecurityDefaults): EnvironmentProviders {
  return makeEnvironmentProviders(withRegexSecurity(config).providers);
}
