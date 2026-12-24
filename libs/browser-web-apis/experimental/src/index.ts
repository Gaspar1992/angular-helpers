// Secondary entry point: @angular-helpers/browser-web-apis/experimental
// Experimental Chromium-only APIs that require specific browser support

// --- Services ---
export {
  IdleDetectorService,
  type IdleState,
  type IdleDetectorOptions,
  type UserIdleState,
  type ScreenIdleState,
} from './services/idle-detector.service';
export {
  EyeDropperService,
  type EyeDropperResult,
  type EyeDropperResult as ColorSelectionResult,
} from './services/eye-dropper.service';
export {
  BarcodeDetectorService,
  type BarcodeFormat,
  type DetectedBarcode,
} from './services/barcode-detector.service';
export {
  WebBluetoothService,
  type BluetoothRequestDeviceOptions,
  type BluetoothRemoteGATTServer,
} from '@angular-helpers/browser-web-apis/hardware';
export {
  CredentialManagementService,
  type PasswordCredentialData,
  type PublicKeyCredentialOptions,
  type CredentialResult,
} from './services/credential-management.service';

// --- Signal inject* functions ---
export { injectIdleDetector, type IdleDetectorRef } from './fns/inject-idle-detector';
export { injectEyeDropper, type EyeDropperRef } from './fns/inject-eye-dropper';
export { injectBarcodeDetector, type BarcodeDetectorRef } from './fns/inject-barcode-detector';

export { WebUsbService, type UsbDeviceFilterDef, type UsbDeviceRef } from './web-usb.service';

export {
  WebNfcService,
  type NdefMessage,
  type NdefReadingEvent,
  type NdefWriteOptions,
} from './web-nfc.service';

export {
  PaymentRequestService,
  type PaymentMethodConfig,
  type PaymentDetailsInit,
  type PaymentOptionsConfig,
  type PaymentResult,
} from './payment-request.service';

// --- Experimental API Types ---
export type {
  BluetoothDeviceRef,
  BluetoothRemoteGATTService,
  BluetoothRemoteGATTCharacteristic,
  BluetoothApi,
  UsbTransferResult,
  UsbApi,
  NdefRecord,
  NdefScanOptions,
  NdefReaderInstance,
  NdefReaderConstructor,
  NavigatorWithExperimentalApis,
} from './experimental-apis.types';

// --- Providers ---
export {
  provideIdleDetector,
  provideEyeDropper,
  provideBarcodeDetector,
  provideWebBluetooth,
  provideWebUsb,
  provideWebNfc,
  providePaymentRequest,
  provideCredentialManagement,
  provideExperimentalWebApis,
  type ExperimentalWebApisConfig,
  defaultExperimentalWebApisConfig,
} from './providers';
