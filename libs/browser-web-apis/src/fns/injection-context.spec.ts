import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Injector, signal } from '@angular/core';
import { DeviceMotionService } from '../public-api';
import { DeviceOrientationService } from '../public-api';
import { SpeechRecognitionService } from '../public-api';
import { injectActiveElement } from '../public-api';
import { injectBarcodeDetector } from '../public-api';
import { injectBatteryResource } from '../public-api';
import { injectBattery } from '../public-api';
import { injectBluetooth } from '../public-api';
import { injectBreakpoints } from '../public-api';
import { injectClickOutside } from '../public-api';
import { injectClipboard } from '../public-api';
import { injectDeviceMotion } from '../public-api';
import { injectDeviceOrientation } from '../public-api';
import { injectDocumentTitle } from '../public-api';
import { injectElementBounding } from '../public-api';
import { injectEventListener } from '../public-api';
import { injectEyeDropper } from '../public-api';
import { injectFullscreen } from '../public-api';
import { injectGamepad } from '../public-api';
import { injectGeolocationResource } from '../public-api';
import { injectGeolocation } from '../public-api';
import { injectHid } from '../public-api';
import { injectIdleBatterySaver } from '../public-api';
import { injectIdleDetector } from '../public-api';
import { injectIntersectionObserver } from '../public-api';
import { injectMediaQuery } from '../public-api';
import { injectMousePosition } from '../public-api';
import { injectMutationObserver } from '../public-api';
import { injectNetworkInformationResource } from '../public-api';
import { injectNetworkInformation } from '../public-api';
import { injectNotifications } from '../public-api';
import { injectPageVisibility } from '../public-api';
import { injectPerformanceObserver } from '../public-api';
import { injectPermissionState } from '../public-api';
import { injectPreferredColorScheme } from '../public-api';
import { injectReducedMotion } from '../public-api';
import { injectResizeObserver } from '../public-api';
import { injectScreenOrientation } from '../public-api';
import { injectSerial } from '../public-api';
import { injectSpeechRecognition } from '../public-api';
import { injectWakeLock } from '../public-api';
import { injectWebShare } from '../public-api';
import { injectWebTransport, injectWebTransportResource } from '../public-api';
import { injectWindowScroll } from '../public-api';
import { injectWindowSize } from '../public-api';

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
    name: 'injectSpeechRecognition',
    callWithoutInjector: () => injectSpeechRecognition(),
    callWithInjector: (injector) => injectSpeechRecognition({ injector }),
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
      providers: [DeviceMotionService, DeviceOrientationService, SpeechRecognitionService],
    });
  });

  it('should cover all 43 browser-web-apis inject* helpers', () => {
    expect(injectFns).toHaveLength(43);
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
