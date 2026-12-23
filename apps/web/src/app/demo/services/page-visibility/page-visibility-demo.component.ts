import { afterNextRender, Component, type OnDestroy, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { PageVisibilityService, injectPageVisibility } from '@angular-helpers/browser-web-apis';
import { CodeBlockComponent } from '../../../docs/shared/code-block/code-block.component';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-page-visibility-demo',
  providers: [PageVisibilityService],
  imports: [DemoCardComponent, CodeBlockComponent, ApiSupportBannerComponent],
  styleUrls: ['../demo.styles.css'],
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Page Visibility"
        icon="👁️"
        titleId="vis-title"
        description="Tracks whether this tab is visible or hidden. Switch to another tab and watch the state change in real-time."
        [supported]="supported()"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API"
        [error]="error()"
        (retry)="startWatch()"
        (resetError)="resetError()"
      >
        <span apiHeaderBadges class="badge badge-info font-black">{{ apiMode() }}</span>

        <div apiControls class="svc-controls mb-8">
          <div class="segmented" role="group" aria-label="API mode">
            <button
              type="button"
              class="btn btn-sm font-black"
              [class.active]="apiMode() === 'Service'"
              [attr.aria-pressed]="apiMode() === 'Service'"
              (click)="setMode('Service')"
            >
              Service
            </button>
            <button
              type="button"
              class="btn btn-sm font-black"
              [class.active]="apiMode() === 'Signal Fn'"
              [attr.aria-pressed]="apiMode() === 'Signal Fn'"
              (click)="setMode('Signal Fn')"
            >
              Signal Fn
            </button>
          </div>
        </div>

        <div class="svc-result">
          @if (apiMode() === 'Service') {
            <div class="kv-row">
              <span class="kv-key">Visibility State</span>
              <span class="kv-val">
                @if (visibilityState() === 'visible') {
                  <span class="badge badge-success font-black">{{ visibilityState() }}</span>
                } @else {
                  <span class="badge badge-ghost font-black">{{ visibilityState() }}</span>
                }
              </span>
            </div>
            <div class="kv-row">
              <span class="kv-key">Is Page Visible?</span>
              <span class="kv-val text-primary">{{ pageVisible() ? 'YES' : 'NO' }}</span>
            </div>
          } @else {
            <div class="kv-row">
              <span class="kv-key">Signal State</span>
              <span class="kv-val">
                @if (fnRef.state() === 'visible') {
                  <span class="badge badge-success font-black">{{ fnRef.state() }}</span>
                } @else {
                  <span class="badge badge-ghost font-black">{{ fnRef.state() }}</span>
                }
              </span>
            </div>
            <div class="kv-row">
              <span class="kv-key">isVisible()</span>
              <span class="kv-val text-primary">{{ fnRef.isVisible() ? 'YES' : 'NO' }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-key">isHidden()</span>
              <span class="kv-val text-secondary">{{ fnRef.isHidden() ? 'YES' : 'NO' }}</span>
            </div>
          }
        </div>

        @if (apiMode() === 'Signal Fn') {
          <div class="mt-8 animate-in fade-in slide-in-from-bottom-2 duration-500">
            <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-3">
              Reactive State Example
            </p>
            @defer (on viewport) {
              <app-code-block
                code="import { injectPageVisibility } from '@angular-helpers/browser-web-apis';

readonly visibility = injectPageVisibility();

// Reactive signals:
// visibility.isVisible()
// visibility.state() // 'visible' | 'hidden'"
              />
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 font-mono"
              >
                Loading code example…
              </div>
            }
            <p class="text-xs text-text-muted mt-4 font-medium leading-relaxed">
              <strong class="text-base-content">Best for:</strong> UI states, pausing animations or
              auto-refresh loops when the user leaves the tab.
            </p>
          </div>
        } @else {
          <div class="mt-8 animate-in fade-in slide-in-from-bottom-2 duration-500">
            <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-3">
              Service Implementation
            </p>
            @defer (on viewport) {
              <app-code-block
                code="import { PageVisibilityService } from '@angular-helpers/browser-web-apis';

readonly svc = inject(PageVisibilityService);

this.svc.watch().subscribe(state => {
  console.log('Visibility changed:', state);
});"
              />
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 font-mono"
              >
                Loading code example…
              </div>
            }
            <p class="text-xs text-text-muted mt-4 font-medium leading-relaxed">
              <strong class="text-base-content">Best for:</strong> Side effects that need to trigger
              outside of the template, global logging, or legacy RxJS architectures.
            </p>
          </div>
        }
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class PageVisibilityDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['page-visibility'];
  private readonly svc = inject(PageVisibilityService);
  private readonly subs: Subscription[] = [];

  readonly supported = signal(false);
  readonly apiMode = signal<'Service' | 'Signal Fn'>('Service');
  readonly pageVisible = signal(true);
  readonly visibilityState = signal<string>('visible');
  readonly error = signal<NormalizedApiError | null>(null);
  readonly fnRef = injectPageVisibility();

  constructor() {
    afterNextRender(() => {
      const isSupported = this.svc.isSupported();
      this.supported.set(isSupported);
      if (isSupported) {
        this.startWatch();
      }
    });
  }

  startWatch(): void {
    if (!this.supported()) return;
    this.error.set(null);
    this.subs.forEach((s) => s.unsubscribe());
    this.subs.length = 0;
    this.subs.push(
      this.svc.watch().subscribe({
        next: (s) => {
          this.visibilityState.set(s);
          this.pageVisible.set(s === 'visible');
        },
        error: (err: unknown) => this.error.set(normalizeApiError(err, 'Page Visibility')),
      }),
    );
  }

  setMode(mode: 'Service' | 'Signal Fn'): void {
    this.apiMode.set(mode);
  }

  resetError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
  }
}
