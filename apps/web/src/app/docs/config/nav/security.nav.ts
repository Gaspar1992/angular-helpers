import { AngularVersion } from '../../models/angular-version.model';
import type { LibraryNav } from '../docs-nav.data';

export const SECURITY_NAV: LibraryNav = {
  id: 'security',
  label: 'Security',
  overviewRoute: '/docs/security',
  sections: [
    {
      title: 'Input Protection',
      items: [
        { label: 'RegexSecurityBuilder', route: '/docs/security/regex-security-builder' },
        { label: 'RegexSecurityService', route: '/docs/security/regex-security' },
        { label: 'InputSanitizerService', route: '/docs/security/input-sanitizer' },
      ],
    },
    {
      title: 'Cryptography',
      items: [
        { label: 'WebCryptoService', route: '/docs/security/web-crypto' },
        { label: 'SecureStorageService', route: '/docs/security/secure-storage' },
        { label: 'JwtService', route: '/docs/security/jwt' },
      ],
    },
    {
      title: 'Password & Auth',
      items: [
        { label: 'PasswordStrengthService', route: '/docs/security/password-strength' },
        { label: 'HibpService', route: '/docs/security/hibp' },
        { label: 'CsrfService', route: '/docs/security/csrf' },
        {
          label: 'OAuthPkceService',
          route: '/docs/security/oauth-pkce',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'Router Auth & Role Guards',
          route: '/docs/security/router-guards',
          since: AngularVersion.v22,
        },
        { label: 'RateLimiterService', route: '/docs/security/rate-limiter' },
        {
          label: 'SessionIdleService',
          route: '/docs/security/session-idle',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'injectSessionIdle',
          route: '/docs/security/inject-session-idle',
          hasFn: true,
          since: AngularVersion.v22,
        },
      ],
    },
    {
      title: 'Forms & UI',
      items: [
        { label: 'SecurityValidators', route: '/docs/security/security-validators' },
        { label: 'Signal Forms validators', route: '/docs/security/signal-forms-validators' },
        { label: 'SensitiveClipboardService', route: '/docs/security/sensitive-clipboard' },
      ],
    },
  ],
};
