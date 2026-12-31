import type { DemoCardConfig } from '../shared/demo-card.component';

const PKG = '@angular-helpers/browser-web-apis';

export interface BrowserApiDemoSnippet extends DemoCardConfig {
  readonly icon: string;
  readonly docsRoute: string;
  readonly packageName: '@angular-helpers/browser-web-apis';
}

export const BROWSER_API_SNIPPETS: Record<string, BrowserApiDemoSnippet> = {
  'page-visibility': {
    id: 'page-visibility',
    title: 'Page Visibility',
    icon: '👁️',
    docsRoute: '/docs/browser-web-apis/page-visibility',
    sourcePath: 'apps/web/src/app/demo/services/page-visibility/page-visibility-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    tsCode: `import { Component } from '@angular/core';
import { injectPageVisibility } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-page-visibility-demo',
  templateUrl: './page-visibility.component.html',
})
export class PageVisibilityDemoComponent {
  // Reactive signal tracking document.visibilityState
  readonly visibility = injectPageVisibility();
}`,
    htmlCode: `<section>
  <h2>Page Visibility</h2>
  <p>Visibility state: <strong>{{ visibility.state() }}</strong></p>
  <p>Is visible: {{ visibility.isVisible() ? 'YES' : 'NO' }}</p>
  <p>Is hidden: {{ visibility.isHidden() ? 'YES' : 'NO' }}</p>
</section>`,
  },

  'network-information': {
    id: 'network-information',
    title: 'Network Information',
    icon: '📶',
    docsRoute: '/docs/browser-web-apis/network-information',
    sourcePath:
      'apps/web/src/app/demo/services/network-information/network-information-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    tsCode: `import { Component } from '@angular/core';
import { injectNetworkInformation } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-network-information-demo',
  templateUrl: './network-information.component.html',
})
export class NetworkInformationDemoComponent {
  readonly net = injectNetworkInformation();
}`,
    htmlCode: `<section>
  <h2>Network Information</h2>
  <p>Status: {{ net.online() ? 'ONLINE' : 'OFFLINE' }}</p>
  <p>Effective type: {{ net.effectiveType() ?? 'N/A' }}</p>
  <p>Downlink: {{ net.downlink() ?? 0 }} Mbps</p>
  <p>RTT: {{ net.rtt() ?? 0 }} ms</p>
</section>`,
  },

  'resize-observer': {
    id: 'resize-observer',
    title: 'Resize Observer',
    icon: '📐',
    docsRoute: '/docs/browser-web-apis/resize-observer',
    sourcePath: 'apps/web/src/app/demo/services/resize-observer/resize-observer-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    tsCode: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectResizeObserver } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-resize-observer-demo',
  templateUrl: './resize-observer.component.html',
})
export class ResizeObserverDemoComponent {
  readonly boxRef = viewChild<ElementRef<HTMLElement>>('resizeBox');
  readonly size = injectResizeObserver(this.boxRef);
}`,
    htmlCode: `<section>
  <h2>Resize Observer</h2>
  <div #resizeBox style="resize: both; overflow: auto; border: 1px dashed; padding: 1rem;">
    Resize this box: {{ size.width() }} × {{ size.height() }} px
  </div>
</section>`,
  },

  'intersection-observer': {
    id: 'intersection-observer',
    title: 'Intersection Observer',
    icon: '🎯',
    docsRoute: '/docs/browser-web-apis/intersection-observer',
    sourcePath:
      'apps/web/src/app/demo/services/intersection-observer/intersection-observer-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    tsCode: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectIntersectionObserver } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-intersection-observer-demo',
  templateUrl: './intersection-observer.component.html',
})
export class IntersectionObserverDemoComponent {
  readonly targetRef = viewChild<ElementRef<HTMLElement>>('target');
  readonly intersection = injectIntersectionObserver(this.targetRef, { threshold: 0.5 });
}`,
    htmlCode: `<section>
  <h2>Intersection Observer</h2>
  <p>Intersecting: {{ intersection.isIntersecting() ? 'VISIBLE' : 'HIDDEN' }}</p>
  <div #target style="margin-top: 4rem; padding: 1rem; border: 1px solid;">
    Observed target element
  </div>
