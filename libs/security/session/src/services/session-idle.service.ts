import {
  DOCUMENT,
  Injectable,
  type Signal,
  signal,
  NgZone,
  inject,
  Injector,
  DestroyRef,
  PLATFORM_ID,
} from '@angular/core';
import { fromEvent, merge, Observable, Subject, Subscription, throttleTime } from 'rxjs';
import { isPlatformBrowser } from '@angular/common';
import { SecureStorageService } from '@angular-helpers/security/crypto';
import { SensitiveClipboardService } from '@angular-helpers/security/crypto';

export interface SessionIdleConfig {
  timeoutMs: number;
  warningThresholdMs?: number;
  autoClearStorage?: boolean;
  autoClearClipboard?: boolean;
  events?: string[];
}

const DEFAULT_EVENTS = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll'];

@Injectable({
  providedIn: 'root',
})
export class SessionIdleService {
  private ngZone = inject(NgZone, { optional: true });
  private document = inject(DOCUMENT);
  private platformId = inject(PLATFORM_ID);
  private injector = inject(Injector);
  private destroyRef = inject(DestroyRef);

  private _isIdle = signal(false);
  private _isWarning = signal(false);
  private _timeRemaining = signal<number | null>(null);
  private _timeoutSubject = new Subject<void>();

  readonly isIdle: Signal<boolean> = this._isIdle.asReadonly();
  readonly isWarning: Signal<boolean> = this._isWarning.asReadonly();
  readonly timeRemaining: Signal<number | null> = this._timeRemaining.asReadonly();
  readonly onTimeout: Observable<void> = this._timeoutSubject.asObservable();

  private config: SessionIdleConfig | null = null;
  private lastActivityTime = 0;
  private timerInterval: ReturnType<typeof setInterval> | null = null;
  private eventSubscription?: Subscription;
  private readonly activeOwners = new Set<symbol>();

  constructor() {
    this.destroyRef.onDestroy(() => this.stop());
  }

  /**
   * Registers an active owner lease for reference-counted teardown (used by `injectSessionIdle`).
   */
  acquireLease(owner: symbol): void {
    this.activeOwners.add(owner);
  }

  /**
   * Releases an owner lease. Stops idle monitoring only when the last active owner is released.
   */
  releaseLease(owner: symbol): void {
    if (!this.activeOwners.delete(owner)) {
      return;
    }
    if (this.activeOwners.size === 0) {
      this.stop();
    }
  }

  start(config: SessionIdleConfig): void {
    this.clearMonitoring();
    this.config = config;
    this._isIdle.set(false);
    this._isWarning.set(false);
    this._timeRemaining.set(config.timeoutMs);
    this.lastActivityTime = Date.now();

    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    const eventsToTrack = config.events || DEFAULT_EVENTS;

    const runOutside = (fn: () => void) => (this.ngZone ? this.ngZone.runOutsideAngular(fn) : fn());

    runOutside(() => {
      const observables = eventsToTrack.map((ev) =>
        fromEvent(this.document, ev, { passive: true }),
      );
      this.eventSubscription = merge(...observables)
        .pipe(throttleTime(500))
        .subscribe(() => {
          this.lastActivityTime = Date.now();
        });

      this.timerInterval = setInterval(() => this.checkIdle(), 1000);
    });
  }

  stop(): void {
    this.clearMonitoring();
    this.activeOwners.clear();
    this.config = null;
    this._timeRemaining.set(null);
    this._isIdle.set(false);
    this._isWarning.set(false);
  }

  private clearMonitoring(): void {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    if (this.eventSubscription) {
      this.eventSubscription.unsubscribe();
      this.eventSubscription = undefined;
    }
  }

  reset(): void {
    if (!this.config) return;
    this.lastActivityTime = Date.now();
    this._timeRemaining.set(this.config.timeoutMs);
    this._isIdle.set(false);
    this._isWarning.set(false);
  }

  private checkIdle(): void {
    if (!this.config || this._isIdle()) return;

    const elapsed = Date.now() - this.lastActivityTime;
    const remaining = Math.max(0, this.config.timeoutMs - elapsed);

    if (remaining === 0) {
      this.triggerTimeout();
    } else {
      const warningThreshold = this.config.warningThresholdMs || 0;
      const shouldBeWarning = remaining <= warningThreshold;
      const warningChanged = this._isWarning() !== shouldBeWarning;

      if (warningChanged || shouldBeWarning) {
        const runIn = (fn: () => void) => (this.ngZone ? this.ngZone.run(fn) : fn());
        runIn(() => {
          this._timeRemaining.set(remaining);
          if (warningChanged) {
            this._isWarning.set(shouldBeWarning);
          }
        });
      } else {
        this._timeRemaining.set(remaining);
      }
    }
  }

  private triggerTimeout(): void {
    const config = this.config;
    this.clearMonitoring();
    this.config = config;

    const runIn = (fn: () => void) => (this.ngZone ? this.ngZone.run(fn) : fn());
    runIn(() => {
      this._timeRemaining.set(0);
      this._isIdle.set(true);
      this._isWarning.set(false);
      this._timeoutSubject.next();

      if (this.config?.autoClearStorage) {
        const storage = this.injector.get(SecureStorageService, null);
        if (storage) storage.clear();
      }

      if (this.config?.autoClearClipboard) {
        const clipboard = this.injector.get(SensitiveClipboardService, null);
        if (clipboard) clipboard.clear();
      }

      this.config = null;
    });
  }
}
