import {
  afterNextRender,
  Component,
  type OnDestroy,
  inject,
  signal,
  viewChild,
  ElementRef,
} from '@angular/core';
import { Subscription } from 'rxjs';
import {
  IntersectionObserverService,
  injectIntersectionObserver,
} from '@angular-helpers/browser-web-apis';
import { CodeBlockComponent } from '../../../docs/shared/code-block/code-block.component';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-intersection-observer-demo',
  providers: [IntersectionObserverService],
  imports: [DemoCardComponent, CodeBlockComponent, ApiSupportBannerComponent],
  styleUrls: ['../demo.styles.css'],
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Intersection Observer"
        icon="👁️‍🗨️"
        titleId="inter-title"
        description="Detect when elements enter or leave the viewport. Essential for lazy loading and scroll-triggered animations."
        [supported]="supported()"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API"
        [error]="error()"
        (retry)="attach()"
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
          @if (apiMode() === 'Service') {
            <button
              type="button"
              class="btn btn-primary btn-sm font-black"
              (click)="attach()"
              [disabled]="observing() || !supported()"
            >
              {{ observing() ? 'Observing…' : 'Attach Observer' }}
            </button>
          }
          <div
            class="flex items-center gap-2 px-4 py-2 rounded-xl bg-base-content/5 border border-base-content/5 shadow-inner"
          >
            <span class="text-[10px] font-black uppercase tracking-widest text-text-muted"
              >Viewport</span
            >
            @if (apiMode() === 'Signal Fn' ? fnRef.isIntersecting() : isIntersecting()) {
              <span class="badge badge-success font-black">VISIBLE</span>
            } @else {
              <span class="badge badge-ghost font-black">HIDDEN</span>
            }
          </div>
        </div>

        <div
          class="h-48 overflow-y-auto bg-base-content/5 border border-base-content/5 rounded-2xl p-6 mb-8 shadow-inner no-scrollbar"
          #intersectScroll
          tabindex="0"
          aria-label="Scrollable area"
        >
          <p
            class="text-[10px] font-black uppercase tracking-widest text-text-muted mb-4 flex items-center gap-2"
          >
            <span aria-hidden="true">↓</span> Scroll down inside this box
          </p>
          <div class="h-48"></div>
          <div
            class="bg-primary/10 border-2 border-primary border-dashed rounded-2xl p-8 text-center text-primary font-black uppercase tracking-tighter transition-all duration-500"
            [class.bg-primary/20]="
              apiMode() === 'Signal Fn' ? fnRef.isIntersecting() : isIntersecting()
            "
            [class.scale-105]="
              apiMode() === 'Signal Fn' ? fnRef.isIntersecting() : isIntersecting()
            "
            #intersectBox
          >
            Target Element
          </div>
          <div class="h-48"></div>
        </div>

        <div class="svc-result">
          @if (apiMode() === 'Signal Fn') {
            <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-3">
              Composition Utility
            </p>
            @defer (on viewport) {
              <app-code-block
                code="import { injectIntersectionObserver } from '@angular-helpers/browser-web-apis';

readonly targetRef = viewChild&lt;ElementRef&gt;('target');
readonly inView = injectIntersectionObserver(this.targetRef);

// Simple signal boolean:
// inView.isIntersecting()"
              />
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 font-mono"
              >
                Loading code example…
              </div>
            }
          } @else {
            <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-3">
              Service Subscription
            </p>
            @defer (on viewport) {
              <app-code-block
                code="import { IntersectionObserverService } from '@angular-helpers/browser-web-apis';

readonly svc = inject(IntersectionObserverService);

this.svc.observeVisibility(element, { threshold: 0.5 })
  .subscribe(isVisible => { ... });"
              />
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 font-mono"
              >
                Loading code example…
              </div>
            }
          }
        </div>
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class IntersectionObserverDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['intersection-observer'];
  private readonly svc = inject(IntersectionObserverService);
  private readonly subs: Subscription[] = [];

  readonly supported = signal(false);
  readonly intersectBoxRef = viewChild<ElementRef>('intersectBox');
  readonly intersectScrollRef = viewChild<ElementRef>('intersectScroll');
  readonly isIntersecting = signal(false);
  readonly observing = signal(false);
  readonly apiMode = signal<'Service' | 'Signal Fn'>('Service');
  readonly error = signal<NormalizedApiError | null>(null);
  readonly fnRef = injectIntersectionObserver(this.intersectBoxRef, { threshold: 0.1 });

  constructor() {
    afterNextRender(() => {
      this.supported.set(this.svc.isSupported());
    });
  }

  setMode(mode: 'Service' | 'Signal Fn'): void {
    this.apiMode.set(mode);
  }

  attach(): void {
    const el = this.intersectBoxRef()?.nativeElement as Element | undefined;
    const root = this.intersectScrollRef()?.nativeElement as Element | undefined;
    if (!el || !this.supported()) return;
    this.error.set(null);
    try {
      this.subs.push(
        this.svc.observeVisibility(el, { root: root ?? null, threshold: 0.1 }).subscribe({
          next: (v) => this.isIntersecting.set(v),
          error: (err: unknown) => {
            this.observing.set(false);
            this.error.set(normalizeApiError(err, 'Intersection Observer'));
          },
        }),
      );
      this.observing.set(true);
    } catch (err) {
      this.observing.set(false);
      this.error.set(normalizeApiError(err, 'Intersection Observer'));
    }
  }

  resetError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
  }
}
