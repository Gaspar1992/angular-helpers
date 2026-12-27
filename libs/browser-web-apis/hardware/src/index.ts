// Hardware API services
export {
  WebBluetoothService,
  type BluetoothServiceUUID,
  type BluetoothCharacteristicUUID,
  type BluetoothDescriptorUUID,
  type BluetoothManufacturerDataFilter,
  type BluetoothServiceDataFilter,
  type BluetoothLEScanFilterInit,
  type BluetoothRequestDeviceOptions,
  type BluetoothCharacteristicProperties,
  type BluetoothRemoteGATTDescriptor,
  type BluetoothRemoteGATTCharacteristic,
  type BluetoothRemoteGATTService,
  type BluetoothRemoteGATTServer,
  type BluetoothDevice,
} from './services/web-bluetooth.service';
export {
  WebSerialService,
  type SerialPortFilter,
  type SerialPortRequestOptions,
  type ParityType,
  type FlowControlType,
  type SerialOptions,
  type SerialPortInfo,
  type SerialPort,
  type SerialConnectionEvent,
} from './services/web-serial.service';
export {
  WebHidService,
  type HIDDeviceFilter,
  type HIDDeviceRequestOptions,
  type HIDReportItem,
  type HIDReportInfo,
  type HIDCollectionInfo,
  type HIDInputReportEvent,
  type HIDConnectionEvent,
  type HIDDevice,
} from './services/web-hid.service';

// Signal inject* functions
export { injectBluetooth, type BluetoothRef } from './fns/inject-bluetooth';
export { injectSerial, type SerialRef } from './fns/inject-serial';
export { injectHid, type HidRef } from './fns/inject-hid';

// Providers
export { provideWebBluetooth } from './providers/web-bluetooth';
export { provideWebSerial } from './providers/web-serial';
export { provideWebHid } from './providers/web-hid';
