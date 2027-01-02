import type { ServiceDoc } from '../../models/doc-meta.model';

export const BROWSER_WEB_APIS_MEDIA_DEVICE_SERVICES: ServiceDoc[] = [
  {
    id: 'camera',
    name: 'CameraService',
    symbolKind: 'service',
    description:
      'Manages camera access via the MediaDevices API. Handles permission checks, stream lifecycle, and photo capture with typed constraints.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/media',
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
import { CameraService } from '@angular-helpers/browser-web-apis/media';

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
import { CameraService } from '@angular-helpers/browser-web-apis/media';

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
    id: 'geolocation',
    name: 'GeolocationService',
    symbolKind: 'service',
    description:
      'Wraps the Geolocation API with typed Promises and Observables. Supports one-time position queries and continuous position watching with automatic cleanup.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/sensors',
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
import { GeolocationService } from '@angular-helpers/browser-web-apis/sensors';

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
      importPath: '@angular-helpers/browser-web-apis/sensors',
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
import { injectGeolocation } from '@angular-helpers/browser-web-apis/sensors';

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
    importPath: '@angular-helpers/browser-web-apis/media',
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
import { MediaDevicesService } from '@angular-helpers/browser-web-apis/media';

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
    id: 'media-recorder',
    name: 'MediaRecorderService',
    symbolKind: 'service',
    description:
      'Wraps the MediaRecorder API for recording audio and video from a MediaStream. Provides start, pause, resume, and stop controls with Observable state and data streams.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/media',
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
import { MediaRecorderService } from '@angular-helpers/browser-web-apis/media';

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
    id: 'vibration',
    name: 'VibrationService',
    symbolKind: 'service',
    description:
      'Triggers haptic feedback patterns via the Vibration API. Includes built-in presets for common interactions (success, error, notification, double-tap).',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/system',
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
import { VibrationService } from '@angular-helpers/browser-web-apis/system';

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
    importPath: '@angular-helpers/browser-web-apis/media',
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
import { SpeechSynthesisService } from '@angular-helpers/browser-web-apis/media';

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
    id: 'idle-detector',
    name: 'IdleDetectorService',
    symbolKind: 'service',
    apiName: 'Idle Detection',
    description:
      'Detects user idle state and screen lock status using the Idle Detection API. Useful for auto-logout, presence indicators, or pausing resource-intensive tasks.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/experimental',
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
import { IdleDetectorService } from '@angular-helpers/browser-web-apis/experimental';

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
    importPath: '@angular-helpers/browser-web-apis/experimental',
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
import { EyeDropperService } from '@angular-helpers/browser-web-apis/experimental';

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
    importPath: '@angular-helpers/browser-web-apis/media',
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
import { WebAudioService } from '@angular-helpers/browser-web-apis/media';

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
    importPath: '@angular-helpers/browser-web-apis/sensors',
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
import { GamepadService } from '@angular-helpers/browser-web-apis/sensors';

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
      importPath: '@angular-helpers/browser-web-apis/sensors',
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
import { injectGamepad } from '@angular-helpers/browser-web-apis/sensors';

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
    id: 'device-motion',
    name: 'DeviceMotionService',
    symbolKind: 'service',
    description:
      'Provides reactive access to the DeviceMotionEvent API for accelerometer and gyroscope motion data with iOS permission support.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/sensors',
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
import { DeviceMotionService } from '@angular-helpers/browser-web-apis/sensors';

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
    importPath: '@angular-helpers/browser-web-apis/sensors',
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
import { DeviceOrientationService } from '@angular-helpers/browser-web-apis/sensors';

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
    importPath: '@angular-helpers/browser-web-apis/media',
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
import { SpeechRecognitionService } from '@angular-helpers/browser-web-apis/media';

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
    importPath: '@angular-helpers/browser-web-apis/hardware',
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
import { WebHidService } from '@angular-helpers/browser-web-apis/hardware';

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
    importPath: '@angular-helpers/browser-web-apis/hardware',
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
import { WebSerialService } from '@angular-helpers/browser-web-apis/hardware';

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
    id: 'inject-user-media',
    name: 'injectUserMedia',
    symbolKind: 'function',
    apiName: 'injectUserMedia',
    description: `Signal-driven \`navigator.mediaDevices.getUserMedia()\` primitive with reactive \`MaybeSignal<MediaStreamConstraints>\` auto-switching, stale async guards, SSR safety, and automatic \`DestroyRef\` track cleanup.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/media',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓ + SSR (Node)',
    category: 'media-device',
    ssrSupport: 'ssr-safe',
    related: ['camera', 'inject-display-media', 'inject-media-devices-list'],
    notes: [
      'Works zero-config without registering provideCamera() or provideMediaDevices().',
      'Automatically restarts an active stream when a reactive constraints signal changes (set autoSwitch: false to disable).',
      'Stops all active MediaStreamTrack instances automatically on DestroyRef.onDestroy.',
      'SSR-safe: returns isSupported = false on the server without touching navigator.mediaDevices.',
    ],
    methods: [
      {
        name: 'injectUserMedia',
        signature: 'injectUserMedia(options?: UserMediaOptions): UserMediaRef',
        description:
          'Creates a signal-driven user media controller with stream, enabled, isSupported, error, start(), stop(), and restart().',
        returns: 'UserMediaRef',
      },
    ],
    fnVersion: {
      name: 'injectUserMedia',
      importPath: '@angular-helpers/browser-web-apis/media',
      returnType: 'UserMediaRef',
      description:
        'Zero-config reactive getUserMedia primitive with automatic constraint switching and DestroyRef cleanup.',
      fields: [
        {
          name: 'stream',
          type: 'Signal<MediaStream | null>',
          description: 'Currently active MediaStream, or null when stopped.',
        },
        {
          name: 'enabled',
          type: 'Signal<boolean>',
          description: 'Whether a user media stream is currently active.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'Whether navigator.mediaDevices.getUserMedia is supported.',
        },
        {
          name: 'error',
          type: 'Signal<Error | null>',
          description: 'Latest error encountered while requesting user media, or null.',
        },
        {
          name: 'start / stop / restart',
          type: '() => Promise<MediaStream | null> | void',
          description: 'Imperative controls to start, stop, or restart the active media stream.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectUserMedia } from '@angular-helpers/browser-web-apis/media';

@Component({
  selector: 'app-user-media-fn-demo',
  template: \`
    <p>Active: {{ media.enabled() }}</p>
    <button type="button" (click)="media.start()">Start</button>
    <button type="button" (click)="media.stop()">Stop</button>
  \`,
})
export class UserMediaFnDemoComponent {
  protected readonly media = injectUserMedia({ constraints: { video: true, audio: false } });
}`,
    },
    example: `import { Component, signal } from '@angular/core';
import { injectUserMedia } from '@angular-helpers/browser-web-apis/media';

@Component({
  selector: 'app-user-media-demo',
  template: \`
    <p>Supported: {{ media.isSupported() }}</p>
    <p>Streaming: {{ media.enabled() }}</p>
    <button type="button" (click)="media.start()">Start Camera</button>
    <button type="button" (click)="media.stop()">Stop Camera</button>
  \`,
})
export class UserMediaDemoComponent {
  protected readonly constraints = signal<MediaStreamConstraints>({ video: true, audio: false });
  protected readonly media = injectUserMedia({ constraints: this.constraints });
}`,
  },
  {
    id: 'inject-display-media',
    name: 'injectDisplayMedia',
    symbolKind: 'function',
    apiName: 'injectDisplayMedia',
    description: `Signal-driven \`navigator.mediaDevices.getDisplayMedia()\` primitive for screen, window, and tab capture with per-track \`ended\` listeners, SSR safety, and automatic \`DestroyRef\` cleanup.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/media',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓ + SSR (Node)',
    category: 'media-device',
    ssrSupport: 'ssr-safe',
    related: ['media-devices', 'inject-user-media', 'inject-media-devices-list'],
    notes: [
      'Works zero-config without registering provideCamera() or provideMediaDevices().',
      'Attaches ended listeners to every active track so clicking the browser stop-sharing control resets stream and enabled cleanly.',
      'Stops all active display tracks and detaches listeners automatically on DestroyRef.onDestroy.',
      'SSR-safe: returns isSupported = false on the server without touching navigator.mediaDevices.',
    ],
    methods: [
      {
        name: 'injectDisplayMedia',
        signature: 'injectDisplayMedia(options?: DisplayMediaOptions): DisplayMediaRef',
        description:
          'Creates a signal-driven screen capture controller with stream, enabled, isSupported, error, start(), and stop().',
        returns: 'DisplayMediaRef',
      },
    ],
    fnVersion: {
      name: 'injectDisplayMedia',
      importPath: '@angular-helpers/browser-web-apis/media',
      returnType: 'DisplayMediaRef',
      description:
        'Zero-config reactive getDisplayMedia primitive with browser stop-sharing synchronization and DestroyRef cleanup.',
      fields: [
        {
          name: 'stream',
          type: 'Signal<MediaStream | null>',
          description: 'Currently active display capture MediaStream, or null when stopped.',
        },
        {
          name: 'enabled',
          type: 'Signal<boolean>',
          description: 'Whether a display media stream is currently active.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'Whether navigator.mediaDevices.getDisplayMedia is supported.',
        },
        {
          name: 'error',
          type: 'Signal<Error | null>',
          description: 'Latest error encountered while requesting display media, or null.',
        },
        {
          name: 'start / stop',
          type: '(constraints?: DisplayMediaStreamOptions) => Promise<MediaStream | null> | void',
          description: 'Starts screen capture or stops all active tracks and detaches listeners.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectDisplayMedia } from '@angular-helpers/browser-web-apis/media';

@Component({
  selector: 'app-display-media-fn-demo',
  template: \`
    <p>Sharing: {{ display.enabled() }}</p>
    <button type="button" (click)="display.start()">Share Screen</button>
    <button type="button" (click)="display.stop()">Stop Sharing</button>
  \`,
})
export class DisplayMediaFnDemoComponent {
  protected readonly display = injectDisplayMedia({ video: true, audio: false });
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectDisplayMedia } from '@angular-helpers/browser-web-apis/media';

@Component({
  selector: 'app-display-media-demo',
  template: \`
    <p>Supported: {{ display.isSupported() }}</p>
    <p>Active: {{ display.enabled() }}</p>
    <button type="button" (click)="display.start()">Start Capture</button>
    <button type="button" (click)="display.stop()">Stop Capture</button>
  \`,
})
export class DisplayMediaDemoComponent {
  protected readonly display = injectDisplayMedia();
}`,
  },
  {
    id: 'inject-media-devices-list',
    name: 'injectMediaDevicesList',
    symbolKind: 'function',
    apiName: 'injectMediaDevicesList',
    description: `Signal-driven reactive media device enumeration primitive exposing filtered camera, microphone, and speaker signals, permission-aware label hydration, \`devicechange\` subscription, and \`DestroyRef\` cleanup.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/media',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓ + SSR (Node)',
    category: 'media-device',
    ssrSupport: 'ssr-safe',
    related: ['media-devices', 'inject-user-media', 'inject-display-media'],
    notes: [
      'Works zero-config without registering provideCamera() or provideMediaDevices().',
      'ensurePermissions() requests a temporary getUserMedia stream, stops all temporary tracks immediately, and re-enumerates devices to hydrate labels.',
      'Subscribes to navigator.mediaDevices devicechange events and removes the listener on DestroyRef.onDestroy.',
      'SSR-safe: returns isSupported = false and empty device lists on the server.',
    ],
    methods: [
      {
        name: 'injectMediaDevicesList',
        signature: 'injectMediaDevicesList(options?: MediaDevicesListOptions): MediaDevicesListRef',
        description:
          'Enumerates media input/output devices reactively and exposes filtered signals plus ensurePermissions().',
        returns: 'MediaDevicesListRef',
      },
    ],
    fnVersion: {
      name: 'injectMediaDevicesList',
      importPath: '@angular-helpers/browser-web-apis/media',
      returnType: 'MediaDevicesListRef',
      description:
        'Zero-config reactive media device list with filtered videoInputs, audioInputs, audioOutputs, and permission hydration.',
      fields: [
        {
          name: 'devices',
          type: 'Signal<MediaDeviceInfo[]>',
          description: 'All enumerated MediaDeviceInfo entries.',
        },
        {
          name: 'videoInputs / audioInputs / audioOutputs',
          type: 'Signal<MediaDeviceInfo[]>',
          description: 'Computed filtered lists for cameras, microphones, and speakers.',
        },
        {
          name: 'permissionGranted',
          type: 'Signal<boolean>',
          description: 'Whether media permissions have been granted (device labels hydrated).',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'Whether navigator.mediaDevices.enumerateDevices is supported.',
        },
        {
          name: 'error',
          type: 'Signal<Error | null>',
          description:
            'Latest error encountered while enumerating devices or requesting permissions, or null.',
        },
        {
          name: 'ensurePermissions',
          type: '() => Promise<boolean>',
          description:
            'Requests temporary media access, stops temporary tracks immediately, and re-enumerates devices.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectMediaDevicesList } from '@angular-helpers/browser-web-apis/media';

@Component({
  selector: 'app-media-devices-list-fn-demo',
  template: \`
    <p>Cameras: {{ mediaDevices.videoInputs().length }}</p>
    <p>Microphones: {{ mediaDevices.audioInputs().length }}</p>
    <button type="button" (click)="mediaDevices.ensurePermissions()">Unlock Labels</button>
  \`,
})
export class MediaDevicesListFnDemoComponent {
  protected readonly mediaDevices = injectMediaDevicesList();
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectMediaDevicesList } from '@angular-helpers/browser-web-apis/media';

@Component({
  selector: 'app-media-devices-list-demo',
  template: \`
    <p>Cameras: {{ deviceList.videoInputs().length }}</p>
    <p>Microphones: {{ deviceList.audioInputs().length }}</p>
    <p>Speakers: {{ deviceList.audioOutputs().length }}</p>
    <button type="button" (click)="deviceList.ensurePermissions()">Request Permissions</button>
  \`,
})
export class MediaDevicesListDemoComponent {
  protected readonly deviceList = injectMediaDevicesList();
}`,
  },
];