</section>`,
  },

  camera: {
    id: 'camera',
    title: 'Camera',
    icon: '📷',
    docsRoute: '/docs/browser-web-apis/camera',
    sourcePath: 'apps/web/src/app/demo/services/camera/camera-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideCamera'],
        expression: 'provideCamera()',
      },
    ],
    tsCode: `import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { CameraService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-camera-demo',
  providers: [CameraService],
  templateUrl: './camera.component.html',
})
export class CameraDemoComponent {
  private readonly camera = inject(CameraService);
  readonly videoRef = viewChild<ElementRef<HTMLVideoElement>>('videoEl');
  readonly active = signal(false);

  async start(): Promise<void> {
    const stream = await this.camera.startCamera({ video: true });
    const video = this.videoRef()?.nativeElement;
    if (video) video.srcObject = stream;
    this.active.set(true);
  }

  stop(): void {
    this.camera.stopCamera();
    this.active.set(false);
  }
}`,
    htmlCode: `<section>
  <h2>Camera</h2>
  <button type="button" (click)="start()" [disabled]="active()">Start Camera</button>
  <button type="button" (click)="stop()" [disabled]="!active()">Stop</button>
  <video #videoEl autoplay playsinline muted></video>
</section>`,
  },

  'media-devices': {
    id: 'media-devices',
    title: 'Media Devices',
    icon: '🎙️',
    docsRoute: '/docs/browser-web-apis/media-devices',
    sourcePath: 'apps/web/src/app/demo/services/media-devices/media-devices-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideMediaDevices'],
        expression: 'provideMediaDevices()',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { MediaDevicesService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-media-devices-demo',
  providers: [MediaDevicesService],
  templateUrl: './media-devices.component.html',
})
export class MediaDevicesDemoComponent {
  private readonly mediaDevices = inject(MediaDevicesService);
  readonly devices = signal<MediaDeviceInfo[]>([]);

  async refresh(): Promise<void> {
    this.devices.set(await this.mediaDevices.getDevices());
  }
}`,
    htmlCode: `<section>
  <h2>Media Devices</h2>
  <button type="button" (click)="refresh()">Enumerate Devices</button>
  <ul>
    @for (device of devices(); track device.deviceId) {
      <li>{{ device.kind }}: {{ device.label || 'Unnamed device' }}</li>
    }
  </ul>
</section>`,
  },

  'media-recorder': {
    id: 'media-recorder',
    title: 'Media Recorder',
    icon: '🔴',
    docsRoute: '/docs/browser-web-apis/media-recorder',
    sourcePath: 'apps/web/src/app/demo/services/media-recorder/media-recorder-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideMediaRecorder'],
        expression: 'provideMediaRecorder()',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { MediaRecorderService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-media-recorder-demo',
  providers: [MediaRecorderService],
  templateUrl: './media-recorder.component.html',
})
export class MediaRecorderDemoComponent {
  private readonly recorder = inject(MediaRecorderService);
  readonly supported = this.recorder.isSupported();
  readonly state = signal<string>('inactive');

  async startAudio(): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.recorder.start(stream);
    this.state.set('recording');
  }

  stop(): void {
    this.recorder.stop();
    this.state.set('inactive');
  }
}`,
    htmlCode: `<section>
  <h2>Media Recorder</h2>
  <p>State: {{ state() }}</p>
  <button type="button" (click)="startAudio()" [disabled]="!supported">Start Recording</button>
  <button type="button" (click)="stop()">Stop</button>
</section>`,
  },

  'speech-synthesis': {
    id: 'speech-synthesis',
    title: 'Speech Synthesis',
    icon: '🗣️',
    docsRoute: '/docs/browser-web-apis/speech-synthesis',
    sourcePath:
      'apps/web/src/app/demo/services/speech-synthesis/speech-synthesis-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideSpeechSynthesis'],
        expression: 'provideSpeechSynthesis()',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { SpeechSynthesisService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-speech-synthesis-demo',
  providers: [SpeechSynthesisService],
  templateUrl: './speech-synthesis.component.html',
})
export class SpeechSynthesisDemoComponent {
  private readonly speech = inject(SpeechSynthesisService);
  readonly text = signal('Hello from Angular Helpers!');

  speak(): void {
    this.speech.speak(this.text());
  }

  cancel(): void {
    this.speech.cancel();
  }
}`,
    htmlCode: `<section>
  <h2>Speech Synthesis</h2>
  <input type="text" [value]="text()" (input)="text.set($any($event.target).value)" />
  <button type="button" (click)="speak()">Speak</button>
  <button type="button" (click)="cancel()">Cancel</button>
</section>`,
  },

  'screen-wake-lock': {
    id: 'screen-wake-lock',
    title: 'Screen Wake Lock',
    icon: '☀️',
    docsRoute: '/docs/browser-web-apis/screen-wake-lock',
    sourcePath:
      'apps/web/src/app/demo/services/screen-wake-lock/screen-wake-lock-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideScreenWakeLock'],
        expression: 'provideScreenWakeLock()',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { ScreenWakeLockService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-screen-wake-lock-demo',
  providers: [ScreenWakeLockService],
  templateUrl: './screen-wake-lock.component.html',
})
export class ScreenWakeLockDemoComponent {
  private readonly wakeLock = inject(ScreenWakeLockService);
  readonly active = signal(false);

