# 🌐 @angular-helpers/browser-web-apis

Signal-first, SSR-safe wrappers for modern Browser Web APIs — observers, permissions, sensors, media, clipboard, fullscreen, notifications, and Web Share — built for zoneless Angular 20–22.

---

## Quick Path

### 1. Installation

```bash
pnpm add @angular-helpers/browser-web-apis
ng add @angular-helpers/browser-web-apis
```

### 2. Signal-First `inject*()` Primitives

```typescript
import { Component } from '@angular/core';
import {
  injectFullscreen,
  injectNotifications,
  injectWebShare,
  injectNetworkInformation,
} from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-device-bar',
  template: `
    <button type="button" (click)="fullscreen.toggle()">
      {{ fullscreen.isFullscreen() ? 'Exit Fullscreen' : 'Enter Fullscreen' }}
    </button>
    <span>Online: {{ network.online() }}</span>
  `,
})
export class DeviceBarComponent {
  readonly fullscreen = injectFullscreen();
  readonly notifications = injectNotifications();
  readonly share = injectWebShare();
  readonly network = injectNetworkInformation();
}
```

### 3. Provider Setup (Optional)

```typescript
import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';

export const appConfig = {
  providers: [provideBrowserWebApis()],
};
```

---

## Core Primitives

| Primitive                                             | Category          | Description                                                                                                                      |
| :---------------------------------------------------- | :---------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| `injectFullscreen()`                                  | **UI / Viewport** | Reactive `isFullscreen()`, `isSupported()`, `enter()`, `exit()`, `toggle()` with cleanup.                                        |
| `injectNotifications()`                               | **Messaging**     | Reactive `permission()`, `isSupported()`, `requestPermission()`, `show()`.                                                       |
| `injectWebShare()`                                    | **Sharing**       | Reactive `isSupported()`, `canShareFiles()`, `isSharing()`, `share(data)`.                                                       |
| `injectIntersectionObserver()`                        | **Observers**     | Signal-driven element visibility tracking with `DestroyRef` cleanup.                                                             |
| `injectResizeObserver()`                              | **Observers**     | Reactive element dimension signals (`width`, `height`).                                                                          |
| `injectNetworkInformation()`                          | **Connectivity**  | Online state, `effectiveType`, `downlink`, and `saveData` signals.                                                               |
| `injectGeolocation()` / `injectGeolocationResource()` | **Location**      | Signal and `resource()` wrappers for Geolocation API.                                                                            |
| `injectMediaQuery()` / `injectBreakpoints()`          | **Responsive**    | Reactive CSS media query and breakpoint signals.                                                                                 |
| `@angular-helpers/browser-web-apis/common`            | **Common**        | Shared base classes, `PermissionsService`, logger tokens, and common types.                                                      |
| `@angular-helpers/browser-web-apis/dom`               | **DOM**           | Click-outside, active element, viewport, breakpoints, scroll, mouse, and keyboard signal helpers.                                |
| `@angular-helpers/browser-web-apis/observers`         | **Observers**     | `IntersectionObserver`, `ResizeObserver`, `MutationObserver`, and `PerformanceObserver` helpers.                                 |
| `@angular-helpers/browser-web-apis/sensors`           | **Sensors**       | Geolocation, battery, orientation, motion, gamepad, network, wake lock, and page visibility APIs.                                |
| `@angular-helpers/browser-web-apis/media`             | **Media**         | Camera, media devices, recorder, Web Audio, speech synthesis, and speech recognition helpers.                                    |
| `@angular-helpers/browser-web-apis/clipboard`         | **Clipboard**     | `ClipboardService`, `CopyButtonDirective`, `injectClipboard()`, and `provideClipboard()`.                                        |
| `@angular-helpers/browser-web-apis/storage`           | **Storage**       | Web Storage (`injectWebStorage()`), Storage Manager (`injectStorageManager()`), File System Access (`injectFileSystemAccess()`). |
| `@angular-helpers/browser-web-apis/system`            | **System & UI**   | Fullscreen, Notifications, Web Share, Vibration, Web Locks, and Compression Streams helpers.                                     |
| `@angular-helpers/browser-web-apis/realtime`          | **Realtime**      | WebSocket, WebTransport, Server-Sent Events, BroadcastChannel, and Web Worker helpers.                                           |
| `@angular-helpers/browser-web-apis/hardware`          | **Hardware**      | Web Bluetooth, Web Serial, and Web HID API services and providers.                                                               |
| `@angular-helpers/browser-web-apis/router`            | **Router**        | Permission route guards decoupled from the root entry point.                                                                     |
| `@angular-helpers/browser-web-apis/a11y`              | **Accessibility** | `LiveAnnouncerService` for WCAG-compliant ARIA live region announcements (`polite` / `assertive`).                               |
| `@angular-helpers/browser-web-apis/experimental`      | **Experimental**  | Web Locks, Storage Manager, Compression Streams, and emerging APIs.                                                              |

---

## Guarantees

- **Zoneless & SSR Safe**: Optional `NgZone` injection and platform guards prevent server crashes.
- **Automatic Cleanup**: Event listeners and observers disconnect automatically via `DestroyRef`.

---

## Interactive Documentation & Demo

👉 **[Browser Web APIs Docs](https://gaspar1992.github.io/angular-helpers/docs/browser-web-apis)**
👉 **[Browser Web APIs Live Demo](https://gaspar1992.github.io/angular-helpers/demo/browser-apis)**

- **[Blog & Guides (EN)](https://gaspar1992.github.io/angular-helpers/blog)** · **[Documentación y guías en español (ES)](https://gaspar1992.github.io/angular-helpers/es)**
- **Feeds**: [RSS (EN)](https://gaspar1992.github.io/angular-helpers/rss.xml) · [RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml) · [JSON Feed](https://gaspar1992.github.io/angular-helpers/feed.json)

## License

MIT
