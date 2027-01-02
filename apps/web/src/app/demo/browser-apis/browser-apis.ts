import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BROWSER_WEB_API_DEMO_COUNT } from '../../docs/services/docs-demo-registry';
import { PageVisibilityDemoComponent } from '../services/page-visibility/page-visibility-demo.component';
import { NetworkInformationDemoComponent } from '../services/network-information/network-information-demo.component';
import { ResizeObserverDemoComponent } from '../services/resize-observer/resize-observer-demo.component';
import { IntersectionObserverDemoComponent } from '../services/intersection-observer/intersection-observer-demo.component';
import { CameraDemoComponent } from '../services/camera/camera-demo.component';
import { MediaDevicesDemoComponent } from '../services/media-devices/media-devices-demo.component';
import { MediaRecorderDemoComponent } from '../services/media-recorder/media-recorder-demo.component';
import { SpeechSynthesisDemoComponent } from '../services/speech-synthesis/speech-synthesis-demo.component';
import { ScreenWakeLockDemoComponent } from '../services/screen-wake-lock/screen-wake-lock-demo.component';
import { ScreenOrientationDemoComponent } from '../services/screen-orientation/screen-orientation-demo.component';
import { FullscreenDemoComponent } from '../services/fullscreen/fullscreen-demo.component';
import { VibrationDemoComponent } from '../services/vibration/vibration-demo.component';
import { ClipboardDemoComponent } from '../services/clipboard/clipboard-demo.component';
import { FileSystemAccessDemoComponent } from '../services/file-system-access/file-system-access-demo.component';
import { BroadcastChannelDemoComponent } from '../services/broadcast-channel/broadcast-channel-demo.component';
import { ServerSentEventsDemoComponent } from '../services/server-sent-events/server-sent-events-demo.component';
import { WebTransportDemoComponent } from '../services/web-transport/web-transport-demo.component';
import { GeolocationDemoComponent } from '../services/geolocation/geolocation-demo.component';
import { NotificationDemoComponent } from '../services/notification/notification-demo.component';
import { EyeDropperDemoComponent } from '../services/eye-dropper/eye-dropper-demo.component';
import { IdleDetectorDemoComponent } from '../services/idle-detector/idle-detector-demo.component';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { DemoTabStripComponent, type DemoTabItem } from '../shared/demo-tab-strip.component';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';

export type DemoTab = 'observers' | 'media' | 'system' | 'storage' | 'realtime' | 'location';

