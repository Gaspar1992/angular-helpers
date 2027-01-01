import { DOCUMENT, Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { NAVIGATOR, WINDOW } from '@angular-helpers/core';

export type BrowserCapabilityId =
  | 'permissions'
  | 'geolocation'
  | 'clipboard'
  | 'notification'
  | 'mediaDevices'
  | 'camera'
  | 'webWorker'
  | 'regexSecurity'
  | 'webStorage'
  | 'webShare'
  | 'battery'
  | 'webSocket'
  | 'intersectionObserver'
  | 'resizeObserver'
  | 'pageVisibility'
  | 'broadcastChannel'
  | 'networkInformation'
  | 'screenWakeLock'
  | 'screenOrientation'
  | 'fullscreen'
  | 'fileSystemAccess'
  | 'mediaRecorder'
  | 'serverSentEvents'
  | 'vibration'
  | 'speechSynthesis'
  | 'mutationObserver'
  | 'performanceObserver'
  | 'idleDetector'
  | 'eyeDropper'
  | 'barcodeDetector'
  | 'webAudio'
  | 'gamepad'
  | 'webBluetooth'
  | 'webSerial'
  | 'webHid'
  | 'webUsb'
  | 'webNfc'
  | 'paymentRequest'
  | 'credentialManagement'
  | 'webLocks'
  | 'storageManager'
  | 'compressionStreams'
  | 'speechRecognition'
  | 'deviceOrientation'
  | 'deviceMotion'
  | 'viewTransitions';

const BROWSER_CAPABILITIES = [
  { id: 'permissions', label: 'Permissions API', requiresSecureContext: false },
  { id: 'geolocation', label: 'Geolocation API', requiresSecureContext: true },
  { id: 'clipboard', label: 'Clipboard API', requiresSecureContext: true },
  { id: 'notification', label: 'Notification API', requiresSecureContext: true },
  { id: 'mediaDevices', label: 'MediaDevices API', requiresSecureContext: true },
  { id: 'camera', label: 'Camera API', requiresSecureContext: true },
  { id: 'webWorker', label: 'Web Worker API', requiresSecureContext: false },
  { id: 'regexSecurity', label: 'Regex Security', requiresSecureContext: false },
  { id: 'webStorage', label: 'Web Storage', requiresSecureContext: false },
  { id: 'webShare', label: 'Web Share', requiresSecureContext: true },
  { id: 'battery', label: 'Battery API', requiresSecureContext: false },
  { id: 'webSocket', label: 'WebSocket API', requiresSecureContext: false },
  { id: 'intersectionObserver', label: 'Intersection Observer', requiresSecureContext: false },
  { id: 'resizeObserver', label: 'Resize Observer', requiresSecureContext: false },
  { id: 'pageVisibility', label: 'Page Visibility API', requiresSecureContext: false },
  { id: 'broadcastChannel', label: 'Broadcast Channel API', requiresSecureContext: false },
  { id: 'networkInformation', label: 'Network Information API', requiresSecureContext: false },
  { id: 'screenWakeLock', label: 'Screen Wake Lock API', requiresSecureContext: true },
  { id: 'screenOrientation', label: 'Screen Orientation API', requiresSecureContext: false },
  { id: 'fullscreen', label: 'Fullscreen API', requiresSecureContext: false },
  { id: 'fileSystemAccess', label: 'File System Access API', requiresSecureContext: true },
  { id: 'mediaRecorder', label: 'MediaRecorder API', requiresSecureContext: true },
  { id: 'serverSentEvents', label: 'Server-Sent Events', requiresSecureContext: false },
  { id: 'vibration', label: 'Vibration API', requiresSecureContext: false },
  { id: 'speechSynthesis', label: 'Speech Synthesis API', requiresSecureContext: false },
  { id: 'mutationObserver', label: 'Mutation Observer', requiresSecureContext: false },
  { id: 'performanceObserver', label: 'Performance Observer', requiresSecureContext: false },
  { id: 'idleDetector', label: 'Idle Detection API', requiresSecureContext: true },
  { id: 'eyeDropper', label: 'EyeDropper API', requiresSecureContext: true },
  { id: 'barcodeDetector', label: 'Barcode Detection API', requiresSecureContext: true },
  { id: 'webAudio', label: 'Web Audio API', requiresSecureContext: false },
  { id: 'gamepad', label: 'Gamepad API', requiresSecureContext: true },
  { id: 'webBluetooth', label: 'Web Bluetooth API', requiresSecureContext: true },
  { id: 'webSerial', label: 'Web Serial API', requiresSecureContext: true },
  { id: 'webHid', label: 'WebHID API', requiresSecureContext: true },
  { id: 'webUsb', label: 'WebUSB API', requiresSecureContext: true },
  { id: 'webNfc', label: 'Web NFC API', requiresSecureContext: true },
  { id: 'paymentRequest', label: 'Payment Request API', requiresSecureContext: true },
  { id: 'credentialManagement', label: 'Credential Management API', requiresSecureContext: true },
  { id: 'webLocks', label: 'Web Locks API', requiresSecureContext: true },
  { id: 'storageManager', label: 'Storage Manager API', requiresSecureContext: true },
  { id: 'compressionStreams', label: 'Compression Streams API', requiresSecureContext: false },
  { id: 'speechRecognition', label: 'Speech Recognition API', requiresSecureContext: false },
  { id: 'deviceOrientation', label: 'Device Orientation API', requiresSecureContext: true },
  { id: 'deviceMotion', label: 'Device Motion API', requiresSecureContext: true },
  { id: 'viewTransitions', label: 'View Transitions API', requiresSecureContext: false },
] as const satisfies ReadonlyArray<{
  id: BrowserCapabilityId;
  label: string;
  requiresSecureContext: boolean;
}>;

const SECURE_CONTEXT_REQUIREMENTS: ReadonlyMap<BrowserCapabilityId, boolean> = new Map(
  BROWSER_CAPABILITIES.map((capability) => [capability.id, capability.requiresSecureContext]),
);

@Injectable({ providedIn: 'root' })
export class BrowserCapabilityService {
  private readonly window = inject(WINDOW);
  private readonly injectedNavigator = inject(NAVIGATOR);
  private readonly initialWindowNavigator = this.window?.navigator;
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);

  private get navigator(): Navigator {
    if (this.injectedNavigator !== this.initialWindowNavigator) {
      return this.injectedNavigator;
    }
    return this.window?.navigator ?? this.injectedNavigator;
  }

  /** Returns the full map of detected browser API capabilities for the current environment. */
  getCapabilities() {
    return BROWSER_CAPABILITIES;
  }

  /** Returns true when the specified browser capability requires a secure context (HTTPS). */
  requiresSecureContext(capability: BrowserCapabilityId): boolean {
    return SECURE_CONTEXT_REQUIREMENTS.get(capability) ?? false;
  }

  /** Returns true when the current execution context is a secure context (HTTPS or localhost). */
  isSecureContext(): boolean {
    return Boolean(this.window && this.window.isSecureContext);
  }

  /** Checks whether a specific browser capability identifier is supported in the current environment. */
  isSupported(capability: BrowserCapabilityId): boolean {
    const win = this.window;
    const nav = this.navigator;
    const doc = this.document;

    switch (capability) {
      case 'permissions':
        return Boolean(nav && 'permissions' in nav);
      case 'geolocation':
        return Boolean(nav && 'geolocation' in nav);
      case 'clipboard':
        return Boolean(nav && 'clipboard' in nav);
      case 'notification':
        return Boolean(win && 'Notification' in win);
      case 'mediaDevices':
      case 'camera':
        return Boolean(nav && 'mediaDevices' in nav);
      case 'webWorker':
      case 'regexSecurity':
        return typeof Worker !== 'undefined';
      case 'webStorage':
        return typeof Storage !== 'undefined';
      case 'webShare':
        return Boolean(nav && 'share' in nav);
      case 'battery':
        return Boolean(nav && 'getBattery' in nav);
      case 'webSocket':
        return typeof WebSocket !== 'undefined';
      case 'intersectionObserver':
        return typeof IntersectionObserver !== 'undefined';
      case 'resizeObserver':
        return typeof ResizeObserver !== 'undefined';
      case 'pageVisibility':
        return Boolean(doc && 'hidden' in doc);
      case 'broadcastChannel':
        return typeof BroadcastChannel !== 'undefined';
      case 'networkInformation':
        return Boolean(nav && ('connection' in nav || 'mozConnection' in nav));
      case 'screenWakeLock':
        return Boolean(nav && 'wakeLock' in nav);
      case 'screenOrientation':
        return typeof screen !== 'undefined' && 'orientation' in screen;
      case 'fullscreen':
        return Boolean(doc && ('fullscreenEnabled' in doc || 'webkitFullscreenEnabled' in doc));
      case 'fileSystemAccess':
        return Boolean(win && 'showOpenFilePicker' in win);
      case 'mediaRecorder':
        return typeof MediaRecorder !== 'undefined';
      case 'serverSentEvents':
        return typeof EventSource !== 'undefined';
      case 'vibration':
        return Boolean(nav && 'vibrate' in nav);
      case 'speechSynthesis':
        return Boolean(win && 'speechSynthesis' in win);
      case 'mutationObserver':
        return typeof MutationObserver !== 'undefined';
      case 'performanceObserver':
        return typeof PerformanceObserver !== 'undefined';
      case 'idleDetector':
        return Boolean(win && 'IdleDetector' in win);
      case 'eyeDropper':
        return Boolean(win && 'EyeDropper' in win);
      case 'barcodeDetector':
        return Boolean(win && 'BarcodeDetector' in win);
      case 'webAudio':
        return Boolean(win && 'AudioContext' in win);
      case 'gamepad':
        return Boolean(nav && 'getGamepads' in nav);
      case 'webBluetooth':
        return Boolean(nav && 'bluetooth' in nav);
      case 'webSerial':
        return Boolean(nav && 'serial' in nav);
      case 'webHid':
        return Boolean(nav && 'hid' in nav);
      case 'webUsb':
        return Boolean(nav && 'usb' in nav);
      case 'webNfc':
        return Boolean(win && 'NDEFReader' in win);
      case 'paymentRequest':
        return Boolean(win && 'PaymentRequest' in win);
      case 'credentialManagement':
        return Boolean(nav && 'credentials' in nav);
      case 'webLocks':
        return Boolean(nav && 'locks' in nav);
      case 'storageManager':
        return Boolean(
          nav &&
          'storage' in nav &&
          typeof (nav.storage as { estimate?: unknown })?.estimate === 'function',
        );
      case 'compressionStreams':
        return (
          typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined'
        );
      case 'speechRecognition':
        return Boolean(win && ('SpeechRecognition' in win || 'webkitSpeechRecognition' in win));
      case 'deviceOrientation':
        return Boolean(win && 'DeviceOrientationEvent' in win);
      case 'deviceMotion':
        return Boolean(win && 'DeviceMotionEvent' in win);
      case 'viewTransitions':
        return (
          isPlatformBrowser(this.platformId) &&
          Boolean(
            doc &&
            typeof (doc as Document & { startViewTransition?: unknown }).startViewTransition ===
              'function',
          )
        );
      default:
        return false;
    }
  }

  /** Returns a summary status report for all tracked browser capabilities. */
  getAllStatuses() {
    const secureContext = this.isSecureContext();

    return this.getCapabilities().map((capability) => ({
      id: capability.id,
      label: capability.label,
      supported: this.isSupported(capability.id),
      secureContext,
      requiresSecureContext: capability.requiresSecureContext,
    }));
  }

  /** Queries the Permissions API for the current state of a permission, returning 'unknown' if unsupported. */
  async getPermissionState(permission: PermissionName): Promise<PermissionState | 'unknown'> {
    if (!this.navigator || !('permissions' in this.navigator)) {
      return 'unknown';
    }

    try {
      const status = await this.navigator.permissions.query({
        name: permission as PermissionName,
      });
      return status.state;
    } catch {
      return 'unknown';
    }
  }
}
