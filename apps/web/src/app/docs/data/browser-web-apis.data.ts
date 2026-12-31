import type { ServiceDoc } from '../models/doc-meta.model';

export const BROWSER_WEB_APIS_SERVICES: ServiceDoc[] = [
  {
    id: 'battery',
    name: 'BatteryService',
    symbolKind: 'service',
    description:
      'Provides access to the Battery Status API, allowing you to monitor device battery level, charging state, and receive reactive updates via Observables.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    related: ['inject-battery-resource', 'browser-capability'],
    notes: [
      'Call initialize() before any other method.',
      'Battery API is not available in Safari.',
    ],
    category: 'storage-io',
    methods: [
      {
        name: 'initialize',
        signature: 'initialize(): Promise<BatteryInfo>',
        description:
          'Initializes the Battery Status API manager and resolves with the initial BatteryInfo snapshot.',
        returns: 'Promise<BatteryInfo>',
      },
      {
        name: 'getBatteryInfo',
        signature: 'getBatteryInfo(): BatteryInfo',
        description:
          'Returns the latest cached BatteryInfo snapshot (charging state, level, and charge/discharge times).',
        returns: 'BatteryInfo',
      },
      {
        name: 'watchBatteryInfo',
        signature: 'watchBatteryInfo(): Observable<BatteryInfo>',
        description:
          'Returns an Observable that emits updated BatteryInfo whenever battery status or level changes.',
        returns: 'Observable<BatteryInfo>',
      },
      {
        name: 'getNativeBatteryManager',
        signature: 'getNativeBatteryManager(): BatteryManager',
        description: 'Returns the underlying native BatteryManager instance after initialization.',
        returns: 'BatteryManager',
      },
      {
        name: 'isCharging',
        signature: 'isCharging(): boolean',
        description: 'Returns whether the device battery is currently charging.',
        returns: 'boolean',
      },
      {
        name: 'getLevel',
        signature: 'getLevel(): number',
        description: 'Returns the current battery charge level as a number between 0 and 1.',
        returns: 'number',
      },
      {
        name: 'getChargingTime',
        signature: 'getChargingTime(): number',
        description:
          'Returns the remaining time in seconds until the battery is fully charged, or Infinity if not charging.',
        returns: 'number',
      },
      {
        name: 'getDischargingTime',
        signature: 'getDischargingTime(): number',
        description:
          'Returns the remaining time in seconds until the battery is completely discharged, or Infinity if charging.',
        returns: 'number',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { BatteryService, type BatteryInfo } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-battery-demo',
  providers: [BatteryService],
  template: \`<section><h2>BatteryService</h2></section>\`,
})
export class BatteryComponent {
  private battery = inject(BatteryService);
  info = signal<BatteryInfo | null>(null);

  async ngOnInit() {
    const info = await this.battery.initialize();
    this.info.set(info);

    this.battery.watchBatteryInfo().subscribe(updated => {
      this.info.set(updated);
    });
  }
}`,
    fnVersion: {
      name: 'injectBattery',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'BatteryRef',
      description:
        'Provides reactive battery status via signals. Automatically initializes and watches battery changes with cleanup on destroy.',
      fields: [
        {
          name: 'info',
          type: 'Signal<BatteryInfo | null>',
          description: 'Current battery info (level, charging state, times).',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error from battery API.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when Battery API is available.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectBattery } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-battery-fn-demo',
  template: \`<p>{{ battery.info()?.level }}% {{ battery.info()?.charging ? '⚡' : '' }}</p>\`,
})
export class BatteryComponent {
  protected battery = injectBattery();

}`,
    },
  },
  {
    id: 'inject-battery-resource',
    name: 'injectBatteryResource',
    symbolKind: 'function',
    description:
      'Provides a reactive Angular Resource (rxResource) for monitoring device battery level, charging state, and times.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: ['Battery API is not available in Safari.'],
    category: 'storage-io',
    methods: [],
    fnVersion: {
      name: 'injectBatteryResource',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'BatteryResourceRef',
      description:
        'Provides a reactive Angular Resource (rxResource) for monitoring device battery.',
      fields: [
        {
          name: 'resource',
          type: 'ResourceRef<BatteryInfo | null>',
          description: 'The reactive Angular ResourceRef.',
        },
        {
          name: 'info',
          type: 'Signal<BatteryInfo | null | undefined>',
          description: 'Current battery info shortcut.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when Battery API is available.',
        },
        {
          name: 'refresh',
          type: '() => void',
          description: 'Triggers a manual reload of the resource.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectBatteryResource } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-battery-resource-fn-demo',
  template: \`
    <p>Level: {{ battery.value()?.level ?? 'loading' }}</p>
    <button (click)="battery.refresh()">Refresh</button>
  \`,
})
export class BatteryResourceFnDemoComponent {
  protected readonly battery = injectBatteryResource();
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectBatteryResource } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-battery-resource',
  template: \`
    @if (battery.resource.isLoading()) {
      <span>Checking battery...</span>
    } @else if (battery.resource.hasValue()) {
      <span>Level: {{ battery.resource.value()?.level! * 100 }}%</span>
      <span>Charging: {{ battery.resource.value()?.charging ? 'Yes' : 'No' }}</span>
    }
  \`
})
export class BatteryResourceComponent {
  battery = injectBatteryResource();
}`,
  },
  {
    id: 'inject-network-information-resource',
    name: 'injectNetworkInformationResource',
    symbolKind: 'function',
    description:
      'Provides a reactive Angular Resource (rxResource) for monitoring the device network connection status.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: ['Uses the Network Information API when available, and falls back to navigator.onLine.'],
    category: 'network',
    methods: [],
    fnVersion: {
      name: 'injectNetworkInformationResource',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'NetworkInformationResourceRef',
      description:
        'Provides a reactive Angular Resource (rxResource) for monitoring network connection status.',
      fields: [
        {
          name: 'resource',
          type: 'ResourceRef<NetworkInformation>',
          description: 'The reactive Angular ResourceRef.',
        },
        {
          name: 'snapshot',
          type: 'Signal<NetworkInformation | undefined>',
          description: 'The latest snapshot shortcut.',
        },
        {
          name: 'online',
          type: 'Signal<boolean | undefined>',
          description: 'Whether the device is online.',
        },
        {
          name: 'effectiveType',
          type: 'Signal<EffectiveConnectionType | undefined>',
          description: 'The effective connection type (e.g. 4g).',
        },
        {
          name: 'downlink',
          type: 'Signal<number | undefined>',
          description: 'The effective bandwidth estimate in megabits per second.',
        },
        {
          name: 'rtt',
          type: 'Signal<number | undefined>',
          description: 'The estimated effective round-trip time of the current connection.',
        },
        {
          name: 'type',
          type: 'Signal<ConnectionType | undefined>',
          description: 'The underlying connection technology (e.g. wifi).',
        },
        {
          name: 'saveData',
          type: 'Signal<boolean | undefined>',
          description: 'User data-saving mode status.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when Network Information API is available.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectNetworkInformationResource } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-network-resource-fn-demo',
  template: \`<p>Online: {{ network.online() }}</p>\`,
})
export class NetworkResourceFnDemoComponent {
  protected readonly network = injectNetworkInformationResource();
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectNetworkInformationResource } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-network-resource',
  template: \`
    @if (network.resource.isLoading()) {
      <span>Checking network...</span>
    } @else if (network.resource.hasValue()) {
      <span>Status: {{ network.resource.value()?.online ? 'Online' : 'Offline' }}</span>
      <span>Type: {{ network.resource.value()?.effectiveType }}</span>
    }
  \`
})
export class NetworkResourceComponent {
  network = injectNetworkInformationResource();
}`,
  },
  {
    id: 'browser-capability',
    name: 'BrowserCapabilityService',
    symbolKind: 'service',
    description:
      'Detects browser capabilities and feature support. Allows you to check whether specific browser APIs are available before using them.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'ssr-noop',
    notes: ['Use this service to guard API usage before instantiating other services.'],
    category: 'security',
    methods: [
      {
        name: 'getCapabilities',
        signature: 'getCapabilities(): void',
        description:
          'Returns the full map of detected browser API capabilities for the current environment.',
        returns: 'void',
      },
      {
        name: 'requiresSecureContext',
        signature: 'requiresSecureContext(capability: BrowserCapabilityId): boolean',
        description:
          'Returns true when the specified browser capability requires a secure context (HTTPS).',
        returns: 'boolean',
      },
      {
        name: 'isSecureContext',
        signature: 'isSecureContext(): boolean',
        description:
          'Returns true when the current execution context is a secure context (HTTPS or localhost).',
        returns: 'boolean',
      },
      {
        name: 'isSupported',
        signature: 'isSupported(capability: BrowserCapabilityId): boolean',
        description:
          'Checks whether a specific browser capability identifier is supported in the current environment.',
        returns: 'boolean',
      },
      {
        name: 'getAllStatuses',
        signature: 'getAllStatuses(): void',
        description: 'Returns a summary status report for all tracked browser capabilities.',
        returns: 'void',
      },
      {
        name: 'getPermissionState',
        signature:
          "getPermissionState(permission: PermissionName): Promise<PermissionState | 'unknown'>",
        description:
          "Queries the Permissions API for the current state of a permission, returning 'unknown' if unsupported.",
        returns: "Promise<PermissionState | 'unknown'>",
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { BrowserCapabilityService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-browser-capability-demo',
  providers: [BrowserCapabilityService],
  template: \`<section><h2>BrowserCapabilityService</h2></section>\`,
})
export class MyComponent {
  private capability = inject(BrowserCapabilityService);

  ngOnInit() {
    if (this.capability.isSupported('geolocation')) {
      console.log('Geolocation is available');
    }
  }
}`,
  },
  {
    id: 'camera',
    name: 'CameraService',
    symbolKind: 'service',
    description:
      'Manages camera access via the MediaDevices API. Handles permission checks, stream lifecycle, and photo capture with typed constraints.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Requires camera permission to be granted by the user.',
      'Must be used in a secure context (HTTPS).',
    ],
    category: 'media-device',
    methods: [
      {
        name: 'startCamera',
        signature: 'startCamera(constraints?: MediaStreamConstraints): Promise<MediaStream>',
        description:
          'Requests camera access via getUserMedia with the given constraints and starts the active video stream.',
        returns: 'Promise<MediaStream>',
      },
      {
        name: 'stopCamera',
        signature: 'stopCamera(): void',
        description:
          'Stops all tracks on the active camera MediaStream and releases the camera hardware.',
        returns: 'void',
      },
      {
        name: 'switchCamera',
        signature:
          'switchCamera(deviceId: string, constraints: MediaStreamConstraints): Promise<MediaStream>',
        description:
          'Switches the active camera stream to the specified video input deviceId using the provided constraints.',
        returns: 'Promise<MediaStream>',
      },
      {
        name: 'getCameraCapabilities',
        signature:
          'getCameraCapabilities(deviceId: string): Promise<MediaTrackCapabilities | null>',
        description:
          'Returns the MediaTrackCapabilities for the given video device, or null if unavailable.',
        returns: 'Promise<MediaTrackCapabilities | null>',
      },
      {
        name: 'getCurrentStream',
        signature: 'getCurrentStream(): MediaStream | null',
        description:
          'Returns the currently active camera MediaStream, or null if no stream is running.',
        returns: 'MediaStream | null',
      },
      {
        name: 'isStreaming',
        signature: 'isStreaming(): boolean',
        description: 'Returns true when a camera MediaStream is currently active.',
        returns: 'boolean',
      },
      {
        name: 'getVideoInputDevices',
        signature: 'getVideoInputDevices(): Promise<MediaDeviceInfo[]>',
        description: 'Lists all available video input (videoinput) media devices.',
        returns: 'Promise<MediaDeviceInfo[]>',
      },
      {
        name: 'getNativeMediaDevices',
        signature: 'getNativeMediaDevices(): MediaDevices',
        description: 'Returns the underlying native navigator.mediaDevices object.',
        returns: 'MediaDevices',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { CameraService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-camera-demo',
  providers: [CameraService],
  template: \`<section><h2>CameraService</h2></section>\`,
})
export class PhotoComponent {
  private camera = inject(CameraService);
  stream = signal<MediaStream | null>(null);

  async start() {
    const mediaStream = await this.camera.startCamera({ video: true });
    this.stream.set(mediaStream);
  }

  stop() {
    this.camera.stopCamera();
    this.stream.set(null);
  }
}`,
    guides: [
      {
        title: 'Reactive Hardware Streams & Context Cleanup',
        description:
          'This guide details how to build a robust photo capture interface with reactive camera permission checks, dynamic constraint adjustments, and automatic MediaStream resource cleanup when the host component is destroyed.',
        files: [
          {
            name: 'avatar-capture.component.ts',
            language: 'ts',
            content: `import { Component, inject, signal, ViewChild, ElementRef, type OnInit, type OnDestroy } from '@angular/core';
import { CameraService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-avatar-capture',
  templateUrl: './avatar-capture.component.html'
})
export class AvatarCaptureComponent implements OnInit, OnDestroy {
  private readonly cameraService = inject(CameraService);

  @ViewChild('videoEl') videoElement!: ElementRef<HTMLVideoElement>;

  protected readonly stream = signal<MediaStream | null>(null);
  protected readonly capturedImage = signal<string | null>(null);

  async enableCamera() {
    try {
      const mediaStream = await this.cameraService.startCamera({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });

      this.stream.set(mediaStream);

      if (this.videoElement) {
        this.videoElement.nativeElement.srcObject = mediaStream;
      }
    } catch (err) {
      console.error('Failed to access camera hardware:', err);
    }
  }

  disableCamera() {
    this.cameraService.stopCamera();
    this.stream.set(null);
    if (this.videoElement) {
      this.videoElement.nativeElement.srcObject = null;
    }
  }

  async capture() {
    if (!this.stream() || !this.videoElement) return;

    try {
      const video = this.videoElement.nativeElement;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);

      const photoBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png'),
      );
      if (!photoBlob) return;

      const url = URL.createObjectURL(photoBlob);
      this.capturedImage.set(url);

      this.disableCamera();
    } catch (err) {
      console.error('Failed to capture frame:', err);
    }
  }

  ngOnInit() {}

  ngOnDestroy() {
    this.disableCamera();
    if (this.capturedImage()) {
      URL.revokeObjectURL(this.capturedImage()!);
    }
  }
}`,
          },
          {
            name: 'avatar-capture.component.html',
            language: 'html',
            content: `<div class="flex flex-col items-center gap-6 p-8 bg-base-200/50 backdrop-blur-md rounded-3xl border border-border-subtle shadow-sm max-w-150">
  <h3 class="text-xl font-bold">Profile Photo Capture</h3>

  <div class="relative w-full aspect-video rounded-2xl overflow-hidden bg-black border border-border">
    <video #videoEl autoplay playsinline class="w-full h-full object-cover" [class.hidden]="!stream()"></video>

    @if (!stream()) {
      <div class="absolute inset-0 flex flex-col items-center justify-center text-text-muted gap-2">
        <span class="text-3xl">📷</span>
        <p>Camera is currently off</p>
      </div>
    }
  </div>

  <div class="flex gap-4 w-full">
    @if (!stream()) {
      <button class="btn btn-primary flex-1" (click)="enableCamera()">Start Camera</button>
    } @else {
      <button class="btn btn-warning flex-1" (click)="disableCamera()">Stop Camera</button>
      <button class="btn btn-success flex-1" (click)="capture()">Capture Photo</button>
    }
  </div>

  @if (capturedImage(); as img) {
    <div class="mt-4 flex flex-col items-center gap-2">
      <h4 class="font-bold text-sm">Preview:</h4>
      <img [src]="img" class="w-32 h-32 rounded-full object-cover border-4 border-primary shadow-lg" />
    </div>
  }
</div>`,
          },
        ],
      },
    ],
  },
  {
    id: 'clipboard',
    name: 'ClipboardService',
    symbolKind: 'service',
    description:
      'Provides a type-safe wrapper around the Clipboard API for reading from and writing to the system clipboard, with automatic permission verification.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    related: ['security/sensitive-clipboard', 'permissions'],
    notes: [
      'Requires clipboard-read / clipboard-write permissions.',
      'Must be called from a user gesture context.',
    ],
    category: 'storage-io',
    methods: [
      {
        name: 'writeText',
        signature: 'writeText(text: string, options?: ClipboardWriteOptions): Promise<void>',
        description: 'Writes the provided text string to the system clipboard.',
        returns: 'Promise<void>',
      },
      {
        name: 'readText',
        signature: 'readText(): Promise<string>',
        description:
          'Reads and resolves with the current plain-text content from the system clipboard.',
        returns: 'Promise<string>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { ClipboardService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-clipboard-demo',
  providers: [ClipboardService],
  template: \`<section><h2>ClipboardService</h2></section>\`,
})
export class ClipboardComponent {
  private clipboard = inject(ClipboardService);

  async copy(text: string) {
    await this.clipboard.writeText(text);
  }

  async paste() {
    const text = await this.clipboard.readText();
    console.log('Pasted:', text);
  }
}`,
    fnVersion: {
      name: 'injectClipboard',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'ClipboardRef',
      description: `Provides reactive clipboard access via signals. Accepts optional \`ClipboardOptions\` (\`copiedDuring\` ms reset timer defaulting to \`1500\`, \`legacy\` execCommand fallback defaulting to \`false\`, \`read\` copy/cut document listener defaulting to \`false\`, and \`injector\`). Tracks \`text\`, \`copied\`, \`error\`, \`busy\`, and \`isSupported\` without manual subscription management.`,
      fields: [
        {
          name: 'text',
          type: 'Signal<string | null>',
          description: 'Last text successfully read from or written to the clipboard, or null.',
        },
        {
          name: 'copied',
          type: 'Signal<boolean>',
          description:
            'True right after writeText() succeeds, automatically resetting to false after copiedDuring ms (default 1500).',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error message from read/write attempt, or null.',
        },
        {
          name: 'busy',
          type: 'Signal<boolean>',
          description: 'True when a read/write operation is in progress.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description:
            'True when Clipboard API (or legacy fallback in a browser) is available in the current environment.',
        },
        {
          name: 'writeText',
          type: '(value: string) => Promise<boolean>',
          description: 'Copies text to the clipboard and triggers the copied feedback timer.',
        },
        {
          name: 'readText',
          type: '() => Promise<string | null>',
          description: 'Reads plain text from the clipboard and updates the text signal.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectClipboard, type ClipboardOptions } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-copy-snippet',
  template: \`
    <button (click)="copyValue('npm i @angular-helpers/browser-web-apis')">
      @if (cb.copied()) {
        Copied!
      } @else if (cb.busy()) {
        Copying...
      } @else {
        Copy
      }
    </button>
  \`,
})
export class CopySnippetComponent {
  private readonly options: ClipboardOptions = {
    copiedDuring: 2000,
    legacy: true,
    read: true,
  };

  protected readonly cb = injectClipboard(this.options);

  async copyValue(value: string) {
    await this.cb.writeText(value);
  }
}`,
    },
  },
  {
    id: 'copy-button-directive',
    name: 'CopyButtonDirective',
    symbolKind: 'directive',
    apiName: '[copyButton]',
    description: `Standalone directive (\`[copyButton]\`, \`exportAs: "copyButton"\`) that copies text on click, toggles a reactive \`copied()\` signal and \`[data-copied="true"]\` host attribute for \`copiedDuring\` ms, supports optional legacy fallback, and announces copy results to screen readers via \`LiveAnnouncerService\`.`,
    scope: 'component',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓ (legacy fallback supported)',
    category: 'storage-io',
    notes: [
      'Imported from @angular-helpers/browser-web-apis or @angular-helpers/browser-web-apis/clipboard.',
      'Selector: [copyButton], exportAs: "copyButton". Sets host attribute [attr.data-copied]="true" while copied() is true.',
      'Announces copySuccessMessage or copyErrorMessage via LiveAnnouncerService for accessible feedback.',
      'SSR safe: click handler is a no-op outside browser environments and cleans up reset timers via DestroyRef.',
    ],
    inputs: [
      {
        name: 'copyText',
        type: 'string',
        defaultValue: "''",
        description: 'Plain text string written to the clipboard when the host element is clicked.',
      },
      {
        name: 'copySuccessMessage',
        type: 'string',
        defaultValue: "'Copied to clipboard'",
        description: 'Message announced via LiveAnnouncerService when copying succeeds.',
      },
      {
        name: 'copyErrorMessage',
        type: 'string',
        defaultValue: "'Failed to copy to clipboard'",
        description: 'Message announced via LiveAnnouncerService when copying fails.',
      },
      {
        name: 'copiedDuring',
        type: 'number',
        defaultValue: '1500',
        description: 'Duration in milliseconds before copied() resets to false.',
      },
      {
        name: 'legacy',
        type: 'boolean',
        defaultValue: 'false',
        description:
          'Enable document.execCommand("copy") fallback when navigator.clipboard is unavailable.',
      },
    ],
    outputs: [
      {
        name: 'copiedChange',
        type: 'boolean',
        description:
          'Emits true immediately after copying succeeds and false when the copiedDuring timer expires.',
      },
    ],
    methods: [
      {
        name: 'copied',
        signature: 'readonly copied: Signal<boolean>',
        description: 'Readonly signal indicating whether the copy action recently succeeded.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'onClick',
        signature: 'onClick(): Promise<void>',
        description:
          'Host click handler that copies copyText(), updates copied(), emits copiedChange, and announces status.',
        returns: 'Promise<void>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { CopyButtonDirective } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-install-badge',
  imports: [CopyButtonDirective],
  template: \`
    <button
      type="button"
      copyButton
      #copyBtn="copyButton"
      [copyText]="installCommand"
      [copiedDuring]="2000"
      [legacy]="true"
      copySuccessMessage="Install command copied"
      (copiedChange)="onCopiedChange($event)"
    >
      {{ copyBtn.copied() ? 'Copied!' : 'Copy command' }}
    </button>
  \`,
})
export class InstallBadgeComponent {
  readonly installCommand = 'pnpm add @angular-helpers/browser-web-apis';

  onCopiedChange(copied: boolean): void {
    console.log('Copied state:', copied);
  }
}`,
  },
  {
    id: 'geolocation',
    name: 'GeolocationService',
    symbolKind: 'service',
    description:
      'Wraps the Geolocation API with typed Promises and Observables. Supports one-time position queries and continuous position watching with automatic cleanup.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Requires geolocation permission.',
      'Use watchPosition() Observable — it auto-unsubscribes via DestroyRef.',
    ],
    category: 'media-device',
    methods: [
      {
        name: 'getCurrentPosition',
        signature: 'getCurrentPosition(options?: PositionOptions): Promise<GeolocationPosition>',
        description:
          "Resolves once with the device's current geographic position using optional PositionOptions.",
        returns: 'Promise<GeolocationPosition>',
      },
      {
        name: 'watchPosition',
        signature: 'watchPosition(options?: PositionOptions): Observable<GeolocationPosition>',
        description:
          'Returns an Observable that continuously emits GeolocationPosition updates and clears the watch on unsubscribe.',
        returns: 'Observable<GeolocationPosition>',
      },
      {
        name: 'clearWatch',
        signature: 'clearWatch(watchId: number): void',
        description: 'Stops an active native geolocation watcher by its numeric watchId.',
        returns: 'void',
      },
      {
        name: 'getNativeGeolocation',
        signature: 'getNativeGeolocation(): Geolocation',
        description: 'Returns the underlying native navigator.geolocation object.',
        returns: 'Geolocation',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { GeolocationService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-geolocation-demo',
  providers: [GeolocationService],
  template: \`<section><h2>GeolocationService</h2></section>\`,
})
export class MapComponent {
  private geo = inject(GeolocationService);
  position = signal<GeolocationPosition | null>(null);

  async getOnce() {
    const pos = await this.geo.getCurrentPosition({ enableHighAccuracy: true });
    this.position.set(pos);
  }

  startTracking() {
    this.geo.watchPosition().subscribe(pos => this.position.set(pos));
  }
}`,
    fnVersion: {
      name: 'injectGeolocation',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'GeolocationRef',
      description:
        'Provides reactive geolocation via signals. Tracks position, errors, and watch state with automatic cleanup on component destroy.',
      fields: [
        {
          name: 'position',
          type: 'Signal<GeolocationPosition | null>',
          description: 'Current geolocation position or null.',
        },
        {
          name: 'error',
          type: 'Signal<GeolocationPositionError | null>',
          description: 'Last error from geolocation API.',
        },
        {
          name: 'watching',
          type: 'Signal<boolean>',
          description: 'True when actively watching position updates.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when Geolocation API is available.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectGeolocation } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-geolocation-fn-demo',
  template: \`<p>Lat: {{ geo.position()?.coords.latitude }}</p>\`,
})
export class MapComponent {
  protected geo = injectGeolocation({ watch: true });

}`,
    },
  },
  {
    id: 'media-devices',
    name: 'MediaDevicesService',
    symbolKind: 'service',
    description:
      'Enumerates and manages media input/output devices (cameras, microphones, speakers). Provides reactive device change detection.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: ['Device labels are only available after permission is granted.'],
    category: 'media-device',
    methods: [
      {
        name: 'getDevices',
        signature: 'getDevices(): Promise<MediaDeviceInfo[]>',
        description: 'Enumerates and resolves with all available media input and output devices.',
        returns: 'Promise<MediaDeviceInfo[]>',
      },
      {
        name: 'getUserMedia',
        signature: 'getUserMedia(constraints?: MediaStreamConstraints): Promise<MediaStream>',
        description:
          'Requests a camera and/or microphone MediaStream matching the provided MediaStreamConstraints.',
        returns: 'Promise<MediaStream>',
      },
      {
        name: 'getDisplayMedia',
        signature: 'getDisplayMedia(constraints?: DisplayMediaConstraints): Promise<MediaStream>',
        description: 'Prompts the user to capture a screen, window, or tab as a MediaStream.',
        returns: 'Promise<MediaStream>',
      },
      {
        name: 'watchDeviceChanges',
        signature: 'watchDeviceChanges(): Observable<MediaDeviceInfo[]>',
        description:
          'Returns an Observable that emits updated MediaDeviceInfo[] lists whenever devices are connected or disconnected.',
        returns: 'Observable<MediaDeviceInfo[]>',
      },
      {
        name: 'getVideoInputDevices',
        signature: 'getVideoInputDevices(): Promise<MediaDeviceInfo[]>',
        description: 'Enumerates and resolves with all available video input devices.',
        returns: 'Promise<MediaDeviceInfo[]>',
      },
      {
        name: 'getAudioInputDevices',
        signature: 'getAudioInputDevices(): Promise<MediaDeviceInfo[]>',
        description: 'Enumerates and resolves with all available audio input (microphone) devices.',
        returns: 'Promise<MediaDeviceInfo[]>',
      },
      {
        name: 'getAudioOutputDevices',
        signature: 'getAudioOutputDevices(): Promise<MediaDeviceInfo[]>',
        description: 'Enumerates and resolves with all available audio output (speaker) devices.',
        returns: 'Promise<MediaDeviceInfo[]>',
      },
      {
        name: 'getNativeMediaDevices',
        signature: 'getNativeMediaDevices(): MediaDevices',
        description: 'Returns the underlying native navigator.mediaDevices object.',
        returns: 'MediaDevices',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { MediaDevicesService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-media-devices-demo',
  providers: [MediaDevicesService],
  template: \`<section><h2>MediaDevicesService</h2></section>\`,
})
export class DeviceSelectorComponent {
  private devices = inject(MediaDevicesService);
  cameras = signal<MediaDeviceInfo[]>([]);

  async ngOnInit() {
    this.cameras.set(await this.devices.getVideoInputDevices());
  }
}`,
  },
  {
    id: 'notification',
    name: 'NotificationService',
    symbolKind: 'service',
    description:
      'Manages browser push notifications — requesting permissions and displaying notifications with typed options.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari partial · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Safari has limited support for the Notifications API.',
      'User must explicitly grant permission.',
    ],
    category: 'system',
    methods: [
      {
        name: 'requestNotificationPermission',
        signature: 'requestNotificationPermission(): Promise<NotificationPermission>',
        description:
          'Requests user permission to display desktop notifications and resolves with the resulting NotificationPermission.',
        returns: 'Promise<NotificationPermission>',
      },
      {
        name: 'showNotification',
        signature:
          'showNotification(title: string, options?: NotificationOptions): Promise<Notification>',
        description:
          'Displays a browser notification with the given title and optional NotificationOptions.',
        returns: 'Promise<Notification>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { NotificationService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-notification-demo',
  providers: [NotificationService],
  template: \`<section><h2>NotificationService</h2></section>\`,
})
export class AlertComponent {
  private notifications = inject(NotificationService);

  async notify() {
    if (this.notifications.permission !== 'granted') {
      await this.notifications.requestNotificationPermission();
    }
    await this.notifications.showNotification('Hello!', {
      body: 'This is a notification from Angular',
    });
  }
}`,
  },
  {
    id: 'permissions',
    name: 'PermissionsService',
    symbolKind: 'service',
    description:
      'Centralizes browser permission queries. Used internally by other services and directly available for custom permission checks.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari partial · Edge ✓',
    ssrSupport: 'browser-only',
    notes: ['Some permissions are not queryable in all browsers (e.g. clipboard in Firefox).'],
    category: 'security',
    methods: [
      {
        name: 'query',
        signature: 'query(descriptor: PermissionDescriptor): Promise<PermissionStatus>',
        description:
          'Queries the browser Permissions API for the current PermissionStatus of the given descriptor.',
        returns: 'Promise<PermissionStatus>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { PermissionsService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-permissions-demo',
  providers: [PermissionsService],
  template: \`<section><h2>PermissionsService</h2></section>\`,
})
export class PermissionCheckComponent {
  private permissions = inject(PermissionsService);

  async checkCamera() {
    const status = await this.permissions.query({ name: 'camera' });
    console.log('Camera permission:', status.state);
  }
}`,
  },
  {
    id: 'web-share',
    name: 'WebShareService',
    symbolKind: 'service',
    description:
      'Wraps the Web Share API to trigger the native device share sheet. Supports sharing URLs, text, and files.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox partial · Safari ✓ · Edge ✓ (mobile focused)',
    ssrSupport: 'browser-only',
    notes: ['Requires a user gesture to trigger.', 'File sharing support varies by browser.'],
    category: 'system',
    methods: [
      {
        name: 'share',
        signature: 'share(data: ShareData): Promise<ShareResult>',
        description:
          'Invokes the native Web Share dialog with the provided ShareData and resolves with a ShareResult.',
        returns: 'Promise<ShareResult>',
      },
      {
        name: 'canShare',
        signature: 'canShare(): boolean',
        description: 'Returns true when the browser supports the Web Share API (navigator.share).',
        returns: 'boolean',
      },
      {
        name: 'canShareFiles',
        signature: 'canShareFiles(): boolean',
        description: 'Returns true when the browser supports sharing files via navigator.canShare.',
        returns: 'boolean',
      },
      {
        name: 'getNativeShare',
        signature: "getNativeShare(): Navigator['share']",
        description: 'Returns the underlying native navigator.share function.',
        returns: "Navigator['share']",
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { WebShareService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-web-share-demo',
  providers: [WebShareService],
  template: \`<section><h2>WebShareService</h2></section>\`,
})
export class ShareButtonComponent {
  private share = inject(WebShareService);

  async shareLink() {
    if (!this.share.canShare()) return;
    await this.share.share({
      title: 'Angular Helpers',
      text: 'Check out this library!',
      url: 'https://github.com/angular-helpers',
    });
  }
}`,
  },
  {
    id: 'web-socket',
    name: 'WebSocketService',
    symbolKind: 'service',
    description:
      'Manages WebSocket connections with automatic reconnection, heartbeat support, binary/string raw payloads, default-on outbound send buffering, and typed message streams via Observables.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Supports automatic reconnection with exponential backoff and configurable retries.',
      'Heartbeat keeps idle connections alive.',
      'Outbound send buffering is enabled by default (useBuffer: true, maxBufferSize: 100, bufferOverflowPolicy: "drop-oldest" | "drop-newest" | "throw") and flushes queued send() / sendRaw() payloads in FIFO order on open.',
      'Monitor queued outbound payloads reactively with client.bufferedCount: Signal<number>; set useBuffer: false to throw immediately when sending while disconnected.',
    ],
    category: 'network',
    methods: [
      {
        name: 'createClient',
        signature: 'createClient(config: WebSocketClientConfig): WebSocketClient',
        description: `Create a new WebSocket client. The client owns one connection and is the recommended
surface for all interactions (status signal, request/response, reconnect, etc.).

The returned client is automatically disposed when the host injector is destroyed.`,
        returns: 'WebSocketClient',
      },
      {
        name: 'disposeAll',
        signature: 'disposeAll(): void',
        description: `Dispose every client created via \`createClient()\` (also called automatically on destroy).`,
        returns: 'void',
      },
    ],
    example: `import { Component, effect, inject } from '@angular/core';
import {
  WebSocketService,
  type WebSocketClientConfig,
  type WebSocketRawPayload,
} from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-web-socket-demo',
  providers: [WebSocketService],
  template: \`<section><h2>WebSocketService</h2></section>\`,
})
export class ChatComponent {
  private ws = inject(WebSocketService);

  connect() {
    const config: WebSocketClientConfig = {
      url: 'wss://api.example.com/ws',
      reconnectInterval: 3000,
      maxReconnectAttempts: 5,
      useBuffer: true,
      maxBufferSize: 100,
      bufferOverflowPolicy: 'drop-oldest',
    };
    const client = this.ws.createClient(config);
    effect(() => {
      console.log('Status:', client.status().state, 'Queued:', client.bufferedCount());
    });
    const binaryFrame: WebSocketRawPayload = new Uint8Array([1, 2, 3, 4]);
    client.sendRaw(binaryFrame);
    client.messagesByType<string>('chat').subscribe((msg) => console.log(msg));
  }
}`,
  },
  {
    id: 'web-storage',
    name: 'WebStorageService',
    symbolKind: 'service',
    description: `Type-safe wrapper for localStorage and sessionStorage with unified \`local\` and \`session\` namespaces, JSON serialization, optional key prefixing, and reactive change detection via Observables.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      `Use \`storage.local\` and \`storage.session\` namespaces for all read, write, watch, and clear operations.`,
      'SecurityError-safe in Safari private mode and sandboxed iframes.',
      'Values are auto-serialized with JSON.stringify.',
    ],
    category: 'storage-io',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description: 'Returns true if either local or session storage is usable.',
        returns: 'boolean',
      },
      {
        name: 'getStorageEvents',
        signature: 'getStorageEvents(): Observable<StorageEvent>',
        description: 'Stream of every storage mutation observed in this tab or other tabs.',
        returns: 'Observable<StorageEvent>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { WebStorageService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-web-storage-demo',
  providers: [WebStorageService],
  template: \`<section><h2>WebStorageService</h2></section>\`,
})
export class PreferencesComponent {
  private storage = inject(WebStorageService);

  saveTheme(theme: string) {
    this.storage.local.set('theme', theme, { prefix: 'app' });
  }

  loadTheme(): string {
    return this.storage.local.get<string>('theme', 'light', { prefix: 'app' }) ?? 'light';
  }

  saveDraft(draft: string) {
    this.storage.session.set('draft', draft, { prefix: 'app' });
  }
}`,
    fnVersion: {
      name: 'injectWebStorage',
      importPath: '@angular-helpers/browser-web-apis/storage',
      returnType: 'WebStorageRef',
      description: `Signal-first, SSR-safe wrapper around \`localStorage\` or \`sessionStorage\`. Tracks \`isSupported\` and \`lastEvent\` signals, listens to cross-tab \`storage\` events with automatic \`DestroyRef\` cleanup, and degrades gracefully on \`SecurityError\`.`,
      fields: [
        {
          name: 'area',
          type: 'StorageArea',
          description: `Target storage area (\`'localStorage'\` or \`'sessionStorage'\`).`,
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when the target Web Storage area is available and writable.',
        },
        {
          name: 'lastEvent',
          type: 'Signal<StorageEvent | null>',
          description: 'Most recent mutation observed in this tab or via cross-tab storage events.',
        },
        {
          name: 'set',
          type: '<T>(key: string, value: T, opts?: StorageOptions) => boolean',
          description: 'Serializes and stores a value under the key.',
        },
        {
          name: 'get',
          type: '<T>(key: string, defaultValue?: T | null, opts?: StorageOptions) => T | null',
          description: 'Reads and deserializes a stored value.',
        },
        {
          name: 'remove',
          type: '(key: string, opts?: StorageOptions) => boolean',
          description: 'Removes a key from storage.',
        },
        {
          name: 'clear',
          type: '(opts?: StorageOptions) => boolean',
          description: 'Clears all keys (or keys matching the configured prefix).',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectWebStorage } from '@angular-helpers/browser-web-apis/storage';

@Component({
  selector: 'app-theme-storage',
  template: \`
    <button (click)="saveTheme('dark')">Dark</button>
    <p>Supported: {{ storage.isSupported() }}</p>
  \`,
})
export class ThemeStorageComponent {
  protected readonly storage = injectWebStorage({ prefix: 'app:' });

  saveTheme(theme: string): void {
    this.storage.set('theme', theme);
  }
}`,
    },
  },
  {
    id: 'web-worker',
    name: 'WebWorkerService',
    symbolKind: 'service',
    description:
      'Manages Web Worker lifecycle — creation, typed message passing, status tracking, and cleanup — with an Observable-based API.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    related: ['core/worker-pool', 'core/is-transferable', 'worker-http/backend'],
    notes: [
      'Worker scripts must be served from the same origin.',
      'Workers are auto-terminated on component destroy via DestroyRef.',
    ],
    category: 'worker-compute',
    methods: [
      {
        name: 'createWorker',
        signature: 'createWorker(name: string, scriptUrl: string): Observable<WorkerStatus>',
        description: `Create a worker. Idempotent: calling twice with the same name returns the
existing entry without recreating the worker.

Returns an \`Observable<WorkerStatus>\` for backward compatibility. Prefer
 for new code.`,
        returns: 'Observable<WorkerStatus>',
      },
      {
        name: 'createWorkerSignal',
        signature: 'createWorkerSignal(name: string, scriptUrl: string): Signal<WorkerStatus>',
        description: `Create a worker (signal-first). Returns the status signal; status is also
accessible later via .`,
        returns: 'Signal<WorkerStatus>',
      },
      {
        name: 'terminateWorker',
        signature: 'terminateWorker(name: string): void',
        description:
          'Terminates a single managed Web Worker by name and cleans up its streams and status.',
        returns: 'void',
      },
      {
        name: 'terminateAllWorkers',
        signature: 'terminateAllWorkers(): void',
        description: 'Terminates all managed Web Workers and clears internal registries.',
        returns: 'void',
      },
      {
        name: 'postMessage',
        signature: 'postMessage(workerName: string, task: WorkerTask): void',
        description: 'Send a fire-and-forget message. Use  when you need a reply.',
        returns: 'void',
      },
      {
        name: 'request',
        signature:
          'request(workerName: string, type: string, data: TReq, opts?: WorkerRequestOptions): Promise<TRes>',
        description: `Send a message and await a correlated response. The worker MUST send back a
message containing \`correlationId\` matching the request id.

\`\`\`ts
const result = await ws.request<{ ok: boolean }>('worker', 'compute', { n: 1 });
\`\`\``,
        returns: 'Promise<TRes>',
      },
      {
        name: 'getMessages',
        signature: 'getMessages(workerName: string): Observable<WorkerMessage<T>>',
        description: 'Returns an Observable of all messages emitted by the named Web Worker.',
        returns: 'Observable<WorkerMessage<T>>',
      },
      {
        name: 'getMessagesByType',
        signature:
          'getMessagesByType(workerName: string, type: string): Observable<WorkerMessage<T>>',
        description:
          'Returns an Observable of messages from the named Web Worker filtered by message type.',
        returns: 'Observable<WorkerMessage<T>>',
      },
      {
        name: 'getStatus',
        signature: 'getStatus(workerName: string): Observable<WorkerStatus>',
        description:
          'Returns an Observable emitting lifecycle status transitions for the named Web Worker.',
        returns: 'Observable<WorkerStatus>',
        deprecated: {
          message:
            'Use `getStatusSignal` instead. Kept as an Observable for backward compatibility.',
          replacement: 'getStatusSignal',
        },
      },
      {
        name: 'getStatusSignal',
        signature: 'getStatusSignal(workerName: string): Signal<WorkerStatus>',
        description:
          "Returns a reactive Angular Signal<WorkerStatus> tracking the named Web Worker's status.",
        returns: 'Signal<WorkerStatus>',
      },
      {
        name: 'getCurrentStatus',
        signature: 'getCurrentStatus(workerName: string): WorkerStatus | undefined',
        description:
          'Synchronously returns the current WorkerStatus of the named Web Worker, or undefined if not found.',
        returns: 'WorkerStatus | undefined',
      },
      {
        name: 'getAllStatuses',
        signature: 'getAllStatuses(): Map<string, WorkerStatus>',
        description: 'Returns a Map of all managed worker names to their current WorkerStatus.',
        returns: 'Map<string, WorkerStatus>',
      },
      {
        name: 'isWorkerRunning',
        signature: 'isWorkerRunning(workerName: string): boolean',
        description: 'Returns true if the named Web Worker exists and is currently running.',
        returns: 'boolean',
      },
      {
        name: 'getNativeWorker',
        signature: 'getNativeWorker(name: string): Worker | undefined',
        description:
          'Returns the underlying native Worker instance for the given name, or undefined if not found.',
        returns: 'Worker | undefined',
      },
      {
        name: 'getAllWorkers',
        signature: 'getAllWorkers(): Map<string, Worker>',
        description: 'Returns a Map of all active worker names to their native Worker instances.',
        returns: 'Map<string, Worker>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { WebWorkerService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-web-worker-demo',
  providers: [WebWorkerService],
  template: \`<section><h2>WebWorkerService</h2></section>\`,
})
export class ProcessingComponent {
  private workerService = inject(WebWorkerService);

  process(data: unknown[]) {
    this.workerService.createWorker('processor', '/assets/workers/processor.js')
      .subscribe(status => console.log('Worker status:', status));

    this.workerService.getMessages<unknown[]>('processor')
      .subscribe(msg => console.log('Result:', msg.data));

    this.workerService.postMessage('processor', {
      id: crypto.randomUUID(),
      type: 'process',
      data,
    });
  }
}`,
  },
  {
    id: 'intersection-observer',
    name: 'IntersectionObserverService',
    symbolKind: 'service',
    apiName: 'Intersection Observer',
    description:
      'Wraps the IntersectionObserver API with an Observable-based interface. Detects when elements enter or leave the viewport with configurable thresholds and root margins.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    related: ['resize-observer', 'mutation-observer', 'page-visibility'],
    notes: [
      'Automatically disconnects when the component is destroyed via DestroyRef.',
      'Use observeVisibility() for a simple boolean stream.',
    ],
    category: 'observer',
    methods: [
      {
        name: 'observe',
        signature:
          'observe(element: Element, options: IntersectionObserverOptions): Observable<IntersectionObserverEntry[]>',
        description:
          'Observes an element with IntersectionObserver and emits IntersectionObserverEntry[] on intersection changes.',
        returns: 'Observable<IntersectionObserverEntry[]>',
      },
      {
        name: 'observeVisibility',
        signature:
          'observeVisibility(element: Element, options: IntersectionObserverOptions): Observable<boolean>',
        description:
          'Observes an element and emits a boolean indicating whether it is currently intersecting the viewport.',
        returns: 'Observable<boolean>',
      },
    ],
    example: `import { Component, inject, signal, ElementRef } from '@angular/core';
import { IntersectionObserverService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-intersection-observer-demo',
  providers: [IntersectionObserverService],
  template: \`<section><h2>IntersectionObserverService</h2></section>\`,
})
export class LazyImageComponent {
  private io = inject(IntersectionObserverService);
  private el = inject(ElementRef);
  isVisible = signal(false);

  ngAfterViewInit() {
    this.io.observeVisibility(this.el.nativeElement, { threshold: 0.5 })
      .subscribe(visible => this.isVisible.set(visible));
  }
}`,
    fnVersion: {
      name: 'injectIntersectionObserver',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'IntersectionRef',
      description:
        'Observes when an element enters or leaves the viewport. Returns reactive signals updated automatically — no subscriptions, no teardown code needed.',
      fields: [
        {
          name: 'isIntersecting',
          type: 'Signal<boolean>',
          description: 'True while the element intersects the viewport at the given threshold.',
        },
        {
          name: 'isVisible',
          type: 'Signal<boolean>',
          description: 'Alias for isIntersecting — convenient for template bindings.',
        },
      ],
      example: `import { Component, inject, ElementRef } from '@angular/core';
import { injectIntersectionObserver } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-intersection-observer-fn-demo',
  template: \`<p>@if (io.isVisible()) { ... }</p>\`,
})
export class LazyCardComponent {
  private el = inject(ElementRef);
  protected io = injectIntersectionObserver(this.el, { threshold: 0.25 });

}`,
    },
  },
  {
    id: 'resize-observer',
    name: 'ResizeObserverService',
    symbolKind: 'service',
    apiName: 'Resize Observer',
    description:
      'Wraps the ResizeObserver API. Emits element size information whenever the observed element changes dimensions.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    related: ['intersection-observer', 'mutation-observer', 'inject-element-bounding'],
    notes: ['Automatically disconnects on component destroy.'],
    category: 'observer',
    methods: [
      {
        name: 'observe',
        signature:
          'observe(element: Element, options: ResizeObserverOptions): Observable<ResizeObserverEntry[]>',
        description:
          'Observes an element with ResizeObserver and emits ResizeObserverEntry[] on size changes.',
        returns: 'Observable<ResizeObserverEntry[]>',
      },
      {
        name: 'observeSize',
        signature:
          'observeSize(element: Element, options: ResizeObserverOptions): Observable<ElementSize>',
        description:
          'Observes an element and emits its updated width and height as an ElementSize object.',
        returns: 'Observable<ElementSize>',
      },
    ],
    example: `import { Component, inject, signal, ElementRef } from '@angular/core';
import { ResizeObserverService, type ElementSize } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-resize-observer-demo',
  providers: [ResizeObserverService],
  template: \`<section><h2>ResizeObserverService</h2></section>\`,
})
export class ResponsiveComponent {
  private ro = inject(ResizeObserverService);
  private el = inject(ElementRef);
  size = signal<ElementSize | null>(null);

  ngAfterViewInit() {
    this.ro.observeSize(this.el.nativeElement)
      .subscribe(s => this.size.set(s));
  }
}`,
    fnVersion: {
      name: 'injectResizeObserver',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'ResizeRef',
      description:
        "Reactively tracks an element's dimensions. Returns signals for width, height, and box sizes that update on every resize — no subscriptions or cleanup needed.",
      fields: [
        {
          name: 'width',
          type: 'Signal<number>',
          description: 'Content-box width in pixels.',
        },
        {
          name: 'height',
          type: 'Signal<number>',
          description: 'Content-box height in pixels.',
        },
        {
          name: 'inlineSize',
          type: 'Signal<number>',
          description: 'Border-box inline size (logical width).',
        },
        {
          name: 'blockSize',
          type: 'Signal<number>',
          description: 'Border-box block size (logical height).',
        },
        {
          name: 'size',
          type: 'Signal<ElementSize | null>',
          description: 'Full size snapshot; null before first observation.',
        },
      ],
      example: `import { Component, inject, ElementRef } from '@angular/core';
import { injectResizeObserver } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-resize-observer-fn-demo',
  template: \`<p>{{ ro.width() }}px × {{ ro.height() }}px</p>\`,
})
export class ResponsiveComponent {
  private el = inject(ElementRef);
  protected ro = injectResizeObserver(this.el);

}`,
    },
  },
  {
    id: 'page-visibility',
    name: 'PageVisibilityService',
    symbolKind: 'service',
    apiName: 'Page Visibility',
    description:
      'Tracks document visibility state using the Page Visibility API. Useful for pausing background tasks when the tab is hidden.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Automatically cleans up the event listener on component destroy.',
      'Use watchVisibility() for a simple boolean stream.',
    ],
    category: 'system',
    methods: [
      {
        name: 'watch',
        signature: 'watch(): Observable<VisibilityState>',
        description:
          "Emits the document's VisibilityState ('visible' or 'hidden') whenever page visibility changes.",
        returns: 'Observable<VisibilityState>',
      },
      {
        name: 'watchVisibility',
        signature: 'watchVisibility(): Observable<boolean>',
        description: 'Emits true when the page is visible and false when hidden.',
        returns: 'Observable<boolean>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { PageVisibilityService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-page-visibility-demo',
  providers: [PageVisibilityService],
  template: \`<section><h2>PageVisibilityService</h2></section>\`,
})
export class VideoComponent {
  private visibility = inject(PageVisibilityService);

  ngOnInit() {
    this.visibility.watch().subscribe(state => {
      if (state === 'hidden') this.pauseVideo();
      else this.resumeVideo();
    });
  }

  private pauseVideo() {
    console.log('Video paused');
  }

  private resumeVideo() {
    console.log('Video resumed');
  }
}`,
    fnVersion: {
      name: 'injectPageVisibility',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'PageVisibilityRef',
      description:
        'Tracks document visibility as reactive signals. Initialises immediately from document.visibilityState and updates whenever the user switches tabs.',
      fields: [
        {
          name: 'state',
          type: "Signal<'visible' | 'hidden' | 'prerender'>",
          description: 'Current visibility state of the document.',
        },
        {
          name: 'isVisible',
          type: 'Signal<boolean>',
          description: 'True while the tab is in the foreground.',
        },
        {
          name: 'isHidden',
          type: 'Signal<boolean>',
          description: 'True while the tab is in the background.',
        },
      ],
      example: `import { Component, effect } from '@angular/core';
import { injectPageVisibility } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-page-visibility-fn-demo',
  template: \`<p>@if (vis.isHidden()) { pause video }</p>\`,
})
export class VideoComponent {
  protected vis = injectPageVisibility();

  // Or drive an effect:
  constructor() {
    effect(() => {
      if (this.vis.isHidden()) this.pauseVideo();
      else this.resumeVideo();
    });
  }
}`,
    },
  },
  {
    id: 'broadcast-channel',
    name: 'BroadcastChannelService',
    symbolKind: 'service',
    description:
      'Provides Observable-based inter-tab and inter-context communication via the BroadcastChannel API. Channels are auto-closed on component destroy.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Channels are closed automatically when the service is destroyed.',
      'Messages sent to a channel are not received by the sender itself.',
    ],
    category: 'network',
    methods: [
      {
        name: 'open',
        signature: 'open(name: string): Observable<T>',
        description:
          'Opens (or reuses) a named BroadcastChannel and returns an Observable of messages received from other contexts.',
        returns: 'Observable<T>',
      },
      {
        name: 'post',
        signature: 'post(name: string, data: T): void',
        description:
          'Broadcasts a message payload to all other browsing contexts subscribed to the named channel.',
        returns: 'void',
      },
      {
        name: 'close',
        signature: 'close(name: string): void',
        description: 'Closes the named BroadcastChannel and completes its message stream.',
        returns: 'void',
      },
      {
        name: 'closeAll',
        signature: 'closeAll(): void',
        description: 'Closes all open BroadcastChannel instances managed by the service.',
        returns: 'void',
      },
      {
        name: 'getOpenChannels',
        signature: 'getOpenChannels(): string[]',
        description: 'Returns the list of currently open BroadcastChannel names.',
        returns: 'string[]',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { BroadcastChannelService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-broadcast-channel-demo',
  providers: [BroadcastChannelService],
  template: \`<section><h2>BroadcastChannelService</h2></section>\`,
})
export class SyncComponent {
  private bc = inject(BroadcastChannelService);

  ngOnInit() {
    this.bc.open<string>('app-sync').subscribe(msg => {
      console.log('Cross-tab message:', msg);
    });
  }

  broadcast(value: string) {
    this.bc.post('app-sync', value);
  }
}`,
  },
  {
    id: 'network-information',
    name: 'NetworkInformationService',
    symbolKind: 'service',
    apiName: 'Network Information',
    description:
      'Provides access to the Network Information API. Reports online status, connection type, effective type, downlink speed, and round-trip time.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox partial · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    related: ['inject-network-information-resource', 'storage/offline-sync'],
    notes: [
      'Connection type details (type, effectiveType, rtt) are only available in Chrome/Edge.',
      'navigator.onLine is universally available; extended info is optional.',
    ],
    category: 'network',
    methods: [
      {
        name: 'getSnapshot',
        signature: 'getSnapshot(): NetworkInformation',
        description:
          'Returns a point-in-time NetworkInformation snapshot of connection type, downlink, RTT, and save-data status.',
        returns: 'NetworkInformation',
      },
      {
        name: 'watch',
        signature: 'watch(): Observable<NetworkInformation>',
        description:
          "Emits updated NetworkInformation snapshots whenever the browser's network connection properties change.",
        returns: 'Observable<NetworkInformation>',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { NetworkInformationService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-network-information-demo',
  providers: [NetworkInformationService],
  template: \`<section><h2>NetworkInformationService</h2></section>\`,
})
export class OfflineBannerComponent {
  private network = inject(NetworkInformationService);
  isOnline = signal(true);

  ngOnInit() {
    this.network.watch().subscribe(info => {
      this.isOnline.set(info.online);
    });
  }
}`,
    fnVersion: {
      name: 'injectNetworkInformation',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'NetworkInformationRef',
      description:
        'Provides network state as reactive signals. Updates automatically on online/offline events and connection changes without any subscription management.',
      fields: [
        {
          name: 'online',
          type: 'Signal<boolean>',
          description: 'True when the browser has network connectivity.',
        },
        {
          name: 'effectiveType',
          type: "Signal<'slow-2g' | '2g' | '3g' | '4g' | undefined>",
          description: 'Estimated connection quality (Chromium-only).',
        },
        {
          name: 'downlink',
          type: 'Signal<number | undefined>',
          description: 'Estimated downlink bandwidth in Mbps.',
        },
        {
          name: 'rtt',
          type: 'Signal<number | undefined>',
          description: 'Estimated round-trip time in milliseconds.',
        },
        {
          name: 'snapshot',
          type: 'Signal<NetworkInformation>',
          description: 'Full network state snapshot signal.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectNetworkInformation } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-network-information-fn-demo',
  template: \`<p>@if (!net.online()) { <offline-banner /> }</p>\`,
})
export class OfflineBannerComponent {
  protected net = injectNetworkInformation();

}`,
    },
  },
  {
    id: 'screen-wake-lock',
    name: 'ScreenWakeLockService',
    symbolKind: 'service',
    description:
      'Prevents the device screen from dimming or locking via the Screen Wake Lock API. Automatically re-acquires the lock when the tab becomes visible again.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✗ · Safari ✓ (16.4+) · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Requires a secure context (HTTPS).',
      'The lock is released automatically when the tab is hidden and re-acquired on visibility.',
      'Call release() when the lock is no longer needed.',
    ],
    category: 'system',
    methods: [
      {
        name: 'request',
        signature: 'request(type: WakeLockType): Promise<WakeLockStatus>',
        description:
          "Requests a screen wake lock of the specified type (default 'screen') and resolves with its WakeLockStatus.",
        returns: 'Promise<WakeLockStatus>',
      },
      {
        name: 'release',
        signature: 'release(): Promise<void>',
        description: 'Releases the currently held screen wake lock if active.',
        returns: 'Promise<void>',
      },
      {
        name: 'watchStatus',
        signature: 'watchStatus(): Observable<WakeLockStatus>',
        description:
          'Returns an Observable emitting WakeLockStatus updates as the wake lock is acquired or released.',
        returns: 'Observable<WakeLockStatus>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { ScreenWakeLockService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-screen-wake-lock-demo',
  providers: [ScreenWakeLockService],
  template: \`<section><h2>ScreenWakeLockService</h2></section>\`,
})
export class PresentationComponent {
  private wakeLock = inject(ScreenWakeLockService);

  async keepScreenOn() {
    try {
      await this.wakeLock.request();
    } catch (e) {
      console.warn('Wake lock not available:', e);
    }
  }

  async releaseScreen() {
    await this.wakeLock.release();
  }
}`,
    fnVersion: {
      name: 'injectWakeLock',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'WakeLockRef',
      description:
        'Provides reactive screen wake lock control via signals. Tracks active state, errors, and API support with automatic cleanup on component destroy.',
      fields: [
        {
          name: 'active',
          type: 'Signal<boolean>',
          description: 'True when wake lock is currently held.',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error from wake lock operations.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when Screen Wake Lock API is available.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectWakeLock } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-screen-wake-lock-fn-demo',
  template: \`<section><h2>injectWakeLock</h2></section>\`,
})
export class PresentationComponent {
  protected wakeLock = injectWakeLock();

  async toggle() {
    if (this.wakeLock.active()) {
      await this.wakeLock.release();
    } else {
      await this.wakeLock.request();
    }
  }
}`,
    },
  },
  {
    id: 'screen-orientation',
    name: 'ScreenOrientationService',
    symbolKind: 'service',
    apiName: 'Screen Orientation',
    description:
      'Reads and watches the screen orientation type and angle. Supports programmatic orientation locking for mobile applications.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari partial · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Orientation locking (lock()) requires fullscreen and is not supported in all browsers.',
      'getSnapshot() always returns a safe default on unsupported browsers.',
    ],
    category: 'system',
    methods: [
      {
        name: 'getSnapshot',
        signature: 'getSnapshot(): OrientationInfo',
        description: 'Returns the current OrientationInfo (type and angle) of the screen.',
        returns: 'OrientationInfo',
      },
      {
        name: 'watch',
        signature: 'watch(): Observable<OrientationInfo>',
        description: 'Emits updated OrientationInfo whenever the screen orientation changes.',
        returns: 'Observable<OrientationInfo>',
      },
      {
        name: 'lock',
        signature: 'lock(orientation: OrientationLockType): Promise<void>',
        description: 'Locks the screen to the specified OrientationLockType.',
        returns: 'Promise<void>',
      },
      {
        name: 'unlock',
        signature: 'unlock(): void',
        description: 'Unlocks the screen orientation so it can rotate freely again.',
        returns: 'void',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { ScreenOrientationService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-screen-orientation-demo',
  providers: [ScreenOrientationService],
  template: \`<section><h2>ScreenOrientationService</h2></section>\`,
})
export class MobileComponent {
  private orientation = inject(ScreenOrientationService);
  currentOrientation = signal<string>('portrait-primary');

  ngOnInit() {
    this.orientation.watch().subscribe(info => {
      this.currentOrientation.set(info.type);
    });
  }

  async lockLandscape() {
    await this.orientation.lock('landscape');
  }
}`,
    fnVersion: {
      name: 'injectScreenOrientation',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'ScreenOrientationRef',
      description:
        'Exposes screen orientation as reactive signals. Includes lock/unlock methods for programmatic orientation control on mobile devices.',
      fields: [
        {
          name: 'type',
          type: "Signal<'portrait-primary' | 'portrait-secondary' | 'landscape-primary' | 'landscape-secondary'>",
          description: 'Current orientation type.',
        },
        {
          name: 'angle',
          type: 'Signal<number>',
          description: 'Current rotation angle in degrees.',
        },
        {
          name: 'isPortrait',
          type: 'Signal<boolean>',
          description: 'True when the device is in portrait orientation.',
        },
        {
          name: 'isLandscape',
          type: 'Signal<boolean>',
          description: 'True when the device is in landscape orientation.',
        },
        {
          name: 'lock(orientation)',
          type: 'Promise<void>',
          description: 'Locks the screen to the given orientation type.',
        },
        {
          name: 'unlock()',
          type: 'void',
          description: 'Releases any previously set orientation lock.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectScreenOrientation } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-screen-orientation-fn-demo',
  template: \`<p>{{ orient.type() }} — {{ orient.angle() }}°</p>\`,
})
export class MobileComponent {
  protected orient = injectScreenOrientation();


  async lockLandscape() {
    await this.orient.lock('landscape');
  }
}`,
    },
  },
  {
    id: 'fullscreen',
    name: 'FullscreenService',
    symbolKind: 'service',
    description:
      'Manages fullscreen mode for any DOM element. Supports entering, exiting, and toggling fullscreen with webkit prefix fallback.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Fullscreen requests must be triggered by a user gesture.',
      'Includes webkit prefix support for Safari.',
    ],
    category: 'system',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Override to also check the *enabled* flag (browser may have disabled fullscreen).',
        returns: 'boolean',
      },
      {
        name: 'request',
        signature: 'request(element?: Element): Promise<void>',
        description:
          'Requests fullscreen mode for the specified DOM Element (defaults to document.documentElement).',
        returns: 'Promise<void>',
      },
      {
        name: 'exit',
        signature: 'exit(): Promise<void>',
        description: 'Exits fullscreen mode if the document is currently fullscreen.',
        returns: 'Promise<void>',
      },
      {
        name: 'toggle',
        signature: 'toggle(element?: Element): Promise<void>',
        description:
          'Enters fullscreen for the target element if inactive, or exits fullscreen if already active.',
        returns: 'Promise<void>',
      },
      {
        name: 'watch',
        signature: 'watch(): Observable<boolean>',
        description: 'Emits true when entering fullscreen mode and false when exiting.',
        returns: 'Observable<boolean>',
      },
    ],
    example: `import { Component, inject, signal, ElementRef } from '@angular/core';
import { FullscreenService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-fullscreen-demo',
  providers: [FullscreenService],
  template: \`<section><h2>FullscreenService</h2></section>\`,
})
export class VideoPlayerComponent {
  private fullscreen = inject(FullscreenService);
  private el = inject(ElementRef);
  isFullscreen = signal(false);

  ngOnInit() {
    this.fullscreen.watch().subscribe(state => this.isFullscreen.set(state));
  }

  async toggleFullscreen() {
    await this.fullscreen.toggle(this.el.nativeElement);
  }
}`,
  },
  {
    id: 'file-system-access',
    name: 'FileSystemAccessService',
    symbolKind: 'service',
    description:
      'Provides access to the File System Access API for opening and saving files via the native OS picker. Supports single/multiple file selection, save dialogs, and directory access.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✗ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Only available in Chromium-based browsers.',
      'Requires a secure context (HTTPS).',
      'Returns empty array / null when the user cancels (AbortError).',
    ],
    category: 'storage-io',
    methods: [
      {
        name: 'openFile',
        signature: 'openFile(options: FileOpenOptions): Promise<File[]>',
        description:
          'Opens a native file picker dialog and resolves with the selected File[] list.',
        returns: 'Promise<File[]>',
      },
      {
        name: 'saveFile',
        signature: 'saveFile(content: string | Blob, options: FileSaveOptions): Promise<void>',
        description:
          'Opens a native save-file picker dialog and writes the given string or Blob content to disk.',
        returns: 'Promise<void>',
      },
      {
        name: 'openDirectory',
        signature: `openDirectory(options: {
      id?: string;
      mode?: 'read' | 'readwrite';
      startIn?: string;
    }): Promise<FileSystemDirectoryHandle | null>`,
        description:
          'Opens a native directory picker dialog and resolves with a FileSystemDirectoryHandle, or null if cancelled.',
        returns: 'Promise<FileSystemDirectoryHandle | null>',
      },
      {
        name: 'readFileAsText',
        signature: 'readFileAsText(file: File): Promise<string>',
        description: 'Reads the contents of a File object and resolves with its UTF-8 text string.',
        returns: 'Promise<string>',
      },
      {
        name: 'readFileAsArrayBuffer',
        signature: 'readFileAsArrayBuffer(file: File): Promise<ArrayBuffer>',
        description: 'Reads the contents of a File object and resolves with its raw ArrayBuffer.',
        returns: 'Promise<ArrayBuffer>',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { FileSystemAccessService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-file-system-access-demo',
  providers: [FileSystemAccessService],
  template: \`<section><h2>FileSystemAccessService</h2></section>\`,
})
export class FileEditorComponent {
  private fs = inject(FileSystemAccessService);
  content = signal('');

  async openFile() {
    const files = await this.fs.openFile({
      types: [{ description: 'Text', accept: { 'text/plain': ['.txt'] } }],
    });
    if (files.length) {
      this.content.set(await files[0].text());
    }
  }

  async saveFile() {
    await this.fs.saveFile(this.content(), { suggestedName: 'document.txt' });
  }
}`,
    fnVersion: {
      name: 'injectFileSystemAccess',
      importPath: '@angular-helpers/browser-web-apis/storage',
      returnType: 'FileSystemAccessRef',
      description: `Signal-first, SSR-safe wrapper for the File System Access API (\`showOpenFilePicker\`, \`showSaveFilePicker\`, \`showDirectoryPicker\`). Tracks \`isSupported\`, \`files\`, \`busy\`, and \`error\` signals while ignoring user cancellations (\`AbortError\`).`,
      fields: [
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: `True when \`showOpenFilePicker\` is available in the current browser.`,
        },
        {
          name: 'files',
          type: 'Signal<File[]>',
          description: `Most recently selected files from \`openFile()\`.`,
        },
        {
          name: 'busy',
          type: 'Signal<boolean>',
          description: 'True while a picker or save operation is in progress.',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error message from a failed file system operation, or null.',
        },
        {
          name: 'openFile',
          type: '(options?: FileOpenOptions) => Promise<File[]>',
          description: `Opens the native file picker and updates the \`files\` signal.`,
        },
        {
          name: 'saveFile',
          type: '(content: string | Blob, options?: FileSaveOptions) => Promise<boolean>',
          description: 'Opens the native save-file dialog and writes content to disk.',
        },
        {
          name: 'openDirectory',
          type: '(options?: { id?: string; mode?: "read" | "readwrite"; startIn?: string }) => Promise<FileSystemDirectoryHandle | null>',
          description: 'Opens the native directory picker.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectFileSystemAccess } from '@angular-helpers/browser-web-apis/storage';

@Component({
  selector: 'app-file-picker',
  template: \`
    <button (click)="pick()" [disabled]="!fs.isSupported() || fs.busy()">Open File</button>
    <p>Opened: {{ fs.files().length }}</p>
  \`,
})
export class FilePickerComponent {
  protected readonly fs = injectFileSystemAccess();

  async pick(): Promise<void> {
    await this.fs.openFile({ multiple: true });
  }
}`,
    },
  },
  {
    id: 'media-recorder',
    name: 'MediaRecorderService',
    symbolKind: 'service',
    description:
      'Wraps the MediaRecorder API for recording audio and video from a MediaStream. Provides start, pause, resume, and stop controls with Observable state and data streams.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ (14.1+) · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Requires a MediaStream from getUserMedia or screen capture.',
      'Call stop() to get the final RecordingResult with the Blob URL.',
    ],
    category: 'media-device',
    methods: [
      {
        name: 'isTypeSupported',
        signature: 'isTypeSupported(mimeType: string): boolean',
        description:
          "Checks whether the browser's MediaRecorder supports recording with the given MIME type.",
        returns: 'boolean',
      },
      {
        name: 'watchState',
        signature: 'watchState(): Observable<RecordingState>',
        description:
          "Returns an Observable emitting RecordingState transitions ('inactive', 'recording', 'paused').",
        returns: 'Observable<RecordingState>',
      },
      {
        name: 'watchData',
        signature: 'watchData(): Observable<Blob>',
        description:
          'Returns an Observable emitting recorded Blob chunks as they become available.',
        returns: 'Observable<Blob>',
      },
      {
        name: 'start',
        signature: 'start(stream: MediaStream, options: RecordingOptions): Promise<void>',
        description: 'Starts recording the provided MediaStream with optional RecordingOptions.',
        returns: 'Promise<void>',
      },
      {
        name: 'pause',
        signature: 'pause(): void',
        description: 'Pauses the active media recording session.',
        returns: 'void',
      },
      {
        name: 'resume',
        signature: 'resume(): void',
        description: 'Resumes a paused media recording session.',
        returns: 'void',
      },
      {
        name: 'stop',
        signature: 'stop(): RecordingResult | null',
        description:
          'Stops the active recording and returns the assembled RecordingResult, or null if not recording.',
        returns: 'RecordingResult | null',
      },
      {
        name: 'getResult',
        signature: 'getResult(): RecordingResult | null',
        description:
          'Returns the assembled RecordingResult from the most recent recording, or null if unavailable.',
        returns: 'RecordingResult | null',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { MediaRecorderService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-media-recorder-demo',
  providers: [MediaRecorderService],
  template: \`<section><h2>MediaRecorderService</h2></section>\`,
})
export class RecorderComponent {
  private recorder = inject(MediaRecorderService);
  private stream: MediaStream | null = null;
  state = signal<string>('inactive');

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.recorder.watchState().subscribe(s => this.state.set(s));
    await this.recorder.start(this.stream, { mimeType: 'audio/webm' });
  }

  stop() {
    const result = this.recorder.stop();
    if (result) console.log('Recorded:', result.url);
  }
}`,
  },
  {
    id: 'server-sent-events',
    name: 'ServerSentEventsService',
    symbolKind: 'service',
    description:
      'Manages Server-Sent Events (SSE) connections. Supports typed message streams, custom event types, and multiple concurrent connections identified by URL.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'EventSource connections are automatically closed on component destroy.',
      'Use disconnect(url) to close a specific connection manually.',
    ],
    category: 'network',
    methods: [
      {
        name: 'connect',
        signature: 'connect(url: string | URL, config: SSEConfig<T>): Observable<SSEMessage<T>>',
        description:
          'Opens an EventSource connection to the given URL and emits parsed SSEMessage<T> events.',
        returns: 'Observable<SSEMessage<T>>',
      },
      {
        name: 'disconnect',
        signature: 'disconnect(url: string | URL): void',
        description: 'Closes the active EventSource connection for the specified URL.',
        returns: 'void',
      },
      {
        name: 'disconnectAll',
        signature: 'disconnectAll(): void',
        description: 'Closes all active EventSource connections managed by the service.',
        returns: 'void',
      },
      {
        name: 'getState',
        signature: 'getState(url: string | URL): SSEConnectionState',
        description: 'Returns the current SSEConnectionState for the specified URL.',
        returns: 'SSEConnectionState',
      },
      {
        name: 'getActiveConnections',
        signature: 'getActiveConnections(): string[]',
        description: 'Returns an array of URLs for all currently open EventSource connections.',
        returns: 'string[]',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { ServerSentEventsService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-server-sent-events-demo',
  providers: [ServerSentEventsService],
  template: \`<section><h2>ServerSentEventsService</h2></section>\`,
})
export class LiveFeedComponent {
  private sse = inject(ServerSentEventsService);
  messages = signal<string[]>([]);

  connect() {
    this.sse.connect<string>('https://api.example.com/events')
      .subscribe(msg => {
        this.messages.update(list => [...list, String(msg.data)]);
      });
  }

  disconnect() {
    this.sse.disconnect('https://api.example.com/events');
  }
}`,
  },
  {
    id: 'vibration',
    name: 'VibrationService',
    symbolKind: 'service',
    description:
      'Triggers haptic feedback patterns via the Vibration API. Includes built-in presets for common interactions (success, error, notification, double-tap).',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✗ · Edge ✓ (mobile-focused)',
    ssrSupport: 'browser-only',
    notes: [
      'Safari does not support the Vibration API.',
      'Most browsers require the device to have a vibration motor.',
      'isSupported() returns false on desktop browsers.',
    ],
    category: 'media-device',
    methods: [
      {
        name: 'vibrate',
        signature: 'vibrate(pattern: VibrationPattern): boolean',
        description:
          'Triggers device vibration using a single duration in milliseconds or an alternating pulse/pause pattern.',
        returns: 'boolean',
      },
      {
        name: 'success',
        signature: 'success(): boolean',
        description:
          'Triggers a short, crisp haptic vibration pattern indicating a successful action.',
        returns: 'boolean',
      },
      {
        name: 'error',
        signature: 'error(): boolean',
        description: 'Triggers a triple-pulse haptic vibration pattern indicating an error.',
        returns: 'boolean',
      },
      {
        name: 'notification',
        signature: 'notification(): boolean',
        description: 'Triggers a two-pulse haptic vibration pattern suited for notifications.',
        returns: 'boolean',
      },
      {
        name: 'doubleTap',
        signature: 'doubleTap(): boolean',
        description: 'Triggers a rapid double-tap haptic vibration pattern.',
        returns: 'boolean',
      },
      {
        name: 'stop',
        signature: 'stop(): boolean',
        description: 'Immediately cancels any ongoing device vibration.',
        returns: 'boolean',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { VibrationService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-vibration-demo',
  providers: [VibrationService],
  template: \`<section><h2>VibrationService</h2></section>\`,
})
export class FeedbackComponent {
  private vibration = inject(VibrationService);

  onActionSuccess() {
    this.vibration.success();
  }

  onActionError() {
    this.vibration.error();
  }

  onCustomPattern() {
    this.vibration.vibrate([100, 50, 100, 50, 200]);
  }
}`,
    fnVersion: {
      name: 'injectVibration',
      importPath: '@angular-helpers/browser-web-apis/system',
      returnType: 'VibrationRef',
      description: `Signal-first, SSR-safe wrapper for the Vibration API (\`navigator.vibrate\`). Exposes \`isSupported\` signal, built-in haptic \`presets\`, and \`vibrate()\`, \`success()\`, \`error()\`, \`notification()\`, \`doubleTap()\`, and \`stop()\` helpers.`,
      fields: [
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: `True when \`navigator.vibrate\` is available in the current environment.`,
        },
        {
          name: 'presets',
          type: 'VibrationPreset',
          description: 'Built-in haptic patterns for success, error, notification, and doubleTap.',
        },
        {
          name: 'vibrate',
          type: '(pattern?: VibrationPattern) => boolean',
          description: 'Triggers a custom vibration duration or pulse/pause pattern.',
        },
        {
          name: 'success',
          type: '() => boolean',
          description: 'Triggers the success haptic preset.',
        },
        {
          name: 'error',
          type: '() => boolean',
          description: 'Triggers the error haptic preset.',
        },
        {
          name: 'stop',
          type: '() => boolean',
          description: 'Cancels any ongoing vibration.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectVibration } from '@angular-helpers/browser-web-apis/system';

@Component({
  selector: 'app-haptic-button',
  template: \`
    <button (click)="vib.success()" [disabled]="!vib.isSupported()">Confirm</button>
  \`,
})
export class HapticButtonComponent {
  protected readonly vib = injectVibration();
}`,
    },
  },
  {
    id: 'speech-synthesis',
    name: 'SpeechSynthesisService',
    symbolKind: 'service',
    description:
      'Text-to-speech via the Web Speech Synthesis API. Supports voice selection, language, pitch, rate, and volume. Exposes speaking state as an Observable.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Available voices vary by OS and browser.',
      'Voices may load asynchronously — use watchVoices() to react when they are ready.',
    ],
    category: 'media-device',
    methods: [
      {
        name: 'getVoices',
        signature: 'getVoices(): SpeechSynthesisVoice[]',
        description:
          'Returns the list of currently loaded SpeechSynthesisVoice options from the browser.',
        returns: 'SpeechSynthesisVoice[]',
      },
      {
        name: 'watchVoices',
        signature: 'watchVoices(): Observable<SpeechSynthesisVoice[]>',
        description:
          'Returns an Observable that emits updated SpeechSynthesisVoice[] lists as voices load or change.',
        returns: 'Observable<SpeechSynthesisVoice[]>',
      },
      {
        name: 'speak',
        signature: 'speak(text: string, options: SpeechOptions): Observable<SpeechState>',
        description:
          'Speaks the provided text with optional SpeechOptions and emits SpeechState progress events.',
        returns: 'Observable<SpeechState>',
      },
      {
        name: 'pause',
        signature: 'pause(): void',
        description: 'Pauses the currently speaking utterance.',
        returns: 'void',
      },
      {
        name: 'resume',
        signature: 'resume(): void',
        description: 'Resumes a paused speech synthesis utterance.',
        returns: 'void',
      },
      {
        name: 'cancel',
        signature: 'cancel(): void',
        description: 'Stops speaking immediately and clears all queued utterances.',
        returns: 'void',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { SpeechSynthesisService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-speech-synthesis-demo',
  providers: [SpeechSynthesisService],
  template: \`<section><h2>SpeechSynthesisService</h2></section>\`,
})
export class VoiceComponent {
  private speech = inject(SpeechSynthesisService);
  speakingState = signal<string>('idle');

  speak(text: string) {
    this.speech.speak(text, { lang: 'en-US', rate: 1, pitch: 1 })
      .subscribe(state => this.speakingState.set(state));
  }

  stop() {
    this.speech.cancel();
  }
}`,
  },
  {
    id: 'mutation-observer',
    name: 'MutationObserverService',
    symbolKind: 'service',
    apiName: 'Mutation Observer',
    description:
      'Wraps the MutationObserver API with an Observable-based interface. Detects DOM mutations such as child additions, attribute changes, and text content modifications.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Automatically disconnects when the subscription is closed.',
      'Use with subtree: true to observe deep DOM changes.',
    ],
    category: 'observer',
    methods: [
      {
        name: 'observe',
        signature:
          'observe(target: Node, options?: MutationObserverOptions): Observable<MutationRecord[]>',
        description:
          'Observes DOM mutations on the target Node and emits MutationRecord[] batches until unsubscribed.',
        returns: 'Observable<MutationRecord[]>',
      },
    ],
    example: `import { Component, inject, ElementRef } from '@angular/core';
import { MutationObserverService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-mutation-observer-demo',
  providers: [MutationObserverService],
  template: \`<section><h2>MutationObserverService</h2></section>\`,
})
export class DomWatcherComponent {
  private mo = inject(MutationObserverService);
  private el = inject(ElementRef);

  ngAfterViewInit() {
    this.mo.observe(this.el.nativeElement, { childList: true, subtree: true })
      .subscribe(mutations => console.log('DOM changed:', mutations));
  }
}`,
    fnVersion: {
      name: 'injectMutationObserver',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'MutationRef',
      description:
        'Reactively tracks DOM mutations on an element. Returns signals updated automatically on each mutation batch — no subscriptions or teardown needed.',
      fields: [
        {
          name: 'mutations',
          type: 'Signal<MutationRecord[]>',
          description: 'The latest batch of MutationRecords.',
        },
        {
          name: 'mutationCount',
          type: 'Signal<number>',
          description: 'Number of records in the latest mutation batch.',
        },
      ],
      example: `import { Component, inject, ElementRef } from '@angular/core';
import { injectMutationObserver } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-mutation-observer-fn-demo',
  template: \`<p>{{ mo.mutationCount() }} mutations detected</p>\`,
})
export class DomWatcherComponent {
  private el = inject(ElementRef);
  protected mo = injectMutationObserver(this.el, { childList: true });

}`,
    },
  },
  {
    id: 'performance-observer',
    name: 'PerformanceObserverService',
    symbolKind: 'service',
    apiName: 'Performance Observer',
    description:
      'Wraps the PerformanceObserver API for monitoring performance entries such as LCP, FID, CLS, navigation timing, and resource loading metrics.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Use buffered: true to receive entries logged before the observer was created.',
      'Entry types vary by browser — use getSupportedEntryTypes() to check.',
    ],
    category: 'observer',
    methods: [
      {
        name: 'observe',
        signature: 'observe(config: PerformanceObserverConfig): Observable<PerformanceEntryList>',
        description:
          'Observes browser performance entries matching the provided PerformanceObserverConfig and emits PerformanceEntryList batches.',
        returns: 'Observable<PerformanceEntryList>',
      },
      {
        name: 'observeByType',
        signature:
          'observeByType(type: PerformanceEntryType, buffered: any): Observable<PerformanceEntryList>',
        description:
          'Convenience wrapper to observe a single PerformanceEntryType with optional buffered entries.',
        returns: 'Observable<PerformanceEntryList>',
      },
      {
        name: 'getSupportedEntryTypes',
        signature: 'getSupportedEntryTypes(): PerformanceEntryType[]',
        description:
          'Returns the list of PerformanceEntryType values supported by the current browser.',
        returns: 'PerformanceEntryType[]',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { PerformanceObserverService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-performance-observer-demo',
  providers: [PerformanceObserverService],
  template: \`<section><h2>PerformanceObserverService</h2></section>\`,
})
export class MetricsComponent {
  private perf = inject(PerformanceObserverService);

  ngOnInit() {
    this.perf.observeByType('largest-contentful-paint')
      .subscribe(entries => console.log('LCP:', entries));
  }
}`,
    fnVersion: {
      name: 'injectPerformanceObserver',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'PerformanceObserverRef',
      description:
        'Tracks performance entries as reactive signals. Automatically updates when new entries are observed.',
      fields: [
        {
          name: 'entries',
          type: 'Signal<PerformanceEntryList>',
          description: 'The latest batch of performance entries.',
        },
        {
          name: 'entryCount',
          type: 'Signal<number>',
          description: 'Number of entries in the latest batch.',
        },
        {
          name: 'latestEntry',
          type: 'Signal<PerformanceEntry | undefined>',
          description: 'The most recent performance entry.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectPerformanceObserver } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-performance-observer-fn-demo',
  template: \`<p>{{ perf.entryCount() }} entries observed</p>\`,
})
export class MetricsComponent {
  protected perf = injectPerformanceObserver({ type: 'navigation', buffered: true });

}`,
    },
  },
  {
    id: 'idle-detector',
    name: 'IdleDetectorService',
    symbolKind: 'service',
    apiName: 'Idle Detection',
    description:
      'Detects user idle state and screen lock status using the Idle Detection API. Useful for auto-logout, presence indicators, or pausing resource-intensive tasks.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✗ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Requires "idle-detection" permission — call requestPermission() first.',
      'Default idle threshold is 60 seconds.',
      'Chrome-only as of 2024.',
    ],
    category: 'media-device',
    methods: [
      {
        name: 'requestPermission',
        signature: 'requestPermission(): Promise<PermissionState>',
        description: 'Requests user permission to detect user and screen idle states.',
        returns: 'Promise<PermissionState>',
      },
      {
        name: 'watch',
        signature: 'watch(options: IdleDetectorOptions): Observable<IdleState>',
        description: `Starts tracking idle state. Emits the current state and subsequent changes.
Note: You must call requestPermission() and be granted access before starting.`,
        returns: 'Observable<IdleState>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { IdleDetectorService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-idle-detector-demo',
  providers: [IdleDetectorService],
  template: \`<section><h2>IdleDetectorService</h2></section>\`,
})
export class PresenceComponent {
  private idle = inject(IdleDetectorService);

  async start() {
    await this.idle.requestPermission();
    this.idle.watch({ threshold: 120_000 }).subscribe(state => {
      console.log('User:', state.userState, 'Screen:', state.screenState);
    });
  }
}`,
    fnVersion: {
      name: 'injectIdleDetector',
      importPath: '@angular-helpers/browser-web-apis/experimental',
      returnType: 'IdleDetectorRef',
      description:
        'Exposes user idle and screen lock state as reactive signals. Automatically starts monitoring and cleans up on destroy.',
      fields: [
        {
          name: 'userState',
          type: "Signal<'active' | 'idle'>",
          description: 'Current user activity state.',
        },
        {
          name: 'screenState',
          type: "Signal<'locked' | 'unlocked'>",
          description: 'Current screen lock state.',
        },
        {
          name: 'isUserIdle',
          type: 'Signal<boolean>',
          description: 'True when the user is idle.',
        },
        {
          name: 'isScreenLocked',
          type: 'Signal<boolean>',
          description: 'True when the screen is locked.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectIdleDetector } from '@angular-helpers/browser-web-apis/experimental';

@Component({
  selector: 'app-idle-detector-fn-demo',
  template: \`<p>@if (idle.isUserIdle()) { <idle-indicator /> }</p>\`,
})
export class PresenceComponent {
  protected idle = injectIdleDetector({ threshold: 120_000 });

}`,
    },
  },
  {
    id: 'eye-dropper',
    name: 'EyeDropperService',
    symbolKind: 'service',
    apiName: 'EyeDropper',
    description:
      'Provides access to the EyeDropper API for picking colors from anywhere on the screen. Opens a system color picker that returns the selected color in sRGB hex format.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✗ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: ['Must be triggered by a user gesture.', 'Only available in Chromium-based browsers.'],
    category: 'media-device',
    methods: [
      {
        name: 'open',
        signature: 'open(options?: { signal?: AbortSignal }): Promise<EyeDropperResult>',
        description: 'Opens the system eye dropper tool and returns the selected color.',
        returns: 'Promise<EyeDropperResult>',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { EyeDropperService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-eye-dropper-demo',
  providers: [EyeDropperService],
  template: \`<section><h2>EyeDropperService</h2></section>\`,
})
export class ColorPickerComponent {
  private eyeDropper = inject(EyeDropperService);
  selectedColor = signal('');

  async pickColor() {
    if (!this.eyeDropper.isSupported()) return;
    const result = await this.eyeDropper.open();
    this.selectedColor.set(result.sRGBHex);
  }
}`,
  },
  {
    id: 'barcode-detector',
    name: 'BarcodeDetectorService',
    symbolKind: 'service',
    apiName: 'Barcode Detection',
    description:
      'Wraps the Barcode Detection API (Shape Detection API) for scanning barcodes and QR codes from images, video frames, or canvas elements.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/experimental',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✗ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Only available in Chromium-based browsers.',
      'Supports multiple barcode formats: QR, EAN, UPC, Code 128, etc.',
      'Use getSupportedFormats() to check availability.',
    ],
    category: 'media-device',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when the browser supports the Shape Detection BarcodeDetector API.',
        returns: 'boolean',
      },
      {
        name: 'getSupportedFormats',
        signature: 'getSupportedFormats(): Promise<BarcodeFormat[]>',
        description:
          'Resolves with the list of BarcodeFormat types supported by the current browser.',
        returns: 'Promise<BarcodeFormat[]>',
      },
      {
        name: 'detect',
        signature:
          'detect(source: ImageBitmapSource, formats?: BarcodeFormat[]): Promise<DetectedBarcode[]>',
        description:
          'Scans an ImageBitmapSource (image, video, canvas, or bitmap) and resolves with all detected barcodes.',
        returns: 'Promise<DetectedBarcode[]>',
      },
      {
        name: 'detectStream',
        signature:
          'detectStream(video: HTMLVideoElement, options: { formats?: BarcodeFormat[]; interval?: number }): Observable<DetectedBarcode[]>',
        description:
          'Continuously scans frames from an HTMLVideoElement at the configured interval and emits detected barcodes.',
        returns: 'Observable<DetectedBarcode[]>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { BarcodeDetectorService } from '@angular-helpers/browser-web-apis/experimental';

@Component({
  selector: 'app-barcode-detector-demo',
  providers: [BarcodeDetectorService],
  template: \`<section><h2>BarcodeDetectorService</h2></section>\`,
})
export class ScannerComponent {
  private barcode = inject(BarcodeDetectorService);

  async scanFromVideo(video: HTMLVideoElement) {
    if (!this.barcode.isSupported()) return;
    const results = await this.barcode.detect(video, ['qr_code']);
    results.forEach(r => console.log('Found:', r.rawValue));
  }
}`,
  },
  {
    id: 'web-audio',
    name: 'WebAudioService',
    symbolKind: 'service',
    apiName: 'Web Audio',
    description:
      'Manages Web Audio API contexts, nodes, and audio processing. Supports oscillators, gain control, analysers for visualization, audio decoding, and playback.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'AudioContext is created lazily on first getContext() call.',
      'Context is auto-closed on component destroy.',
      'Call resume() after a user gesture if the context starts suspended.',
    ],
    category: 'media-device',
    methods: [
      {
        name: 'getContext',
        signature: 'getContext(): AudioContext',
        description: 'Returns the lazily created singleton AudioContext instance.',
        returns: 'AudioContext',
      },
      {
        name: 'resume',
        signature: 'resume(): Promise<void>',
        description: 'Resumes a suspended AudioContext (typically called after a user gesture).',
        returns: 'Promise<void>',
      },
      {
        name: 'close',
        signature: 'close(): Promise<void>',
        description: 'Closes the active AudioContext and releases its audio hardware resources.',
        returns: 'Promise<void>',
      },
      {
        name: 'getState',
        signature: 'getState(): AudioContextState',
        description: "Returns the current AudioContextState ('suspended', 'running', or 'closed').",
        returns: 'AudioContextState',
      },
      {
        name: 'createOscillator',
        signature: 'createOscillator(type: OscillatorType, frequency: any): OscillatorNode',
        description:
          'Creates an OscillatorNode configured with the specified waveform type and frequency in Hz.',
        returns: 'OscillatorNode',
      },
      {
        name: 'createGain',
        signature: 'createGain(value: any): GainNode',
        description: 'Creates a GainNode initialized with the specified gain level.',
        returns: 'GainNode',
      },
      {
        name: 'createAnalyser',
        signature: 'createAnalyser(fftSize: any): AnalyserNode',
        description:
          'Creates an AnalyserNode configured with the specified FFT size for frequency and time-domain analysis.',
        returns: 'AnalyserNode',
      },
      {
        name: 'watchAnalyser',
        signature:
          'watchAnalyser(analyser: AnalyserNode, intervalMs: any, options?: WatchAnalyserOptions): Observable<AudioAnalyserData>',
        description: `Polls an AnalyserNode at the given interval and emits real-time AudioAnalyserData snapshots.

By default, polling runs outside \`NgZone\`, shares a single timer across concurrent subscribers
for the same \`AnalyserNode\` and options, pauses while the owning \`AudioContext\` is suspended,
and reuses \`Uint8Array\` buffers in place across emissions. Callers retaining historical frames
should copy the buffers or pass \`{ clone: true }\`.`,
        returns: 'Observable<AudioAnalyserData>',
      },
      {
        name: 'decodeAudioData',
        signature: 'decodeAudioData(arrayBuffer: ArrayBuffer): Promise<AudioBuffer>',
        description:
          'Decodes raw audio file bytes from an ArrayBuffer into a playable AudioBuffer.',
        returns: 'Promise<AudioBuffer>',
      },
      {
        name: 'playBuffer',
        signature: 'playBuffer(buffer: AudioBuffer, loop: any): AudioBufferSourceNode',
        description:
          'Creates and starts an AudioBufferSourceNode connected to the audio destination, optionally looping.',
        returns: 'AudioBufferSourceNode',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { WebAudioService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-web-audio-demo',
  providers: [WebAudioService],
  template: \`<section><h2>WebAudioService</h2></section>\`,
})
export class ToneComponent {
  private audio = inject(WebAudioService);

  async playTone() {
    await this.audio.resume();
    const osc = this.audio.createOscillator('sine', 440);
    const gain = this.audio.createGain(0.5);
    osc.connect(gain).connect(this.audio.getContext().destination);
    osc.start();
    setTimeout(() => osc.stop(), 500);
  }
}`,
  },
  {
    id: 'gamepad',
    name: 'GamepadService',
    symbolKind: 'service',
    apiName: 'Gamepad',
    description:
      'Provides access to the Gamepad API for reading game controller input. Supports connection events, polling for button/axis state, and listing connected gamepads.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Gamepad data requires active polling — the browser does not push updates.',
      'Use poll() with requestAnimationFrame timing (16ms) for real-time input.',
      'A user gesture (button press) is required before gamepads are reported.',
    ],
    category: 'media-device',
    methods: [
      {
        name: 'getSnapshot',
        signature: 'getSnapshot(index: number): GamepadState | null',
        description:
          'Returns the current GamepadState for the gamepad at the given index, or null if not connected.',
        returns: 'GamepadState | null',
      },
      {
        name: 'getConnectedGamepads',
        signature: 'getConnectedGamepads(): GamepadState[]',
        description:
          'Returns an array of GamepadState objects for all currently connected gamepads.',
        returns: 'GamepadState[]',
      },
      {
        name: 'watchConnections',
        signature:
          "watchConnections(): Observable<{ gamepad: GamepadState; type: 'connected' | 'disconnected' }>",
        description: 'Emits an event whenever a gamepad is connected or disconnected.',
        returns: "Observable<{ gamepad: GamepadState; type: 'connected' | 'disconnected' }>",
      },
      {
        name: 'poll',
        signature: 'poll(index: number, intervalMs: any): Observable<GamepadState>',
        description:
          'Polls the gamepad at the given index at the specified interval and emits GamepadState updates.',
        returns: 'Observable<GamepadState>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { GamepadService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-gamepad-demo',
  providers: [GamepadService],
  template: \`<section><h2>GamepadService</h2></section>\`,
})
export class GameInputComponent {
  private gamepad = inject(GamepadService);

  startPolling() {
    this.gamepad.poll(0).subscribe(state => {
      console.log('Buttons:', state.buttons);
      console.log('Axes:', state.axes);
    });
  }
}`,
    fnVersion: {
      name: 'injectGamepad',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'GamepadRef',
      description:
        'Polls a gamepad and exposes its state as reactive signals. Automatically starts polling and cleans up on destroy.',
      fields: [
        {
          name: 'state',
          type: 'Signal<GamepadState | null>',
          description: 'Full gamepad state snapshot; null if not connected.',
        },
        {
          name: 'connected',
          type: 'Signal<boolean>',
          description: 'True when the gamepad is connected.',
        },
        {
          name: 'buttons',
          type: 'Signal<ReadonlyArray<{ pressed: boolean; value: number }>>',
          description: 'Current button states.',
        },
        {
          name: 'axes',
          type: 'Signal<readonly number[]>',
          description: 'Current axis values (-1 to 1).',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectGamepad } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-gamepad-fn-demo',
  template: \`<p>@if (gp.connected()) { Axes: {{ gp.axes() }} }</p>\`,
})
export class GameInputComponent {
  protected gp = injectGamepad(0);

}`,
    },
  },
  {
    id: 'web-bluetooth',
    name: 'WebBluetoothService',
    symbolKind: 'service',
    apiName: 'Web Bluetooth',
    description:
      'Provides access to the Web Bluetooth API for connecting to Bluetooth Low Energy (BLE) devices. Supports device discovery, GATT service/characteristic read/write, and notifications.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/experimental',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✗ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Only available in Chromium-based browsers.',
      'Requires HTTPS and a user gesture to trigger device discovery.',
      'Use requestDevice() to initiate Bluetooth pairing.',
    ],
    category: 'media-device',
    methods: [
      {
        name: 'requestDevice',
        signature:
          'requestDevice(options?: BluetoothRequestDeviceOptions): Promise<BluetoothDevice>',
        description: 'Requests a Bluetooth device from the user matching the specified options.',
        returns: 'Promise<BluetoothDevice>',
      },
      {
        name: 'getDevices',
        signature: 'getDevices(): Promise<BluetoothDevice[]>',
        description: 'Gets a list of permitted Bluetooth devices for this origin.',
        returns: 'Promise<BluetoothDevice[]>',
      },
      {
        name: 'getAvailability',
        signature: 'getAvailability(): Promise<boolean>',
        description: "Queries whether Bluetooth is available on the user's device/adapter.",
        returns: 'Promise<boolean>',
      },
      {
        name: 'connectGatt',
        signature: 'connectGatt(device: BluetoothDevice): Promise<BluetoothRemoteGATTServer>',
        description: 'Connects to the GATT server on the specified device.',
        returns: 'Promise<BluetoothRemoteGATTServer>',
      },
      {
        name: 'disconnectGatt',
        signature: 'disconnectGatt(device: BluetoothDevice): void',
        description: 'Disconnects from the GATT server on the specified device.',
        returns: 'void',
      },
      {
        name: 'readCharacteristic',
        signature:
          'readCharacteristic(characteristic: BluetoothRemoteGATTCharacteristic): Promise<DataView>',
        description: 'Reads the value of a GATT characteristic.',
        returns: 'Promise<DataView>',
      },
      {
        name: 'writeCharacteristic',
        signature:
          'writeCharacteristic(characteristic: BluetoothRemoteGATTCharacteristic, data: BufferSource, withoutResponse: any): Promise<void>',
        description: 'Writes data to a GATT characteristic.',
        returns: 'Promise<void>',
      },
      {
        name: 'watchCharacteristicNotifications',
        signature:
          'watchCharacteristicNotifications(characteristic: BluetoothRemoteGATTCharacteristic): Observable<DataView>',
        description: 'Observes value changes (notifications/indications) on a GATT characteristic.',
        returns: 'Observable<DataView>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { WebBluetoothService } from '@angular-helpers/browser-web-apis/experimental';

@Component({
  selector: 'app-web-bluetooth-demo',
  providers: [WebBluetoothService],
  template: \`<section><h2>WebBluetoothService</h2></section>\`,
})
export class BleComponent {
  private bt = inject(WebBluetoothService);

  async connectToDevice() {
    const device = await this.bt.requestDevice({
      filters: [{ services: ['heart_rate'] }],
    });
    const server = await this.bt.connectGatt(device);
    const service = await server.getPrimaryService('heart_rate');
    const characteristic = await service.getCharacteristic('heart_rate_measurement');
    const value = await this.bt.readCharacteristic(characteristic);
    console.log('Heart rate:', new Uint8Array(value.buffer));
  }
}`,
  },
  {
    id: 'web-usb',
    name: 'WebUsbService',
    symbolKind: 'service',
    apiName: 'WebUSB',
    description:
      'Provides access to the WebUSB API for communicating with USB devices from the browser. Supports device discovery, configuration, interface claiming, and data transfer.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/experimental',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✗ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Only available in Chromium-based browsers.',
      'Requires HTTPS and a user gesture.',
      'Device must not be claimed by a kernel driver.',
    ],
    category: 'media-device',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description: 'Returns whether the WebUSB API is available.',
        returns: 'boolean',
      },
      {
        name: 'requestDevice',
        signature: 'requestDevice(filters: UsbDeviceFilterDef[]): Promise<UsbDeviceRef>',
        description: 'Opens the USB device picker dialog.',
        returns: 'Promise<UsbDeviceRef>',
      },
      {
        name: 'getDevices',
        signature: 'getDevices(): Promise<UsbDeviceRef[]>',
        description: 'Returns previously authorized USB devices.',
        returns: 'Promise<UsbDeviceRef[]>',
      },
      {
        name: 'watchDeviceChanges',
        signature:
          "watchDeviceChanges(): Observable<{ device: UsbDeviceRef; type: 'connect' | 'disconnect' }>",
        description: 'Watches for USB device connection and disconnection events.',
        returns: "Observable<{ device: UsbDeviceRef; type: 'connect' | 'disconnect' }>",
      },
      {
        name: 'getDeviceInfo',
        signature: `getDeviceInfo(device: UsbDeviceRef): {
    vendorId: number;
    productId: number;
    productName: string | undefined;
    manufacturerName: string | undefined;
    serialNumber: string | undefined;
    opened: boolean;
  }`,
        description: 'Extracts identifying metadata and open state from a connected USB device.',
        returns: `{
    vendorId: number;
    productId: number;
    productName: string | undefined;
    manufacturerName: string | undefined;
    serialNumber: string | undefined;
    opened: boolean;
  }`,
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { WebUsbService } from '@angular-helpers/browser-web-apis/experimental';

@Component({
  selector: 'app-web-usb-demo',
  providers: [WebUsbService],
  template: \`<section><h2>WebUsbService</h2></section>\`,
})
export class UsbComponent {
  private usb = inject(WebUsbService);

  async connectDevice() {
    const device = await this.usb.requestDevice([{ vendorId: 0x1234 }]);
    await device.open();
    console.log('Connected to:', device.productName);
  }
}`,
  },
  {
    id: 'web-nfc',
    name: 'WebNfcService',
    symbolKind: 'service',
    apiName: 'Web NFC',
    description:
      'Provides access to the Web NFC API for reading and writing NFC tags. Supports NDEF message scanning and writing.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/experimental',
    requiresSecureContext: true,
    browserSupport: 'Chrome Android ✓ · Firefox ✗ · Safari ✗ · Edge ✗',
    ssrSupport: 'browser-only',
    notes: [
      'Only available on Android Chrome.',
      'Requires HTTPS.',
      'Physical NFC hardware is required.',
    ],
    category: 'media-device',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description: 'Returns whether the Web NFC API is available.',
        returns: 'boolean',
      },
      {
        name: 'scan',
        signature: 'scan(): Observable<NdefReadingEvent>',
        description: 'Starts scanning for NFC tags and emits NDEF reading events.',
        returns: 'Observable<NdefReadingEvent>',
      },
      {
        name: 'write',
        signature:
          'write(message: NdefMessage | string, options?: NdefWriteOptions): Promise<void>',
        description: 'Writes an NDEF message to an NFC tag.',
        returns: 'Promise<void>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { WebNfcService } from '@angular-helpers/browser-web-apis/experimental';

@Component({
  selector: 'app-web-nfc-demo',
  providers: [WebNfcService],
  template: \`<section><h2>WebNfcService</h2></section>\`,
})
export class NfcComponent {
  private nfc = inject(WebNfcService);

  startScanning() {
    this.nfc.scan().subscribe(event => {
      console.log('Tag:', event.serialNumber);
      console.log('Message:', event.message);
    });
  }

  async writeTag(text: string) {
    await this.nfc.write(text);
  }
}`,
  },
  {
    id: 'payment-request',
    name: 'PaymentRequestService',
    symbolKind: 'service',
    apiName: 'Payment Request',
    description:
      'Wraps the Payment Request API for initiating native payment flows. Supports payment method validation, payment sheet display, and result handling.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/experimental',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Requires HTTPS.',
      'Use canMakePayment() to check if the user has a valid payment method.',
      'show() must be called from a user gesture.',
    ],
    category: 'system',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description: 'Returns whether the Payment Request API is available.',
        returns: 'boolean',
      },
      {
        name: 'canMakePayment',
        signature:
          'canMakePayment(methods: PaymentMethodConfig[], details: PaymentDetailsInit): Promise<boolean>',
        description: 'Checks whether the user can make a payment with the given methods.',
        returns: 'Promise<boolean>',
      },
      {
        name: 'show',
        signature:
          'show(methods: PaymentMethodConfig[], details: PaymentDetailsInit, options?: PaymentOptionsConfig): Promise<PaymentResult>',
        description: 'Shows the payment sheet and returns the result on completion.',
        returns: 'Promise<PaymentResult>',
      },
      {
        name: 'abort',
        signature:
          'abort(methods: PaymentMethodConfig[], details: PaymentDetailsInit): Promise<void>',
        description:
          'Aborts an active payment request flow if the Payment Request API is supported.',
        returns: 'Promise<void>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { PaymentRequestService } from '@angular-helpers/browser-web-apis/experimental';

@Component({
  selector: 'app-payment-request-demo',
  providers: [PaymentRequestService],
  template: \`<section><h2>PaymentRequestService</h2></section>\`,
})
export class CheckoutComponent {
  private payment = inject(PaymentRequestService);

  async pay() {
    const methods = [{ supportedMethods: 'https://google.com/pay' }];
    const details = {
      total: { label: 'Total', amount: { currency: 'USD', value: '9.99' } },
    };
    const result = await this.payment.show(methods, details);
    console.log('Payment:', result.methodName);
  }
}`,
  },
  {
    id: 'credential-management',
    name: 'CredentialManagementService',
    symbolKind: 'service',
    apiName: 'Credential Management',
    description:
      'Wraps the Credential Management API for managing user credentials. Supports password credentials, public key credentials (WebAuthn/passkeys), and silent sign-in prevention.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/experimental',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari partial · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Requires HTTPS.',
      'PublicKeyCredential (WebAuthn) support varies by browser.',
      'Use isConditionalMediationAvailable() to check passkey autofill support.',
    ],
    category: 'security',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when the Credential Management API (navigator.credentials) is available.',
        returns: 'boolean',
      },
      {
        name: 'isPublicKeySupported',
        signature: 'isPublicKeySupported(): boolean',
        description:
          'Returns true when WebAuthn (PublicKeyCredential) is supported by the browser.',
        returns: 'boolean',
      },
      {
        name: 'get',
        signature: 'get(options?: CredentialRequestOptions): Promise<Credential | null>',
        description:
          'Retrieves a stored or federated credential matching the given CredentialRequestOptions.',
        returns: 'Promise<Credential | null>',
      },
      {
        name: 'store',
        signature: 'store(credential: Credential): Promise<void>',
        description: "Stores a Credential in the browser's credential manager.",
        returns: 'Promise<void>',
      },
      {
        name: 'createPasswordCredential',
        signature: 'createPasswordCredential(data: PasswordCredentialData): Promise<Credential>',
        description: 'Creates a PasswordCredential from the provided user credentials data.',
        returns: 'Promise<Credential>',
      },
      {
        name: 'createPublicKeyCredential',
        signature:
          'createPublicKeyCredential(options: PublicKeyCredentialOptions): Promise<Credential | null>',
        description:
          'Creates a new WebAuthn PublicKeyCredential (passkey or security key) using the provided options.',
        returns: 'Promise<Credential | null>',
      },
      {
        name: 'preventSilentAccess',
        signature: 'preventSilentAccess(): Promise<void>',
        description:
          'Prevents automatic silent sign-in on subsequent visits until the user explicitly signs in again.',
        returns: 'Promise<void>',
      },
      {
        name: 'isConditionalMediationAvailable',
        signature: 'isConditionalMediationAvailable(): Promise<boolean>',
        description:
          'Checks whether conditional UI mediation (passkey autofill) is supported by the browser.',
        returns: 'Promise<boolean>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { CredentialManagementService } from '@angular-helpers/browser-web-apis/experimental';

@Component({
  selector: 'app-credential-management-demo',
  providers: [CredentialManagementService],
  template: \`<section><h2>CredentialManagementService</h2></section>\`,
})
export class LoginComponent {
  private credentials = inject(CredentialManagementService);

  async autoLogin() {
    const cred = await this.credentials.get({ mediation: 'optional' });
    if (cred) console.log('Auto-signed in as:', cred.id);
  }

  async saveCredentials(id: string, password: string) {
    const cred = await this.credentials.createPasswordCredential({ id, password });
    await this.credentials.store(cred);
  }
}`,
  },
  {
    id: 'web-locks',
    name: 'WebLocksService',
    symbolKind: 'service',
    apiName: 'Web Locks',
    description:
      'Coordinates exclusive or shared access to a named resource across tabs and workers using the Web Locks API. Useful for preventing concurrent operations on shared resources.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Locks are automatically released when the callback completes or rejects.',
      'Use query() for diagnostics only — do not gate critical logic on it.',
    ],
    category: 'worker-compute',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when the Web Locks API (navigator.locks) is available in the current environment.',
        returns: 'boolean',
      },
      {
        name: 'acquire',
        signature:
          'acquire(name: string, callback: () => Promise<T> | T, options: LockOptionsLike): Promise<T>',
        description: `Acquire a lock and run the callback while holding it. The lock is released
automatically when the callback resolves or rejects.`,
        returns: 'Promise<T>',
      },
      {
        name: 'query',
        signature: 'query(): Promise<LockManagerSnapshot>',
        description: `Query the current lock state. Useful for diagnostics and tests; do not gate
critical-section logic on this — it's a snapshot, not a reservation.`,
        returns: 'Promise<LockManagerSnapshot>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { WebLocksService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-web-locks-demo',
  providers: [WebLocksService],
  template: \`<section><h2>WebLocksService</h2></section>\`,
})
export class SyncComponent {
  private locks = inject(WebLocksService);

  async syncUserData() {
    // Only one tab can execute this at a time
    await this.locks.acquire('user-cache', async () => {
      await this.performSync();
    });
  }

  private async performSync(): Promise<void> {
    // Sync user state safely across tabs
  }
}`,
    fnVersion: {
      name: 'injectWebLocks',
      importPath: '@angular-helpers/browser-web-apis/system',
      returnType: 'WebLocksRef',
      description: `Signal-first, SSR-safe wrapper for the Web Locks API (\`navigator.locks\`). Tracks \`isSupported\`, \`activeLocks\`, and \`error\` signals while coordinating exclusive or shared locks across tabs and workers.`,
      fields: [
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: `True when \`navigator.locks\` is available in the current environment.`,
        },
        {
          name: 'activeLocks',
          type: 'Signal<string[]>',
          description: 'Names of locks currently held through this ref.',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error message from a failed lock operation, or null.',
        },
        {
          name: 'acquire',
          type: '<T>(name: string, callback: () => Promise<T> | T, options?: WebLockOptions) => Promise<T>',
          description: 'Acquires a named lock, runs the callback, and releases automatically.',
        },
        {
          name: 'query',
          type: '() => Promise<WebLockManagerSnapshot>',
          description: 'Returns a diagnostic snapshot of held and pending locks.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectWebLocks } from '@angular-helpers/browser-web-apis/system';

@Component({
  selector: 'app-lock-sync',
  template: \`
    <button (click)="sync()" [disabled]="!locks.isSupported()">Sync</button>
    <p>Active locks: {{ locks.activeLocks().length }}</p>
  \`,
})
export class LockSyncComponent {
  protected readonly locks = injectWebLocks();

  async sync(): Promise<void> {
    await this.locks.acquire('user-sync', async () => {
      await Promise.resolve();
    });
  }
}`,
    },
  },
  {
    id: 'storage-manager',
    name: 'StorageManagerService',
    symbolKind: 'service',
    apiName: 'Storage Manager',
    description:
      'Provides access to the Storage Manager API for checking storage quotas and requesting persistent storage that is protected from automatic eviction.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Storage quota estimates are best-effort and may vary between browsers.',
      'Persistent storage requires user permission in some browsers.',
    ],
    category: 'storage-io',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description: 'Returns true when the Storage Manager API (navigator.storage) is available.',
        returns: 'boolean',
      },
      {
        name: 'estimate',
        signature: 'estimate(): Promise<StorageQuotaEstimate>',
        description:
          "Resolves with the origin's storage usage and quota estimate (StorageQuotaEstimate).",
        returns: 'Promise<StorageQuotaEstimate>',
      },
      {
        name: 'persist',
        signature: 'persist(): Promise<boolean>',
        description:
          'Requests persistent storage for the origin so data is not evicted under storage pressure.',
        returns: 'Promise<boolean>',
      },
      {
        name: 'persisted',
        signature: 'persisted(): Promise<boolean>',
        description: 'Checks whether the origin has already been granted persistent storage.',
        returns: 'Promise<boolean>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { StorageManagerService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-storage-manager-demo',
  providers: [StorageManagerService],
  template: \`<section><h2>StorageManagerService</h2></section>\`,
})
export class StorageComponent {
  private storage = inject(StorageManagerService);

  async checkStorage() {
    const estimate = await this.storage.estimate();
    console.log('Using', estimate.usage, 'of', estimate.quota, 'bytes');
  }

  async requestPersistence() {
    const persisted = await this.storage.persist();
    if (persisted) console.log('Storage is now persistent');
  }
}`,
    fnVersion: {
      name: 'injectStorageManager',
      importPath: '@angular-helpers/browser-web-apis/storage',
      returnType: 'StorageManagerRef',
      description: `Signal-first, SSR-safe wrapper for the StorageManager API (\`navigator.storage\`). Tracks \`isSupported\`, \`estimate\`, \`isPersisted\`, \`busy\`, and \`error\` signals.`,
      fields: [
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: `True when \`navigator.storage.estimate\` is available.`,
        },
        {
          name: 'estimate',
          type: 'Signal<StorageQuotaEstimate | null>',
          description: 'Most recent usage/quota estimate, or null before refresh.',
        },
        {
          name: 'isPersisted',
          type: 'Signal<boolean | null>',
          description: 'Current persistence status, or null before checking.',
        },
        {
          name: 'busy',
          type: 'Signal<boolean>',
          description: 'True while an estimate or persistence request is in flight.',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error message from a failed operation, or null.',
        },
        {
          name: 'refresh',
          type: '() => Promise<StorageQuotaEstimate | null>',
          description: `Fetches a fresh quota estimate and updates \`estimate()\`.`,
        },
        {
          name: 'persist',
          type: '() => Promise<boolean>',
          description: 'Requests persistent storage for the origin.',
        },
        {
          name: 'checkPersisted',
          type: '() => Promise<boolean>',
          description: 'Checks whether storage is already persistent.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectStorageManager } from '@angular-helpers/browser-web-apis/storage';

@Component({
  selector: 'app-storage-quota',
  template: \`
    <button (click)="sm.refresh()" [disabled]="!sm.isSupported() || sm.busy()">Check Quota</button>
    @if (sm.estimate(); as est) {
      <p>Used: {{ est.usage }} / {{ est.quota }} bytes</p>
    }
  \`,
})
export class StorageQuotaComponent {
  protected readonly sm = injectStorageManager();
}`,
    },
  },
  {
    id: 'compression',
    name: 'CompressionService',
    symbolKind: 'service',
    apiName: 'Compression Streams',
    description:
      'Wraps the Compression Streams API for gzip/deflate compression and decompression of Uint8Array data. Useful for reducing transfer sizes or storing compressed data locally.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Safari does not support Compression Streams API as of 2024.',
      'Always use try/catch when compressing/decompressing.',
    ],
    category: 'storage-io',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when CompressionStream and DecompressionStream are available in the browser.',
        returns: 'boolean',
      },
      {
        name: 'compress',
        signature:
          'compress(data: Uint8Array | ArrayBuffer, format: CompressionFormat): Promise<Uint8Array>',
        description: `Compress a \`Uint8Array\`/\`ArrayBuffer\` using the given format.`,
        returns: 'Promise<Uint8Array>',
      },
      {
        name: 'decompress',
        signature:
          'decompress(data: Uint8Array | ArrayBuffer, format: CompressionFormat): Promise<Uint8Array>',
        description: `Decompress a \`Uint8Array\`/\`ArrayBuffer\` using the given format.`,
        returns: 'Promise<Uint8Array>',
      },
      {
        name: 'compressString',
        signature: 'compressString(value: string, format: CompressionFormat): Promise<Uint8Array>',
        description: 'Convenience: compress a UTF-8 string and return the compressed bytes.',
        returns: 'Promise<Uint8Array>',
      },
      {
        name: 'decompressString',
        signature:
          'decompressString(data: Uint8Array | ArrayBuffer, format: CompressionFormat): Promise<string>',
        description: 'Convenience: decompress bytes into a UTF-8 string.',
        returns: 'Promise<string>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { CompressionService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-compression-demo',
  providers: [CompressionService],
  template: \`<section><h2>CompressionService</h2></section>\`,
})
export class CompressionComponent {
  private compression = inject(CompressionService);

  async compressJson(data: unknown): Promise<Uint8Array> {
    const json = JSON.stringify(data);
    return await this.compression.compressString(json, 'gzip');
  }

  async decompressToJson(compressed: Uint8Array): Promise<unknown> {
    const json = await this.compression.decompressString(compressed, 'gzip');
    return JSON.parse(json);
  }
}`,
    fnVersion: {
      name: 'injectCompression',
      importPath: '@angular-helpers/browser-web-apis/system',
      returnType: 'CompressionRef',
      description: `Signal-first, SSR-safe wrapper for the Compression Streams API (\`CompressionStream\` / \`DecompressionStream\`). Tracks \`isSupported\`, \`busy\`, and \`error\` signals with byte and string helpers.`,
      fields: [
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: `True when \`CompressionStream\` and \`DecompressionStream\` are available.`,
        },
        {
          name: 'busy',
          type: 'Signal<boolean>',
          description: 'True while a compress or decompress stream is running.',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error message from a failed stream operation, or null.',
        },
        {
          name: 'compress',
          type: '(data: Uint8Array | ArrayBuffer, format?: CompressionFormat) => Promise<Uint8Array>',
          description: 'Compresses raw bytes using gzip, deflate, or deflate-raw.',
        },
        {
          name: 'decompress',
          type: '(data: Uint8Array | ArrayBuffer, format?: CompressionFormat) => Promise<Uint8Array>',
          description: 'Decompresses raw bytes.',
        },
        {
          name: 'compressString',
          type: '(value: string, format?: CompressionFormat) => Promise<Uint8Array>',
          description: 'Compresses a UTF-8 string into bytes.',
        },
        {
          name: 'decompressString',
          type: '(data: Uint8Array | ArrayBuffer, format?: CompressionFormat) => Promise<string>',
          description: 'Decompresses bytes back into a UTF-8 string.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectCompression } from '@angular-helpers/browser-web-apis/system';

@Component({
  selector: 'app-compressor',
  template: \`
    <button (click)="run()" [disabled]="!cmp.isSupported() || cmp.busy()">Compress</button>
  \`,
})
export class CompressorComponent {
  protected readonly cmp = injectCompression();

  async run(): Promise<void> {
    const bytes = await this.cmp.compressString('hello angular', 'gzip');
    await this.cmp.decompressString(bytes, 'gzip');
  }
}`,
    },
  },
  {
    id: 'web-transport',
    name: 'injectWebTransportResource',
    symbolKind: 'function',
    apiName: 'WebTransport (Signal Resource)',
    description:
      'Provides modern, low-latency, HTTP/3 & QUIC multiplexed stream and datagram transport via Angular Signal rxResource().',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Edge ✓ · Safari (Experimental) · Firefox (Partial)',
    ssrSupport: 'browser-only',
    notes: [
      'Requires HTTP/3 & QUIC enabled server.',
      'Supports datagrams (unreliable) and multiplexed streams (reliable).',
      'Integrates with rxResource() and DestroyRef for automatic cleanup.',
    ],
    category: 'network',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description: 'Returns true when the browser supports the WebTransport API.',
        returns: 'boolean',
      },
      {
        name: 'connect',
        signature: 'connect(url: string | URL, options?: WebTransportOptions): Promise<void>',
        description:
          'Establishes a WebTransport session to the given URL and resolves once the connection is ready.',
        returns: 'Promise<void>',
      },
      {
        name: 'sendDatagram',
        signature: 'sendDatagram(data: Uint8Array | ArrayBuffer): Promise<void>',
        description:
          'Sends an unreliable, low-latency datagram payload over the active WebTransport session.',
        returns: 'Promise<void>',
      },
      {
        name: 'createUnidirectionalStream',
        signature: 'createUnidirectionalStream(): Promise<WritableStream<Uint8Array>>',
        description:
          'Opens a new client-initiated unidirectional WritableStream<Uint8Array> on the active session.',
        returns: 'Promise<WritableStream<Uint8Array>>',
      },
      {
        name: 'createBidirectionalStream',
        signature: 'createBidirectionalStream(): Promise<WebTransportBidirectionalStream>',
        description:
          'Opens a new client-initiated WebTransportBidirectionalStream on the active session.',
        returns: 'Promise<WebTransportBidirectionalStream>',
      },
      {
        name: 'close',
        signature: 'close(closeInfo?: WebTransportCloseInfo): void',
        description:
          'Closes the active WebTransport session with optional close code and reason metadata.',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { injectWebTransportResource } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-web-transport-demo',
  template: \`
    <p>Status: {{ wt.status() }}</p>
    <p>Datagram: {{ wt.datagram() }}</p>
    <button (click)="send()">Send Datagram</button>
  \`,
})
export class RealtimeComponent {
  readonly url = signal('https://example.com/webtransport');
  readonly wt = injectWebTransportResource(this.url);

  async send() {
    await this.wt.sendDatagram(new TextEncoder().encode('Hello WebTransport!'));
  }
}`,
  },
  {
    id: 'device-motion',
    name: 'DeviceMotionService',
    symbolKind: 'service',
    description:
      'Provides reactive access to the DeviceMotionEvent API for accelerometer and gyroscope motion data with iOS permission support.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ (permission) · Edge ✓',
    category: 'media-device',
    ssrSupport: 'browser-only',
    notes: [],
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description: 'Checks whether DeviceMotionEvent is supported in the current browser.',
        returns: 'boolean',
      },
      {
        name: 'requestPermission',
        signature: 'requestPermission(): Promise<PermissionState>',
        description: 'Requests motion sensor permission on platforms that require it (iOS Safari).',
        returns: 'Promise<PermissionState>',
      },
      {
        name: 'watch',
        signature: 'watch(): Observable<DeviceMotionData>',
        description: 'Streams device acceleration and rotation rate updates.',
        returns: 'Observable<DeviceMotionData>',
      },
    ],
    example: `import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DeviceMotionService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-device-motion-demo',
  template: \`
    <p>Supported: {{ supported }}</p>
    <p>Acceleration X: {{ accelX() ?? 'waiting' }}</p>
  \`,
})
export class DeviceMotionDemoComponent {
  private readonly motion = inject(DeviceMotionService);
  protected readonly supported = this.motion.isSupported();
  protected readonly accelX = signal<number | null>(null);

  constructor() {
    this.motion
      .watch()
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((data) => this.accelX.set(data?.acceleration?.x ?? null));
  }
}`,
  },
  {
    id: 'device-orientation',
    name: 'DeviceOrientationService',
    symbolKind: 'service',
    description:
      'Provides reactive access to the DeviceOrientationEvent API for compass heading and physical device tilt (alpha, beta, gamma).',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ (permission) · Edge ✓',
    category: 'media-device',
    ssrSupport: 'browser-only',
    notes: [],
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description: 'Checks whether DeviceOrientationEvent is supported.',
        returns: 'boolean',
      },
      {
        name: 'requestPermission',
        signature: 'requestPermission(): Promise<PermissionState>',
        description: 'Requests orientation sensor permission on platforms that require it.',
        returns: 'Promise<PermissionState>',
      },
      {
        name: 'watch',
        signature: 'watch(): Observable<DeviceOrientationData>',
        description: 'Streams alpha, beta, and gamma orientation updates.',
        returns: 'Observable<DeviceOrientationData>',
      },
    ],
    example: `import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DeviceOrientationService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-device-orientation-demo',
  template: \`
    <p>Supported: {{ supported }}</p>
    <p>Alpha: {{ alpha() ?? 'waiting' }}</p>
  \`,
})
export class DeviceOrientationDemoComponent {
  private readonly orientation = inject(DeviceOrientationService);
  protected readonly supported = this.orientation.isSupported();
  protected readonly alpha = signal<number | null>(null);

  constructor() {
    this.orientation
      .watch()
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((data) => this.alpha.set(data?.alpha ?? null));
  }
}`,
  },
  {
    id: 'speech-recognition',
    name: 'SpeechRecognitionService',
    symbolKind: 'service',
    description:
      'Wraps the Web Speech Recognition API with reactive transcript streams and lifecycle-safe cleanup.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✗ · Safari ✓ · Edge ✓',
    category: 'media-device',
    ssrSupport: 'browser-only',
    notes: [],
    methods: [
      {
        name: 'watch',
        signature: 'watch(config: SpeechRecognitionConfig): Observable<SpeechRecognitionEvent>',
        description: 'Watches speech recognition events in real-time.',
        returns: 'Observable<SpeechRecognitionEvent>',
      },
      {
        name: 'stop',
        signature: 'stop(): void',
        description: 'Stop the speech recognition service (saves recognized audio).',
        returns: 'void',
      },
      {
        name: 'abort',
        signature: 'abort(): void',
        description: 'Abort the speech recognition service (immediately drops connection).',
        returns: 'void',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { SpeechRecognitionService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-speech-recognition-demo',
  template: \`
    <button (click)="start()">Listen</button>
    <button (click)="stop()">Stop</button>
    <p>Transcript: {{ transcript() }}</p>
  \`,
})
export class SpeechRecognitionDemoComponent {
  private readonly speech = inject(SpeechRecognitionService);
  protected readonly transcript = signal('');

  start(): void {
    this.speech.watch({ lang: 'en-US', interimResults: true }).subscribe((event) => {
      if (event.type === 'result' && event.results?.length) {
        this.transcript.set(event.results[0].transcript);
      }
    });
  }

  stop(): void {
    this.speech.stop();
  }
}`,
  },
  {
    id: 'web-hid',
    name: 'WebHidService',
    symbolKind: 'service',
    description:
      'Provides typed Angular integration for the WebHID API to connect and communicate with Human Interface Devices.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✗ · Safari ✗ · Edge ✓',
    category: 'media-device',
    ssrSupport: 'browser-only',
    notes: [],
    methods: [
      {
        name: 'requestDevice',
        signature: 'requestDevice(options: HIDDeviceRequestOptions): Promise<HIDDevice[]>',
        description: 'Requests one or more HID devices from the user.',
        returns: 'Promise<HIDDevice[]>',
      },
      {
        name: 'getDevices',
        signature: 'getDevices(): Promise<HIDDevice[]>',
        description: 'Gets a list of HID devices already paired with this origin.',
        returns: 'Promise<HIDDevice[]>',
      },
      {
        name: 'openDevice',
        signature: 'openDevice(device: HIDDevice): Promise<void>',
        description: 'Opens the specified HID device.',
        returns: 'Promise<void>',
      },
      {
        name: 'closeDevice',
        signature: 'closeDevice(device: HIDDevice): Promise<void>',
        description: 'Closes the specified HID device.',
        returns: 'Promise<void>',
      },
      {
        name: 'sendReport',
        signature:
          'sendReport(device: HIDDevice, reportId: number, data: BufferSource): Promise<void>',
        description: 'Sends an output report to the HID device.',
        returns: 'Promise<void>',
      },
      {
        name: 'sendFeatureReport',
        signature:
          'sendFeatureReport(device: HIDDevice, reportId: number, data: BufferSource): Promise<void>',
        description: 'Sends a feature report to the HID device.',
        returns: 'Promise<void>',
      },
      {
        name: 'receiveFeatureReport',
        signature: 'receiveFeatureReport(device: HIDDevice, reportId: number): Promise<DataView>',
        description: 'Receives a feature report from the HID device.',
        returns: 'Promise<DataView>',
      },
      {
        name: 'watchDevices',
        signature: 'watchDevices(): Observable<HIDConnectionEvent>',
        description: 'Observes HID device connection and disconnection events.',
        returns: 'Observable<HIDConnectionEvent>',
      },
      {
        name: 'watchInputReports',
        signature: 'watchInputReports(device: HIDDevice): Observable<HIDInputReportEvent>',
        description: 'Observes input reports received from the specified HID device.',
        returns: 'Observable<HIDInputReportEvent>',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { WebHidService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-web-hid-demo',
  template: \`
    <p>Supported: {{ supported }}</p>
    <button (click)="connect()">Request HID Device</button>
    <p>Paired devices: {{ deviceCount() }}</p>
  \`,
})
export class WebHidDemoComponent {
  private readonly hid = inject(WebHidService);
  protected readonly supported = this.hid.isSupported();
  protected readonly deviceCount = signal(0);

  async connect(): Promise<void> {
    const devices = await this.hid.requestDevice({ filters: [] });
    this.deviceCount.set(devices.length);
  }
}`,
  },
  {
    id: 'web-serial',
    name: 'WebSerialService',
    symbolKind: 'service',
    description:
      'Provides typed Angular integration for the Web Serial API to open, read, and write to serial ports.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✗ · Safari ✗ · Edge ✓',
    category: 'media-device',
    ssrSupport: 'browser-only',
    notes: [],
    methods: [
      {
        name: 'requestPort',
        signature: 'requestPort(options?: SerialPortRequestOptions): Promise<SerialPort>',
        description: 'Requests a serial port from the user.',
        returns: 'Promise<SerialPort>',
      },
      {
        name: 'getPorts',
        signature: 'getPorts(): Promise<SerialPort[]>',
        description: 'Gets a list of serial ports the user has already granted access to.',
        returns: 'Promise<SerialPort[]>',
      },
      {
        name: 'openPort',
        signature: 'openPort(port: SerialPort, options: SerialOptions): Promise<void>',
        description: 'Opens the serial port with the specified configuration options.',
        returns: 'Promise<void>',
      },
      {
        name: 'closePort',
        signature: 'closePort(port: SerialPort): Promise<void>',
        description:
          'Closes the serial port after cancelling any active readers and awaiting lock release.',
        returns: 'Promise<void>',
      },
      {
        name: 'read',
        signature: 'read(port: SerialPort): Observable<Uint8Array>',
        description: 'Streams incoming binary data from an open serial port.',
        returns: 'Observable<Uint8Array>',
      },
      {
        name: 'write',
        signature:
          'write(port: SerialPort, data: BufferSource | Uint8Array | string): Promise<void>',
        description: 'Writes data to an open serial port.',
        returns: 'Promise<void>',
      },
      {
        name: 'watchPorts',
        signature: 'watchPorts(): Observable<SerialConnectionEvent>',
        description: 'Observes serial port connection and disconnection events.',
        returns: 'Observable<SerialConnectionEvent>',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { WebSerialService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-web-serial-demo',
  template: \`
    <p>Supported: {{ supported }}</p>
    <button (click)="connect()">Request Serial Port</button>
    <p>Status: {{ status() }}</p>
  \`,
})
export class WebSerialDemoComponent {
  private readonly serial = inject(WebSerialService);
  protected readonly supported = this.serial.isSupported();
  protected readonly status = signal('Disconnected');

  async connect(): Promise<void> {
    const port = await this.serial.requestPort();
    this.status.set(port ? 'Connected' : 'No port selected');
  }
}`,
  },
  {
    id: 'live-announcer',
    name: 'LiveAnnouncerService',
    symbolKind: 'service',
    description:
      'Shared ARIA live region announcer for browser directives and application components. Creates at most one visually-hidden live region per document and cleans it up automatically on destroy.',
    scope: 'root',
    importPath: '@angular-helpers/browser-web-apis/a11y',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    category: 'system',
    ssrSupport: 'ssr-noop',
    notes: [
      'Imported from the dedicated @angular-helpers/browser-web-apis/a11y entry point.',
      'SSR-safe: skips DOM manipulation when running outside the browser platform.',
      'Uses polite (role="status") or assertive (role="alert") live regions and cleans up automatically via DestroyRef.',
      'Pairs cleanly with BrowserApiError for announcing structured error feedback across browser helpers.',
    ],
    methods: [
      {
        name: 'announce',
        signature: 'announce(message: string, politeness: LiveAnnouncerPoliteness): void',
        description:
          'Announces a message to screen readers via a shared visually-hidden ARIA live region.',
        returns: 'void',
      },
      {
        name: 'clear',
        signature: 'clear(): void',
        description: 'Clears any pending announcement timer and empties the live region text.',
        returns: 'void',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-save-status',
  template: \`<button (click)="save()">Save changes</button>\`,
})
export class SaveStatusComponent {
  private readonly announcer = inject(LiveAnnouncerService);

  save(): void {
    this.announcer.announce('Changes saved to local storage', 'polite');
  }
}`,
  },
  {
    id: 'inject-active-element',
    name: 'injectActiveElement',
    symbolKind: 'function',
    apiName: 'injectActiveElement',
    description: `Tracks the currently focused DOM element reactively via passive \`focusin\` and \`focusout\` document listeners, with optional open Shadow DOM traversal.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    notes: [
      'Traverses open shadow roots by default (deep: true); pass { deep: false } to stay in the light DOM.',
      'SSR-safe: returns a readonly Signal holding null on the server without attaching listeners.',
      'Automatically cleans up listeners via DestroyRef and accepts an optional { injector }.',
    ],
    methods: [
      {
        name: 'injectActiveElement',
        signature: 'injectActiveElement(options?: ActiveElementOptions): Signal<Element | null>',
        description:
          'Returns a readonly signal containing the currently focused Element or null when no element is focused.',
        returns: 'Signal<Element | null>',
      },
    ],
    fnVersion: {
      name: 'injectActiveElement',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'Signal<Element | null>',
      description: 'Reactive signal tracking document.activeElement across focus transitions.',
      fields: [
        {
          name: 'deep',
          type: 'boolean',
          description:
            'Optional option (default: true) to traverse open shadow roots for the deepest focused element.',
        },
        {
          name: 'injector',
          type: 'Injector',
          description: 'Optional Angular Injector when invoked outside an injection context.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectActiveElement } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-active-element-fn-demo',
  template: \`
    <input placeholder="Focus me" />
    <p>Active tag: {{ activeElement()?.tagName ?? 'none' }}</p>
  \`,
})
export class ActiveElementFnDemoComponent {
  protected readonly activeElement = injectActiveElement({ deep: true });
}`,
    },
    example: `import { Component, computed } from '@angular/core';
import { injectActiveElement } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-focus-tracker',
  template: \`
    <input placeholder="Focus me" />
    <p>Focused tag: {{ focusedTag() }}</p>
  \`,
})
export class FocusTrackerComponent {
  readonly activeElement = injectActiveElement();
  readonly focusedTag = computed(() => this.activeElement()?.tagName ?? 'NONE');
}`,
  },
  {
    id: 'inject-click-outside',
    name: 'injectClickOutside',
    symbolKind: 'function',
    apiName: 'injectClickOutside',
    description: `Detects pointer or click interactions outside a target element or Signal target, with Shadow DOM \`composedPath()\` support and ignored elements/selectors.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    notes: [
      'Supports static Elements, ElementRef, and reactive Signal<ElementRef | Element | undefined> targets such as viewChild().',
      'Pass options.ignore with CSS selectors, Elements, ElementRefs, or Signals (e.g., a trigger button) to exclude clicks from firing the handler.',
      'Returns an idempotent cleanup function and automatically removes document listeners on DestroyRef teardown.',
    ],
    methods: [
      {
        name: 'injectClickOutside',
        signature:
          'injectClickOutside(target: ElementInput, handler: (event: MouseEvent | PointerEvent) => void, options?: ClickOutsideOptions): EventListenerCleanup',
        description:
          'Registers a document listener that invokes handler when clicks occur outside the target element.',
        returns: 'EventListenerCleanup',
      },
    ],
    fnVersion: {
      name: 'injectClickOutside',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'EventListenerCleanup',
      description: 'Detects clicks outside a target element and returns a manual cleanup callback.',
      fields: [
        {
          name: 'ignore',
          type: 'readonly ClickOutsideIgnoreTarget[]',
          description:
            'Optional list of elements, ElementRefs, Signals, or CSS selectors to ignore.',
        },
        {
          name: 'event',
          type: "'click' | 'pointerdown' | 'mousedown'",
          description: "Document event type to listen for (default: 'click').",
        },
        {
          name: 'capture',
          type: 'boolean',
          description: 'Whether to listen in the capture phase (default: true).',
        },
      ],
      example: `import { Component, ElementRef, signal, viewChild } from '@angular/core';
import { injectClickOutside } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-click-outside-fn-demo',
  template: \`
    <div #menu>
      <button (click)="open.set(!open())">Toggle Menu</button>
      @if (open()) {
        <p>Click outside to close</p>
      }
    </div>
  \`,
})
export class ClickOutsideFnDemoComponent {
  protected readonly menuRef = viewChild<ElementRef<HTMLElement>>('menu');
  protected readonly open = signal(true);
  protected readonly stop = injectClickOutside(this.menuRef, () => this.open.set(false));
}`,
    },
    example: `import { Component, ElementRef, signal, viewChild } from '@angular/core';
import { injectClickOutside } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-dropdown',
  template: \`
    <button #trigger (click)="open.set(!open())">Toggle menu</button>
    @if (open()) {
      <div #panel role="menu">Dropdown content</div>
    }
  \`,
})
export class DropdownComponent {
  readonly open = signal(false);
  readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  readonly trigger = viewChild<ElementRef<HTMLElement>>('trigger');

  constructor() {
    injectClickOutside(this.panel, () => this.open.set(false), {
      ignore: [this.trigger],
    });
  }
}`,
  },
  {
    id: 'inject-element-bounding',
    name: 'injectElementBounding',
    symbolKind: 'function',
    apiName: 'injectElementBounding',
    description: `Tracks reactive \`DOMRect\` coordinates (\`x\`, \`y\`, \`top\`, \`right\`, \`bottom\`, \`left\`, \`width\`, \`height\`) of an element by combining \`ResizeObserver\` with passive window scroll and resize listeners.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    notes: [
      'Accepts static Elements, ElementRef, or reactive viewChild() Signal targets.',
      'SSR-safe: returns 0 for all coordinate signals and a no-op update() callback on the server.',
      'Call bounds.update() to force an immediate recalculation after programmatic layout changes.',
    ],
    methods: [
      {
        name: 'injectElementBounding',
        signature:
          'injectElementBounding(target: ElementInput, options?: ElementBoundingOptions): ElementBoundingRef',
        description:
          'Creates reactive signals for all DOMRect coordinates and a manual update() trigger.',
        returns: 'ElementBoundingRef',
      },
      {
        name: 'update',
        signature: 'update(): void',
        description: 'Re-measures getBoundingClientRect() on the resolved target element.',
        returns: 'void',
      },
    ],
    fnVersion: {
      name: 'injectElementBounding',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'ElementBoundingRef',
      description:
        'Reactive DOMRect coordinates and dimensions for a DOM element or Signal target.',
      fields: [
        {
          name: 'x / y',
          type: 'Signal<number>',
          description: 'Horizontal and vertical viewport coordinates of the element.',
        },
        {
          name: 'top / right / bottom / left',
          type: 'Signal<number>',
          description: 'Bounding box edge offsets relative to the viewport.',
        },
        {
          name: 'width / height',
          type: 'Signal<number>',
          description: 'Measured border-box width and height in pixels.',
        },
        {
          name: 'update',
          type: '() => void',
          description: 'Manually recalculates the bounding rect on demand.',
        },
      ],
      example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectElementBounding } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-element-bounding-fn-demo',
  template: \`
    <div #box style="padding: 1rem; border: 1px solid">
      Size: {{ rect.width() }} × {{ rect.height() }}
    </div>
  \`,
})
export class ElementBoundingFnDemoComponent {
  protected readonly boxRef = viewChild<ElementRef<HTMLElement>>('box');
  protected readonly rect = injectElementBounding(this.boxRef);
}`,
    },
    example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectElementBounding } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-measured-card',
  template: \`
    <div #card>
      Size: {{ bounds.width() }} x {{ bounds.height() }} (top: {{ bounds.top() }})
    </div>
  \`,
})
export class MeasuredCardComponent {
  readonly card = viewChild<ElementRef<HTMLDivElement>>('card');
  readonly bounds = injectElementBounding(this.card);
}`,
  },
  {
    id: 'inject-event-listener',
    name: 'injectEventListener',
    symbolKind: 'function',
    apiName: 'injectEventListener',
    description: `Attaches a strongly typed DOM event listener to \`Window\`, \`Document\`, \`Element\`, \`ElementRef\`, \`EventTarget\`, or a reactive \`Signal\` target with automatic \`DestroyRef\` cleanup.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    notes: [
      'Overloaded for WindowEventMap, DocumentEventMap, HTMLElementEventMap, SVGElementEventMap, and custom events.',
      'Re-attaches automatically when a Signal target changes and detaches cleanly on DestroyRef teardown.',
      'SSR-safe: returns a no-op cleanup function on the server without touching DOM APIs.',
    ],
    methods: [
      {
        name: 'injectEventListener',
        signature:
          'injectEventListener<K>(target: EventTargetInput, event: K, listener: (event) => void, options?: InjectEventListenerOptions): EventListenerCleanup',
        description:
          'Registers a typed event listener and returns an idempotent cleanup callback to stop listening early.',
        returns: 'EventListenerCleanup',
      },
    ],
    fnVersion: {
      name: 'injectEventListener',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'EventListenerCleanup',
      description: 'Typed DOM event listener with reactive Signal target and DestroyRef cleanup.',
      fields: [
        {
          name: 'passive / capture / once',
          type: 'AddEventListenerOptions',
          description: 'Standard native addEventListener options forwarded directly.',
        },
        {
          name: 'injector',
          type: 'Injector',
          description: 'Optional Angular Injector when invoked outside an injection context.',
        },
      ],
      example: `import { Component, signal } from '@angular/core';
import { injectEventListener } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-event-listener-fn-demo',
  template: \`<p>Last key: {{ lastKey() || 'Press any key' }}</p>\`,
})
export class EventListenerFnDemoComponent {
  protected readonly lastKey = signal('');
  protected readonly stop = injectEventListener(document, 'keydown', (e) =>
    this.lastKey.set(e.key),
  );
}`,
    },
    example: `import { Component, DOCUMENT, inject, signal } from '@angular/core';
import { injectEventListener } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-shortcut-listener',
  template: \`<p>Last key pressed: {{ lastKey() }}</p>\`,
})
export class ShortcutListenerComponent {
  private readonly doc = inject(DOCUMENT);
  readonly lastKey = signal('none');

  constructor() {
    injectEventListener(this.doc, 'keydown', (event) => {
      this.lastKey.set(event.key);
    });
  }
}`,
  },
  {
    id: 'inject-window-size',
    name: 'injectWindowSize',
    symbolKind: 'function',
    apiName: 'injectWindowSize',
    description: `Tracks reactive viewport \`width\` and \`height\` signals using passive \`resize\` and optional \`orientationchange\` listeners on \`WINDOW\`.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-window-scroll', 'inject-media-query', 'inject-element-bounding'],
    notes: [
      'SSR-safe: returns initialWidth and initialHeight (default 0) on the server without reading window.',
      'Set includeScrollbar: false to measure document.documentElement.clientWidth / clientHeight instead of window.innerWidth / innerHeight.',
      'Automatically removes window listeners when the owning DestroyRef is destroyed.',
    ],
    methods: [
      {
        name: 'injectWindowSize',
        signature: 'injectWindowSize(options?: WindowSizeOptions): WindowSizeRef',
        description:
          'Returns readonly width and height signals that update on viewport resize and orientation changes.',
        returns: 'WindowSizeRef',
      },
    ],
    fnVersion: {
      name: 'injectWindowSize',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'WindowSizeRef',
      description: 'Reactive viewport width and height signals with SSR fallback options.',
      fields: [
        {
          name: 'width',
          type: 'Signal<number>',
          description: 'Current viewport width in pixels.',
        },
        {
          name: 'height',
          type: 'Signal<number>',
          description: 'Current viewport height in pixels.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectWindowSize } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-window-size-fn-demo',
  template: \`<p>Viewport: {{ size.width() }} × {{ size.height() }}</p>\`,
})
export class WindowSizeFnDemoComponent {
  protected readonly size = injectWindowSize({ initialWidth: 1280, initialHeight: 720 });
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectWindowSize } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-viewport-size',
  template: \`<p>Viewport: {{ viewport.width() }} x {{ viewport.height() }}px</p>\`,
})
export class ViewportSizeComponent {
  readonly viewport = injectWindowSize({ initialWidth: 1280, initialHeight: 720 });
}`,
  },
  {
    id: 'inject-media-query',
    name: 'injectMediaQuery',
    symbolKind: 'function',
    apiName: 'injectMediaQuery',
    description: `Evaluates a static or reactive \`Signal<string>\` CSS media query via \`window.matchMedia()\` and returns a readonly \`Signal<boolean>\` (or a \`Pausable\` \`MediaQueryRef\` when \`{ controls: true }\` is passed).`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-window-size', 'core/pausable'],
    notes: [
      'Accepts either a static string or a reactive Signal<string> (MaybeSignal<string>) and re-subscribes when the query changes.',
      'Pass { controls: true } to receive a MediaQueryRef with isActive, pause(), resume(), stop(), and isSupported.',
      'SSR-safe: returns options.defaultValue (default false) on the server.',
    ],
    methods: [
      {
        name: 'injectMediaQuery',
        signature:
          'injectMediaQuery(query: MaybeSignal<string>, options?: MediaQueryOptions): Signal<boolean> | MediaQueryRef',
        description:
          'Returns a reactive boolean signal (or MediaQueryRef when controls: true) reflecting whether the media query matches.',
        returns: 'Signal<boolean> | MediaQueryRef',
      },
    ],
    fnVersion: {
      name: 'injectMediaQuery',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'Signal<boolean> | MediaQueryRef',
      description: 'Reactive CSS media query matcher with optional Pausable controls.',
      fields: [
        {
          name: 'value',
          type: 'Signal<boolean>',
          description: 'Present when controls: true; indicates whether the media query matches.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'Present when controls: true; true when window.matchMedia is available.',
        },
        {
          name: 'isActive / pause / resume / stop',
          type: 'Pausable',
          description:
            'Present when controls: true; lifecycle controls for the media query listener.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectMediaQuery } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-media-query-fn-demo',
  template: \`<p>Compact layout: {{ isCompact() }}</p>\`,
})
export class MediaQueryFnDemoComponent {
  protected readonly isCompact = injectMediaQuery('(max-width: 768px)');
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectMediaQuery } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-responsive-nav',
  template: \`
    <p>Layout: {{ isMobile() ? 'Compact' : 'Desktop' }}</p>
    <p>Dark mode: {{ darkMode.value() ? 'On' : 'Off' }}</p>
  \`,
})
export class ResponsiveNavComponent {
  readonly isMobile = injectMediaQuery('(max-width: 768px)');
  readonly darkMode = injectMediaQuery('(prefers-color-scheme: dark)', { controls: true });
}`,
  },
  {
    id: 'inject-mouse-position',
    name: 'injectMousePosition',
    symbolKind: 'function',
    apiName: 'injectMousePosition',
    description: `Tracks mouse pointer coordinates (\`x\`, \`y\`, \`clientX\`, \`clientY\`, \`pageX\`, \`pageY\`, \`screenX\`, \`screenY\`) using a shared passive \`mousemove\` listener coalesced per animation frame outside \`NgZone\`.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    notes: [
      'Shares a single passive window mousemove listener across consumers and coalesces updates via requestAnimationFrame by default.',
      'Pass { controls: true } to receive a MousePositionRef implementing Pausable (pause/resume/stop).',
      'SSR-safe: returns zeroed coordinates on the server without accessing window.',
    ],
    methods: [
      {
        name: 'injectMousePosition',
        signature:
          'injectMousePosition(options?: MousePositionOptions): Signal<MousePosition> | MousePositionRef',
        description:
          'Returns a reactive MousePosition signal (or MousePositionRef when controls: true).',
        returns: 'Signal<MousePosition> | MousePositionRef',
      },
    ],
    fnVersion: {
      name: 'injectMousePosition',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'Signal<MousePosition> | MousePositionRef',
      description:
        'Frame-coalesced reactive mouse pointer coordinates with optional Pausable controls.',
      fields: [
        {
          name: 'x / y',
          type: 'number',
          description: 'Viewport-relative pointer coordinates (aliases of clientX / clientY).',
        },
        {
          name: 'pageX / pageY',
          type: 'number',
          description: 'Document-relative pointer coordinates.',
        },
        {
          name: 'screenX / screenY',
          type: 'number',
          description: 'Screen-relative pointer coordinates.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectMousePosition } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-mouse-position-fn-demo',
  template: \`<p>Pointer: ({{ pointer.x() }}, {{ pointer.y() }})</p>\`,
})
export class MousePositionFnDemoComponent {
  protected readonly pointer = injectMousePosition();
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectMousePosition } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-pointer-hud',
  template: \`
    <p>Cursor: {{ pointer.value().x }}, {{ pointer.value().y }}</p>
    <button (click)="pointer.isActive() ? pointer.pause() : pointer.resume()">
      {{ pointer.isActive() ? 'Pause' : 'Resume' }}
    </button>
  \`,
})
export class PointerHudComponent {
  readonly pointer = injectMousePosition({ controls: true });
}`,
  },
  {
    id: 'inject-window-scroll',
    name: 'injectWindowScroll',
    symbolKind: 'function',
    apiName: 'injectWindowScroll',
    description: `Tracks reactive window scroll coordinates (\`x\`, \`y\`) via a shared passive \`scroll\` listener coalesced to at most one signal flush per animation frame outside \`NgZone\`.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-scroll', 'inject-infinite-scroll', 'inject-window-size', 'core/pausable'],
    notes: [
      'Shares one passive window scroll listener per Window and avoids change detection storms with rAF coalescing.',
      'Pass { controls: true } for a Pausable WindowScrollRef with pause(), resume(), and stop().',
      'SSR-safe: returns { x: 0, y: 0 } on the server without touching window.',
    ],
    methods: [
      {
        name: 'injectWindowScroll',
        signature:
          'injectWindowScroll(options?: WindowScrollOptions): Signal<ScrollPosition> | WindowScrollRef',
        description:
          'Returns a reactive ScrollPosition signal (or WindowScrollRef when controls: true).',
        returns: 'Signal<ScrollPosition> | WindowScrollRef',
      },
    ],
    fnVersion: {
      name: 'injectWindowScroll',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'Signal<ScrollPosition> | WindowScrollRef',
      description:
        'Frame-coalesced reactive window scroll coordinates with optional Pausable controls.',
      fields: [
        {
          name: 'x',
          type: 'number',
          description: 'Horizontal scroll offset in pixels (window.scrollX).',
        },
        {
          name: 'y',
          type: 'number',
          description: 'Vertical scroll offset in pixels (window.scrollY).',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectWindowScroll } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-window-scroll-fn-demo',
  template: \`<p>Scroll: ({{ scroll.x() }}, {{ scroll.y() }})</p>\`,
})
export class WindowScrollFnDemoComponent {
  protected readonly scroll = injectWindowScroll();
}`,
    },
    example: `import { Component, computed } from '@angular/core';
import { injectWindowScroll } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-sticky-header',
  template: \`
    <header [class.elevated]="isScrolled()">
      Scroll Y: {{ scroll().y }}px
    </header>
  \`,
})
export class StickyHeaderComponent {
  readonly scroll = injectWindowScroll();
  readonly isScrolled = computed(() => this.scroll().y > 24);
}`,
  },
  {
    id: 'inject-scroll',
    name: 'injectScroll',
    apiName: 'injectScroll',
    symbolKind: 'function',
    description: `Tracks reactive scroll coordinates (\`x\`, \`y\`), scrolling activity (\`isScrolling\`), edge arrival state (\`arrivedState\`), and movement \`directions\` for any \`HTMLElement\`, \`SVGElement\`, \`Window\`, \`Document\`, \`ElementRef\`, or deferred \`Signal\` target.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-infinite-scroll', 'inject-window-scroll', 'inject-element-bounding'],
    notes: [
      'Attaches passive scroll listeners outside NgZone by default and coalesces rapid scroll bursts via requestAnimationFrame or optional throttle.',
      'Supports deferred viewChild() signals, edge offset thresholds, idle stop detection, measure(), programmatic scrollTo(), and Pausable controls.',
      'SSR-safe: returns safe default signal values and no-op controls on the server without touching browser globals.',
    ],
    methods: [
      {
        name: 'injectScroll',
        signature: 'injectScroll(target: ScrollTargetInput, options?: ScrollOptions): ScrollRef',
        description:
          'Returns a ScrollRef with reactive x, y, isScrolling, arrivedState, directions, measure(), scrollTo(), and Pausable controls.',
        returns: 'ScrollRef',
      },
    ],
    fnVersion: {
      name: 'injectScroll',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'ScrollRef',
      description:
        'Composable reactive scroll state for overflow containers, Window, and Document targets.',
      fields: [
        {
          name: 'x',
          type: 'Signal<number>',
          description: 'Horizontal scroll offset in pixels.',
        },
        {
          name: 'y',
          type: 'Signal<number>',
          description: 'Vertical scroll offset in pixels.',
        },
        {
          name: 'isScrolling',
          type: 'Signal<boolean>',
          description: 'Whether the target is actively scrolling (clears after idle ms).',
        },
        {
          name: 'arrivedState',
          type: 'Signal<ScrollEdges>',
          description: 'Whether scroll has reached top, bottom, left, or right edges.',
        },
        {
          name: 'directions',
          type: 'Signal<ScrollEdges>',
          description: 'Direction of the most recent scroll movement.',
        },
        {
          name: 'measure',
          type: '() => void',
          description: 'Synchronously re-measures scroll coordinates and arrivedState.',
        },
        {
          name: 'scrollTo',
          type: '(options: ScrollToPositionOptions) => void',
          description: 'Programmatically scrolls the target using the configured behavior.',
        },
      ],
      example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectScroll } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-scroll-panel-demo',
  template: \`
    <div #panel style="height: 240px; overflow: auto">
      <p>Y: {{ scroll.y() }}px (at top: {{ scroll.arrivedState().top }})</p>
    </div>
    <button type="button" (click)="scroll.scrollTo({ y: 0, behavior: 'smooth' })">
      Back to top
    </button>
  \`,
})
export class ScrollPanelDemoComponent {
  readonly panel = viewChild<ElementRef<HTMLDivElement>>('panel');
  readonly scroll = injectScroll(this.panel, { offset: { bottom: 32 } });
}`,
    },
    example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectScroll } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-scrollable-table',
  template: \`
    <section [class.has-shadow]="!scroll.arrivedState().top">
      <div #viewport style="max-height: 320px; overflow-y: auto">
        <p>Scrolling: {{ scroll.isScrolling() }} · Y: {{ scroll.y() }}px</p>
      </div>
      <button type="button" (click)="scroll.scrollTo({ y: 0 })">Top</button>
    </section>
  \`,
})
export class ScrollableTableComponent {
  readonly viewport = viewChild<ElementRef<HTMLDivElement>>('viewport');
  readonly scroll = injectScroll(this.viewport, { behavior: 'smooth', idle: 150 });
}`,
  },
  {
    id: 'inject-infinite-scroll',
    name: 'injectInfiniteScroll',
    apiName: 'injectInfiniteScroll',
    symbolKind: 'function',
    description: `Layers guarded async pagination on top of \`injectScroll\`, invoking \`onLoadMore\` when a scrollable container approaches the configured \`direction\` edge within \`distance\` pixels.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-scroll', 'inject-window-scroll', 'core/pausable'],
    notes: [
      'Prevents overlapping concurrent async loads with isLoading and an optional interval cooldown.',
      'Re-checks automatically after a load completes when initial content still does not fill the container.',
      'Exposes reset() for filter/query resets and Pausable controls (pause, resume, stop, isActive).',
    ],
    methods: [
      {
        name: 'injectInfiniteScroll',
        signature:
          'injectInfiniteScroll(target: ScrollTargetInput, onLoadMore: (state: ScrollRef) => void | Promise<void>, options?: InfiniteScrollOptions): InfiniteScrollRef',
        description:
          'Returns an InfiniteScrollRef with isLoading, reset(), underlying scroll state, and Pausable controls.',
        returns: 'InfiniteScrollRef',
      },
    ],
    fnVersion: {
      name: 'injectInfiniteScroll',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'InfiniteScrollRef',
      description:
        'Guarded async infinite pagination helper built on injectScroll with distance, direction, interval, and canLoadMore controls.',
      fields: [
        {
          name: 'isLoading',
          type: 'Signal<boolean>',
          description: 'Whether an onLoadMore call or cooldown interval is currently pending.',
        },
        {
          name: 'reset',
          type: '() => void',
          description: 'Re-measures scroll state and re-evaluates whether more items should load.',
        },
        {
          name: 'scroll',
          type: 'ScrollRef',
          description: 'Underlying ScrollRef tracking the container scroll state.',
        },
      ],
      example: `import { Component, ElementRef, signal, viewChild } from '@angular/core';
import { injectInfiniteScroll } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-infinite-feed-demo',
  template: \`
    <div #feed style="height: 320px; overflow-y: auto">
      @for (item of items(); track item) {
        <div>Item {{ item }}</div>
      }
      @if (infinite.isLoading()) {
        <p>Loading more...</p>
      }
    </div>
  \`,
})
export class InfiniteFeedDemoComponent {
  readonly feed = viewChild<ElementRef<HTMLDivElement>>('feed');
  readonly items = signal<number[]>([1, 2, 3, 4, 5]);
  readonly infinite = injectInfiniteScroll(
    this.feed,
    async () => {
      const nextStart = this.items().length + 1;
      this.items.update((list) => [...list, nextStart, nextStart + 1, nextStart + 2]);
    },
    {
      distance: 64,
      canLoadMore: () => this.items().length < 50,
    },
  );
}`,
    },
    example: `import { Component, ElementRef, signal, viewChild } from '@angular/core';
import { injectInfiniteScroll } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-paginated-list',
  template: \`
    <button type="button" (click)="reload()">Reset</button>
    <div #list style="height: 360px; overflow-y: auto">
      @for (record of records(); track record) {
        <div>Record #{{ record }}</div>
      }
      @if (infinite.isLoading()) {
        <p>Loading...</p>
      }
    </div>
  \`,
})
export class PaginatedListComponent {
  readonly list = viewChild<ElementRef<HTMLDivElement>>('list');
  readonly records = signal<number[]>([1, 2, 3]);
  readonly infinite = injectInfiniteScroll(
    this.list,
    async () => {
      const start = this.records().length + 1;
      this.records.update((items) => [...items, start, start + 1, start + 2]);
    },
    {
      distance: 80,
      interval: 150,
      canLoadMore: () => this.records().length < 30,
    },
  );

  reload(): void {
    this.records.set([]);
    this.infinite.reset();
  }
}`,
  },
  {
    id: 'inject-document-title',
    name: 'injectDocumentTitle',
    symbolKind: 'function',
    apiName: 'injectDocumentTitle',
    description: `Syncs \`document.title\` reactively with a \`WritableSignal<string>\` and \`Pausable\` lifecycle controls, supporting static or reactive \`Signal<string>\` inputs and optional title restoration on destroy.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'system',
    ssrSupport: 'ssr-safe',
    notes: [
      'Accepts an optional static string or reactive Signal<string> initialTitle.',
      'Pass { restoreOnDestroy: true } to restore the previous document.title when the component is destroyed.',
      'SSR-safe: exposes the WritableSignal without mutating document.title on the server.',
    ],
    methods: [
      {
        name: 'injectDocumentTitle',
        signature:
          'injectDocumentTitle(initialTitle?: MaybeSignal<string>, options?: DocumentTitleOptions): DocumentTitleRef',
        description:
          'Returns a DocumentTitleRef with a WritableSignal title and Pausable pause/resume/stop controls.',
        returns: 'DocumentTitleRef',
      },
    ],
    fnVersion: {
      name: 'injectDocumentTitle',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'DocumentTitleRef',
      description:
        'Reactive document.title synchronization with Pausable controls and restoreOnDestroy.',
      fields: [
        {
          name: 'title',
          type: 'WritableSignal<string>',
          description: 'Writable signal synchronized to document.title while active.',
        },
        {
          name: 'isActive / pause / resume / stop',
          type: 'Pausable',
          description: 'Lifecycle controls for pausing or stopping title synchronization.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectDocumentTitle } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-document-title-fn-demo',
  template: \`
    <p>Title: {{ docTitle() }}</p>
    <button (click)="docTitle.set('Updated Title')">Update Title</button>
  \`,
})
export class DocumentTitleFnDemoComponent {
  protected readonly docTitle = injectDocumentTitle('Dashboard', { restoreOnDestroy: true });
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectDocumentTitle } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-page-title',
  template: \`
    <button (click)="docTitle.title.set('Inbox (3)')">Set Unread Title</button>
  \`,
})
export class PageTitleComponent {
  readonly docTitle = injectDocumentTitle('Inbox', { restoreOnDestroy: true });
}`,
  },
  {
    id: 'inject-permission-state',
    name: 'injectPermissionState',
    symbolKind: 'function',
    apiName: 'injectPermissionState',
    description: `Queries and reactively tracks a browser \`PermissionState\` (\`granted\`, \`denied\`, \`prompt\`, \`loading\`, or \`unsupported\`) using the Permissions API with \`Pausable\` lifecycle controls.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓ + SSR (Node)',
    category: 'security',
    ssrSupport: 'ssr-safe',
    related: ['permissions', 'core/pausable'],
    notes: [
      'Accepts either a static PermissionName or a reactive Signal<PermissionName> and re-queries automatically on change.',
      'Handles Firefox TypeError for unsupported permission descriptors by falling back to a synthetic prompt state.',
      'SSR-safe: returns isSupported = false and state = "unsupported" on the server.',
    ],
    methods: [
      {
        name: 'injectPermissionState',
        signature:
          'injectPermissionState(name: MaybeSignal<PermissionName>, options?: PermissionStateOptions): PermissionStateRef',
        description:
          'Queries navigator.permissions and returns reactive state, isSupported, and Pausable lifecycle controls.',
        returns: 'PermissionStateRef',
      },
    ],
    fnVersion: {
      name: 'injectPermissionState',
      importPath: '@angular-helpers/browser-web-apis',
      returnType: 'PermissionStateRef',
      description:
        'Reactive Permissions API tracker with Signal<PermissionName> and Pausable support.',
      fields: [
        {
          name: 'state',
          type: "Signal<PermissionState | 'unsupported' | 'loading'>",
          description: 'Current reactive permission state.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when navigator.permissions is available in the current runtime.',
        },
        {
          name: 'isActive / pause / resume / stop',
          type: 'Pausable',
          description: 'Lifecycle controls for pausing or stopping permission status observation.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectPermissionState } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-permission-state-fn-demo',
  template: \`<p>Geolocation permission: {{ geoPerm() }}</p>\`,
})
export class PermissionStateFnDemoComponent {
  protected readonly geoPerm = injectPermissionState('geolocation');
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectPermissionState } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-permission-badge',
  template: \`
    <span>Geolocation permission: {{ geoPermission.state() }}</span>
  \`,
})
export class PermissionBadgeComponent {
  readonly geoPermission = injectPermissionState('geolocation');
}`,
  },
  {
    id: 'inject-key-stroke',
    name: 'injectKeyStroke',
    symbolKind: 'function',
    apiName: 'injectKeyStroke',
    description: `Listens for matching keyboard events on \`window\` or a custom target with optional repeat deduplication (\`dedupe\`), editable-element filtering (\`ignoreInputs\`), and \`Pausable\` lifecycle controls.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    notes: [
      'Exported from @angular-helpers/browser-web-apis/dom and also re-exported from @angular-helpers/browser-web-apis.',
      'Accepts a single KeyboardEvent.key string, an array of key strings, a predicate function (event) => boolean, or true to match any key.',
      'Pass { dedupe: true } to ignore repeated keydown events while held, and { ignoreInputs: true } to skip events from input, textarea, select, or contenteditable targets.',
      'SSR-safe: returns an inert Pausable handle on the server without accessing window or document.',
    ],
    methods: [
      {
        name: 'injectKeyStroke',
        signature:
          'injectKeyStroke(key: KeyFilter, handler: (event: KeyboardEvent) => void, options?: KeyStrokeOptions): KeyStrokeRef',
        description:
          'Registers a keyboard listener for matching keys and returns a Pausable lifecycle handle (isActive, pause, resume, stop).',
        returns: 'KeyStrokeRef',
      },
    ],
    fnVersion: {
      name: 'injectKeyStroke',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'KeyStrokeRef',
      description:
        'Signal-friendly keyboard shortcut listener with repeat deduplication, input filtering, and Pausable controls.',
      fields: [
        {
          name: 'isActive / pause / resume / stop',
          type: 'Pausable',
          description:
            'Lifecycle controls for pausing, resuming, or stopping the keyboard listener.',
        },
      ],
      example: "injectKeyStroke('Escape', () => closeModal(), { dedupe: true });",
    },
    example: `import { Component, signal } from '@angular/core';
import { injectKeyStroke } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-shortcut-demo',
  template: \`
    <p>Search modal: {{ open() ? 'Open' : 'Closed' }}</p>
  \`,
})
export class ShortcutDemoComponent {
  readonly open = signal(false);

  constructor() {
    injectKeyStroke(
      (event) => (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k',
      (event) => {
        event.preventDefault();
        this.open.update((v) => !v);
      },
      { dedupe: true },
    );
  }
}`,
  },
  {
    id: 'inject-magic-keys',
    name: 'injectMagicKeys',
    symbolKind: 'function',
    apiName: 'injectMagicKeys',
    description: `Tracks pressed keyboard keys and multi-key chords reactively via a Proxy-backed map of cached \`Signal<boolean>\` entries and a \`current: Signal<ReadonlySet<string>>\` with alias normalization and \`Pausable\` controls.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    notes: [
      'Exported from @angular-helpers/browser-web-apis/dom and also re-exported from @angular-helpers/browser-web-apis.',
      'Normalizes common aliases (ctrl -> control, cmd/command -> meta, opt/option -> alt, esc -> escape, space -> " ") and supports custom aliasMap overrides.',
      'Handles macOS Meta keyup quirks for non-modifier keys and resets active keys automatically on window blur and focus.',
      'SSR-safe: returns inert signals and no-op Pausable controls on the server without accessing window or document.',
    ],
    methods: [
      {
        name: 'injectMagicKeys',
        signature: 'injectMagicKeys(options?: MagicKeysOptions): MagicKeysRef',
        description:
          'Returns a Proxy-backed MagicKeysRef where any key or chord property (e.g. keys["ctrl_k"], keys["meta_k"], keys["escape"]) resolves to a cached Signal<boolean>.',
        returns: 'MagicKeysRef',
      },
    ],
    fnVersion: {
      name: 'injectMagicKeys',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'MagicKeysRef',
      description:
        'Proxy-backed reactive keyboard state and multi-key chord signals with alias normalization and Pausable controls.',
      fields: [
        {
          name: 'current',
          type: 'Signal<ReadonlySet<string>>',
          description:
            'Readonly signal containing the set of currently pressed normalized key names.',
        },
        {
          name: '[chord]',
          type: 'Signal<boolean>',
          description:
            'Dynamic cached Signal<boolean> for any key or chord property (e.g. keys["ctrl_k"], keys["shift_ctrl_a"]).',
        },
        {
          name: 'isActive / pause / resume / stop',
          type: 'Pausable',
          description: 'Lifecycle controls for pausing, resuming, or stopping keyboard tracking.',
        },
      ],
      example: 'const keys = injectMagicKeys({ ignoreInputs: true });',
    },
    example: `import { Component, computed } from '@angular/core';
import { injectMagicKeys } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-command-palette-hint',
  template: \`
    <p>Command+K pressed: {{ isCommandK() }}</p>
    <p>Active keys: {{ activeKeyList() }}</p>
  \`,
})
export class CommandPaletteHintComponent {
  readonly keys = injectMagicKeys({ ignoreInputs: true });
  readonly isCommandK = computed(() => this.keys['meta_k']() || this.keys['ctrl_k']());
  readonly activeKeyList = computed(() => Array.from(this.keys.current()).join(' + '));
}`,
  },
  {
    id: 'inject-key-modifier',
    name: 'injectKeyModifier',
    symbolKind: 'function',
    apiName: 'injectKeyModifier',
    description: `Tracks the active state of a standard DOM modifier key (\`Shift\`, \`Control\`, \`Alt\`, \`Meta\`, \`CapsLock\`, etc.) using \`getModifierState()\` across keyboard, pointer, and window \`blur\` events.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    notes: [
      'Exported from @angular-helpers/browser-web-apis/dom and also re-exported from @angular-helpers/browser-web-apis.',
      'Queries event.getModifierState(modifier) on keydown, keyup, and mousedown by default, resetting to false on window blur.',
      'Pass { controls: true } to receive a KeyModifierRef with value: Signal<boolean> and Pausable lifecycle controls.',
      'SSR-safe: returns an inert Signal<boolean> (or inert KeyModifierRef) on the server without accessing window or document.',
    ],
    methods: [
      {
        name: 'injectKeyModifier',
        signature:
          'injectKeyModifier(modifier: KeyModifier, options?: KeyModifierOptions): Signal<boolean> | KeyModifierRef',
        description:
          'Returns a reactive Signal<boolean> indicating whether the specified modifier key is active, or a KeyModifierRef when controls: true.',
        returns: 'Signal<boolean> | KeyModifierRef',
      },
    ],
    fnVersion: {
      name: 'injectKeyModifier',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'Signal<boolean> | KeyModifierRef',
      description:
        'Reactive modifier key state signal (Shift, Control, Alt, Meta, CapsLock) with optional Pausable controls.',
      fields: [
        {
          name: 'value',
          type: 'Signal<boolean>',
          description: 'Present when controls: true; indicates whether the modifier key is active.',
        },
        {
          name: 'isActive / pause / resume / stop',
          type: 'Pausable',
          description: 'Present when controls: true; lifecycle controls for modifier tracking.',
        },
      ],
      example: "const capsLock = injectKeyModifier('CapsLock');",
    },
    example: `import { Component } from '@angular/core';
import { injectKeyModifier } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-password-hint',
  template: \`
    @if (capsLock()) {
      <p role="status">Caps Lock is on</p>
    }
  \`,
})
export class PasswordHintComponent {
  readonly capsLock = injectKeyModifier('CapsLock');
}`,
  },
];
