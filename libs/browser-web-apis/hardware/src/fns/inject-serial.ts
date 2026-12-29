import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { Observable } from 'rxjs';
import {
  WebSerialService,
  type SerialPort,
  type SerialOptions,
  type SerialPortRequestOptions,
} from '../services/web-serial.service';
import {
  createHardwareActionRunner,
  createHardwareLifecycle,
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

    const lifecycle = createHardwareLifecycle();
    let activePort: SerialPort | null = null;

    destroyRef.onDestroy(() => {
      lifecycle.dispose(() => {
        if (isBrowser && activePort && isPortOpen()) {
          const portToClose = activePort;
          activePort = null;
          return service.closePort(portToClose);
        }
        activePort = null;
        return undefined;
      });
    });

    const actionRunner = createHardwareActionRunner({
      isSupported: supported,
      isDisposed: lifecycle.isDisposed,
      errorSignal,
      unsupportedMessage: 'Web Serial API is not supported in this environment',
    });

    const requestPort = (options?: SerialPortRequestOptions): Promise<SerialPort | null> =>
      actionRunner.run(() => service.requestPort(options), null, {
        onSuccess: (selectedPort) => {
          currentPort.set(selectedPort);
          activePort = selectedPort;
        },
        onDisposed: (selectedPort) => service.closePort(selectedPort),
      });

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
          return true;
        },
        false,
        {
          onSuccess: () => {
            isPortOpen.set(true);
          },
          onDisposed: (_result, p) => service.closePort(p),
        },
      );

    const close = async (): Promise<void> => {
      lifecycle.stopStreams();

      const p = currentPort();
      if (p) {
        try {
          await service.closePort(p);
        } catch (err) {
          if (!lifecycle.isDisposed()) {
            errorSignal.set(normalizeHardwareError(err));
          }
        }
      }
      if (!lifecycle.isDisposed()) {
        isPortOpen.set(false);
      }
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

      return lifecycle.scopeStream(
        tapHardwareStream(service.read(p), {
          isDisposed: lifecycle.isDisposed,
          valueSignal: latestData,
          errorSignal,
        }),
      );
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