@Component({
  selector: 'app-browser-apis',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    PageVisibilityDemoComponent,
    NetworkInformationDemoComponent,
    ResizeObserverDemoComponent,
    IntersectionObserverDemoComponent,
    CameraDemoComponent,
    MediaDevicesDemoComponent,
    MediaRecorderDemoComponent,
    SpeechSynthesisDemoComponent,
    ScreenWakeLockDemoComponent,
    ScreenOrientationDemoComponent,
    FullscreenDemoComponent,
    VibrationDemoComponent,
    ClipboardDemoComponent,
    FileSystemAccessDemoComponent,
    BroadcastChannelDemoComponent,
    ServerSentEventsDemoComponent,
    WebTransportDemoComponent,
    GeolocationDemoComponent,
    NotificationDemoComponent,
    EyeDropperDemoComponent,
    IdleDetectorDemoComponent,
    DemoHeroComponent,
    DemoTabStripComponent,
    WidgetErrorFallbackComponent,
  ],
  host: { class: 'demo-surface' },
  template: `
    <div class="demo-page">
      <app-demo-hero
        icon="🌐"
        eyebrow="@angular-helpers/browser-web-apis"
        title="Browser Web APIs"
        [subtitle]="heroSubtitle"
        [tags]="[
          { label: 'Angular 22+', tone: 'primary' },
          { label: 'Signals', tone: 'secondary' },
          { label: 'OnPush', tone: 'accent' },
        ]"
      />

      <app-demo-tab-strip
        [tabs]="tabs"
        [activeTab]="activeTab()"
        ariaLabel="Demo sections"
        tabIdPrefix="tab-"
        panelIdPrefix="panel-"
        [centered]="true"
        (tabChange)="setTab($event)"
      />

      <div class="demo-tab-content min-h-[600px]">
        @if (activeTab() === 'observers') {
          <div
            id="panel-observers"
            class="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in slide-in-from-bottom-6 duration-500"
            role="tabpanel"
            aria-labelledby="tab-observers"
          >
            @boundary {
              <app-page-visibility-demo />
            } @error (let err) {
              <app-widget-error-fallback
                [error]="err"
                widgetName="Page Visibility"
                [compact]="true"
                (retry)="$reset()"
              />
            }
            @boundary {
              <app-network-information-demo />
            } @error (let err) {
              <app-widget-error-fallback
                [error]="err"
                widgetName="Network Information"
                [compact]="true"
                (retry)="$reset()"
              />
            }
            @boundary {
              <app-resize-observer-demo />
            } @error (let err) {
              <app-widget-error-fallback
                [error]="err"
                widgetName="Resize Observer"
                [compact]="true"
                (retry)="$reset()"
              />
            }
            @boundary {
              <app-intersection-observer-demo />
            } @error (let err) {
              <app-widget-error-fallback
                [error]="err"
                widgetName="Intersection Observer"
                [compact]="true"
                (retry)="$reset()"
              />
            }
          </div>
        }
        @if (activeTab() === 'media') {
          <div
            id="panel-media"
            class="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in slide-in-from-bottom-6 duration-500"
            role="tabpanel"
            aria-labelledby="tab-media"
          >
            @for (attempt of [tabRetryAttempt('media')]; track attempt) {
              @defer (when activeTab() === 'media') {
                @boundary {
                  <app-camera-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Camera"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
                @boundary {
                  <app-media-devices-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Media Devices"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
                @boundary {
                  <app-media-recorder-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Media Recorder"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
                @boundary {
                  <app-speech-synthesis-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Speech Synthesis"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
              } @loading {
                <div
                  class="col-span-full flex items-center justify-center py-16 text-sm text-base-content/60 animate-pulse"
                  role="status"
                  aria-live="polite"
                >
                  Loading Media demos…
                </div>
              } @placeholder {
                <div
                  class="col-span-full flex items-center justify-center py-16 text-sm text-base-content/60"
                >
                  Loading Media demos…
                </div>
              } @error {
                <div class="col-span-full">
                  <app-widget-error-fallback
                    preset="chunk-load"
                    widgetName="Media Demos"
                    [compact]="true"
                    (retry)="retryTab('media')"
                  />
                </div>
              }
            }
          </div>
        }
        @if (activeTab() === 'system') {
          <div
            id="panel-system"
            class="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in slide-in-from-bottom-6 duration-500"
            role="tabpanel"
            aria-labelledby="tab-system"
          >
            @for (attempt of [tabRetryAttempt('system')]; track attempt) {
              @defer (when activeTab() === 'system') {
                @boundary {
                  <app-screen-wake-lock-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Screen Wake Lock"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
                @boundary {
                  <app-screen-orientation-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Screen Orientation"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
                @boundary {
                  <app-fullscreen-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Fullscreen"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
                @boundary {
                  <app-vibration-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Vibration"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
                @boundary {
                  <app-eye-dropper-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="EyeDropper"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
                @boundary {
                  <app-idle-detector-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Idle Detector"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
              } @loading {
                <div
                  class="col-span-full flex items-center justify-center py-16 text-sm text-base-content/60 animate-pulse"
                  role="status"
                  aria-live="polite"
                >
                  Loading System demos…
                </div>
              } @placeholder {
                <div
                  class="col-span-full flex items-center justify-center py-16 text-sm text-base-content/60"
                >
                  Loading System demos…
                </div>
              } @error {
                <div class="col-span-full">
                  <app-widget-error-fallback
                    preset="chunk-load"
                    widgetName="System Demos"
                    [compact]="true"
                    (retry)="retryTab('system')"
                  />
                </div>
              }
            }
          </div>
        }
        @if (activeTab() === 'storage') {
          <div
            id="panel-storage"
            class="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in slide-in-from-bottom-6 duration-500"
            role="tabpanel"
            aria-labelledby="tab-storage"
          >
            @for (attempt of [tabRetryAttempt('storage')]; track attempt) {
              @defer (when activeTab() === 'storage') {
                @boundary {
                  <app-clipboard-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Clipboard"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
                @boundary {
                  <app-file-system-access-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="File System Access"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
              } @loading {
                <div
                  class="col-span-full flex items-center justify-center py-16 text-sm text-base-content/60 animate-pulse"
                  role="status"
                  aria-live="polite"
                >
                  Loading Storage demos…
                </div>
              } @placeholder {
                <div
                  class="col-span-full flex items-center justify-center py-16 text-sm text-base-content/60"
                >
                  Loading Storage demos…
                </div>
              } @error {
                <div class="col-span-full">
                  <app-widget-error-fallback
                    preset="chunk-load"
                    widgetName="Storage Demos"
                    [compact]="true"
                    (retry)="retryTab('storage')"
                  />
                </div>
              }
            }
          </div>
        }
        @if (activeTab() === 'realtime') {
          <div
            id="panel-realtime"
            class="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in slide-in-from-bottom-6 duration-500"
            role="tabpanel"
            aria-labelledby="tab-realtime"
          >
            @for (attempt of [tabRetryAttempt('realtime')]; track attempt) {
              @defer (when activeTab() === 'realtime') {
                @boundary {
                  <app-broadcast-channel-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Broadcast Channel"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
                @boundary {
                  <app-server-sent-events-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Server-Sent Events"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
                @boundary {
                  <app-web-transport-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="WebTransport"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
              } @loading {
                <div
                  class="col-span-full flex items-center justify-center py-16 text-sm text-base-content/60 animate-pulse"
                  role="status"
                  aria-live="polite"
                >
                  Loading Realtime demos…
                </div>
              } @placeholder {
                <div
                  class="col-span-full flex items-center justify-center py-16 text-sm text-base-content/60"
                >
                  Loading Realtime demos…
                </div>
              } @error {
                <div class="col-span-full">
                  <app-widget-error-fallback
                    preset="chunk-load"
                    widgetName="Realtime Demos"
                    [compact]="true"
                    (retry)="retryTab('realtime')"
                  />
                </div>
              }
            }
          </div>
        }
        @if (activeTab() === 'location') {
          <div
            id="panel-location"
            class="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in slide-in-from-bottom-6 duration-500"
            role="tabpanel"
            aria-labelledby="tab-location"
          >
            @for (attempt of [tabRetryAttempt('location')]; track attempt) {
              @defer (when activeTab() === 'location') {
                @boundary {
                  <app-geolocation-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Geolocation"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
                @boundary {
                  <app-notification-demo />
                } @error (let err) {
                  <app-widget-error-fallback
                    [error]="err"
                    widgetName="Notifications"
                    [compact]="true"
                    (retry)="$reset()"
                  />
                }
              } @loading {
                <div
                  class="col-span-full flex items-center justify-center py-16 text-sm text-base-content/60 animate-pulse"
                  role="status"
                  aria-live="polite"
                >
                  Loading Location demos…
                </div>
              } @placeholder {
                <div
                  class="col-span-full flex items-center justify-center py-16 text-sm text-base-content/60"
                >
                  Loading Location demos…
                </div>
              } @error {
                <div class="col-span-full">
                  <app-widget-error-fallback
                    preset="chunk-load"
                    widgetName="Location Demos"
                    [compact]="true"
                    (retry)="retryTab('location')"
                  />
                </div>
              }
            }
          </div>
        }
      </div>

      <footer class="mt-8 pt-6 border-t border-base-content/5 flex justify-center">
        <a
          routerLink="/demo/security"
          class="btn btn-ghost font-black text-primary flex items-center gap-3 group text-sm tracking-tighter"
        >
          Explore Security Engine Demos
          <span class="transition-transform group-hover:translate-x-2 text-2xl">→</span>
        </a>
      </footer>
    </div>
  `,
})
export class BrowserApisComponent {
  private readonly deepLink = inject(DemoDeepLinkService);

