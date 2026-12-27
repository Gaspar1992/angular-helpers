import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Injector, signal } from '@angular/core';
import { DeviceMotionService } from '../services/device-motion.service';
import { DeviceOrientationService } from '../services/device-orientation.service';
import { injectActiveElement } from './inject-active-element';
import { injectBarcodeDetector } from './inject-barcode-detector';
import { injectBatteryResource } from './inject-battery-resource';
import { injectBattery } from './inject-battery';
import { injectBluetooth } from './inject-bluetooth';
import { injectBreakpoints } from './inject-breakpoints';
import { injectBroadcastChannel } from './inject-broadcast-channel';
import { injectClickOutside } from './inject-click-outside';
import { injectClipboard } from './inject-clipboard';
import { injectDeviceMotion } from './inject-device-motion';
import { injectDeviceOrientation } from './inject-device-orientation';
import { injectDocumentTitle } from './inject-document-title';
import { injectElementBounding } from './inject-element-bounding';
import { injectEventListener } from './inject-event-listener';
import { injectEyeDropper } from './inject-eye-dropper';
import { injectFullscreen } from './inject-fullscreen';
import { injectGamepad } from './inject-gamepad';
import { injectGeolocationResource } from './inject-geolocation-resource';
import { injectGeolocation } from './inject-geolocation';
import { injectHid } from './inject-hid';
import { injectIdleBatterySaver } from './inject-idle-battery-saver';
import { injectIdleDetector } from './inject-idle-detector';
import { injectIntersectionObserver } from './inject-intersection-observer';
import { injectKeyModifier } from './inject-key-modifier';
import { injectKeyStroke } from './inject-key-stroke';
import { injectMagicKeys } from './inject-magic-keys';
import { injectMediaQuery } from './inject-media-query';
import { injectMousePosition } from './inject-mouse-position';
import { injectMutationObserver } from './inject-mutation-observer';
import { injectNetworkInformationResource } from './inject-network-information-resource';
import { injectNetworkInformation } from './inject-network-information';
import { injectNotifications } from './inject-notifications';
import { injectPageVisibility } from './inject-page-visibility';
import { injectPerformanceObserver } from './inject-performance-observer';
import { injectPermissionState } from './inject-permission-state';
import { injectPreferredColorScheme } from './inject-preferred-color-scheme';
import { injectReducedMotion } from './inject-reduced-motion';
import { injectResizeObserver } from './inject-resize-observer';
import { injectScreenOrientation } from './inject-screen-orientation';
import { injectSerial } from './inject-serial';
import { injectServerSentEvents } from './inject-server-sent-events';
import { injectSpeechRecognition } from './inject-speech-recognition';
import { injectSpeechSynthesis } from './inject-speech-synthesis';
import { injectWakeLock } from './inject-wake-lock';
import { injectWebShare } from './inject-web-share';
import { injectWebSocket } from './inject-web-socket';
import { injectWebTransport, injectWebTransportResource } from './inject-web-transport-resource';
import { injectWindowScroll } from './inject-window-scroll';
import { injectWindowSize } from './inject-window-size';

interface InjectHelperCase {
  name: string;
  callWithoutInjector: () => unknown;
  callWithInjector: (injector: Injector) => unknown;
}

