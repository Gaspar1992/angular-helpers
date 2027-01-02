import type { ServiceDoc } from '../../models/doc-meta.model';

export const BROWSER_WEB_APIS_SECURITY_SERVICES: ServiceDoc[] = [
  {
    id: 'browser-capability',
    name: 'BrowserCapabilityService',
    symbolKind: 'service',
    description:
      'Detects browser capabilities and feature support. Allows you to check whether specific browser APIs are available before using them.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/common',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'ssr-noop',
    notes: ['Use this service to guard API usage before instantiating other services.'],
    category: 'security',
    methods: [
      {
        name: 'getCapabilities',
        signature: 'getCapabilities(): void',
        description:
          'Returns the full map of detected browser API capabilities for the current environment.',
        returns: 'void',
      },
      {
        name: 'requiresSecureContext',
        signature: 'requiresSecureContext(capability: BrowserCapabilityId): boolean',
        description:
          'Returns true when the specified browser capability requires a secure context (HTTPS).',
        returns: 'boolean',
      },
      {
        name: 'isSecureContext',
        signature: 'isSecureContext(): boolean',
        description:
          'Returns true when the current execution context is a secure context (HTTPS or localhost).',
        returns: 'boolean',
      },
      {
        name: 'isSupported',
        signature: 'isSupported(capability: BrowserCapabilityId): boolean',
        description:
          'Checks whether a specific browser capability identifier is supported in the current environment.',
        returns: 'boolean',
      },
      {
        name: 'getAllStatuses',
        signature: 'getAllStatuses(): void',
        description: 'Returns a summary status report for all tracked browser capabilities.',
        returns: 'void',
      },
      {
        name: 'getPermissionState',
        signature:
          "getPermissionState(permission: PermissionName): Promise<PermissionState | 'unknown'>",
        description:
          "Queries the Permissions API for the current state of a permission, returning 'unknown' if unsupported.",
        returns: "Promise<PermissionState | 'unknown'>",
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { BrowserCapabilityService } from '@angular-helpers/browser-web-apis/common';

@Component({
  selector: 'app-browser-capability-demo',
  providers: [BrowserCapabilityService],
  template: \`<section><h2>BrowserCapabilityService</h2></section>\`,
})
export class MyComponent {
  private capability = inject(BrowserCapabilityService);

  ngOnInit() {
    if (this.capability.isSupported('geolocation')) {
      console.log('Geolocation is available');
    }
  }
}`,
  },
  {
    id: 'permissions',
    name: 'PermissionsService',
    symbolKind: 'service',
    description:
      'Centralizes browser permission queries. Used internally by other services and directly available for custom permission checks.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/common',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari partial · Edge ✓',
    ssrSupport: 'browser-only',
    notes: ['Some permissions are not queryable in all browsers (e.g. clipboard in Firefox).'],
    category: 'security',
    methods: [
      {
        name: 'query',
        signature: 'query(descriptor: PermissionDescriptor): Promise<PermissionStatus>',
        description:
          'Queries the browser Permissions API for the current PermissionStatus of the given descriptor.',
        returns: 'Promise<PermissionStatus>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { PermissionsService } from '@angular-helpers/browser-web-apis/common';

@Component({
  selector: 'app-permissions-demo',
  providers: [PermissionsService],
  template: \`<section><h2>PermissionsService</h2></section>\`,
})
export class PermissionCheckComponent {
  private permissions = inject(PermissionsService);

  async checkCamera() {
    const status = await this.permissions.query({ name: 'camera' });
    console.log('Camera permission:', status.state);
  }
}`,
  },
  {
    id: 'credential-management',
    name: 'CredentialManagementService',
    symbolKind: 'service',
    apiName: 'Credential Management',
    description:
      'Wraps the Credential Management API for managing user credentials. Supports password credentials, public key credentials (WebAuthn/passkeys), and silent sign-in prevention.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/experimental',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari partial · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Requires HTTPS.',
      'PublicKeyCredential (WebAuthn) support varies by browser.',
      'Use isConditionalMediationAvailable() to check passkey autofill support.',
    ],
    category: 'security',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when the Credential Management API (navigator.credentials) is available.',
        returns: 'boolean',
      },
      {
        name: 'isPublicKeySupported',
        signature: 'isPublicKeySupported(): boolean',
        description:
          'Returns true when WebAuthn (PublicKeyCredential) is supported by the browser.',
        returns: 'boolean',
      },
      {
        name: 'get',
        signature: 'get(options?: CredentialRequestOptions): Promise<Credential | null>',
        description:
          'Retrieves a stored or federated credential matching the given CredentialRequestOptions.',
        returns: 'Promise<Credential | null>',
      },
      {
        name: 'store',
        signature: 'store(credential: Credential): Promise<void>',
        description: "Stores a Credential in the browser's credential manager.",
        returns: 'Promise<void>',
      },
      {
        name: 'createPasswordCredential',
        signature: 'createPasswordCredential(data: PasswordCredentialData): Promise<Credential>',
        description: 'Creates a PasswordCredential from the provided user credentials data.',
        returns: 'Promise<Credential>',
      },
      {
        name: 'createPublicKeyCredential',
        signature:
          'createPublicKeyCredential(options: PublicKeyCredentialOptions): Promise<Credential | null>',
        description:
          'Creates a new WebAuthn PublicKeyCredential (passkey or security key) using the provided options.',
        returns: 'Promise<Credential | null>',
      },
      {
        name: 'preventSilentAccess',
        signature: 'preventSilentAccess(): Promise<void>',
        description:
          'Prevents automatic silent sign-in on subsequent visits until the user explicitly signs in again.',
        returns: 'Promise<void>',
      },
      {
        name: 'isConditionalMediationAvailable',
        signature: 'isConditionalMediationAvailable(): Promise<boolean>',
        description:
          'Checks whether conditional UI mediation (passkey autofill) is supported by the browser.',
        returns: 'Promise<boolean>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { CredentialManagementService } from '@angular-helpers/browser-web-apis/experimental';

@Component({
  selector: 'app-credential-management-demo',
  providers: [CredentialManagementService],
  template: \`<section><h2>CredentialManagementService</h2></section>\`,
})
export class LoginComponent {
  private credentials = inject(CredentialManagementService);

  async autoLogin() {
    const cred = await this.credentials.get({ mediation: 'optional' });
    if (cred) console.log('Auto-signed in as:', cred.id);
  }

  async saveCredentials(id: string, password: string) {
    const cred = await this.credentials.createPasswordCredential({ id, password });
    await this.credentials.store(cred);
  }
}`,
  },
  {
    id: 'inject-permission-state',
    name: 'injectPermissionState',
    symbolKind: 'function',
    apiName: 'injectPermissionState',
    description: `Queries and reactively tracks a browser \`PermissionState\` (\`granted\`, \`denied\`, \`prompt\`, \`loading\`, or \`unsupported\`) using the Permissions API with \`Pausable\` lifecycle controls.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/common',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓ + SSR (Node)',
    category: 'security',
    ssrSupport: 'ssr-safe',
    related: ['permissions', 'core/pausable'],
    notes: [
      'Accepts either a static PermissionName or a reactive Signal<PermissionName> and re-queries automatically on change.',
      'Handles Firefox TypeError for unsupported permission descriptors by falling back to a synthetic prompt state.',
      'SSR-safe: returns isSupported = false and state = "unsupported" on the server.',
    ],
    methods: [
      {
        name: 'injectPermissionState',
        signature:
          'injectPermissionState(name: MaybeSignal<PermissionName>, options?: PermissionStateOptions): PermissionStateRef',
        description:
          'Queries navigator.permissions and returns reactive state, isSupported, and Pausable lifecycle controls.',
        returns: 'PermissionStateRef',
      },
    ],
    fnVersion: {
      name: 'injectPermissionState',
      importPath: '@angular-helpers/browser-web-apis/common',
      returnType: 'PermissionStateRef',
      description:
        'Reactive Permissions API tracker with Signal<PermissionName> and Pausable support.',
      fields: [
        {
          name: 'state',
          type: "Signal<PermissionState | 'unsupported' | 'loading'>",
          description: 'Current reactive permission state.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when navigator.permissions is available in the current runtime.',
        },
        {
          name: 'isActive / pause / resume / stop',
          type: 'Pausable',
          description: 'Lifecycle controls for pausing or stopping permission status observation.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectPermissionState } from '@angular-helpers/browser-web-apis/common';

@Component({
  selector: 'app-permission-state-fn-demo',
  template: \`<p>Geolocation permission: {{ geoPerm() }}</p>\`,
})
export class PermissionStateFnDemoComponent {
  protected readonly geoPerm = injectPermissionState('geolocation');
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectPermissionState } from '@angular-helpers/browser-web-apis/common';

@Component({
  selector: 'app-permission-badge',
  template: \`
    <span>Geolocation permission: {{ geoPermission.state() }}</span>
  \`,
})
export class PermissionBadgeComponent {
  readonly geoPermission = injectPermissionState('geolocation');
}`,
  },
  {
    id: 'permission-guard',
    name: 'permissionGuard',
    symbolKind: 'function',
    apiName: 'Permission Guard (Router)',
    description:
      'Functional Angular Router `CanActivateFn` guard from `@angular-helpers/browser-web-apis/router` that verifies browser permissions before activating a route. Supports app-wide defaults via `providePermissionGuardConfig()` and `PERMISSION_GUARD_CONFIG`, SSR policies (`allow`, `deny`, `redirect`), declarative `UrlTree` redirects, custom fallbacks, and the backwards-compatible `createPermissionGuard` alias.',
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/router',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari partial · Edge ✓ + SSR (configurable ssrPolicy)',
    category: 'security',
    ssrSupport: 'ssr-safe',
    related: ['permissions', 'inject-permission-state'],
    notes: [
      'Imported from the dedicated @angular-helpers/browser-web-apis/router entry point so apps not using @angular/router pay zero bundle cost.',
      'Returns a declarative UrlTree via Router.createUrlTree() instead of calling Router.navigate(), defaulting to /permission-denied?permission=<name>.',
      'Configure application-wide defaults (redirectTo, queryParams, ssrPolicy, allowedStates, fallback) with providePermissionGuardConfig() or the PERMISSION_GUARD_CONFIG injection token.',
      'Also exported as createPermissionGuard for backwards compatibility.',
    ],
    methods: [
      {
        name: 'permissionGuard',
        signature:
          'permissionGuard(permission: PermissionNameExt, options?: PermissionGuardOptions): CanActivateFn',
        description:
          'Creates a functional CanActivateFn that checks the requested browser permission via PermissionsService and resolves denials using per-route options or PERMISSION_GUARD_CONFIG.',
        returns: 'CanActivateFn',
      },
      {
        name: 'createPermissionGuard',
        signature:
          'createPermissionGuard(permission: PermissionNameExt, options?: PermissionGuardOptions): CanActivateFn',
        description: 'Backwards-compatible alias for permissionGuard.',
        returns: 'CanActivateFn',
      },
      {
        name: 'providePermissionGuardConfig',
        signature:
          'providePermissionGuardConfig(config: PermissionGuardConfig): EnvironmentProviders',
        description:
          'Registers application-wide default PermissionGuardConfig options via the PERMISSION_GUARD_CONFIG injection token.',
        returns: 'EnvironmentProviders',
      },
      {
        name: 'PERMISSION_GUARD_CONFIG',
        signature: 'PERMISSION_GUARD_CONFIG: InjectionToken<PermissionGuardConfig>',
        description:
          'Injection token storing application-wide default options for permissionGuard (defaults to {}).',
        returns: 'InjectionToken<PermissionGuardConfig>',
      },
    ],
    example: `import { Component } from '@angular/core';
import type { ApplicationConfig } from '@angular/core';
import { provideRouter, type Routes } from '@angular/router';
import {
  permissionGuard,
  providePermissionGuardConfig,
} from '@angular-helpers/browser-web-apis/router';

@Component({
  selector: 'app-camera-page',
  template: \`<p>Camera view ready</p>\`,
})
export class CameraPageComponent {}

export const routes: Routes = [
  {
    path: 'camera',
    component: CameraPageComponent,
    canActivate: [permissionGuard('camera', { redirectTo: '/camera-permission-help' })],
  },
];

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
    providePermissionGuardConfig({
      redirectTo: '/access-denied',
      ssrPolicy: 'allow',
    }),
  ],
};`,
  },
];
