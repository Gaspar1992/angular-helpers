import {
  ChangeDetectionStrategy,
  DestroyRef,
  afterNextRender,
  Component,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Subscription } from 'rxjs';
import { PageVisibilityService, injectPageVisibility } from '@angular-helpers/browser-web-apis';
import { ApiModeToggleComponent, type DemoApiMode } from '../../shared/api-mode-toggle.component';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoApiCodeExampleComponent } from '../../shared/demo-api-code-example.component';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

const SIGNAL_CODE = `import { injectPageVisibility } from '@angular-helpers/browser-web-apis';

readonly visibility = injectPageVisibility();

// Reactive signals:
// visibility.isVisible()
// visibility.state() // 'visible' | 'hidden'`;

const SERVICE_CODE = `import { PageVisibilityService } from '@angular-helpers/browser-web-apis';

readonly svc = inject(PageVisibilityService);

this.svc.watch().subscribe(state => {
  console.log('Visibility changed:', state);
});`;

@Component({
  selector: 'app-page-visibility-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [PageVisibilityService],
  imports: [
    DemoCardComponent,
    DemoApiCodeExampleComponent,
    ApiSupportBannerComponent,
    ApiModeToggleComponent,
  ],
  host: { class: 'demo-surface' },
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
          <app-api-mode-toggle [mode]="apiMode()" (modeChange)="setMode($event)" />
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

        <app-demo-api-code-example
          [mode]="apiMode()"
          signalTitle="Reactive State Example"
          [signalCode]="signalCode"
          signalBestFor="UI states, pausing animations or auto-refresh loops when the user leaves the tab."
          serviceTitle="Service Implementation"
          [serviceCode]="serviceCode"
          serviceBestFor="Side effects that need to trigger outside of the template, global logging, or legacy RxJS architectures."
        />
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class PageVisibilityDemoComponent {
  protected readonly demo = BROWSER_API_SNIPPETS['page-visibility'];
  protected readonly signalCode = SIGNAL_CODE;
  protected readonly serviceCode = SERVICE_CODE;
  private readonly svc = inject(PageVisibilityService);
  private readonly destroyRef = inject(DestroyRef);
  private watchSub: Subscription | null = null;

  readonly supported = signal<boolean | null>(null);
  readonly apiMode = signal<DemoApiMode>('Service');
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
    this.watchSub?.unsubscribe();
    this.watchSub = this.svc
      .watch()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (s) => {
          this.visibilityState.set(s);
          this.pageVisible.set(s === 'visible');
        },
        error: (err: unknown) => this.error.set(normalizeApiError(err, 'Page Visibility')),
      });
  }

  setMode(mode: DemoApiMode): void {
    this.apiMode.set(mode);
  }

  resetError(): void {
    this.error.set(null);
  }
}