const injectFns: InjectHelperCase[] = [
  {
    name: 'injectActiveElement',
    callWithoutInjector: () => injectActiveElement(),
    callWithInjector: (injector) => injectActiveElement({ injector }),
  },
  {
    name: 'injectBarcodeDetector',
    callWithoutInjector: () => injectBarcodeDetector(),
    callWithInjector: (injector) => injectBarcodeDetector({ injector }),
  },
  {
    name: 'injectBatteryResource',
    callWithoutInjector: () => injectBatteryResource(),
    callWithInjector: (injector) => injectBatteryResource({ injector }),
  },
  {
    name: 'injectBattery',
    callWithoutInjector: () => injectBattery(),
    callWithInjector: (injector) => injectBattery({ injector }),
  },
  {
    name: 'injectBluetooth',
    callWithoutInjector: () => injectBluetooth(),
    callWithInjector: (injector) => injectBluetooth({ injector }),
  },
  {
    name: 'injectBreakpoints',
    callWithoutInjector: () => injectBreakpoints({ sm: '(max-width: 640px)' }),
    callWithInjector: (injector) => injectBreakpoints({ sm: '(max-width: 640px)' }, { injector }),
  },
  {
    name: 'injectBroadcastChannel',
    callWithoutInjector: () => injectBroadcastChannel('test-channel'),
    callWithInjector: (injector) => injectBroadcastChannel('test-channel', { injector }),
  },
  {
    name: 'injectClickOutside',
    callWithoutInjector: () => injectClickOutside(signal(null), () => {}),
    callWithInjector: (injector) => injectClickOutside(signal(null), () => {}, { injector }),
  },
  {
    name: 'injectClipboard',
    callWithoutInjector: () => injectClipboard(),
    callWithInjector: (injector) => injectClipboard({ injector }),
  },
  {
    name: 'injectDeviceMotion',
    callWithoutInjector: () => injectDeviceMotion(),
    callWithInjector: (injector) => injectDeviceMotion({ injector }),
  },
  {
    name: 'injectDeviceOrientation',
    callWithoutInjector: () => injectDeviceOrientation(),
    callWithInjector: (injector) => injectDeviceOrientation({ injector }),
  },
  {
    name: 'injectDocumentTitle',
    callWithoutInjector: () => injectDocumentTitle('Test Title'),
    callWithInjector: (injector) => injectDocumentTitle('Test Title', { injector }),
  },
  {
    name: 'injectElementBounding',
    callWithoutInjector: () => injectElementBounding(signal(null)),
    callWithInjector: (injector) => injectElementBounding(signal(null), { injector }),
  },
  {
    name: 'injectEventListener',
    callWithoutInjector: () => injectEventListener(signal(null), 'click', () => {}),
    callWithInjector: (injector) =>
      injectEventListener(signal(null), 'click', () => {}, { injector }),
  },
  {
    name: 'injectEyeDropper',
    callWithoutInjector: () => injectEyeDropper(),
    callWithInjector: (injector) => injectEyeDropper({ injector }),
  },
  {
    name: 'injectFullscreen',
    callWithoutInjector: () => injectFullscreen(),
    callWithInjector: (injector) => injectFullscreen({ injector }),
  },
  {
    name: 'injectGamepad',
    callWithoutInjector: () => injectGamepad(0),
    callWithInjector: (injector) => injectGamepad(0, 16, { injector }),
  },
  {
    name: 'injectGeolocationResource',
    callWithoutInjector: () => injectGeolocationResource(),
    callWithInjector: (injector) => injectGeolocationResource({ injector }),
  },
  {
    name: 'injectGeolocation',
    callWithoutInjector: () => injectGeolocation(),
    callWithInjector: (injector) => injectGeolocation({ injector }),
  },
  {
    name: 'injectHid',
    callWithoutInjector: () => injectHid(),
    callWithInjector: (injector) => injectHid({ injector }),
  },
  {
    name: 'injectIdleBatterySaver',
    callWithoutInjector: () => injectIdleBatterySaver(),
    callWithInjector: (injector) => injectIdleBatterySaver({ injector }),
  },
  {
    name: 'injectIdleDetector',
    callWithoutInjector: () => injectIdleDetector(),
    callWithInjector: (injector) => injectIdleDetector({ injector }),
  },
  {
    name: 'injectIntersectionObserver',
    callWithoutInjector: () => injectIntersectionObserver(signal(null)),
    callWithInjector: (injector) => injectIntersectionObserver(signal(null), { injector }),
  },
  {
    name: 'injectKeyModifier',
    callWithoutInjector: () => injectKeyModifier('Shift'),
    callWithInjector: (injector) => injectKeyModifier('Shift', { injector }),
  },
  {
    name: 'injectKeyStroke',
    callWithoutInjector: () => injectKeyStroke('Escape', () => {}),
    callWithInjector: (injector) => injectKeyStroke('Escape', () => {}, { injector }),
  },
  {
    name: 'injectMagicKeys',
    callWithoutInjector: () => injectMagicKeys(),
    callWithInjector: (injector) => injectMagicKeys({ injector }),
  },
  {
    name: 'injectMediaQuery',
    callWithoutInjector: () => injectMediaQuery('(min-width: 768px)'),
    callWithInjector: (injector) => injectMediaQuery('(min-width: 768px)', { injector }),
  },
  {
    name: 'injectMousePosition',
    callWithoutInjector: () => injectMousePosition(),
    callWithInjector: (injector) => injectMousePosition({ injector }),
  },
  {
    name: 'injectMutationObserver',
    callWithoutInjector: () => injectMutationObserver(signal(null)),
    callWithInjector: (injector) => injectMutationObserver(signal(null), { injector }),
  },
  {
    name: 'injectNetworkInformationResource',
    callWithoutInjector: () => injectNetworkInformationResource(),
    callWithInjector: (injector) => injectNetworkInformationResource({ injector }),
  },
  {
    name: 'injectNetworkInformation',
    callWithoutInjector: () => injectNetworkInformation(),
    callWithInjector: (injector) => injectNetworkInformation({ injector }),
  },
  {
    name: 'injectNotifications',
    callWithoutInjector: () => injectNotifications(),
    callWithInjector: (injector) => injectNotifications({ injector }),
  },
  {
    name: 'injectPageVisibility',
    callWithoutInjector: () => injectPageVisibility(),
    callWithInjector: (injector) => injectPageVisibility({ injector }),
  },
  {
    name: 'injectPerformanceObserver',
    callWithoutInjector: () => injectPerformanceObserver({ entryTypes: ['mark'] }),
    callWithInjector: (injector) =>
      injectPerformanceObserver({ entryTypes: ['mark'] }, { injector }),
  },
  {
    name: 'injectPermissionState',
    callWithoutInjector: () => injectPermissionState('notifications'),
    callWithInjector: (injector) => injectPermissionState('notifications', { injector }),
  },
  {
    name: 'injectPreferredColorScheme',
    callWithoutInjector: () => injectPreferredColorScheme(),
    callWithInjector: (injector) => injectPreferredColorScheme({ injector }),
  },
  {
    name: 'injectReducedMotion',
    callWithoutInjector: () => injectReducedMotion(),
    callWithInjector: (injector) => injectReducedMotion({ injector }),
  },
  {
    name: 'injectResizeObserver',
    callWithoutInjector: () => injectResizeObserver(signal(null)),
    callWithInjector: (injector) => injectResizeObserver(signal(null), { injector }),
  },
  {
    name: 'injectScreenOrientation',
    callWithoutInjector: () => injectScreenOrientation(),
    callWithInjector: (injector) => injectScreenOrientation({ injector }),
  },
  {
    name: 'injectSerial',
    callWithoutInjector: () => injectSerial(),
    callWithInjector: (injector) => injectSerial({ injector }),
  },
  {
    name: 'injectServerSentEvents',
    callWithoutInjector: () => injectServerSentEvents('/events', { autoConnect: false }),
    callWithInjector: (injector) =>
      injectServerSentEvents('/events', { autoConnect: false, injector }),
  },
  {
    name: 'injectSpeechRecognition',
    callWithoutInjector: () => injectSpeechRecognition(),
    callWithInjector: (injector) => injectSpeechRecognition({ injector }),
  },
  {
    name: 'injectSpeechSynthesis',
    callWithoutInjector: () => injectSpeechSynthesis(),
    callWithInjector: (injector) => injectSpeechSynthesis({ injector }),
  },
  {
    name: 'injectWakeLock',
    callWithoutInjector: () => injectWakeLock(),
    callWithInjector: (injector) => injectWakeLock({ injector }),
  },
  {
    name: 'injectWebShare',
    callWithoutInjector: () => injectWebShare(),
    callWithInjector: (injector) => injectWebShare({ injector }),
  },
  {
    name: 'injectWebSocket',
    callWithoutInjector: () => injectWebSocket({ url: 'wss://example.com', autoConnect: false }),
    callWithInjector: (injector) =>
      injectWebSocket({ url: 'wss://example.com', autoConnect: false, injector }),
  },
  {
    name: 'injectWebTransportResource',
    callWithoutInjector: () =>
      injectWebTransportResource('https://example.com', { autoConnect: false }),
    callWithInjector: (injector) =>
      injectWebTransportResource('https://example.com', { autoConnect: false, injector }),
  },
  {
    name: 'injectWebTransport',
    callWithoutInjector: () => injectWebTransport('https://example.com', { autoConnect: false }),
    callWithInjector: (injector) =>
      injectWebTransport('https://example.com', { autoConnect: false, injector }),
  },
  {
    name: 'injectWindowScroll',
    callWithoutInjector: () => injectWindowScroll(),
    callWithInjector: (injector) => injectWindowScroll({ injector }),
  },
  {
    name: 'injectWindowSize',
    callWithoutInjector: () => injectWindowSize(),
    callWithInjector: (injector) => injectWindowSize({ injector }),
  },
];

describe('Browser Web APIs Injection Context Checks', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [DeviceMotionService, DeviceOrientationService],
    });
  });

  it('should cover all 50 browser-web-apis inject* helpers', () => {
    expect(injectFns).toHaveLength(50);
  });

  injectFns.forEach(({ name, callWithoutInjector, callWithInjector }) => {
    it(`should throw an error mentioning ${name} when called outside an injection context`, () => {
      expect(() => callWithoutInjector()).toThrow(name);
    });

    it(`should succeed when ${name} is called outside an injection context with an explicit Injector`, () => {
      const injector = TestBed.inject(Injector);
      expect(() => callWithInjector(injector)).not.toThrow();
    });
  });
});