  async acquire(): Promise<void> {
    await this.wakeLock.request();
    this.active.set(true);
  }

  async release(): Promise<void> {
    await this.wakeLock.release();
    this.active.set(false);
  }
}`,
    htmlCode: `<section>
  <h2>Screen Wake Lock</h2>
  <p>Status: {{ active() ? 'ACTIVE' : 'RELEASED' }}</p>
  <button type="button" (click)="acquire()">Keep Screen Awake</button>
  <button type="button" (click)="release()">Release</button>
</section>`,
  },

  'screen-orientation': {
    id: 'screen-orientation',
    title: 'Screen Orientation',
    icon: '📱',
    docsRoute: '/docs/browser-web-apis/screen-orientation',
    sourcePath:
      'apps/web/src/app/demo/services/screen-orientation/screen-orientation-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    tsCode: `import { Component } from '@angular/core';
import { injectScreenOrientation } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-screen-orientation-demo',
  templateUrl: './screen-orientation.component.html',
})
export class ScreenOrientationDemoComponent {
  readonly orientation = injectScreenOrientation();
}`,
    htmlCode: `<section>
  <h2>Screen Orientation</h2>
  <p>Type: {{ orientation.type() }}</p>
  <p>Angle: {{ orientation.angle() }}°</p>
  <p>Landscape: {{ orientation.isLandscape() ? 'YES' : 'NO' }}</p>
</section>`,
  },

  fullscreen: {
    id: 'fullscreen',
    title: 'Fullscreen',
    icon: '🖥️',
    docsRoute: '/docs/browser-web-apis/fullscreen',
    sourcePath: 'apps/web/src/app/demo/services/fullscreen/fullscreen-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideFullscreen'],
        expression: 'provideFullscreen()',
      },
    ],
    tsCode: `import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { FullscreenService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-fullscreen-demo',
  providers: [FullscreenService],
  templateUrl: './fullscreen.component.html',
})
export class FullscreenDemoComponent {
  private readonly fullscreen = inject(FullscreenService);
  readonly stageRef = viewChild<ElementRef<HTMLElement>>('stage');

  async toggle(): Promise<void> {
    const el = this.stageRef()?.nativeElement;
    if (el) {
      await this.fullscreen.toggle(el);
    }
  }
}`,
    htmlCode: `<section #stage>
  <h2>Fullscreen API</h2>
  <button type="button" (click)="toggle()">Toggle Fullscreen</button>
</section>`,
  },

  vibration: {
    id: 'vibration',
    title: 'Vibration',
    icon: '📳',
    docsRoute: '/docs/browser-web-apis/vibration',
    sourcePath: 'apps/web/src/app/demo/services/vibration/vibration-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideVibration'],
        expression: 'provideVibration()',
      },
    ],
    tsCode: `import { Component, inject } from '@angular/core';
import { VibrationService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-vibration-demo',
  providers: [VibrationService],
  templateUrl: './vibration.component.html',
})
export class VibrationDemoComponent {
  private readonly vibration = inject(VibrationService);

  pulse(): void {
    this.vibration.vibrate([100, 50, 100]);
  }

  stop(): void {
    this.vibration.stop();
  }
}`,
    htmlCode: `<section>
  <h2>Vibration API</h2>
  <button type="button" (click)="pulse()">Vibrate Pattern</button>
  <button type="button" (click)="stop()">Stop</button>
