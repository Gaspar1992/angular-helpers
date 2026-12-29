import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import {
  type ApiPermissionState,
  type NormalizedApiError,
  normalizePermissionState,
  queryApiPermission,
} from './api-error-normalizer';

type ApiSupportState = 'checking' | 'supported' | 'unsupported';

@Component({
  selector: 'app-api-support-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="api-banner-head">
      @if (!embedded() && apiName()) {
        <h2 class="api-banner-title" [attr.id]="titleId() || null">
          @if (icon()) {
            <span class="api-banner-icon" aria-hidden="true">{{ icon() }}</span>
          }
          <span>{{ apiName() }}</span>
        </h2>
      }

      <div class="api-banner-meta">
        @switch (supportState()) {
          @case ('supported') {
            <span class="api-pill api-pill--supported">SUPPORTED</span>
          }
          @case ('unsupported') {
            <span class="api-pill api-pill--unsupported">UNSUPPORTED</span>
          }
          @default {
            <span class="api-pill api-pill--checking">CHECKING</span>
          }
        }

        @if (effectivePermission(); as perm) {
          <span
            class="api-pill"
            [class.api-pill--supported]="perm === 'granted'"
            [class.api-pill--prompt]="perm === 'prompt'"
            [class.api-pill--denied]="perm === 'denied'"
          >
            PERMISSION: {{ perm.toUpperCase() }}
          </span>
        }

        <ng-content select="[apiHeaderBadges]" />

        @if (mdnUrl()) {
          <a
            class="api-mdn-link"
            [href]="mdnUrl()"
            target="_blank"
            rel="noopener noreferrer"
            [attr.aria-label]="'MDN Docs for ' + apiName() + ' (opens in a new tab)'"
          >
            <span>MDN Docs</span>
            <svg
              class="api-mdn-icon"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
              />
            </svg>
          </a>
        }
      </div>
    </div>

    @if (!embedded() && description()) {
      <p class="api-banner-desc">{{ description() }}</p>
    }

    @if (supportState() === 'unsupported') {
      <div class="api-panel api-panel--unsupported" role="status">
        <svg
          class="api-panel-icon api-panel-icon--warn"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
          />
        </svg>
        <div class="api-panel-body">
          <h3 class="api-panel-title api-panel-title--warn">
            {{ apiName() }} is not supported in this browser
          </h3>
          <p class="api-panel-text">
            {{
              unsupportedMessage() ||
                'Interactive controls are disabled because this browser or context does not expose the native API.'
            }}
          </p>
          @if (mdnUrl()) {
            <div class="api-panel-actions">
              <a
                class="api-action-btn api-action-btn--neutral"
                [href]="mdnUrl()"
                target="_blank"
                rel="noopener noreferrer"
              >
                View MDN Compatibility ↗
              </a>
            </div>
          }
        </div>
      </div>
    }

    <ng-content select="[apiControls]" />

    @if (activeAlert(); as alert) {
      <div class="api-panel api-panel--error" role="alert">
        <svg
          class="api-panel-icon api-panel-icon--error"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
          />
        </svg>
        <div class="api-panel-body">
          <h3 class="api-panel-title api-panel-title--error">{{ alert.title }}</h3>
          <p class="api-panel-text">{{ alert.recoveryHint }}</p>
          @if (alert.detail) {
            <p class="api-panel-detail">{{ alert.detail }}</p>
          }
          <div class="api-panel-actions">
            <button type="button" class="api-action-btn api-action-btn--danger" (click)="onRetry()">
              {{ retryLabel() }}
            </button>
            @if (showReset()) {
              <button
                type="button"
                class="api-action-btn api-action-btn--neutral"
                (click)="onReset()"
              >
                Reset
              </button>
            }
          </div>
        </div>
      </div>
    }

    <ng-content />
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .api-banner-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem 1rem;
        flex-wrap: wrap;
        padding-bottom: 1rem;
        margin-bottom: 1.25rem;
        border-bottom: 1px solid var(--ah-border-subtle);
      }

      .api-banner-title {
        font-size: 1.25rem;
        font-weight: 700;
        color: var(--ah-text-main);
        margin: 0;
        letter-spacing: -0.015em;
        display: flex;
        align-items: center;
        gap: 0.625rem;
      }

      .api-banner-icon {
        font-size: 1.375rem;
        line-height: 1;
      }

      .api-banner-meta {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
      }

      .api-pill {
        display: inline-flex;
        align-items: center;
        padding: 0.25rem 0.625rem;
        border-radius: 0.375rem;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 0.625rem;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        line-height: 1.2;
        border: 1px solid transparent;
      }

      .api-pill--checking {
        background-color: color-mix(in oklab, var(--ah-text-main) 8%, transparent);
        border-color: var(--ah-border);
        color: var(--ah-text-secondary);
      }

      .api-pill--supported {
        background-color: color-mix(in oklab, var(--color-success) 15%, transparent);
        border-color: color-mix(in oklab, var(--color-success) 35%, transparent);
        color: color-mix(in oklab, var(--color-success) 75%, var(--ah-text-main));
      }

      .api-pill--unsupported,
      .api-pill--denied {
        background-color: color-mix(in oklab, var(--color-error) 15%, transparent);
        border-color: color-mix(in oklab, var(--color-error) 35%, transparent);
        color: color-mix(in oklab, var(--color-error) 75%, var(--ah-text-main));
      }

      .api-pill--prompt {
        background-color: color-mix(in oklab, var(--color-warning) 14%, transparent);
        border-color: color-mix(in oklab, var(--color-warning) 32%, transparent);
        color: color-mix(in oklab, var(--color-warning) 75%, var(--ah-text-main));
      }

      .api-mdn-link {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        margin-left: 0.25rem;
        font-size: 0.75rem;
        font-weight: 500;
        color: var(--ah-text-secondary);
        text-decoration: none;
        transition: color 150ms ease;
      }

      .api-mdn-link:hover,
      .api-mdn-link:focus-visible {
        color: var(--ah-primary);
      }

      .api-mdn-icon {
        width: 0.75rem;
        height: 0.75rem;
        flex-shrink: 0;
      }

      .api-banner-desc {
        font-size: 0.875rem;
        color: var(--ah-text-secondary);
        line-height: 1.6;
        font-weight: 400;
        margin: 0 0 1.25rem;
        max-width: 48rem;
      }

      .api-panel {
        display: flex;
        align-items: flex-start;
        gap: 0.75rem;
        padding: 1rem;
        border-radius: 0.875rem;
        margin-bottom: 1.25rem;
        border: 1px solid transparent;
      }

      .api-panel--error {
        background-color: color-mix(in oklab, var(--color-error) 10%, transparent);
        border-color: color-mix(in oklab, var(--color-error) 28%, transparent);
      }

      .api-panel--unsupported {
        background-color: color-mix(in oklab, var(--color-warning) 10%, transparent);
        border-color: color-mix(in oklab, var(--color-warning) 28%, transparent);
      }

      .api-panel-icon {
        width: 1.25rem;
        height: 1.25rem;
        flex-shrink: 0;
        margin-top: 0.125rem;
      }

      .api-panel-icon--error {
        color: color-mix(in oklab, var(--color-error) 80%, var(--ah-text-main));
      }

      .api-panel-icon--warn {
        color: color-mix(in oklab, var(--color-warning) 80%, var(--ah-text-main));
      }

      .api-panel-body {
        flex: 1;
        min-width: 0;
      }

      .api-panel-title {
        font-size: 0.875rem;
        font-weight: 700;
        margin: 0 0 0.25rem;
        line-height: 1.4;
      }

      .api-panel-title--error {
        color: color-mix(in oklab, var(--color-error) 75%, var(--ah-text-main));
      }

      .api-panel-title--warn {
        color: color-mix(in oklab, var(--color-warning) 70%, var(--ah-text-main));
      }

      .api-panel-text {
        font-size: 0.75rem;
        color: color-mix(in oklab, var(--ah-text-main) 82%, transparent);
        line-height: 1.55;
        margin: 0;
      }

      .api-panel-detail {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 0.6875rem;
        color: color-mix(in oklab, var(--ah-text-secondary) 85%, transparent);
        margin: 0.375rem 0 0;
        word-break: break-word;
      }

      .api-panel-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 0.5rem;
        margin-top: 0.75rem;
        flex-wrap: wrap;
      }

      .api-action-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0.375rem 0.75rem;
        border-radius: 0.375rem;
        font-size: 0.75rem;
        font-weight: 600;
        cursor: pointer;
        text-decoration: none;
        transition:
          background-color 150ms ease,
          border-color 150ms ease,
          color 150ms ease;
      }

      .api-action-btn--danger {
        background-color: color-mix(in oklab, var(--color-error) 16%, transparent);
        border: 1px solid color-mix(in oklab, var(--color-error) 38%, transparent);
        color: color-mix(in oklab, var(--color-error) 70%, var(--ah-text-main));
      }

      .api-action-btn--danger:hover {
        background-color: var(--color-error);
        color: var(--color-error-content);
      }

      .api-action-btn--neutral {
        background-color: color-mix(in oklab, var(--ah-text-main) 6%, transparent);
        border: 1px solid var(--ah-border);
        color: var(--ah-text-main);
      }

      .api-action-btn--neutral:hover {
        background-color: color-mix(in oklab, var(--ah-text-main) 12%, transparent);
        border-color: var(--ah-border-hover);
      }

      @media (prefers-reduced-motion: reduce) {
        .api-mdn-link,
        .api-action-btn {
          transition: none;
        }
      }
    `,
  ],
})
export class ApiSupportBannerComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly hydrated = signal(false);
  private permissionCleanup: (() => void) | null = null;
  private destroyed = false;

  readonly apiName = input.required<string>();
  readonly icon = input<string>('');
  readonly titleId = input<string>('');
  readonly description = input<string>('');
  readonly supported = input.required<boolean | null>();
  readonly mdnUrl = input.required<string>();
  readonly permissionName = input<string | null>(null);
  readonly permissionOverride = input<PermissionState | NotificationPermission | null>(null);
  readonly error = input<NormalizedApiError | null>(null);
  readonly unsupportedMessage = input<string>('');
  readonly deniedTitle = input<string>('');
  readonly deniedMessage = input<string>('');
  readonly retryLabel = input<string>('Retry');
  readonly showReset = input<boolean>(true);
  readonly embedded = input<boolean>(false);

  readonly retry = output<void>();
  readonly resetError = output<void>();

  private readonly queriedPermission = signal<ApiPermissionState | null>(null);
  private readonly deniedDismissed = signal(false);

  readonly supportState = computed<ApiSupportState>(() => {
    if (!this.isBrowser || !this.hydrated()) {
      return 'checking';
    }
    const isSupported = this.supported();
    if (isSupported === null) {
      return 'checking';
    }
    return isSupported ? 'supported' : 'unsupported';
  });

  readonly effectivePermission = computed<ApiPermissionState | null>(() => {
    const override = normalizePermissionState(this.permissionOverride());
    if (override) {
      return override;
    }
    if (this.error()?.isPermissionDenied) {
      return 'denied';
    }
    return this.queriedPermission();
  });

  readonly activeAlert = computed<{
    title: string;
    recoveryHint: string;
    detail: string | null;
  } | null>(() => {
    const err = this.error();
    if (err) {
      const showDetail =
        Boolean(err.message) &&
        err.message.toLowerCase() !== err.title.toLowerCase() &&
        err.message.toLowerCase() !== err.recoveryHint.toLowerCase();
      return {
        title: err.title,
        recoveryHint: err.recoveryHint,
        detail: showDetail ? err.message : null,
      };
    }

    if (this.supported() && this.effectivePermission() === 'denied' && !this.deniedDismissed()) {
      return {
        title: this.deniedTitle() || `${this.apiName()} permission denied`,
        recoveryHint:
          this.deniedMessage() ||
          `Re-enable ${this.apiName().toLowerCase()} access in your browser site settings, then try again.`,
        detail: null,
      };
    }

    return null;
  });

  constructor() {
    afterNextRender(() => {
      this.hydrated.set(true);
    });

    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.cleanupPermission();
    });

    effect(() => {
      const name = this.permissionName();
      const isSupported = this.supported();
      if (!this.isBrowser || !name || !isSupported) {
        this.cleanupPermission();
        this.queriedPermission.set(null);
        return;
      }
      void this.refreshPermission();
    });

    effect(() => {
      if (this.error()) {
        this.deniedDismissed.set(false);
      }
    });
  }

  async refreshPermission(): Promise<void> {
    const name = this.permissionName();
    if (!name || !this.supported()) {
      return;
    }

    this.cleanupPermission();
    const handle = await queryApiPermission(name, (next) => {
      if (!this.destroyed) {
        this.queriedPermission.set(next);
        if (next === 'denied') {
          this.deniedDismissed.set(false);
        }
      }
    });

    if (this.destroyed) {
      handle?.cleanup();
      return;
    }

    if (handle) {
      this.permissionCleanup = handle.cleanup;
      this.queriedPermission.set(handle.state);
    }
  }

  protected onRetry(): void {
    this.deniedDismissed.set(false);
    void this.refreshPermission();
    this.retry.emit();
  }

  protected onReset(): void {
    this.deniedDismissed.set(true);
    this.resetError.emit();
  }

  private cleanupPermission(): void {
    this.permissionCleanup?.();
    this.permissionCleanup = null;
  }
}
