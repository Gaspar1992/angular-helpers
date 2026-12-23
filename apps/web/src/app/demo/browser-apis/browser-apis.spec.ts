import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { describe, expect, it } from 'vitest';
import {
  provideBroadcastChannel,
  provideBrowserWebApis,
  provideCamera,
  provideClipboard,
  provideEyeDropper,
  provideFileSystemAccess,
  provideFullscreen,
  provideGeolocation,
  provideIdleDetector,
  provideIntersectionObserver,
  provideMediaDevices,
  provideMediaRecorder,
  provideNetworkInformation,
  provideNotifications,
  providePageVisibility,
  provideResizeObserver,
  provideScreenOrientation,
  provideScreenWakeLock,
  provideServerSentEvents,
  provideSpeechSynthesis,
  provideVibration,
} from '@angular-helpers/browser-web-apis';
import { BrowserApisComponent } from './browser-apis';

const browserApiProviders = () =>
  provideBrowserWebApis({
    services: [
      provideCamera(),
      provideGeolocation(),
      provideNotifications(),
      provideClipboard(),
      provideMediaDevices(),
      provideIntersectionObserver(),
      provideResizeObserver(),
      providePageVisibility(),
      provideBroadcastChannel(),
      provideNetworkInformation(),
      provideScreenWakeLock(),
      provideScreenOrientation(),
      provideFullscreen(),
      provideFileSystemAccess(),
      provideMediaRecorder(),
      provideServerSentEvents(),
      provideVibration(),
      provideSpeechSynthesis(),
      provideEyeDropper(),
      provideIdleDetector(),
    ],
  });

describe('BrowserApisComponent', () => {
  it('renders only the 4 observers demos initially and loads deferred off-tab demos on tab switch', async () => {
    TestBed.configureTestingModule({
      imports: [BrowserApisComponent],
      providers: [provideRouter([]), browserApiProviders()],
      deferBlockBehavior: DeferBlockBehavior.Playthrough,
    });

    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-page-visibility-demo')).toBeTruthy();
    expect(el.querySelector('app-network-information-demo')).toBeTruthy();
    expect(el.querySelector('app-resize-observer-demo')).toBeTruthy();
    expect(el.querySelector('app-intersection-observer-demo')).toBeTruthy();
    expect(el.querySelector('app-camera-demo')).toBeNull();
    expect(el.querySelector('app-code-block')).toBeNull();

    const tabChecks: Array<{ id: string; selector: string }> = [
      { id: 'media', selector: 'app-camera-demo' },
      { id: 'system', selector: 'app-screen-wake-lock-demo' },
      { id: 'storage', selector: 'app-clipboard-demo' },
      { id: 'realtime', selector: 'app-broadcast-channel-demo' },
      { id: 'location', selector: 'app-geolocation-demo' },
    ];

    for (const check of tabChecks) {
      const tabBtn = el.querySelector<HTMLButtonElement>(`#tab-${check.id}`);
      expect(tabBtn).toBeTruthy();
      tabBtn!.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(el.querySelector(`#panel-${check.id}[role="tabpanel"]`)).toBeTruthy();
      expect(el.querySelector(check.selector)).toBeTruthy();
    }
  });

  it('activates the requested tab directly from ?tab=media query parameter', async () => {
    const queryParamMap$ = new BehaviorSubject(convertToParamMap({ tab: 'media' }));
    TestBed.configureTestingModule({
      imports: [BrowserApisComponent],
      providers: [
        provideRouter([]),
        browserApiProviders(),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamMap$.asObservable() } },
      ],
      deferBlockBehavior: DeferBlockBehavior.Playthrough,
    });

    const fixture = TestBed.createComponent(BrowserApisComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.activeTab()).toBe('media');
    expect(el.querySelector('#panel-media[role="tabpanel"]')).toBeTruthy();
    expect(el.querySelector('app-camera-demo')).toBeTruthy();
    expect(el.querySelector('app-media-devices-demo')).toBeTruthy();
    expect(el.querySelector('app-media-recorder-demo')).toBeTruthy();
    expect(el.querySelector('app-speech-synthesis-demo')).toBeTruthy();
  });
});
