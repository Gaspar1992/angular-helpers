import {
  provideRegexSecurity,
  provideSecurity,
  withCsrf,
  withHibp,
  withInputSanitizer,
  withJwt,
  withPasswordStrength,
  withRateLimiter,
  withRegexSecurity,
  withSecureStorage,
  withSensitiveClipboard,
  withWebAuthn,
  withWebCrypto,
} from '@angular-helpers/security';
import type { Routes } from '@angular/router';

export const SECURITY_DEMO_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./security-demo.component').then((m) => m.SecurityDemoComponent),
    providers: [
      provideSecurity(
        withRegexSecurity(),
        withWebCrypto(),
        withSecureStorage(),
        withInputSanitizer(),
        withPasswordStrength(),
        withRateLimiter(),
        withWebAuthn(),
      ),
    ],
  },
];

export const SECURITY_UTILITIES_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('../security-utilities/security-utilities-demo.component').then(
        (m) => m.SecurityUtilitiesDemoComponent,
      ),
    providers: [
      provideSecurity(
        withJwt(),
        withHibp(),
        withRateLimiter(),
        withCsrf(),
        withSensitiveClipboard(),
      ),
    ],
  },
];

export const SECURITY_SIGNAL_FORMS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('../security-signal-forms/security-signal-forms-demo.component').then(
        (m) => m.SecuritySignalFormsDemoComponent,
      ),
    providers: [provideSecurity(withHibp())],
  },
];

export const LIBRARY_SERVICES_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('../library-services-harness/library-services-harness').then(
        (m) => m.LibraryServicesHarnessComponent,
      ),
    providers: [provideRegexSecurity()],
  },
];
