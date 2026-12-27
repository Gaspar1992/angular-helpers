import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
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
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { RovingFocusDirective } from '../../shared/directives/roving-focus.directive';

export type DemoTab = 'observers' | 'media' | 'system' | 'storage' | 'realtime' | 'location';

export const BROWSER_API_DEMO_COMPONENTS = [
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
] as const;

@Component({
  selector: 'app-browser-apis',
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
    WidgetErrorFallbackComponent,
    RovingFocusDirective,
  ],
  host: { class: 'demo-surface' },
  template: `
    <div [class.demo-page]="!embedded()" [class.demo-embedded]="embedded()">
      @if (!embedded()) {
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

        <div
          class="relative max-w-full w-fit mx-auto rounded-2xl bg-base-200/60 backdrop-blur-md border border-base-content/10 overflow-hidden"
        >
          <nav
            #tabList
            class="flex items-center justify-start gap-1.5 p-1.5 max-w-full overflow-x-auto no-scrollbar"
            role="tablist"
            aria-label="Demo sections"
            appRovingFocus="horizontal"
            (activeIndexChange)="setTab(tabs[$event].id)"
            (scroll)="updateScrollCues()"
          >
            @for (tab of tabs; track tab.id) {
              <button
                class="flex items-center gap-2 px-4 py-2.5 rounded-xl text-[13px] font-bold whitespace-nowrap transition-all duration-200 cursor-pointer border border-transparent scroll-mx-1.5"
                [class.bg-primary]="activeTab() === tab.id"
                [class.text-primary-content]="activeTab() === tab.id"
                [class.shadow-lg]="activeTab() === tab.id"
                [class.shadow-primary/20]="activeTab() === tab.id"
                [class.text-base-content/65]="activeTab() !== tab.id"
                [class.hover:text-base-content]="activeTab() !== tab.id"
                [class.hover:bg-base-content/5]="activeTab() !== tab.id"
                (click)="setTab(tab.id)"
                [attr.aria-selected]="activeTab() === tab.id"
                [attr.tabindex]="activeTab() === tab.id ? 0 : -1"
                [attr.aria-controls]="activeTab() === tab.id ? 'panel-' + tab.id : null"
                [id]="'tab-' + tab.id"
                role="tab"
                type="button"
              >
                <span class="text-base leading-none" aria-hidden="true">{{ tab.icon }}</span>
                <span>{{ tab.label }}</span>
              </button>
            }
          </nav>

          @if (canScrollLeft()) {
            <div
              class="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-1 pr-5 bg-gradient-to-r from-base-200 via-base-200/90 to-transparent text-base-content/70"
              aria-hidden="true"
              data-testid="tab-scroll-cue-left"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
            </div>
          }

          @if (canScrollRight()) {
            <div
              class="pointer-events-none absolute inset-y-0 right-0 flex items-center justify-end pl-5 pr-1 bg-gradient-to-l from-base-200 via-base-200/90 to-transparent text-base-content/70"
              aria-hidden="true"
              data-testid="tab-scroll-cue-right"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </div>
          }
        </div>
      }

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
            }
          </div>
        }
      </div>

      @if (!embedded()) {
        <footer class="mt-8 pt-6 border-t border-base-content/5 flex justify-center">
          <a
            routerLink="/demo/security"
            class="btn btn-ghost font-black text-primary flex items-center gap-3 group text-sm tracking-tighter"
          >
            Explore Security Engine Demos
            <span class="transition-transform group-hover:translate-x-2 text-2xl">→</span>
          </a>
        </footer>
      }
    </div>
  `,
})
export class BrowserApisComponent {
  /**
   * Hides the standalone demo hero and footer when embedded inside another view.
   *
   * Note: `BrowserApisComponent` is routed inside `DemoLayoutComponent`, which renders
   * `DemoStylesComponent` to load the shared `.demo-surface` stylesheet once. Any embedded
   * usage outside `/demo` must also render `DemoStylesComponent` (`<app-demo-styles />`).
   */
  readonly embedded = input<boolean>(false);

  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly tabListRef = viewChild<ElementRef<HTMLElement>>('tabList');

  activeTab = signal<DemoTab>('observers');
  protected readonly demoCount = BROWSER_API_DEMO_COMPONENTS.length;
  protected readonly heroSubtitle = `Interactive demonstrations of ${this.demoCount} native Web APIs powered by Angular signals.`;
  protected readonly canScrollLeft = signal(false);
  protected readonly canScrollRight = signal(false);

  readonly tabs: ReadonlyArray<{ id: DemoTab; icon: string; label: string }> = [
    { id: 'observers', icon: '👁', label: 'Observers' },
    { id: 'media', icon: '🎥', label: 'Media' },
    { id: 'system', icon: '⚙️', label: 'System' },
    { id: 'storage', icon: '💾', label: 'Storage' },
    { id: 'realtime', icon: '📡', label: 'Realtime' },
    { id: 'location', icon: '📍', label: 'Location' },
  ];

  constructor() {
    this.route?.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const tab = params.get('tab');
      if (tab && this.tabs.some((item) => item.id === tab)) {
        this.activeTab.set(tab as DemoTab);
        this.scrollActiveTabIntoView();
      }
    });

    afterNextRender(() => {
      this.updateScrollCues();
      this.scrollActiveTabIntoView();
      const el = this.tabListRef()?.nativeElement;
      if (el && typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(() => this.updateScrollCues());
        observer.observe(el);
        this.destroyRef.onDestroy(() => observer.disconnect());
      }
    });
  }

  setTab(tab: DemoTab): void {
    this.activeTab.set(tab);
    this.scrollActiveTabIntoView();
  }

  protected updateScrollCues(): void {
    const el = this.tabListRef()?.nativeElement;
    if (!el) {
      this.canScrollLeft.set(false);
      this.canScrollRight.set(false);
      return;
    }
    const tolerance = 1;
    this.canScrollLeft.set(el.scrollLeft > tolerance);
    this.canScrollRight.set(el.scrollLeft + el.clientWidth < el.scrollWidth - tolerance);
  }

  private scrollActiveTabIntoView(): void {
    afterNextRender(
      () => {
        const nav = this.tabListRef()?.nativeElement;
        if (!nav) return;
        const activeButton = nav.querySelector<HTMLElement>(`#tab-${this.activeTab()}`);
        if (typeof activeButton?.scrollIntoView === 'function') {
          activeButton.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        this.updateScrollCues();
      },
      { injector: this.injector },
    );
  }
}
