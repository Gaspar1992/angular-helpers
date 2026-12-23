import {
  afterNextRender,
  Component,
  type OnDestroy,
  inject,
  signal,
  viewChild,
  ElementRef,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { ResizeObserverService, injectResizeObserver } from '@angular-helpers/browser-web-apis';
import { CodeBlockComponent } from '../../../docs/shared/code-block/code-block.component';
import { DemoFieldComponent } from '../../shared/demo-field.component';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-resize-observer-demo',
  providers: [ResizeObserverService],
  imports: [
    DemoCardComponent,
    CodeBlockComponent,
    FormsModule,
    DecimalPipe,
    DemoFieldComponent,
    ApiSupportBannerComponent,
  ],
  styleUrls: ['../demo.styles.css'],
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Resize Observer"
        icon="📏"
        titleId="resize-title"
        description="Track dimensions of any element. Useful for dynamic layouts that don't depend on the window size."
        [supported]="supported()"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Resize_Observer_API"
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
        </div>

        <div class="space-y-6">
          <div
            class="relative bg-base-content/5 border border-base-content/5 rounded-[2rem] p-8 shadow-inner overflow-hidden flex items-center justify-center"
          >
            <div
              class="bg-accent/10 border-2 border-accent border-dashed rounded-2xl flex items-center justify-center transition-all duration-300 min-w-[100px] min-h-[60px]"
              #resizeBox
              [style.width.%]="boxWidth()"
              [style.height.px]="100"
            >
              <span class="text-accent font-black text-xs uppercase tracking-widest">Target</span>
            </div>

            <app-demo-field
              fieldId="resize-demo-width"
              label="Resize Demo"
              layout="inline"
              labelClass="text-[10px] font-black text-text-muted uppercase tracking-widest"
              class="absolute bottom-4 right-4"
            >
              <input
                id="resize-demo-width"
                type="range"
                min="30"
                max="100"
                [ngModel]="boxWidth()"
                (ngModelChange)="boxWidth.set($event)"
                [disabled]="!supported()"
                class="range range-accent range-xs a11y-target-min w-32"
              />
            </app-demo-field>
          </div>

          <div class="svc-result">
            @if (apiMode() === 'Service') {
              <div class="kv-row">
                <span class="kv-key">Measured Width</span>
                <span class="kv-val text-accent">{{ width() | number: '1.0-0' }}px</span>
              </div>
              <div class="kv-row">
                <span class="kv-key">Measured Height</span>
                <span class="kv-val text-accent">{{ height() | number: '1.0-0' }}px</span>
              </div>
            } @else {
              <div class="kv-row">
                <span class="kv-key">width() signal</span>
                <span class="kv-val text-accent">{{ fnRef.width() | number: '1.0-0' }}px</span>
              </div>
              <div class="kv-row">
                <span class="kv-key">height() signal</span>
                <span class="kv-val text-accent">{{ fnRef.height() | number: '1.0-0' }}px</span>
              </div>
            }
          </div>
        </div>

        @if (apiMode() === 'Signal Fn') {
          <div class="mt-8 animate-in fade-in slide-in-from-bottom-2 duration-500">
            <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-3">
              Signal-based Observation
            </p>
            @defer (on viewport) {
              <app-code-block
                code="import { injectResizeObserver } from '@angular-helpers/browser-web-apis';

readonly boxRef = viewChild&lt;ElementRef&gt;('box');
readonly size = injectResizeObserver(this.boxRef);

// Reactive width/height:
// size.width(), size.height()"
              />
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 font-mono"
              >
                Loading code example…
              </div>
            }
          </div>
        } @else {
          <div class="mt-8 animate-in fade-in slide-in-from-bottom-2 duration-500">
            <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-3">
              Service implementation
            </p>
            @defer (on viewport) {
              <app-code-block
                code="import { ResizeObserverService } from '@angular-helpers/browser-web-apis';

readonly svc = inject(ResizeObserverService);

this.svc.observe(element).subscribe(entry => {
  const { width, height } = entry[0].contentRect;
  // handle resize
});"
              />
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 font-mono"
              >
                Loading code example…
              </div>
            }
          </div>
        }
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class ResizeObserverDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['resize-observer'];
  private readonly svc = inject(ResizeObserverService);
  private readonly subs: Subscription[] = [];

  readonly supported = signal(false);
  readonly resizeBoxRef = viewChild<ElementRef>('resizeBox');
  readonly width = signal(0);
  readonly height = signal(0);
  readonly boxWidth = signal(60);
  readonly observing = signal(false);
  readonly apiMode = signal<'Service' | 'Signal Fn'>('Service');
  readonly error = signal<NormalizedApiError | null>(null);

  readonly fnRef = injectResizeObserver(this.resizeBoxRef);

  constructor() {
    afterNextRender(() => {
      this.supported.set(this.svc.isSupported());
    });
  }

  setMode(mode: 'Service' | 'Signal Fn'): void {
    this.apiMode.set(mode);
  }

  attach(): void {
    const el = this.resizeBoxRef()?.nativeElement as Element | undefined;
    if (!el || !this.supported()) return;
    this.error.set(null);
    try {
      this.subs.push(
        this.svc.observe(el).subscribe({
          next: (entry) => {
            if (entry[0]) {
              this.width.set(entry[0].contentRect.width);
              this.height.set(entry[0].contentRect.height);
            }
          },
          error: (err: unknown) => {
            this.observing.set(false);
            this.error.set(normalizeApiError(err, 'Resize Observer'));
          },
        }),
      );
      this.observing.set(true);
    } catch (err) {
      this.observing.set(false);
      this.error.set(normalizeApiError(err, 'Resize Observer'));
    }
  }

  resetError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
  }
}
