import { AngularVersion } from '../models/angular-version.model';

export interface NavItem {
  label: string;
  route: string;
  hasFn?: boolean;
  experimental?: boolean;
  since?: AngularVersion;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export interface LibraryNav {
  id: string;
  label: string;
  overviewRoute: string;
  sections: NavSection[];
}

export const DOCS_NAV_LIBRARIES: readonly LibraryNav[] = [
  {
    id: 'core',
    label: 'Core',
    overviewRoute: '/docs/core',
    sections: [
      {
        title: 'Platform',
        items: [
          { label: 'injectPlatform', route: '/docs/core/inject-platform', hasFn: true },
          {
            label: 'injectErrorBoundaryReporter',
            route: '/docs/core/inject-error-boundary-reporter',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'assertInjector',
            route: '/docs/core/assert-injector',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'createInjectionToken',
            route: '/docs/core/create-injection-token',
            hasFn: true,
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'Signals',
        items: [
          {
            label: 'debouncedSignal',
            route: '/docs/core/debounced-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'throttledSignal',
            route: '/docs/core/throttled-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'timerSignal',
            route: '/docs/core/timer-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'previousSignal',
            route: '/docs/core/previous-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'signalMethod',
            route: '/docs/core/signal-method',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'explicitEffect',
            route: '/docs/core/explicit-effect',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'mutationSignal',
            route: '/docs/core/mutation-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'historySignal',
            route: '/docs/core/history-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'selectSignal',
            route: '/docs/core/select-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'Pausable',
            route: '/docs/core/pausable',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'derivedAsync',
            route: '/docs/core/derived-async',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'componentResource',
            route: '/docs/core/component-resource',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'transferStateSignal',
            route: '/docs/core/transfer-state-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'State',
        items: [
          {
            label: 'signalState',
            route: '/docs/core/signal-state',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'patchState',
            route: '/docs/core/patch-state',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'withStorageSync',
            route: '/docs/core/with-storage-sync',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'withAsyncStorageSync',
            route: '/docs/core/with-async-storage-sync',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'withTransferState',
            route: '/docs/core/with-transfer-state',
            hasFn: true,
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'Forms',
        items: [
          {
            label: 'controlValueSignal',
            route: '/docs/core/control-value-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'linkedControlValue',
            route: '/docs/core/linked-control-value',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'controlStatusSignal',
            route: '/docs/core/control-status-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'controlStateSignal',
            route: '/docs/core/control-state-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'controlEventsSignal',
            route: '/docs/core/control-events-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'Router',
        items: [
          {
            label: 'injectParams',
            route: '/docs/core/inject-params',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectQueryParams',
            route: '/docs/core/inject-query-params',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectRouteData',
            route: '/docs/core/inject-route-data',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectFragment',
            route: '/docs/core/inject-fragment',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectNavigationEnd',
            route: '/docs/core/inject-navigation-end',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'linkedQueryParam',
            route: '/docs/core/linked-query-param',
            hasFn: true,
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'RxJS Interop',
        items: [
          {
            label: 'rxMethod',
            route: '/docs/core/rx-method',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'rxMutationSignal',
            route: '/docs/core/rx-mutation-signal',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'rxDerivedAsync',
            route: '/docs/core/rx-derived-async',
            hasFn: true,
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'Workers',
        items: [
          { label: 'isTransferable', route: '/docs/core/is-transferable', hasFn: true },
          { label: 'WorkerPool', route: '/docs/core/worker-pool' },
        ],
      },
    ],
  },
  {
    id: 'browser-web-apis',
    label: 'Browser Web APIs',
    overviewRoute: '/docs/browser-web-apis',
    sections: [
      {
        title: 'Media & Devices',
        items: [
          { label: 'Camera', route: '/docs/browser-web-apis/camera' },
          { label: 'Geolocation', route: '/docs/browser-web-apis/geolocation', hasFn: true },
          { label: 'Media Devices', route: '/docs/browser-web-apis/media-devices' },
          {
            label: 'injectUserMedia',
            route: '/docs/browser-web-apis/inject-user-media',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectDisplayMedia',
            route: '/docs/browser-web-apis/inject-display-media',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectMediaDevicesList',
            route: '/docs/browser-web-apis/inject-media-devices-list',
            hasFn: true,
            since: AngularVersion.v22,
          },
          { label: 'Media Recorder', route: '/docs/browser-web-apis/media-recorder' },
          { label: 'Web Audio', route: '/docs/browser-web-apis/web-audio' },
          { label: 'Gamepad', route: '/docs/browser-web-apis/gamepad', hasFn: true },
          { label: 'Vibration', route: '/docs/browser-web-apis/vibration', hasFn: true },
          { label: 'Speech Synthesis', route: '/docs/browser-web-apis/speech-synthesis' },
          {
            label: 'Speech Recognition',
            route: '/docs/browser-web-apis/speech-recognition',
            experimental: true,
          },
          {
            label: 'Device Motion',
            route: '/docs/browser-web-apis/device-motion',
            experimental: true,
          },
          {
            label: 'Device Orientation',
            route: '/docs/browser-web-apis/device-orientation',
            experimental: true,
          },
          { label: 'Web HID', route: '/docs/browser-web-apis/web-hid', experimental: true },
          { label: 'Web Serial', route: '/docs/browser-web-apis/web-serial', experimental: true },
          {
            label: 'Idle Detector',
            route: '/docs/browser-web-apis/idle-detector',
            hasFn: true,
            experimental: true,
          },
          { label: 'EyeDropper', route: '/docs/browser-web-apis/eye-dropper', experimental: true },
          {
            label: 'Barcode Detector',
            route: '/docs/browser-web-apis/barcode-detector',
            experimental: true,
          },
          {
            label: 'Web Bluetooth',
            route: '/docs/browser-web-apis/web-bluetooth',
            experimental: true,
          },
          { label: 'Web USB', route: '/docs/browser-web-apis/web-usb', experimental: true },
          { label: 'Web NFC', route: '/docs/browser-web-apis/web-nfc', experimental: true },
        ],
      },
      {
        title: 'Storage & I/O',
        items: [
          { label: 'Clipboard', route: '/docs/browser-web-apis/clipboard', hasFn: true },
          {
            label: 'CopyButtonDirective',
            route: '/docs/browser-web-apis/copy-button-directive',
            since: AngularVersion.v22,
          },
          {
            label: 'File System Access',
            route: '/docs/browser-web-apis/file-system-access',
            hasFn: true,
          },
          { label: 'Web Storage', route: '/docs/browser-web-apis/web-storage', hasFn: true },
          {
            label: 'Storage Manager',
            route: '/docs/browser-web-apis/storage-manager',
            hasFn: true,
          },
          {
            label: 'Compression Streams',
            route: '/docs/browser-web-apis/compression',
            hasFn: true,
          },
          { label: 'Battery', route: '/docs/browser-web-apis/battery', hasFn: true },
          {
            label: 'injectBatteryResource',
            route: '/docs/browser-web-apis/inject-battery-resource',
            hasFn: true,
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'Network',
        items: [
          { label: 'WebSocket', route: '/docs/browser-web-apis/web-socket' },
          { label: 'Server-Sent Events', route: '/docs/browser-web-apis/server-sent-events' },
          { label: 'Broadcast Channel', route: '/docs/browser-web-apis/broadcast-channel' },
          {
            label: 'Network Information',
            route: '/docs/browser-web-apis/network-information',
            hasFn: true,
          },
          {
            label: 'injectNetworkInformationResource',
            route: '/docs/browser-web-apis/inject-network-information-resource',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'WebTransport',
            route: '/docs/browser-web-apis/web-transport',
            hasFn: true,
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'Observers',
        items: [
          {
            label: 'Intersection Observer',
            route: '/docs/browser-web-apis/intersection-observer',
            hasFn: true,
          },
          {
            label: 'Resize Observer',
            route: '/docs/browser-web-apis/resize-observer',
            hasFn: true,
          },
          {
            label: 'Mutation Observer',
            route: '/docs/browser-web-apis/mutation-observer',
            hasFn: true,
          },
          {
            label: 'Performance Observer',
            route: '/docs/browser-web-apis/performance-observer',
            hasFn: true,
          },
          {
            label: 'injectActiveElement',
            route: '/docs/browser-web-apis/inject-active-element',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectClickOutside',
            route: '/docs/browser-web-apis/inject-click-outside',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectElementBounding',
            route: '/docs/browser-web-apis/inject-element-bounding',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectEventListener',
            route: '/docs/browser-web-apis/inject-event-listener',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectWindowSize',
            route: '/docs/browser-web-apis/inject-window-size',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectMediaQuery',
            route: '/docs/browser-web-apis/inject-media-query',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectMousePosition',
            route: '/docs/browser-web-apis/inject-mouse-position',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectWindowScroll',
            route: '/docs/browser-web-apis/inject-window-scroll',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectScroll',
            route: '/docs/browser-web-apis/inject-scroll',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectInfiniteScroll',
            route: '/docs/browser-web-apis/inject-infinite-scroll',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectKeyStroke',
            route: '/docs/browser-web-apis/inject-key-stroke',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectMagicKeys',
            route: '/docs/browser-web-apis/inject-magic-keys',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectKeyModifier',
            route: '/docs/browser-web-apis/inject-key-modifier',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectDropZone',
            route: '/docs/browser-web-apis/inject-drop-zone',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectFileDialog',
            route: '/docs/browser-web-apis/inject-file-dialog',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectFocusTrap',
            route: '/docs/browser-web-apis/inject-focus-trap',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectScrollLock',
            route: '/docs/browser-web-apis/inject-scroll-lock',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectViewTransition',
            route: '/docs/browser-web-apis/inject-view-transition',
            hasFn: true,
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'System',
        items: [
          { label: 'Notifications', route: '/docs/browser-web-apis/notification' },
          {
            label: 'Page Visibility',
            route: '/docs/browser-web-apis/page-visibility',
            hasFn: true,
          },
          { label: 'Fullscreen', route: '/docs/browser-web-apis/fullscreen' },
          {
            label: 'Screen Wake Lock',
            route: '/docs/browser-web-apis/screen-wake-lock',
            hasFn: true,
          },
          {
            label: 'Screen Orientation',
            route: '/docs/browser-web-apis/screen-orientation',
            hasFn: true,
          },
          { label: 'Web Share', route: '/docs/browser-web-apis/web-share' },
          {
            label: 'LiveAnnouncerService',
            route: '/docs/browser-web-apis/live-announcer',
            since: AngularVersion.v22,
          },
          {
            label: 'injectDocumentTitle',
            route: '/docs/browser-web-apis/inject-document-title',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'Payment Request',
            route: '/docs/browser-web-apis/payment-request',
            experimental: true,
          },
          {
            label: 'Credential Management',
            route: '/docs/browser-web-apis/credential-management',
            experimental: true,
          },
        ],
      },
      {
        title: 'Worker & Compute',
        items: [
          { label: 'Web Worker', route: '/docs/browser-web-apis/web-worker' },
          { label: 'Web Locks', route: '/docs/browser-web-apis/web-locks', hasFn: true },
        ],
      },
      {
        title: 'Security',
        items: [
          { label: 'Permissions', route: '/docs/browser-web-apis/permissions' },
          {
            label: 'injectPermissionState',
            route: '/docs/browser-web-apis/inject-permission-state',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'permissionGuard',
            route: '/docs/browser-web-apis/permission-guard',
            since: AngularVersion.v22,
          },
          { label: 'Browser Capability', route: '/docs/browser-web-apis/browser-capability' },
        ],
      },
    ],
  },
  {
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
  },
  {
    id: 'worker-http',
    label: 'Worker HTTP',
    overviewRoute: '/docs/worker-http',
    sections: [
      {
        title: 'Core',
        items: [
          { label: 'createWorkerTransport', route: '/docs/worker-http/transport' },
          { label: 'provideWorkerHttpClient', route: '/docs/worker-http/backend' },
          {
            label: 'workerHttpResource',
            route: '/docs/worker-http/worker-http-resource',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'workerHttpMutation',
            route: '/docs/worker-http/worker-http-mutation',
            hasFn: true,
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'Interceptors & Pipeline',
        items: [{ label: 'createWorkerPipeline', route: '/docs/worker-http/interceptors' }],
      },
      {
        title: 'Serialization & Tooling',
        items: [
          { label: 'Serializers', route: '/docs/worker-http/serializer' },
          { label: 'Streams Polyfill', route: '/docs/worker-http/streams-polyfill' },
          { label: 'esbuild Plugin', route: '/docs/worker-http/esbuild-plugin' },
        ],
      },
      {
        title: 'Cryptography',
        items: [{ label: 'WebCrypto Utilities', route: '/docs/worker-http/crypto' }],
      },
      {
        title: 'Realtime',
        items: [
          {
            label: 'Realtime Clients',
            route: '/docs/worker-http/realtime',
            since: AngularVersion.v22,
          },
        ],
      },
    ],
  },
  {
    id: 'storage',
    label: 'Storage',
    overviewRoute: '/docs/storage',
    sections: [
      {
        title: 'Core primitives',
        items: [
          {
            label: 'injectStorageSignal',
            route: '/docs/storage/inject-storage-signal',
            hasFn: true,
          },
          { label: 'injectEntityStore', route: '/docs/storage/inject-entity-store', hasFn: true },
          { label: 'OfflineSyncService', route: '/docs/storage/offline-sync' },
          {
            label: 'storageResource',
            route: '/docs/storage/storage-resource',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectStorageResource',
            route: '/docs/storage/inject-storage-resource',
            hasFn: true,
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'Transports & Tokens',
        items: [
          { label: 'LocalStorageTransport', route: '/docs/storage/local-transport' },
          { label: 'WorkerStorageTransport', route: '/docs/storage/worker-transport' },
          { label: 'StorageTransport', route: '/docs/storage/storage-transport' },
        ],
      },
    ],
  },
  {
    id: 'openlayers',
    label: 'OpenLayers',
    overviewRoute: '/docs/openlayers',
    sections: [
      {
        title: 'Core',
        items: [
          { label: 'Map', route: '/docs/openlayers/map' },
          { label: 'Geometry Service', route: '/docs/openlayers/geometry' },
          { label: 'Time Service', route: '/docs/openlayers/time-service' },
          {
            label: 'onMapReady',
            route: '/docs/openlayers/on-map-ready',
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'Layers',
        items: [
          { label: 'Tile Layer', route: '/docs/openlayers/tile-layer' },
          { label: 'Vector Layer', route: '/docs/openlayers/vector-layer' },
          { label: 'Marker', route: '/docs/openlayers/marker', since: AngularVersion.v22 },
          { label: 'Polyline', route: '/docs/openlayers/polyline', since: AngularVersion.v22 },
          { label: 'Polygon', route: '/docs/openlayers/polygon', since: AngularVersion.v22 },
          { label: 'Circle', route: '/docs/openlayers/circle', since: AngularVersion.v22 },
          { label: 'WebGL Tile Layer', route: '/docs/openlayers/webgl-tile-layer' },
          { label: 'WebGL Vector Layer', route: '/docs/openlayers/webgl-vector-layer' },
          { label: 'Heatmap Layer', route: '/docs/openlayers/heatmap-layer' },
          { label: 'Cluster', route: '/docs/openlayers/cluster' },
        ],
      },
      {
        title: 'Overlays',
        items: [
          { label: 'Popup', route: '/docs/openlayers/popup' },
          { label: 'Tooltip', route: '/docs/openlayers/tooltip' },
        ],
      },
      {
        title: 'Controls',
        items: [
          { label: 'Zoom', route: '/docs/openlayers/zoom-control' },
          { label: 'Attribution', route: '/docs/openlayers/attribution-control' },
          { label: 'Scale Line', route: '/docs/openlayers/scale-line-control' },
          { label: 'Fullscreen', route: '/docs/openlayers/fullscreen-control' },
          { label: 'Layer Switcher', route: '/docs/openlayers/layer-switcher' },
          { label: 'Basemap Switcher', route: '/docs/openlayers/basemap-switcher' },
          { label: 'Timeline Control', route: '/docs/openlayers/timeline-control' },
        ],
      },
      {
        title: 'Interactions',
        items: [
          {
            label: 'Select Interaction',
            route: '/docs/openlayers/select-interaction',
            since: AngularVersion.v22,
          },
        ],
      },
    ],
  },
  {
    id: 'yjs',
    label: 'Yjs CRDT',
    overviewRoute: '/docs/yjs',
    sections: [
      {
        title: 'Signals & State',
        items: [
          {
            label: 'yjsSignal',
            route: '/docs/yjs/yjs-signal',
            hasFn: true,
          },
          {
            label: 'YjsTextDirective',
            route: '/docs/yjs/yjs-text-directive',
          },
          {
            label: 'injectYjsUndoManager',
            route: '/docs/yjs/inject-yjs-undo-manager',
            hasFn: true,
          },
          {
            label: 'injectYjsAwareness',
            route: '/docs/yjs/inject-yjs-awareness',
            hasFn: true,
          },
          {
            label: 'injectYjsWebsocket',
            route: '/docs/yjs/inject-yjs-websocket',
            hasFn: true,
          },
          {
            label: 'injectYjsIndexeddb',
            route: '/docs/yjs/inject-yjs-indexeddb',
            hasFn: true,
          },
          {
            label: 'injectYjsBroadcastChannel',
            route: '/docs/yjs/inject-yjs-broadcast-channel',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'YjsDocService',
            route: '/docs/yjs/yjs-provider',
          },
        ],
      },
    ],
  },
  {
    id: 'ai',
    label: 'AI',
    overviewRoute: '/docs/ai',
    sections: [
      {
        title: 'Prompt API & Providers',
        items: [
          { label: 'provideAi', route: '/docs/ai/provide-ai', hasFn: true },
          { label: 'withBuiltInPrompt', route: '/docs/ai/with-built-in-prompt', hasFn: true },
          { label: 'withFallbackProvider', route: '/docs/ai/with-fallback-provider', hasFn: true },
          { label: 'withProvider', route: '/docs/ai/with-provider', hasFn: true },
          { label: 'withRoutingPolicy', route: '/docs/ai/with-routing-policy', hasFn: true },
          { label: 'withToolRegistry', route: '/docs/ai/with-tool-registry', hasFn: true },
          { label: 'injectLanguageModel', route: '/docs/ai/inject-language-model', hasFn: true },
          { label: 'injectChat', route: '/docs/ai/inject-chat', hasFn: true },
          {
            label: 'injectStructuredObject',
            route: '/docs/ai/inject-structured-object',
            hasFn: true,
          },
          {
            label: 'aiResource',
            route: '/docs/ai/ai-resource',
            hasFn: true,
          },
          {
            label: 'injectAiAgent',
            route: '/docs/ai/inject-ai-agent',
            hasFn: true,
          },
          { label: 'AiToolRegistry', route: '/docs/ai/ai-tool-registry' },
          { label: 'defineAiTool', route: '/docs/ai/define-ai-tool', hasFn: true },
          {
            label: 'createBuiltInPromptProvider',
            route: '/docs/ai/create-built-in-prompt-provider',
            hasFn: true,
          },
          {
            label: 'normalizeAiAvailability',
            route: '/docs/ai/normalize-ai-availability',
            hasFn: true,
          },
        ],
      },
      {
        title: 'Built-in AI Tasks',
        items: [
          {
            label: 'withTaskPromptFallback',
            route: '/docs/ai/with-task-prompt-fallback',
            hasFn: true,
          },
          {
            label: 'injectSummarizer',
            route: '/docs/ai/inject-summarizer',
            hasFn: true,
          },
          {
            label: 'injectTranslator',
            route: '/docs/ai/inject-translator',
            hasFn: true,
          },
          {
            label: 'injectLanguageDetector',
            route: '/docs/ai/inject-language-detector',
            hasFn: true,
          },
          {
            label: 'injectWriter',
            route: '/docs/ai/inject-writer',
            hasFn: true,
          },
          {
            label: 'injectRewriter',
            route: '/docs/ai/inject-rewriter',
            hasFn: true,
          },
        ],
      },
      {
        title: 'WebMCP (v22+)',
        items: [
          {
            label: 'provideAiTools',
            route: '/docs/ai/provide-ai-tools',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'withWebMcpBridge',
            route: '/docs/ai/with-web-mcp-bridge',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'registerAiTool',
            route: '/docs/ai/register-ai-tool',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'exposeSignalAsTool',
            route: '/docs/ai/expose-signal-as-tool',
            hasFn: true,
            since: AngularVersion.v22,
          },
          {
            label: 'injectWebMcpSupport',
            route: '/docs/ai/inject-web-mcp-support',
            hasFn: true,
            since: AngularVersion.v22,
          },
        ],
      },
      {
        title: 'Providers & Streaming',
        items: [
          {
            label: 'createAiProvider',
            route: '/docs/ai/create-ai-provider',
            hasFn: true,
          },
          {
            label: 'Built-in Providers',
            route: '/docs/ai/builtin-ai-providers',
          },
          {
            label: 'Google ADK (SSR)',
            route: '/docs/ai/adk-ssr',
          },
          {
            label: 'parsePartialJson',
            route: '/docs/ai/parse-partial-json',
            hasFn: true,
          },
          {
            label: 'Angular Forms',
            route: '/docs/ai/ai-forms',
          },
          {
            label: 'RAG & Embeddings',
            route: '/docs/ai/ai-rag',
          },
        ],
      },
      {
        title: 'Testing',
        items: [
          {
            label: 'provideAiTesting',
            route: '/docs/ai/provide-ai-testing',
            hasFn: true,
          },
          {
            label: 'AiTestingController',
            route: '/docs/ai/ai-testing-controller',
          },
          {
            label: 'AiTestRequest',
            route: '/docs/ai/ai-test-request',
          },
          {
            label: 'Mock AI Helpers',
            route: '/docs/ai/mock-ai-helpers',
            hasFn: true,
          },
        ],
      },
    ],
  },
  {
    id: 'testing',
    label: 'Testing',
    overviewRoute: '/docs/testing',
    sections: [
      {
        title: 'Mocking & Rendering',
        items: [
          {
            label: 'render',
            route: '/docs/testing/render',
            hasFn: true,
          },
          {
            label: 'provideMockService',
            route: '/docs/testing/mock-service',
            hasFn: true,
          },
          {
            label: 'MockComponent',
            route: '/docs/testing/mock-component',
          },
          {
            label: 'MockPipe',
            route: '/docs/testing/mock-pipe',
          },
        ],
      },
      {
        title: 'Harnesses & Signals',
        items: [
          {
            label: 'renderWithRouter',
            route: '/docs/testing/render-with-router',
            hasFn: true,
          },
          {
            label: 'provideMockRouter',
            route: '/docs/testing/mock-router',
            hasFn: true,
          },
          {
            label: 'provideMockActivatedRoute',
            route: '/docs/testing/mock-activated-route',
            hasFn: true,
          },
          {
            label: 'provideMockHttp',
            route: '/docs/testing/mock-http',
            hasFn: true,
          },
          {
            label: 'flushEffects',
            route: '/docs/testing/signal-testing',
            hasFn: true,
          },
          {
            label: 'setupHeadlessBrowserMocks',
            route: '/docs/testing/environment-mocks',
            hasFn: true,
          },
        ],
      },
    ],
  },
  {
    id: 'schematics',
    label: 'Schematics',
    overviewRoute: '/docs/schematics',
    sections: [
      {
        title: 'Generators',
        items: [
          { label: 'ng-add', route: '/docs/schematics/ng-add' },
          { label: 'api-service', route: '/docs/schematics/api-service' },
          { label: 'signal-store', route: '/docs/schematics/signal-store' },
        ],
      },
    ],
  },
];

export function getNavLibrariesForVersion(version: AngularVersion): readonly LibraryNav[] {
  if (version === AngularVersion.v21) {
    return DOCS_NAV_LIBRARIES.map((lib) => ({
      ...lib,
      sections: lib.sections
        .map((section) => ({
          ...section,
          items: section.items.filter(
            (item) => !item.experimental && item.since !== AngularVersion.v22,
          ),
        }))
        .filter((section) => section.items.length > 0),
    })).filter((lib) => lib.sections.length > 0);
  }
  return DOCS_NAV_LIBRARIES;
}

export function getExcludedNavRoutesForVersion(version: AngularVersion): ReadonlySet<string> {
  const includedLibraries = getNavLibrariesForVersion(version);
  if (includedLibraries === DOCS_NAV_LIBRARIES) {
    return new Set();
  }

  const includedLibraryIds = new Set(includedLibraries.map((lib) => lib.id));
  const includedItemRoutes = new Set(
    includedLibraries.flatMap((lib) =>
      lib.sections.flatMap((section) => section.items.map((item) => item.route)),
    ),
  );

  const excluded = new Set<string>();
  for (const lib of DOCS_NAV_LIBRARIES) {
    if (!includedLibraryIds.has(lib.id)) {
      excluded.add(lib.overviewRoute);
    }
    for (const section of lib.sections) {
      for (const item of section.items) {
        if (!includedItemRoutes.has(item.route)) {
          excluded.add(item.route);
        }
      }
    }
  }
  return excluded;
}