  protected readonly heroSubtitle = `Interactive demonstrations of ${BROWSER_WEB_API_DEMO_COUNT} native Web APIs powered by Angular signals.`;

  activeTab = signal<DemoTab>('observers');
  private readonly tabRetryAttempts = signal<Partial<Record<DemoTab, number>>>({});

  readonly tabs: readonly DemoTabItem<DemoTab>[] = [
    { id: 'observers', icon: '👁', label: 'Observers' },
    { id: 'media', icon: '🎥', label: 'Media' },
    { id: 'system', icon: '⚙️', label: 'System' },
    { id: 'storage', icon: '💾', label: 'Storage' },
    { id: 'realtime', icon: '📡', label: 'Realtime' },
    { id: 'location', icon: '📍', label: 'Location' },
  ];

  constructor() {
    this.deepLink.connect({
      section: 'browser-web-apis',
      validTabs: this.tabs.map((item) => item.id),
      onTabSelect: (tab) => {
        this.activeTab.set(tab as DemoTab);
      },
    });
  }

  setTab(tab: DemoTab): void {
    this.activeTab.set(tab);
  }

  protected tabRetryAttempt(tab: DemoTab): number {
    return this.tabRetryAttempts()[tab] ?? 0;
  }

  protected retryTab(tab: DemoTab): void {
    this.tabRetryAttempts.update((attempts) => ({
      ...attempts,
      [tab]: (attempts[tab] ?? 0) + 1,
    }));
  }
}
