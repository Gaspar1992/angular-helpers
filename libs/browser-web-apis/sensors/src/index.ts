// Sensor services
export { GeolocationService } from './services/geolocation.service';
export { BatteryService } from './services/battery.service';
export { DeviceOrientationService } from './services/device-orientation.service';
export { DeviceMotionService } from './services/device-motion.service';
export { GamepadService, type GamepadState } from './services/gamepad.service';
export {
  NetworkInformationService,
  type NetworkInformation,
  type ConnectionType,
  type EffectiveConnectionType,
} from './services/network-information.service';
export {
  ScreenOrientationService,
  type OrientationType,
  type OrientationLockType,
  type OrientationInfo,
} from './services/screen-orientation.service';
export {
  ScreenWakeLockService,
  type WakeLockType,
  type WakeLockStatus,
} from './services/screen-wake-lock.service';
export { PageVisibilityService, type VisibilityState } from './services/page-visibility.service';

// Interfaces & shared types
export * from './interfaces/geolocation.interface';
export * from './interfaces/battery.interface';
export {
  type DeviceSensorConfig,
  type DeviceOrientationData,
  type DeviceMotionData,
} from './utils/device-orientation.utils';

// Signal inject* functions
export {
  injectGeolocation,
  type GeolocationRef,
  type GeolocationOptions,
} from './fns/inject-geolocation';
export {
  injectGeolocationResource,
  type GeolocationResourceRef,
  type GeolocationResourceOptions,
} from './fns/inject-geolocation-resource';
export { injectBattery, type BatteryRef, type BatteryInfo } from './fns/inject-battery';
export { injectBatteryResource, type BatteryResourceRef } from './fns/inject-battery-resource';
export {
  injectDeviceOrientation,
  type DeviceOrientationRef,
} from './fns/inject-device-orientation';
export { injectDeviceMotion, type DeviceMotionRef } from './fns/inject-device-motion';
export { injectGamepad, type GamepadRef } from './fns/inject-gamepad';
export {
  injectNetworkInformation,
  type NetworkInformationRef,
} from './fns/inject-network-information';
export {
  injectNetworkInformationResource,
  type NetworkInformationResourceRef,
} from './fns/inject-network-information-resource';
export {
  injectScreenOrientation,
  type ScreenOrientationRef,
} from './fns/inject-screen-orientation';
export { injectWakeLock, type WakeLockRef } from './fns/inject-wake-lock';
export { injectPageVisibility, type PageVisibilityRef } from './fns/inject-page-visibility';
export { injectIdleBatterySaver, type IdleBatterySaverRef } from './fns/inject-idle-battery-saver';

// Providers
export { provideGeolocation } from './providers/geolocation';
export { provideBattery } from './providers/battery';
export { provideDeviceOrientation } from './providers/device-orientation';
export { provideDeviceMotion } from './providers/device-motion';
export { provideGamepad } from './providers/gamepad';
export { provideNetworkInformation } from './providers/network-information';
export { provideScreenOrientation } from './providers/screen-orientation';
export { provideScreenWakeLock } from './providers/screen-wake-lock';
export { providePageVisibility } from './providers/page-visibility';
