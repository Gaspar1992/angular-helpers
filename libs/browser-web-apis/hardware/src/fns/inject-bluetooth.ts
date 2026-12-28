import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { Observable, Subscription } from 'rxjs';
import {
  WebBluetoothService,
  type BluetoothDevice,
  type BluetoothRemoteGATTServer,
  type BluetoothRemoteGATTCharacteristic,
  type BluetoothRequestDeviceOptions,
} from '../services/web-bluetooth.service';
import {
  createHardwareActionRunner,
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

    let disconnectListener: ((event: Event) => void) | null = null;
    let activeDevice: BluetoothDevice | null = null;
    const activeSubscriptions: Subscription[] = [];
    let disposed = false;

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
        if (!disposed) {
          isConnected.set(false);
        }
      };
      dev.addEventListener('gattserverdisconnected', disconnectListener);
    };

    if (isBrowser) {
      destroyRef.onDestroy(() => {
        disposed = true;
        activeSubscriptions.forEach((sub) => sub.unsubscribe());
        activeSubscriptions.length = 0;

        if (activeDevice) {
          removeDeviceListeners();
          try {
            service.disconnectGatt(activeDevice);
          } catch {
            // Ignore error during destroy
          }
          activeDevice = null;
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
      unsupportedMessage: 'Web Bluetooth API is not supported in this environment',
    });

    const requestDevice = (
      options?: BluetoothRequestDeviceOptions,
    ): Promise<BluetoothDevice | null> =>
      actionRunner.run(async () => {
        const dev = await service.requestDevice(options);
        currentDevice.set(dev);
        attachDeviceListeners(dev);
        isConnected.set(dev.gatt?.connected ?? false);
        return dev;
      }, null);

    const connect = (targetDevice?: BluetoothDevice): Promise<BluetoothRemoteGATTServer | null> =>
      actionRunner.runWithResource(
        targetDevice ?? currentDevice(),
        'No Bluetooth device available to connect',
        async (dev) => {
          if (dev !== activeDevice) {
            currentDevice.set(dev);
            attachDeviceListeners(dev);
          }
          const server = await service.connectGatt(dev);
          isConnected.set(true);
          return server;
        },
        null,
      );

    const disconnect = (): void => {
      const dev = currentDevice();
      if (dev) {
        try {
          service.disconnectGatt(dev);
        } catch (err) {
          errorSignal.set(normalizeHardwareError(err));
        }
      }
      isConnected.set(false);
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
      return service.watchCharacteristicNotifications(characteristic);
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
