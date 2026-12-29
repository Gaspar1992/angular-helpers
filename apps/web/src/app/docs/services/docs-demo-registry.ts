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
  readonly demoRoute: string;
  readonly demoTab?: string;
  readonly anchorId: string;
  readonly load: () => Promise<LoadedDocsDemo>;
}

interface DocsDemoRouteMeta {
  readonly demoRoute: string;
  readonly demoTab?: string;
  readonly anchorId: string;
}

export type DocsDemoResolver = (
  section: DocsDemoSection | undefined,
  serviceId: string | undefined,
) => DocsDemoEntry | null;

type DemoLoader = () => Promise<LoadedDocsDemo>;

const BROWSER_WEB_API_DEMO_LOADERS: Partial<Readonly<Record<string, DemoLoader>>> = {
  'broadcast-channel': async () => {
    const [{ BroadcastChannelDemoComponent }, { provideBrowserWebApis, withBroadcastChannel }] =
      await Promise.all([
        import('../../demo/services/broadcast-channel/broadcast-channel-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: BroadcastChannelDemoComponent,
      providers: [provideBrowserWebApis(withBroadcastChannel())],
    };
  },
  camera: async () => {
    const [{ CameraDemoComponent }, { provideBrowserWebApis, withCamera }] = await Promise.all([
      import('../../demo/services/camera/camera-demo.component'),
      import('@angular-helpers/browser-web-apis'),
    ]);
    return {
      component: CameraDemoComponent,
      providers: [provideBrowserWebApis(withCamera())],
    };
  },
  clipboard: async () => {
    const [{ ClipboardDemoComponent }, { provideBrowserWebApis, withClipboard }] =
      await Promise.all([
        import('../../demo/services/clipboard/clipboard-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: ClipboardDemoComponent,
      providers: [provideBrowserWebApis(withClipboard())],
    };
  },
  'eye-dropper': async () => {
    const [{ EyeDropperDemoComponent }, { provideBrowserWebApis, withEyeDropper }] =
      await Promise.all([
        import('../../demo/services/eye-dropper/eye-dropper-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: EyeDropperDemoComponent,
      providers: [provideBrowserWebApis(withEyeDropper())],
    };
  },
  'file-system-access': async () => {
    const [{ FileSystemAccessDemoComponent }, { provideBrowserWebApis, withFileSystemAccess }] =
      await Promise.all([
        import('../../demo/services/file-system-access/file-system-access-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: FileSystemAccessDemoComponent,
      providers: [provideBrowserWebApis(withFileSystemAccess())],
    };
  },
  fullscreen: async () => {
    const [{ FullscreenDemoComponent }, { provideBrowserWebApis, withFullscreen }] =
      await Promise.all([
        import('../../demo/services/fullscreen/fullscreen-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: FullscreenDemoComponent,
      providers: [provideBrowserWebApis(withFullscreen())],
    };
  },
  geolocation: async () => {
    const [{ GeolocationDemoComponent }, { provideBrowserWebApis, withGeolocation }] =
      await Promise.all([
        import('../../demo/services/geolocation/geolocation-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: GeolocationDemoComponent,
      providers: [provideBrowserWebApis(withGeolocation())],
    };
  },
  'idle-detector': async () => {
    const [{ IdleDetectorDemoComponent }, { provideBrowserWebApis, withIdleDetector }] =
      await Promise.all([
        import('../../demo/services/idle-detector/idle-detector-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: IdleDetectorDemoComponent,
      providers: [provideBrowserWebApis(withIdleDetector())],
    };
  },
  'intersection-observer': async () => {
    const [
      { IntersectionObserverDemoComponent },
      { provideBrowserWebApis, withIntersectionObserver },
    ] = await Promise.all([
      import('../../demo/services/intersection-observer/intersection-observer-demo.component'),
      import('@angular-helpers/browser-web-apis'),
    ]);
    return {
      component: IntersectionObserverDemoComponent,
      providers: [provideBrowserWebApis(withIntersectionObserver())],
    };
  },
  'media-devices': async () => {
    const [{ MediaDevicesDemoComponent }, { provideBrowserWebApis, withMediaDevices }] =
      await Promise.all([
        import('../../demo/services/media-devices/media-devices-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: MediaDevicesDemoComponent,
      providers: [provideBrowserWebApis(withMediaDevices())],
    };
  },
  'media-recorder': async () => {
    const [{ MediaRecorderDemoComponent }, { provideBrowserWebApis, withMediaRecorder }] =
      await Promise.all([
        import('../../demo/services/media-recorder/media-recorder-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: MediaRecorderDemoComponent,
      providers: [provideBrowserWebApis(withMediaRecorder())],
    };
  },
  'network-information': async () => {
    const [{ NetworkInformationDemoComponent }, { provideBrowserWebApis, withNetworkInformation }] =
      await Promise.all([
        import('../../demo/services/network-information/network-information-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: NetworkInformationDemoComponent,
      providers: [provideBrowserWebApis(withNetworkInformation())],
    };
  },
  notification: async () => {
    const [{ NotificationDemoComponent }, { provideBrowserWebApis, withNotifications }] =
      await Promise.all([
        import('../../demo/services/notification/notification-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: NotificationDemoComponent,
      providers: [provideBrowserWebApis(withNotifications())],
    };
  },
  'page-visibility': async () => {
    const [{ PageVisibilityDemoComponent }, { provideBrowserWebApis, withPageVisibility }] =
      await Promise.all([
        import('../../demo/services/page-visibility/page-visibility-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: PageVisibilityDemoComponent,
      providers: [provideBrowserWebApis(withPageVisibility())],
    };
  },
  'resize-observer': async () => {
    const [{ ResizeObserverDemoComponent }, { provideBrowserWebApis, withResizeObserver }] =
      await Promise.all([
        import('../../demo/services/resize-observer/resize-observer-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: ResizeObserverDemoComponent,
      providers: [provideBrowserWebApis(withResizeObserver())],
    };
  },
  'screen-orientation': async () => {
    const [{ ScreenOrientationDemoComponent }, { provideBrowserWebApis, withScreenOrientation }] =
      await Promise.all([
        import('../../demo/services/screen-orientation/screen-orientation-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: ScreenOrientationDemoComponent,
      providers: [provideBrowserWebApis(withScreenOrientation())],
    };
  },
  'screen-wake-lock': async () => {
    const [{ ScreenWakeLockDemoComponent }, { provideBrowserWebApis, withScreenWakeLock }] =
      await Promise.all([
        import('../../demo/services/screen-wake-lock/screen-wake-lock-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: ScreenWakeLockDemoComponent,
      providers: [provideBrowserWebApis(withScreenWakeLock())],
    };
  },
  'server-sent-events': async () => {
    const [{ ServerSentEventsDemoComponent }, { provideBrowserWebApis, withServerSentEvents }] =
      await Promise.all([
        import('../../demo/services/server-sent-events/server-sent-events-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: ServerSentEventsDemoComponent,
      providers: [provideBrowserWebApis(withServerSentEvents())],
    };
  },
  'speech-synthesis': async () => {
    const [{ SpeechSynthesisDemoComponent }, { provideBrowserWebApis, withSpeechSynthesis }] =
      await Promise.all([
        import('../../demo/services/speech-synthesis/speech-synthesis-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: SpeechSynthesisDemoComponent,
      providers: [provideBrowserWebApis(withSpeechSynthesis())],
    };
  },
  vibration: async () => {
    const [{ VibrationDemoComponent }, { provideBrowserWebApis, withVibration }] =
      await Promise.all([
        import('../../demo/services/vibration/vibration-demo.component'),
        import('@angular-helpers/browser-web-apis'),
      ]);
    return {
      component: VibrationDemoComponent,
      providers: [provideBrowserWebApis(withVibration())],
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

const loadWorkerHttpCard =
  (loadComponent: () => Promise<Type<unknown>>): DemoLoader =>
  async () => {
    const [component, { WorkerHttpDemoLogService }] = await Promise.all([
      loadComponent(),
      import('../../demo/worker-http/shared/log.service'),
    ]);
    return {
      component,
      providers: [WorkerHttpDemoLogService],
    };
  };

const WORKER_HTTP_DEMO_LOADERS: Partial<Readonly<Record<string, DemoLoader>>> = {
  transport: loadWorkerHttpCard(
    async () =>
      (await import('../../demo/worker-http/cards/transport-card.component'))
        .TransportCardComponent,
  ),
  interceptors: loadWorkerHttpCard(
    async () =>
      (await import('../../demo/worker-http/cards/hmac-card.component')).HmacCardComponent,
  ),
  serializer: loadWorkerHttpCard(
    async () =>
      (await import('../../demo/worker-http/cards/serializer-comparison-card.component'))
        .SerializerComparisonCardComponent,
  ),
  backend: loadWorkerHttpCard(
    async () =>
      (await import('../../demo/worker-http/cards/backend-card.component')).BackendCardComponent,
  ),
  crypto: loadWorkerHttpCard(
    async () => (await import('../../demo/worker-http/cards/aes-card.component')).AesCardComponent,
  ),
  'streams-polyfill': loadWorkerHttpCard(
    async () =>
      (await import('../../demo/worker-http/cards/streams-polyfill-card.component'))
        .StreamsPolyfillCardComponent,
  ),
  'esbuild-plugin': loadWorkerHttpCard(
    async () =>
      (await import('../../demo/worker-http/cards/hash-card.component')).HashCardComponent,
  ),
  realtime: loadWorkerHttpCard(
    async () =>
      (await import('../../demo/worker-http/cards/cancellation-card.component'))
        .CancellationCardComponent,
  ),
  'worker-http-resource': loadWorkerHttpCard(
    async () =>
      (await import('../../demo/worker-http/cards/worker-vs-httpclient-card.component'))
        .WorkerVsHttpClientCardComponent,
  ),
};

const loadRegexSecurityCard: DemoLoader = async () => {
  const [
    { RegexSecurityCardComponent },
    { provideSecurity, withRegexSecurity },
    { SecurityDemoLogService },
  ] = await Promise.all([
    import('../../demo/security/cards/regex-security-card.component'),
    import('@angular-helpers/security'),
    import('../../demo/security/shared/security-demo-log.service'),
  ]);
  return {
    component: RegexSecurityCardComponent,
    providers: [provideSecurity(withRegexSecurity()), SecurityDemoLogService],
  };
};

const SECURITY_DEMO_LOADERS: Partial<Readonly<Record<string, DemoLoader>>> = {
  'regex-security': loadRegexSecurityCard,
  'regex-security-builder': loadRegexSecurityCard,
  'web-crypto': async () => {
    const [
      { WebCryptoCardComponent },
      { provideSecurity, withWebCrypto },
      { SecurityDemoLogService },
    ] = await Promise.all([
      import('../../demo/security/cards/web-crypto-card.component'),
      import('@angular-helpers/security'),
      import('../../demo/security/shared/security-demo-log.service'),
    ]);
    return {
      component: WebCryptoCardComponent,
      providers: [provideSecurity(withWebCrypto()), SecurityDemoLogService],
    };
  },
  'secure-storage': async () => {
    const [
      { SecureStorageCardComponent },
      { provideSecurity, withSecureStorage },
      { SecurityDemoLogService },
    ] = await Promise.all([
      import('../../demo/security/cards/secure-storage-card.component'),
      import('@angular-helpers/security'),
      import('../../demo/security/shared/security-demo-log.service'),
    ]);
    return {
      component: SecureStorageCardComponent,
      providers: [provideSecurity(withSecureStorage()), SecurityDemoLogService],
    };
  },
  'input-sanitizer': async () => {
    const [
      { InputSanitizerCardComponent },
      { provideSecurity, withInputSanitizer },
      { SecurityDemoLogService },
    ] = await Promise.all([
      import('../../demo/security/cards/input-sanitizer-card.component'),
      import('@angular-helpers/security'),
      import('../../demo/security/shared/security-demo-log.service'),
    ]);
    return {
      component: InputSanitizerCardComponent,
      providers: [provideSecurity(withInputSanitizer()), SecurityDemoLogService],
    };
  },
  'password-strength': async () => {
    const [
      { PasswordStrengthCardComponent },
      { provideSecurity, withPasswordStrength },
      { SecurityDemoLogService },
    ] = await Promise.all([
      import('../../demo/security/cards/password-strength-card.component'),
      import('@angular-helpers/security'),
      import('../../demo/security/shared/security-demo-log.service'),
    ]);
    return {
      component: PasswordStrengthCardComponent,
      providers: [provideSecurity(withPasswordStrength()), SecurityDemoLogService],
    };
  },
  'rate-limiter': async () => {
    const [
      { RateLimiterCardComponent },
      { provideSecurity, withRateLimiter },
      { SecurityDemoLogService },
    ] = await Promise.all([
      import('../../demo/security/cards/rate-limiter-card.component'),
      import('@angular-helpers/security'),
      import('../../demo/security/shared/security-demo-log.service'),
    ]);
    return {
      component: RateLimiterCardComponent,
      providers: [provideSecurity(withRateLimiter()), SecurityDemoLogService],
    };
  },
  jwt: async () => {
    const [{ JwtCardComponent }, { provideSecurity, withJwt }] = await Promise.all([
      import('../../demo/security-utilities/cards/jwt-card.component'),
      import('@angular-helpers/security'),
    ]);
    return {
      component: JwtCardComponent,
      providers: [provideSecurity(withJwt())],
    };
  },
  hibp: async () => {
    const [{ HibpCardComponent }, { provideSecurity, withHibp }] = await Promise.all([
      import('../../demo/security-utilities/cards/hibp-card.component'),
      import('@angular-helpers/security'),
    ]);
    return {
      component: HibpCardComponent,
      providers: [provideSecurity(withHibp())],
    };
  },
  csrf: async () => {
    const [{ CsrfCardComponent }, { provideSecurity, withCsrf }] = await Promise.all([
      import('../../demo/security-utilities/cards/csrf-card.component'),
      import('@angular-helpers/security'),
    ]);
    return {
      component: CsrfCardComponent,
      providers: [provideSecurity(withCsrf())],
    };
  },
  'sensitive-clipboard': async () => {
    const [{ SensitiveClipboardCardComponent }, { provideSecurity, withSensitiveClipboard }] =
      await Promise.all([
        import('../../demo/security-utilities/cards/sensitive-clipboard-card.component'),
        import('@angular-helpers/security'),
      ]);
    return {
      component: SensitiveClipboardCardComponent,
      providers: [provideSecurity(withSensitiveClipboard())],
    };
  },
  'security-validators': async () => {
    const { SecurityValidatorsCardComponent } =
      await import('../../demo/security-utilities/cards/security-validators-card.component');
    return { component: SecurityValidatorsCardComponent };
  },
  'signal-forms-validators': async () => {
    const [{ SignalFormsValidatorsCardComponent }, { provideSecurity, withHibp }] =
      await Promise.all([
        import('../../demo/security-signal-forms/cards/signal-forms-validators-card.component'),
        import('@angular-helpers/security'),
      ]);
    return {
      component: SignalFormsValidatorsCardComponent,
      providers: [provideSecurity(withHibp())],
    };
  },
};

const loadStorageCryptoWidget: DemoLoader = async () => {
  const [{ StorageCryptoWidgetComponent }, { provideStorageWorkerDemo }] = await Promise.all([
    import('../../demo/storage/widgets/storage-crypto-widget.component'),
    import('../../demo/storage/storage-worker.factory'),
  ]);
  return {
    component: StorageCryptoWidgetComponent,
    providers: provideStorageWorkerDemo(),
  };
};

const loadStorageSyncWidget: DemoLoader = async () => {
  const [{ StorageSyncWidgetComponent }, { provideStorageWorkerDemo }] = await Promise.all([
    import('../../demo/storage/widgets/storage-sync-widget.component'),
    import('../../demo/storage/storage-worker.factory'),
  ]);
  return {
    component: StorageSyncWidgetComponent,
    providers: provideStorageWorkerDemo(),
  };
};

const loadStorageToonWidget: DemoLoader = async () => {
  const { StorageToonWidgetComponent } =
    await import('../../demo/storage/widgets/storage-toon-widget.component');
  return { component: StorageToonWidgetComponent };
};

const loadStorageBenchmarkWidget: DemoLoader = async () => {
  const { StorageBenchmarkWidgetComponent } =
    await import('../../demo/storage/widgets/storage-benchmark-widget.component');
  return { component: StorageBenchmarkWidgetComponent };
};

const loadStorageEntitiesWidget: DemoLoader = async () => {
  const { StorageEntitiesWidgetComponent } =
    await import('../../demo/storage/widgets/storage-entities-widget.component');
  return { component: StorageEntitiesWidgetComponent };
};

const STORAGE_DEMO_LOADERS: Partial<Readonly<Record<string, DemoLoader>>> = {
  'inject-storage-signal': loadStorageSyncWidget,
  'inject-entity-store': loadStorageEntitiesWidget,
  'local-transport': loadStorageToonWidget,
  'offline-sync': loadStorageSyncWidget,
  'worker-transport': loadStorageCryptoWidget,
  'storage-transport': loadStorageBenchmarkWidget,
  'storage-resource': loadStorageEntitiesWidget,
  'inject-storage-resource': loadStorageEntitiesWidget,
};

const loadOpenLayersMapWidget: DemoLoader = async () => {
  const { OpenLayersMapWidgetComponent } =
    await import('../../demo/openlayers/widgets/openlayers-map-widget.component');
  const [
    { provideOpenLayers, OlMapService, OlTimeService },
    { withLayers, OlLayerService },
    { withControls, ROTATE_CONTROL_MAP_SERVICE },
    { OlInteractionService, InteractionStateService, SelectInteractionService },
    { OlPopupService },
  ] = await Promise.all([
    import('@angular-helpers/openlayers/core'),
    import('@angular-helpers/openlayers/layers'),
    import('@angular-helpers/openlayers/controls'),
    import('@angular-helpers/openlayers/interactions'),
    import('@angular-helpers/openlayers/overlays'),
  ]);
  return {
    component: OpenLayersMapWidgetComponent,
    providers: [
      provideOpenLayers(withLayers(), withControls()),
      OlMapService,
      OlLayerService,
      OlInteractionService,
      InteractionStateService,
      SelectInteractionService,
      OlPopupService,
      { provide: ROTATE_CONTROL_MAP_SERVICE, useExisting: OlMapService },
      OlTimeService,
    ],
  };
};

const OPENLAYERS_DEMO_LOADERS: Partial<Readonly<Record<string, DemoLoader>>> = {
  map: loadOpenLayersMapWidget,
  'tile-layer': loadOpenLayersMapWidget,
  'vector-layer': loadOpenLayersMapWidget,
  'zoom-control': loadOpenLayersMapWidget,
  'attribution-control': loadOpenLayersMapWidget,
  'scale-line-control': loadOpenLayersMapWidget,
  'fullscreen-control': loadOpenLayersMapWidget,
  'heatmap-layer': loadOpenLayersMapWidget,
  cluster: loadOpenLayersMapWidget,
  'layer-switcher': loadOpenLayersMapWidget,
  'basemap-switcher': loadOpenLayersMapWidget,
  'webgl-tile-layer': loadOpenLayersMapWidget,
  'webgl-vector-layer': loadOpenLayersMapWidget,
  popup: loadOpenLayersMapWidget,
  tooltip: loadOpenLayersMapWidget,
  geometry: loadOpenLayersMapWidget,
  'time-service': loadOpenLayersMapWidget,
  'timeline-control': loadOpenLayersMapWidget,
  'select-interaction': loadOpenLayersMapWidget,
};

const loadYjsCollaborativeDocWidget: DemoLoader = async () => {
  const { YjsCollaborativeDocWidgetComponent } =
    await import('../../demo/yjs/widgets/yjs-collaborative-doc-widget.component');
  return { component: YjsCollaborativeDocWidgetComponent };
};

const loadYjsIndexeddbWidget: DemoLoader = async () => {
  const { YjsIndexeddbWidgetComponent } =
    await import('../../demo/yjs/widgets/yjs-indexeddb-widget.component');
  return { component: YjsIndexeddbWidgetComponent };
};

const loadYjsAwarenessWidget: DemoLoader = async () => {
  const { YjsAwarenessWidgetComponent } =
    await import('../../demo/yjs/widgets/yjs-awareness-widget.component');
  return { component: YjsAwarenessWidgetComponent };
};

const YJS_DEMO_LOADERS: Partial<Readonly<Record<string, DemoLoader>>> = {
  'yjs-signal': loadYjsCollaborativeDocWidget,
  'inject-yjs-undo-manager': loadYjsCollaborativeDocWidget,
  'yjs-text-directive': loadYjsCollaborativeDocWidget,
  'yjs-provider': loadYjsCollaborativeDocWidget,
  'inject-yjs-indexeddb': loadYjsIndexeddbWidget,
  'inject-yjs-awareness': loadYjsAwarenessWidget,
  'inject-yjs-websocket': loadYjsAwarenessWidget,
};

const loadCoreSignalsWidget: DemoLoader = async () => {
  const { CoreSignalsWidgetComponent } =
    await import('../../demo/core/widgets/core-signals-widget.component');
  return { component: CoreSignalsWidgetComponent };
};

const loadCorePlatformWidget: DemoLoader = async () => {
  const { CorePlatformWidgetComponent } =
    await import('../../demo/core/widgets/core-platform-widget.component');
  return { component: CorePlatformWidgetComponent };
};

const loadCoreWorkerPoolWidget: DemoLoader = async () => {
  const { CoreWorkerPoolWidgetComponent } =
    await import('../../demo/core/widgets/core-worker-pool-widget.component');
  return { component: CoreWorkerPoolWidgetComponent };
};

const CORE_DEMO_LOADERS: Partial<Readonly<Record<string, DemoLoader>>> = {
  'debounced-signal': loadCoreSignalsWidget,
  'previous-signal': loadCoreSignalsWidget,
  'inject-platform': loadCorePlatformWidget,
  'worker-pool': loadCoreWorkerPoolWidget,
};

const loadTestingBrowserMocksWidget: DemoLoader = async () => {
  const { TestingBrowserMocksWidgetComponent } =
    await import('../../demo/testing/widgets/testing-browser-mocks-widget.component');
  return { component: TestingBrowserMocksWidgetComponent };
};

const loadTestingSignalAssertionsWidget: DemoLoader = async () => {
  const { TestingSignalAssertionsWidgetComponent } =
    await import('../../demo/testing/widgets/testing-signal-assertions-widget.component');
  return { component: TestingSignalAssertionsWidgetComponent };
};

const TESTING_DEMO_LOADERS: Partial<Readonly<Record<string, DemoLoader>>> = {
  'environment-mocks': loadTestingBrowserMocksWidget,
  'signal-testing': loadTestingSignalAssertionsWidget,
};

const loadSchematicsRunnerWidget =
  (kind: 'ng-add' | 'api-service' | 'signal-store'): DemoLoader =>
  async () => {
    const { SchematicsRunnerWidgetComponent, SCHEMATIC_INITIAL_KIND } =
      await import('../../demo/schematics/widgets/schematics-runner-widget.component');
    return {
      component: SchematicsRunnerWidgetComponent,
      providers: [{ provide: SCHEMATIC_INITIAL_KIND, useValue: kind }],
    };
  };

const SCHEMATICS_DEMO_LOADERS: Partial<Readonly<Record<string, DemoLoader>>> = {
  'ng-add': loadSchematicsRunnerWidget('ng-add'),
  'api-service': loadSchematicsRunnerWidget('api-service'),
  'signal-store': loadSchematicsRunnerWidget('signal-store'),
};

const loadAiStreamingChatWidget: DemoLoader = async () => {
  const [{ AiStreamingChatWidgetComponent }, { provideAiDemo }] = await Promise.all([
    import('../../demo/ai/widgets/ai-streaming-chat-widget.component'),
    import('../../demo/ai/ai-demo-fallback.provider'),
  ]);
  return {
    component: AiStreamingChatWidgetComponent,
    providers: [provideAiDemo()],
  };
};

const loadAiStructuredJsonWidget: DemoLoader = async () => {
  const [{ AiStructuredJsonWidgetComponent }, { provideAiDemo }] = await Promise.all([
    import('../../demo/ai/widgets/ai-structured-json-widget.component'),
    import('../../demo/ai/ai-demo-fallback.provider'),
  ]);
  return {
    component: AiStructuredJsonWidgetComponent,
    providers: [provideAiDemo()],
  };
};

const loadAiDiagnosticsWidget: DemoLoader = async () => {
  const [{ AiDiagnosticsWidgetComponent }, { provideAiDemo }] = await Promise.all([
    import('../../demo/ai/widgets/ai-diagnostics-widget.component'),
    import('../../demo/ai/ai-demo-fallback.provider'),
  ]);
  return {
    component: AiDiagnosticsWidgetComponent,
    providers: [provideAiDemo()],
  };
};

const AI_DEMO_LOADERS: Partial<Readonly<Record<string, DemoLoader>>> = {
  'inject-chat': loadAiStreamingChatWidget,
  'inject-structured-object': loadAiStructuredJsonWidget,
  'inject-language-model': loadAiDiagnosticsWidget,
  'provide-ai': loadAiDiagnosticsWidget,
  'with-built-in-prompt': loadAiDiagnosticsWidget,
  'with-fallback-provider': loadAiDiagnosticsWidget,
  'create-built-in-prompt-provider': loadAiDiagnosticsWidget,
  'normalize-ai-availability': loadAiDiagnosticsWidget,
  'inject-web-mcp-support': loadAiDiagnosticsWidget,
};

const SECTION_DEMO_LOADER_MAPS: Readonly<
  Record<DocsDemoSection, Partial<Readonly<Record<string, DemoLoader>>>>
> = {
  'browser-web-apis': BROWSER_WEB_API_DEMO_LOADERS,
  'worker-http': WORKER_HTTP_DEMO_LOADERS,
  security: SECURITY_DEMO_LOADERS,
  storage: STORAGE_DEMO_LOADERS,
  openlayers: OPENLAYERS_DEMO_LOADERS,
  yjs: YJS_DEMO_LOADERS,
  ai: AI_DEMO_LOADERS,
  core: CORE_DEMO_LOADERS,
  testing: TESTING_DEMO_LOADERS,
  schematics: SCHEMATICS_DEMO_LOADERS,
};

export const BROWSER_WEB_API_DEMO_COUNT = Object.keys(BROWSER_WEB_API_DEMO_LOADERS).length;

const BROWSER_WEB_API_DEMO_TABS: Partial<Readonly<Record<string, string>>> = {
  'page-visibility': 'observers',
  'network-information': 'observers',
  'resize-observer': 'observers',
  'intersection-observer': 'observers',
  camera: 'media',
  'media-devices': 'media',
  'media-recorder': 'media',
  'speech-synthesis': 'media',
  'screen-wake-lock': 'system',
  'screen-orientation': 'system',
  fullscreen: 'system',
  vibration: 'system',
  'eye-dropper': 'system',
  'idle-detector': 'system',
  clipboard: 'storage',
  'file-system-access': 'storage',
  'broadcast-channel': 'realtime',
  'server-sent-events': 'realtime',
  'web-transport': 'realtime',
  geolocation: 'location',
  notification: 'location',
};

const WORKER_HTTP_DEMO_ANCHORS: Partial<Readonly<Record<string, string>>> = {
  transport: 'transport',
  interceptors: 'worker-http-hmac',
  serializer: 'serializer',
  backend: 'backend',
  crypto: 'worker-http-aes',
  'streams-polyfill': 'streams-polyfill',
  'esbuild-plugin': 'worker-http-hash',
  realtime: 'worker-http-cancellation',
  'worker-http-resource': 'worker-http-vs-httpclient',
};

const SECURITY_DEMO_META: Partial<Readonly<Record<string, DocsDemoRouteMeta>>> = {
  'regex-security': { demoRoute: '/demo/security', anchorId: 'regex-security' },
  'regex-security-builder': { demoRoute: '/demo/security', anchorId: 'regex-security' },
  'web-crypto': { demoRoute: '/demo/security', anchorId: 'web-crypto' },
  'secure-storage': { demoRoute: '/demo/security', anchorId: 'secure-storage' },
  'input-sanitizer': { demoRoute: '/demo/security', anchorId: 'input-sanitizer' },
  'password-strength': { demoRoute: '/demo/security', anchorId: 'password-strength' },
  'rate-limiter': { demoRoute: '/demo/security', anchorId: 'rate-limiter' },
  jwt: { demoRoute: '/demo/security-utilities', anchorId: 'jwt' },
  hibp: { demoRoute: '/demo/security-utilities', anchorId: 'hibp' },
  csrf: { demoRoute: '/demo/security-utilities', anchorId: 'csrf' },
  'sensitive-clipboard': {
    demoRoute: '/demo/security-utilities',
    anchorId: 'sensitive-clipboard',
  },
  'security-validators': {
    demoRoute: '/demo/security-utilities',
    anchorId: 'security-validators',
  },
  'signal-forms-validators': {
    demoRoute: '/demo/security-signal-forms',
    anchorId: 'signal-forms-validators',
  },
};

const STORAGE_DEMO_META: Partial<Readonly<Record<string, DocsDemoRouteMeta>>> = {
  'inject-storage-signal': {
    demoRoute: '/demo/storage',
    demoTab: 'sync',
    anchorId: 'storage-sync',
  },
  'inject-entity-store': {
    demoRoute: '/demo/storage',
    demoTab: 'entities',
    anchorId: 'storage-entities',
  },
  'local-transport': {
    demoRoute: '/demo/storage',
    demoTab: 'toon',
    anchorId: 'storage-toon',
  },
  'offline-sync': {
    demoRoute: '/demo/storage',
    demoTab: 'sync',
    anchorId: 'storage-sync',
  },
  'worker-transport': {
    demoRoute: '/demo/storage',
    demoTab: 'crypto',
    anchorId: 'storage-crypto',
  },
  'storage-transport': {
    demoRoute: '/demo/storage',
    demoTab: 'benchmark',
    anchorId: 'storage-benchmark',
  },
  'storage-resource': {
    demoRoute: '/demo/storage',
    demoTab: 'entities',
    anchorId: 'storage-entities',
  },
  'inject-storage-resource': {
    demoRoute: '/demo/storage',
    demoTab: 'entities',
    anchorId: 'storage-entities',
  },
};

const YJS_DEMO_ANCHORS: Partial<Readonly<Record<string, string>>> = {
  'yjs-signal': 'yjs-collaborative-doc',
  'inject-yjs-undo-manager': 'yjs-collaborative-doc',
  'yjs-text-directive': 'yjs-collaborative-doc',
  'yjs-provider': 'yjs-collaborative-doc',
  'inject-yjs-indexeddb': 'yjs-indexeddb',
  'inject-yjs-awareness': 'yjs-awareness',
  'inject-yjs-websocket': 'yjs-awareness',
};

const CORE_DEMO_ANCHORS: Partial<Readonly<Record<string, string>>> = {
  'inject-platform': 'core-platform-detection',
  'inject-error-boundary-reporter': 'core-platform-detection',
  'assert-injector': 'core-platform-detection',
  'create-injection-token': 'core-platform-detection',
  'is-transferable': 'core-worker-pool',
  'worker-pool': 'core-worker-pool',
};

const TESTING_DEMO_ANCHORS: Partial<Readonly<Record<string, string>>> = {
  'signal-testing': 'testing-signal-assertions',
  render: 'testing-vitest-snippet',
};

const SCHEMATICS_DEMO_TABS = new Set(['ng-add', 'api-service', 'signal-store']);

const AI_DEMO_ANCHORS: Partial<Readonly<Record<string, string>>> = {
  'inject-chat': 'ai-streaming-chat',
  'inject-structured-object': 'ai-structured-object',
  'inject-language-model': 'ai-language-model',
  'provide-ai': 'ai-language-model',
  'with-built-in-prompt': 'ai-language-model',
  'with-fallback-provider': 'ai-language-model',
  'create-built-in-prompt-provider': 'ai-language-model',
  'normalize-ai-availability': 'ai-language-model',
  'inject-web-mcp-support': 'ai-language-model',
};

function resolveDemoRouteMeta(
  section: DocsDemoSection,
  serviceId: string,
): DocsDemoRouteMeta | null {
  switch (section) {
    case 'browser-web-apis': {
      const demoTab = BROWSER_WEB_API_DEMO_TABS[serviceId];
      return demoTab ? { demoRoute: '/demo/browser-apis', demoTab, anchorId: serviceId } : null;
    }
    case 'worker-http': {
      const anchorId = WORKER_HTTP_DEMO_ANCHORS[serviceId];
      return anchorId ? { demoRoute: '/demo/worker-http', anchorId } : null;
    }
    case 'security':
      return SECURITY_DEMO_META[serviceId] ?? null;
    case 'storage':
      return STORAGE_DEMO_META[serviceId] ?? null;
    case 'openlayers':
      return { demoRoute: '/demo/openlayers', anchorId: 'openlayers-interactive-map' };
    case 'yjs': {
      const anchorId = YJS_DEMO_ANCHORS[serviceId];
      return anchorId ? { demoRoute: '/demo/yjs', anchorId } : null;
    }
    case 'ai': {
      const anchorId = AI_DEMO_ANCHORS[serviceId];
      return anchorId ? { demoRoute: '/demo/ai', anchorId } : null;
    }
    case 'core':
      return {
        demoRoute: '/demo/core',
        anchorId: CORE_DEMO_ANCHORS[serviceId] ?? 'core-signal-operators',
      };
    case 'testing':
      return {
        demoRoute: '/demo/testing',
        anchorId: TESTING_DEMO_ANCHORS[serviceId] ?? 'testing-browser-api-mocks',
      };
    case 'schematics':
      return {
        demoRoute: '/demo/schematics',
        ...(SCHEMATICS_DEMO_TABS.has(serviceId) ? { demoTab: serviceId } : {}),
        anchorId: 'schematics-options',
      };
  }
}

export function resolveDocsDemo(
  section: DocsDemoSection | undefined,
  serviceId: string | undefined,
): DocsDemoEntry | null {
  if (!section || !serviceId) {
    return null;
  }

  const sectionMap = SECTION_DEMO_LOADER_MAPS[section];
  const load = sectionMap?.[serviceId];
  if (!load) {
    return null;
  }
  const meta = resolveDemoRouteMeta(section, serviceId);
  return meta ? { id: serviceId, section, ...meta, load } : null;
}

export function getRegisteredDocsDemoEntries(): readonly DocsDemoEntry[] {
  const entries: DocsDemoEntry[] = [];
  for (const [section, map] of Object.entries(SECTION_DEMO_LOADER_MAPS) as Array<
    [DocsDemoSection, Partial<Readonly<Record<string, DemoLoader>>>]
  >) {
    for (const serviceId of Object.keys(map)) {
      const entry = resolveDocsDemo(section, serviceId);
      if (entry) {
        entries.push(entry);
      }
    }
  }
  return entries;
}

export const DOCS_DEMO_RESOLVER = new InjectionToken<DocsDemoResolver>('DOCS_DEMO_RESOLVER', {
  providedIn: 'root',
  factory: () => resolveDocsDemo,
});
