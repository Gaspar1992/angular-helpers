import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { Observable } from 'rxjs';
import {
  WebHidService,
  type HIDDevice,
  type HIDDeviceRequestOptions,
  type HIDInputReportEvent,
} from '../services/web-hid.service';
import {
  createHardwareActionRunner,
  createHardwareLifecycle,
  normalizeHardwareError,
  tapHardwareStream,
} from '../utils/hardware-primitive.util';

export interface HidRef {
  readonly isSupported: Signal<boolean>;
  readonly devices: Signal<HIDDevice[]>;
  readonly selectedDevice: Signal<HIDDevice | null>;
  readonly isOpen: Signal<boolean>;
  readonly lastInputReport: Signal<HIDInputReportEvent | null>;
  readonly error: Signal<Error | null>;
  requestDevice(options: HIDDeviceRequestOptions): Promise<HIDDevice[] | null>;
  selectDevice(device: HIDDevice | null): void;
  open(device?: HIDDevice): Promise<boolean>;
  close(device?: HIDDevice): Promise<void>;
  sendReport(reportId: number, data: BufferSource, device?: HIDDevice): Promise<boolean>;
  sendFeatureReport(reportId: number, data: BufferSource, device?: HIDDevice): Promise<boolean>;
  receiveFeatureReport(reportId: number, device?: HIDDevice): Promise<DataView | null>;
  watchInputReports(device?: HIDDevice): Observable<HIDInputReportEvent>;
}

export function injectHid(options?: InjectorOptions): HidRef {
  return assertInjector(injectHid, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const service = inject(WebHidService);
    const isBrowser = isPlatformBrowser(platformId);

    const isApiSupported = isBrowser && service.isSupported();
    const supported = signal<boolean>(isApiSupported);
    const deviceList = signal<HIDDevice[]>([]);
    const currentDevice = signal<HIDDevice | null>(null);
    const isDeviceOpen = signal<boolean>(false);
    const latestInputReport = signal<HIDInputReportEvent | null>(null);
    const errorSignal = signal<Error | null>(null);

    const lifecycle = createHardwareLifecycle();
    let activeDevice: HIDDevice | null = null;

    if (isBrowser && isApiSupported) {
      service
        .getDevices()
        .then((devs) => {
          if (!lifecycle.isDisposed() && devs.length > 0) {
            deviceList.set(devs);
            if (!currentDevice()) {
              currentDevice.set(devs[0]);
              activeDevice = devs[0];
              isDeviceOpen.set(devs[0].opened);
            }
          }
        })
        .catch(() => {
          // Ignore error loading initial devices
        });
    }

    destroyRef.onDestroy(() => {
      lifecycle.dispose(() => {
        if (isBrowser && activeDevice && isDeviceOpen()) {
          const deviceToClose = activeDevice;
          activeDevice = null;
          return service.closeDevice(deviceToClose);
        }
        activeDevice = null;
        return undefined;
      });
    });

    const actionRunner = createHardwareActionRunner({
      isSupported: supported,
      isDisposed: lifecycle.isDisposed,
      errorSignal,
      unsupportedMessage: 'WebHID API is not supported in this environment',
    });

    const requestDevice = (options: HIDDeviceRequestOptions): Promise<HIDDevice[] | null> =>
      actionRunner.run(() => service.requestDevice(options), null, {
        onSuccess: (devs) => {
          deviceList.set(devs);
          if (devs.length > 0) {
            currentDevice.set(devs[0]);
            activeDevice = devs[0];
            isDeviceOpen.set(devs[0].opened);
          }
        },
        onDisposed: (devs) => Promise.allSettled(devs.map((dev) => service.closeDevice(dev))),
      });

    const selectDevice = (device: HIDDevice | null): void => {
      currentDevice.set(device);
      activeDevice = device;
      isDeviceOpen.set(device?.opened ?? false);
    };

    const open = (device?: HIDDevice): Promise<boolean> =>
      actionRunner.runWithResource(
        device ?? currentDevice(),
        'No HID device available to open',
        async (dev) => {
          if (dev !== activeDevice) {
            currentDevice.set(dev);
            activeDevice = dev;
          }
          await service.openDevice(dev);
          return true;
        },
        false,
        {
          onSuccess: () => {
            isDeviceOpen.set(true);
          },
          onDisposed: (_result, dev) => service.closeDevice(dev),
        },
      );

    const close = async (device?: HIDDevice): Promise<void> => {
      lifecycle.stopStreams();

      const dev = device ?? currentDevice();
      if (dev) {
        try {
          await service.closeDevice(dev);
        } catch (err) {
          if (!lifecycle.isDisposed()) {
            errorSignal.set(normalizeHardwareError(err));
          }
        }
      }
      if (!lifecycle.isDisposed()) {
        isDeviceOpen.set(false);
      }
    };

    const sendReport = (
      reportId: number,
      data: BufferSource,
      device?: HIDDevice,
    ): Promise<boolean> =>
      actionRunner.runWithResource(
        device ?? currentDevice(),
        'No HID device available to send report',
        async (dev) => {
          await service.sendReport(dev, reportId, data);
          return true;
        },
        false,
      );

    const sendFeatureReport = (
      reportId: number,
      data: BufferSource,
      device?: HIDDevice,
    ): Promise<boolean> =>
      actionRunner.runWithResource(
        device ?? currentDevice(),
        'No HID device available to send feature report',
        async (dev) => {
          await service.sendFeatureReport(dev, reportId, data);
          return true;
        },
        false,
      );

    const receiveFeatureReport = (reportId: number, device?: HIDDevice): Promise<DataView | null> =>
      actionRunner.runWithResource(
        device ?? currentDevice(),
        'No HID device available to receive feature report',
        (dev) => service.receiveFeatureReport(dev, reportId),
        null,
      );

    const watchInputReports = (device?: HIDDevice): Observable<HIDInputReportEvent> => {
      const dev = device ?? currentDevice();
      if (!dev) {
        return service.watchInputReports(null as unknown as HIDDevice);
      }

      return lifecycle.scopeStream(
        tapHardwareStream(service.watchInputReports(dev), {
          isDisposed: lifecycle.isDisposed,
          valueSignal: latestInputReport,
          errorSignal,
        }),
      );
    };

    return {
      isSupported: supported.asReadonly(),
      devices: deviceList.asReadonly(),
      selectedDevice: currentDevice.asReadonly(),
      isOpen: isDeviceOpen.asReadonly(),
      lastInputReport: latestInputReport.asReadonly(),
      error: errorSignal.asReadonly(),
      requestDevice,
      selectDevice,
      open,
      close,
      sendReport,
      sendFeatureReport,
      receiveFeatureReport,
      watchInputReports,
    };
  });
}
