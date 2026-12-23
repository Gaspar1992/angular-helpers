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
import type { Routes } from '@angular/router';
import { BrowserApisComponent } from './browser-apis';

export const BROWSER_APIS_ROUTES: Routes = [
  {
    path: '',
    component: BrowserApisComponent,
    providers: [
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
      }),
    ],
  },
];
