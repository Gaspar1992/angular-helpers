import { InjectionToken, type EnvironmentProviders, type Provider, type Type } from '@angular/core';
import type { ServiceDetailConfig } from '../feature/unified-service-detail/unified-service-detail.component';

export type DocsDemoSection = ServiceDetailConfig['section'];

export interface LoadedDocsDemo {
  readonly component: Type<unknown>;
  readonly providers?: ReadonlyArray<Provider | EnvironmentProviders>;
}

export interface DocsDemoEntry {
  readonly id: string;
  readonly section: DocsDemoSection;
  readonly load: () => Promise<LoadedDocsDemo>;
}

export type DocsDemoResolver = (
  section: DocsDemoSection | undefined,
  serviceId: string | undefined,
) => DocsDemoEntry | null;

type DemoLoader = () => Promise<LoadedDocsDemo>;

const BROWSER_WEB_API_DEMO_LOADERS: Partial<Readonly<Record<string, DemoLoader>>> = {
  'broadcast-channel': async () => {
    const [{ BroadcastChannelDemoComponent }, { provideBrowserWebApis, provideBroadcastChannel }] =
      await Promise.all([
        import('../../demo/services/broadcast-channel/broadcast-channel-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: BroadcastChannelDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideBroadcastChannel()] })],
    };
  },
  camera: async () => {
    const [{ CameraDemoComponent }, { provideBrowserWebApis, provideCamera }] = await Promise.all([
      import('../../demo/services/camera/camera-demo.component'),
      import('@angular-helpers/browser-web-apis'),
    ]);
    return {
      component: CameraDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideCamera()] })],
    };
  },
  clipboard: async () => {
    const [{ ClipboardDemoComponent }, { provideBrowserWebApis, provideClipboard }] =
      await Promise.all([
        import('../../demo/services/clipboard/clipboard-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: ClipboardDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideClipboard()] })],
    };
  },
  'eye-dropper': async () => {
    const [{ EyeDropperDemoComponent }, { provideBrowserWebApis, provideEyeDropper }] =
      await Promise.all([
        import('../../demo/services/eye-dropper/eye-dropper-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: EyeDropperDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideEyeDropper()] })],
    };
  },
  'file-system-access': async () => {
    const [{ FileSystemAccessDemoComponent }, { provideBrowserWebApis, provideFileSystemAccess }] =
      await Promise.all([
        import('../../demo/services/file-system-access/file-system-access-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: FileSystemAccessDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideFileSystemAccess()] })],
    };
  },
  fullscreen: async () => {
    const [{ FullscreenDemoComponent }, { provideBrowserWebApis, provideFullscreen }] =
      await Promise.all([
        import('../../demo/services/fullscreen/fullscreen-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: FullscreenDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideFullscreen()] })],
    };
  },
  geolocation: async () => {
    const [{ GeolocationDemoComponent }, { provideBrowserWebApis, provideGeolocation }] =
      await Promise.all([
        import('../../demo/services/geolocation/geolocation-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: GeolocationDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideGeolocation()] })],
    };
  },
  'idle-detector': async () => {
    const [{ IdleDetectorDemoComponent }, { provideBrowserWebApis, provideIdleDetector }] =
      await Promise.all([
        import('../../demo/services/idle-detector/idle-detector-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: IdleDetectorDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideIdleDetector()] })],
    };
  },
  'intersection-observer': async () => {
    const [
      { IntersectionObserverDemoComponent },
      { provideBrowserWebApis, provideIntersectionObserver },
    ] = await Promise.all([
      import('../../demo/services/intersection-observer/intersection-observer-demo.component'),
      import('@angular-helpers/browser-web-apis'),
    ]);
    return {
      component: IntersectionObserverDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideIntersectionObserver()] })],
    };
  },
  'media-devices': async () => {
    const [{ MediaDevicesDemoComponent }, { provideBrowserWebApis, provideMediaDevices }] =
      await Promise.all([
        import('../../demo/services/media-devices/media-devices-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: MediaDevicesDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideMediaDevices()] })],
    };
  },
  'media-recorder': async () => {
    const [{ MediaRecorderDemoComponent }, { provideBrowserWebApis, provideMediaRecorder }] =
      await Promise.all([
        import('../../demo/services/media-recorder/media-recorder-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: MediaRecorderDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideMediaRecorder()] })],
    };
  },
  'network-information': async () => {
    const [
      { NetworkInformationDemoComponent },
      { provideBrowserWebApis, provideNetworkInformation },
    ] = await Promise.all([
      import('../../demo/services/network-information/network-information-demo.component'),
      import('@angular-helpers/browser-web-apis'),
    ]);
    return {
      component: NetworkInformationDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideNetworkInformation()] })],
    };
  },
  notification: async () => {
    const [{ NotificationDemoComponent }, { provideBrowserWebApis, provideNotifications }] =
      await Promise.all([
        import('../../demo/services/notification/notification-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: NotificationDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideNotifications()] })],
    };
  },
  'page-visibility': async () => {
    const [{ PageVisibilityDemoComponent }, { provideBrowserWebApis, providePageVisibility }] =
      await Promise.all([
        import('../../demo/services/page-visibility/page-visibility-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: PageVisibilityDemoComponent,
      providers: [provideBrowserWebApis({ services: [providePageVisibility()] })],
    };
  },
  'resize-observer': async () => {
    const [{ ResizeObserverDemoComponent }, { provideBrowserWebApis, provideResizeObserver }] =
      await Promise.all([
        import('../../demo/services/resize-observer/resize-observer-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: ResizeObserverDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideResizeObserver()] })],
    };
  },
  'screen-orientation': async () => {
    const [
      { ScreenOrientationDemoComponent },
      { provideBrowserWebApis, provideScreenOrientation },
    ] = await Promise.all([
      import('../../demo/services/screen-orientation/screen-orientation-demo.component'),
      import('@angular-helpers/browser-web-apis'),
    ]);
    return {
      component: ScreenOrientationDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideScreenOrientation()] })],
    };
  },
  'screen-wake-lock': async () => {
    const [{ ScreenWakeLockDemoComponent }, { provideBrowserWebApis, provideScreenWakeLock }] =
      await Promise.all([
        import('../../demo/services/screen-wake-lock/screen-wake-lock-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: ScreenWakeLockDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideScreenWakeLock()] })],
    };
  },
  'server-sent-events': async () => {
    const [{ ServerSentEventsDemoComponent }, { provideBrowserWebApis, provideServerSentEvents }] =
      await Promise.all([
        import('../../demo/services/server-sent-events/server-sent-events-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: ServerSentEventsDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideServerSentEvents()] })],
    };
  },
  'speech-synthesis': async () => {
    const [{ SpeechSynthesisDemoComponent }, { provideBrowserWebApis, provideSpeechSynthesis }] =
      await Promise.all([
        import('../../demo/services/speech-synthesis/speech-synthesis-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: SpeechSynthesisDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideSpeechSynthesis()] })],
    };
  },
  vibration: async () => {
    const [{ VibrationDemoComponent }, { provideBrowserWebApis, provideVibration }] =
      await Promise.all([
        import('../../demo/services/vibration/vibration-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: VibrationDemoComponent,
      providers: [provideBrowserWebApis({ services: [provideVibration()] })],
    };
  },
  'web-transport': async () => {
    const [{ WebTransportDemoComponent }, { provideBrowserWebApis }] = await Promise.all([
      import('../../demo/services/web-transport/web-transport-demo.component'),
      import('@angular-helpers/browser-web-apis'),
    ]);
    return {
      component: WebTransportDemoComponent,
      providers: [provideBrowserWebApis()],
    };
  },
};

const loadSecurityDemo: DemoLoader = async () => {
  const [
    { SecurityDemoComponent },
    {
      provideSecurity,
      withInputSanitizer,
      withPasswordStrength,
      withRateLimiter,
      withRegexSecurity,
      withSecureStorage,
      withWebCrypto,
    },
  ] = await Promise.all([
    import('../../demo/security/security-demo.component'),
    import('@angular-helpers/security'),
  ]);
  return {
    component: SecurityDemoComponent,
    providers: [
      provideSecurity(
        withRegexSecurity(),
        withWebCrypto(),
        withSecureStorage(),
        withInputSanitizer(),
        withPasswordStrength(),
        withRateLimiter(),
      ),
    ],
  };
};

const loadSecurityUtilitiesDemo: DemoLoader = async () => {
  const [
    { SecurityUtilitiesDemoComponent },
    { provideSecurity, withCsrf, withHibp, withJwt, withRateLimiter, withSensitiveClipboard },
  ] = await Promise.all([
    import('../../demo/security-utilities/security-utilities-demo.component'),
    import('@angular-helpers/security'),
  ]);
  return {
    component: SecurityUtilitiesDemoComponent,
    providers: [
      provideSecurity(
        withJwt(),
        withHibp(),
        withRateLimiter(),
        withCsrf(),
        withSensitiveClipboard(),
      ),
    ],
  };
};

const loadSecuritySignalFormsDemo: DemoLoader = async () => {
  const [{ SecuritySignalFormsDemoComponent }, { provideSecurity, withHibp }] = await Promise.all([
    import('../../demo/security-signal-forms/security-signal-forms-demo.component'),
    import('@angular-helpers/security'),
  ]);
  return {
    component: SecuritySignalFormsDemoComponent,
    providers: [provideSecurity(withHibp())],
  };
};

const loadWorkerHttpDemo: DemoLoader = async () => {
  const { WorkerHttpDemoComponent } =
    await import('../../demo/worker-http/worker-http-demo.component');
  return { component: WorkerHttpDemoComponent };
};

const loadOpenLayersDemo: DemoLoader = async () => {
  const [{ OpenLayersDemoComponent }, { provideOpenLayers }, { withLayers }, { withControls }] =
    await Promise.all([
      import('../../demo/openlayers/openlayers-demo.component'),
      import('@angular-helpers/openlayers/core'),
      import('@angular-helpers/openlayers/layers'),
      import('@angular-helpers/openlayers/controls'),
    ]);
  return {
    component: OpenLayersDemoComponent,
    providers: [provideOpenLayers(withLayers(), withControls())],
  };
};

const loadStorageDemo: DemoLoader = async () => {
  const { StorageDemoComponent } = await import('../../demo/storage/storage-demo.component');
  return { component: StorageDemoComponent };
};

const loadYjsDemo: DemoLoader = async () => {
  const { YjsDemoComponent } = await import('../../demo/yjs/yjs-demo.component');
  return { component: YjsDemoComponent };
};

const loadCoreDemo: DemoLoader = async () => {
  const { CoreDemoComponent } = await import('../../demo/core/core-demo.component');
  return { component: CoreDemoComponent };
};

const loadTestingDemo: DemoLoader = async () => {
  const { TestingDemoComponent } = await import('../../demo/testing/testing-demo.component');
  return { component: TestingDemoComponent };
};

const loadSchematicsDemo: DemoLoader = async () => {
  const { SchematicsDemoComponent } =
    await import('../../demo/schematics/schematics-demo.component');
  return { component: SchematicsDemoComponent };
};

const SECURITY_DEMO_LOADERS: Partial<Readonly<Record<string, DemoLoader>>> = {
  'regex-security': loadSecurityDemo,
  'regex-security-builder': loadSecurityDemo,
  'web-crypto': loadSecurityDemo,
  'secure-storage': loadSecurityDemo,
  'input-sanitizer': loadSecurityDemo,
  'password-strength': loadSecurityDemo,
  'rate-limiter': loadSecurityDemo,
  jwt: loadSecurityUtilitiesDemo,
  hibp: loadSecurityUtilitiesDemo,
  csrf: loadSecurityUtilitiesDemo,
  'sensitive-clipboard': loadSecurityUtilitiesDemo,
  'security-validators': loadSecurityUtilitiesDemo,
  'signal-forms-validators': loadSecuritySignalFormsDemo,
};

const SECTION_DEMO_LOADERS: Partial<Readonly<Record<DocsDemoSection, DemoLoader>>> = {
  'worker-http': loadWorkerHttpDemo,
  openlayers: loadOpenLayersDemo,
  storage: loadStorageDemo,
  yjs: loadYjsDemo,
  core: loadCoreDemo,
  testing: loadTestingDemo,
  schematics: loadSchematicsDemo,
};

export function resolveDocsDemo(
  section: DocsDemoSection | undefined,
  serviceId: string | undefined,
): DocsDemoEntry | null {
  if (!section || !serviceId) {
    return null;
  }

  if (section === 'browser-web-apis') {
    const load = BROWSER_WEB_API_DEMO_LOADERS[serviceId];
    return load ? { id: serviceId, section, load } : null;
  }

  if (section === 'security') {
    const load = SECURITY_DEMO_LOADERS[serviceId];
    return load ? { id: serviceId, section, load } : null;
  }

  const sectionLoader = SECTION_DEMO_LOADERS[section];
  if (sectionLoader) {
    return { id: serviceId, section, load: sectionLoader };
  }

  return null;
}

export const DOCS_DEMO_RESOLVER = new InjectionToken<DocsDemoResolver>('DOCS_DEMO_RESOLVER', {
  providedIn: 'root',
  factory: () => resolveDocsDemo,
});
