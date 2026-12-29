import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { Observable } from 'rxjs';
import {
  WebBluetoothService,
  type BluetoothDevice,
  type BluetoothRemoteGATTServer,
  type BluetoothRemoteGATTCharacteristic,
  type BluetoothRequestDeviceOptions,
} from '../services/web-bluetooth.service';
import {
  createHardwareActionRunner,
  createHardwareLifecycle,
  normalizeHardwareError,
} from '../utils/hardware-primitive.util';

export interface BluetoothRef {
  readonly isSupported: Signal<boolean>;
  readonly device: Signal<BluetoothDevice | null>;
  readonly connected: Signal<boolean>;
  readonly error: Signal<Error | null>;
  requestDevice(options?: BluetoothRequestDeviceOptions): Promise<BluetoothDevice | null>;
  connect(targetDevice?: BluetoothDevice): Promise<BluetoothRemoteGATTServer | null>;
  disconnect(): void;
  readCharacteristic(characteristic: BluetoothRemoteGATTCharacteristic): Promise<DataView | null>;
  writeCharacteristic(
    characteristic: BluetoothRemoteGATTCharacteristic,
    data: BufferSource,
    withoutResponse?: boolean,
  ): Promise<boolean>;
  watchNotifications(characteristic: BluetoothRemoteGATTCharacteristic): Observable<DataView>;
}

export function injectBluetooth(options?: InjectorOptions): BluetoothRef {
  return assertInjector(injectBluetooth, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const service = inject(WebBluetoothService);
    const isBrowser = isPlatformBrowser(platformId);

    const supported = signal<boolean>(isBrowser && service.isSupported());
    const currentDevice = signal<BluetoothDevice | null>(null);
    const isConnected = signal<boolean>(false);
    const errorSignal = signal<Error | null>(null);

    const lifecycle = createHardwareLifecycle();
    let disconnectListener: ((event: Event) => void) | null = null;
    let activeDevice: BluetoothDevice | null = null;

    const removeDeviceListeners = () => {
      if (activeDevice && disconnectListener) {
        activeDevice.removeEventListener('gattserverdisconnected', disconnectListener);
        disconnectListener = null;
      }
    };

    const attachDeviceListeners = (dev: BluetoothDevice) => {
      removeDeviceListeners();
      activeDevice = dev;
      disconnectListener = () => {
        if (!lifecycle.isDisposed()) {
          lifecycle.stopStreams();
          isConnected.set(false);
        }
      };
      dev.addEventListener('gattserverdisconnected', disconnectListener);
    };

    destroyRef.onDestroy(() => {
      lifecycle.dispose(() => {
        if (isBrowser && activeDevice) {
          const deviceToDisconnect = activeDevice;
          removeDeviceListeners();
          activeDevice = null;
          service.disconnectGatt(deviceToDisconnect);
        } else {
          activeDevice = null;
        }
      });
    });

    const actionRunner = createHardwareActionRunner({
      isSupported: supported,
      isDisposed: lifecycle.isDisposed,
      errorSignal,
      unsupportedMessage: 'Web Bluetooth API is not supported in this environment',
    });

    const requestDevice = (
      options?: BluetoothRequestDeviceOptions,
    ): Promise<BluetoothDevice | null> =>
      actionRunner.run(() => service.requestDevice(options), null, {
        onSuccess: (dev) => {
          currentDevice.set(dev);
          attachDeviceListeners(dev);
          isConnected.set(dev.gatt?.connected ?? false);
        },
        onDisposed: (dev) => {
          service.disconnectGatt(dev);
        },
      });

    const connect = (targetDevice?: BluetoothDevice): Promise<BluetoothRemoteGATTServer | null> =>
      actionRunner.runWithResource(
        targetDevice ?? currentDevice(),
        'No Bluetooth device available to connect',
        (dev) => service.connectGatt(dev),
        null,
        {
          onSuccess: (_server, dev) => {
            if (dev !== activeDevice) {
              currentDevice.set(dev);
              attachDeviceListeners(dev);
            }
            isConnected.set(true);
          },
          onDisposed: (_server, dev) => {
            service.disconnectGatt(dev);
          },
        },
      );

    const disconnect = (): void => {
      lifecycle.stopStreams();

      const dev = currentDevice();
      if (dev) {
        try {
          service.disconnectGatt(dev);
        } catch (err) {
          if (!lifecycle.isDisposed()) {
            errorSignal.set(normalizeHardwareError(err));
          }
        }
      }
      if (!lifecycle.isDisposed()) {
        isConnected.set(false);
      }
    };

    const readCharacteristic = (
      characteristic: BluetoothRemoteGATTCharacteristic,
    ): Promise<DataView | null> =>
      actionRunner.run(() => service.readCharacteristic(characteristic), null);

    const writeCharacteristic = (
      characteristic: BluetoothRemoteGATTCharacteristic,
      data: BufferSource,
      withoutResponse = false,
    ): Promise<boolean> =>
      actionRunner.run(async () => {
        await service.writeCharacteristic(characteristic, data, withoutResponse);
        return true;
      }, false);

    const watchNotifications = (
      characteristic: BluetoothRemoteGATTCharacteristic,
    ): Observable<DataView> => {
      return lifecycle.scopeStream(service.watchCharacteristicNotifications(characteristic));
    };

    return {
      isSupported: supported.asReadonly(),
      device: currentDevice.asReadonly(),
      connected: isConnected.asReadonly(),
      error: errorSignal.asReadonly(),
      requestDevice,
      connect,
      disconnect,
      readCharacteristic,
      writeCharacteristic,
      watchNotifications,
    };
  });
}