</section>`,
  },

  'eye-dropper': {
    id: 'eye-dropper',
    title: 'EyeDropper',
    icon: '🎨',
    docsRoute: '/docs/browser-web-apis/eye-dropper',
    sourcePath: 'apps/web/src/app/demo/services/eye-dropper/eye-dropper-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideEyeDropper'],
        expression: 'provideEyeDropper()',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { EyeDropperService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-eye-dropper-demo',
  providers: [EyeDropperService],
  templateUrl: './eye-dropper.component.html',
})
export class EyeDropperDemoComponent {
  private readonly eyeDropper = inject(EyeDropperService);
  readonly color = signal<string>('#38bdf8');

  async pickColor(): Promise<void> {
    const result = await this.eyeDropper.open();
    if (result?.sRGBHex) {
      this.color.set(result.sRGBHex);
    }
  }
}`,
    htmlCode: `<section>
  <h2>EyeDropper</h2>
  <button type="button" (click)="pickColor()">Pick Color from Screen</button>
  <p>Selected: <strong>{{ color() }}</strong></p>
</section>`,
  },

  'idle-detector': {
    id: 'idle-detector',
    title: 'Idle Detector',
    icon: '💤',
    docsRoute: '/docs/browser-web-apis/idle-detector',
    sourcePath: 'apps/web/src/app/demo/services/idle-detector/idle-detector-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideIdleDetector'],
        expression: 'provideIdleDetector()',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { IdleDetectorService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-idle-detector-demo',
  providers: [IdleDetectorService],
  templateUrl: './idle-detector.component.html',
})
export class IdleDetectorDemoComponent {
  private readonly idle = inject(IdleDetectorService);
  readonly userState = signal<string>('active');

  start(): void {
    this.idle.watch({ threshold: 60_000 }).subscribe((state) => {
      this.userState.set(state.userState ?? 'active');
    });
  }
}`,
    htmlCode: `<section>
  <h2>Idle Detector</h2>
  <p>User state: <strong>{{ userState() }}</strong></p>
  <button type="button" (click)="start()">Start Watching</button>
</section>`,
  },

  clipboard: {
    id: 'clipboard',
    title: 'Clipboard',
    icon: '📋',
    docsRoute: '/docs/browser-web-apis/clipboard',
    sourcePath: 'apps/web/src/app/demo/services/clipboard/clipboard-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    tsCode: `import { Component, signal } from '@angular/core';
import { injectClipboard } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-clipboard-demo',
  templateUrl: './clipboard.component.html',
})
export class ClipboardDemoComponent {
  private readonly clipboard = injectClipboard();
  readonly text = signal('Copied with @angular-helpers/browser-web-apis!');
  readonly copied = signal(false);

  async copy(): Promise<void> {
    const ok = await this.clipboard.writeText(this.text());
    this.copied.set(ok);
  }
}`,
    htmlCode: `<section>
  <h2>Clipboard</h2>
  <input type="text" [value]="text()" (input)="text.set($any($event.target).value)" />
  <button type="button" (click)="copy()">{{ copied() ? 'Copied!' : 'Copy Text' }}</button>
</section>`,
  },

  'file-system-access': {
    id: 'file-system-access',
    title: 'File System Access',
    icon: '📁',
    docsRoute: '/docs/browser-web-apis/file-system-access',
    sourcePath:
      'apps/web/src/app/demo/services/file-system-access/file-system-access-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideFileSystemAccess'],
        expression: 'provideFileSystemAccess()',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { FileSystemAccessService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-file-system-access-demo',
  providers: [FileSystemAccessService],
  templateUrl: './file-system-access.component.html',
})
export class FileSystemAccessDemoComponent {
  private readonly fs = inject(FileSystemAccessService);
  readonly content = signal('');

  async openFile(): Promise<void> {
    const [file] = await this.fs.openFile();
    if (file) {
      this.content.set(await this.fs.readFileAsText(file));
    }
  }
}`,
    htmlCode: `<section>
  <h2>File System Access</h2>
  <button type="button" (click)="openFile()">Open Local File</button>
  @if (content()) {
    <pre>{{ content() }}</pre>
  }
</section>`,
  },

  'broadcast-channel': {
    id: 'broadcast-channel',
    title: 'Broadcast Channel',
    icon: '📡',
    docsRoute: '/docs/browser-web-apis/broadcast-channel',
    sourcePath:
      'apps/web/src/app/demo/services/broadcast-channel/broadcast-channel-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideBroadcastChannel'],
        expression: 'provideBroadcastChannel()',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { BroadcastChannelService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-broadcast-channel-demo',
  providers: [BroadcastChannelService],
  templateUrl: './broadcast-channel.component.html',
})
export class BroadcastChannelDemoComponent {
  private readonly broadcast = inject(BroadcastChannelService);
  readonly messages = signal<string[]>([]);

