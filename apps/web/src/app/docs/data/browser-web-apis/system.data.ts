import type { ServiceDoc } from '../../models/doc-meta.model';

export const BROWSER_WEB_APIS_SYSTEM_SERVICES: ServiceDoc[] = [
  {
    id: 'notification',
    name: 'NotificationService',
    symbolKind: 'service',
    description:
      'Manages browser push notifications — requesting permissions and displaying notifications with typed options.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/system',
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
import { NotificationService } from '@angular-helpers/browser-web-apis/system';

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
    id: 'web-share',
    name: 'WebShareService',
    symbolKind: 'service',
    description:
      'Wraps the Web Share API to trigger the native device share sheet. Supports sharing URLs, text, and files.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/system',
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
import { WebShareService } from '@angular-helpers/browser-web-apis/system';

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
    id: 'page-visibility',
    name: 'PageVisibilityService',
    symbolKind: 'service',
    apiName: 'Page Visibility',
    description:
      'Tracks document visibility state using the Page Visibility API. Useful for pausing background tasks when the tab is hidden.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/sensors',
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
import { PageVisibilityService } from '@angular-helpers/browser-web-apis/sensors';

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
      importPath: '@angular-helpers/browser-web-apis/sensors',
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
import { injectPageVisibility } from '@angular-helpers/browser-web-apis/sensors';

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
    id: 'screen-wake-lock',
    name: 'ScreenWakeLockService',
    symbolKind: 'service',
    description:
      'Prevents the device screen from dimming or locking via the Screen Wake Lock API. Automatically re-acquires the lock when the tab becomes visible again.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/sensors',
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
import { ScreenWakeLockService } from '@angular-helpers/browser-web-apis/sensors';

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
      importPath: '@angular-helpers/browser-web-apis/sensors',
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
import { injectWakeLock } from '@angular-helpers/browser-web-apis/sensors';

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
    importPath: '@angular-helpers/browser-web-apis/sensors',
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
import { ScreenOrientationService } from '@angular-helpers/browser-web-apis/sensors';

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
      importPath: '@angular-helpers/browser-web-apis/sensors',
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
import { injectScreenOrientation } from '@angular-helpers/browser-web-apis/sensors';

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
    importPath: '@angular-helpers/browser-web-apis/system',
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
import { FullscreenService } from '@angular-helpers/browser-web-apis/system';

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
    id: 'inject-document-title',
    name: 'injectDocumentTitle',
    symbolKind: 'function',
    apiName: 'injectDocumentTitle',
    description: `Syncs \`document.title\` reactively with a \`WritableSignal<string>\` and \`Pausable\` lifecycle controls, supporting static or reactive \`Signal<string>\` inputs and optional title restoration on destroy.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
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
      importPath: '@angular-helpers/browser-web-apis/dom',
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
import { injectDocumentTitle } from '@angular-helpers/browser-web-apis/dom';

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
import { injectDocumentTitle } from '@angular-helpers/browser-web-apis/dom';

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
];
