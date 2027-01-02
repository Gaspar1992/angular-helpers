import { AngularVersion } from '../../models/angular-version.model';
import type { LibraryNav } from '../docs-nav.data';

export const BROWSER_WEB_APIS_NAV: LibraryNav = {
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
        {
          label: 'Vibration',
          route: '/docs/browser-web-apis/vibration',
          hasFn: true,
          fnSince: AngularVersion.v22,
        },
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
          fnSince: AngularVersion.v22,
        },
        {
          label: 'Web Storage',
          route: '/docs/browser-web-apis/web-storage',
          hasFn: true,
          fnSince: AngularVersion.v22,
        },
        {
          label: 'Storage Manager',
          route: '/docs/browser-web-apis/storage-manager',
          hasFn: true,
          fnSince: AngularVersion.v22,
        },
        {
          label: 'Compression Streams',
          route: '/docs/browser-web-apis/compression',
          hasFn: true,
          fnSince: AngularVersion.v22,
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
        {
          label: 'Web Locks',
          route: '/docs/browser-web-apis/web-locks',
          hasFn: true,
          fnSince: AngularVersion.v22,
        },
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
};