  constructor() {
    this.broadcast.open<string>('demo-channel').subscribe((msg) => {
      this.messages.update((list) => [...list, msg]);
    });
  }

  send(text: string): void {
    this.broadcast.post('demo-channel', text);
  }
}`,
    htmlCode: `<section>
  <h2>Broadcast Channel</h2>
  <button type="button" (click)="send('Hello across tabs!')">Broadcast Message</button>
  <ul>
    @for (msg of messages(); track $index) {
      <li>{{ msg }}</li>
    }
  </ul>
</section>`,
  },

  'server-sent-events': {
    id: 'server-sent-events',
    title: 'Server-Sent Events',
    icon: '📨',
    docsRoute: '/docs/browser-web-apis/server-sent-events',
    sourcePath:
      'apps/web/src/app/demo/services/server-sent-events/server-sent-events-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideServerSentEvents'],
        expression: 'provideServerSentEvents()',
      },
    ],
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { ServerSentEventsService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-sse-demo',
  providers: [ServerSentEventsService],
  templateUrl: './server-sent-events.component.html',
})
export class ServerSentEventsDemoComponent {
  private readonly sse = inject(ServerSentEventsService);
  readonly events = signal<string[]>([]);

  connect(url: string): void {
    this.sse.connect(url).subscribe((event) => {
      this.events.update((list) => [...list, String(event.data)]);
    });
  }
}`,
    htmlCode: `<section>
  <h2>Server-Sent Events</h2>
  <button type="button" (click)="connect('/api/events')">Connect Stream</button>
  <ul>
    @for (ev of events(); track $index) {
      <li>{{ ev }}</li>
    }
  </ul>
</section>`,
  },

  'web-transport': {
    id: 'web-transport',
    title: 'WebTransport',
    icon: '🚀',
    docsRoute: '/docs/browser-web-apis/web-transport',
    sourcePath: 'apps/web/src/app/demo/services/web-transport/web-transport-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    tsCode: `import { Component, signal } from '@angular/core';
import { injectWebTransportResource } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-web-transport-demo',
  templateUrl: './web-transport.component.html',
})
export class WebTransportDemoComponent {
  readonly url = signal<string | undefined>(undefined);
  readonly transport = injectWebTransportResource(this.url);

  connect(): void {
    this.url.set('https://echo.webtransport.day');
  }
}`,
    htmlCode: `<section>
  <h2>WebTransport</h2>
  <button type="button" (click)="connect()">Connect</button>
  <p>Status: {{ transport.status() }}</p>
</section>`,
  },

  geolocation: {
    id: 'geolocation',
    title: 'Geolocation',
    icon: '📍',
    docsRoute: '/docs/browser-web-apis/geolocation',
    sourcePath: 'apps/web/src/app/demo/services/geolocation/geolocation-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    tsCode: `import { Component } from '@angular/core';
import { injectGeolocation } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-geolocation-demo',
  templateUrl: './geolocation.component.html',
})
export class GeolocationDemoComponent {
  readonly geo = injectGeolocation({ watch: true });
}`,
    htmlCode: `<section>
  <h2>Geolocation</h2>
  <p>Latitude: {{ geo.position()?.coords.latitude ?? '—' }}</p>
  <p>Longitude: {{ geo.position()?.coords.longitude ?? '—' }}</p>
  <p>Accuracy: {{ geo.position()?.coords.accuracy ?? '—' }} m</p>
</section>`,
  },

  notification: {
    id: 'notification',
    title: 'Notifications',
    icon: '🔔',
    docsRoute: '/docs/browser-web-apis/notification',
    sourcePath: 'apps/web/src/app/demo/services/notification/notification-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    providers: [
      {
        importFrom: PKG,
        imports: ['provideNotifications'],
        expression: 'provideNotifications()',
      },
    ],
    tsCode: `import { Component, inject } from '@angular/core';
import { NotificationService } from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-notification-demo',
  providers: [NotificationService],
  templateUrl: './notification.component.html',
})
export class NotificationDemoComponent {
  private readonly notifications = inject(NotificationService);

  async notify(): Promise<void> {
    const permission = await this.notifications.requestNotificationPermission();
    if (permission === 'granted') {
      await this.notifications.showNotification('Angular Helpers', {
        body: 'Native browser notification triggered!',
      });
    }
  }
}`,
    htmlCode: `<section>
  <h2>Notifications</h2>
  <button type="button" (click)="notify()">Send Notification</button>
</section>`,
  },
};
