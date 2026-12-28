import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { Observable, Subscription } from 'rxjs';
import {
  WebSerialService,
  type SerialPort,
  type SerialOptions,
  type SerialPortRequestOptions,
} from '../services/web-serial.service';
import {
  createHardwareActionRunner,
  normalizeHardwareError,
  tapHardwareStream,
} from '../utils/hardware-primitive.util';

export interface SerialRef {
  readonly isSupported: Signal<boolean>;
  readonly port: Signal<SerialPort | null>;
  readonly isOpen: Signal<boolean>;
  readonly data: Signal<Uint8Array | null>;
  readonly error: Signal<Error | null>;
  requestPort(options?: SerialPortRequestOptions): Promise<SerialPort | null>;
  open(options: SerialOptions, targetPort?: SerialPort): Promise<boolean>;
  close(): Promise<void>;
  write(data: BufferSource | Uint8Array | string): Promise<boolean>;
  readStream(targetPort?: SerialPort): Observable<Uint8Array>;
}

export function injectSerial(options?: InjectorOptions): SerialRef {
  return assertInjector(injectSerial, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const service = inject(WebSerialService);
    const isBrowser = isPlatformBrowser(platformId);

    const supported = signal<boolean>(isBrowser && service.isSupported());
    const currentPort = signal<SerialPort | null>(null);
    const isPortOpen = signal<boolean>(false);
    const latestData = signal<Uint8Array | null>(null);
    const errorSignal = signal<Error | null>(null);

    let activeSubscription: Subscription | null = null;
    let activePort: SerialPort | null = null;
    let disposed = false;

    if (isBrowser) {
      destroyRef.onDestroy(() => {
        disposed = true;
        if (activeSubscription) {
          activeSubscription.unsubscribe();
          activeSubscription = null;
        }
        if (activePort && isPortOpen()) {
          try {
            void service.closePort(activePort);
          } catch {
            // Ignore close error on teardown
          }
          activePort = null;
        }
      });
    } else {
      destroyRef.onDestroy(() => {
        disposed = true;
      });
    }

    const actionRunner = createHardwareActionRunner({
      isSupported: supported,
      isDisposed: () => disposed,
      errorSignal,
      unsupportedMessage: 'Web Serial API is not supported in this environment',
    });

    const requestPort = (options?: SerialPortRequestOptions): Promise<SerialPort | null> =>
      actionRunner.run(async () => {
        const selectedPort = await service.requestPort(options);
        currentPort.set(selectedPort);
        activePort = selectedPort;
        return selectedPort;
      }, null);

    const open = (options: SerialOptions, targetPort?: SerialPort): Promise<boolean> =>
      actionRunner.runWithResource(
        targetPort ?? currentPort(),
        'No SerialPort available to open',
        async (p) => {
          if (p !== activePort) {
            currentPort.set(p);
            activePort = p;
          }
          await service.openPort(p, options);
          isPortOpen.set(true);
          return true;
        },
        false,
      );

    const close = async (): Promise<void> => {
      if (activeSubscription) {
        activeSubscription.unsubscribe();
        activeSubscription = null;
      }

      const p = currentPort();
      if (p) {
        try {
          await service.closePort(p);
        } catch (err) {
          errorSignal.set(normalizeHardwareError(err));
        }
      }
      isPortOpen.set(false);
    };

    const write = (data: BufferSource | Uint8Array | string): Promise<boolean> =>
      actionRunner.runWithResource(
        currentPort(),
        'No SerialPort available to write',
        async (p) => {
          await service.write(p, data);
          return true;
        },
        false,
      );

    const readStream = (targetPort?: SerialPort): Observable<Uint8Array> => {
      const p = targetPort ?? currentPort();
      if (!p) {
        return service.read({ readable: null } as unknown as SerialPort);
      }

      return tapHardwareStream(service.read(p), {
        isDisposed: () => disposed,
        valueSignal: latestData,
        errorSignal,
      });
    };

    return {
      isSupported: supported.asReadonly(),
      port: currentPort.asReadonly(),
      isOpen: isPortOpen.asReadonly(),
      data: latestData.asReadonly(),
      error: errorSignal.asReadonly(),
      requestPort,
      open,
      close,
      write,
      readStream,
    };
  });
}
