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
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-intersection-observer-demo',
  providers: [IntersectionObserverService],
  imports: [DemoCardComponent],
  styleUrls: ['../demo.styles.css'],
  template: `
    <app-demo-card [demo]="demo">
      <ng-container demo-badges>
        @if (supported()) {
          <span class="badge badge-success font-black">supported</span>
        } @else {
          <span class="badge badge-error font-black">unsupported</span>
        }
        <span class="badge badge-info font-black">{{ apiMode() }}</span>
      </ng-container>

      <p class="svc-desc">
        Detect when elements enter or leave the viewport. Essential for lazy loading and
        scroll-triggered animations.
      </p>

      <div class="svc-controls mb-8">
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
        class="h-48 overflow-y-auto bg-base-content/5 border border-base-content/5 rounded-2xl p-6 shadow-inner no-scrollbar"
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
          [class.scale-105]="apiMode() === 'Signal Fn' ? fnRef.isIntersecting() : isIntersecting()"
          #intersectBox
        >
          Target Element
        </div>
        <div class="h-48"></div>
      </div>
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
    this.subs.push(
      this.svc
        .observeVisibility(el, { root: root ?? null, threshold: 0.1 })
        .subscribe((v) => this.isIntersecting.set(v)),
    );
    this.observing.set(true);
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
  }
}
