import { NgComponentOutlet, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EnvironmentInjector,
  PLATFORM_ID,
  type Type,
  createEnvironmentInjector,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { DEMO_CARD_HIDE_DOCS_LINK } from '../../../demo/shared/demo-card.component';
import {
  DOCS_DEMO_RESOLVER,
  type DocsDemoEntry,
  type DocsDemoSection,
} from '../../../docs/services/docs-demo-registry';
import { WidgetErrorFallbackComponent } from '../widget-error-fallback/widget-error-fallback.component';

type DemoHostState = 'ssr' | 'loading' | 'loaded' | 'error' | 'unavailable';

@Component({
  selector: 'app-demo-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgComponentOutlet, WidgetErrorFallbackComponent],
  template: `
    @switch (state()) {
      @case ('ssr') {
        <div class="rounded-lg border border-base-300 bg-base-200 p-4 text-xs text-base-content/75">
          Interactive demo loads in the browser.
        </div>
      }
      @case ('loading') {
        <div class="flex items-center gap-2 p-4 text-xs text-base-content/75" role="status">
          <span class="loading loading-spinner loading-xs text-primary" aria-hidden="true"></span>
          <span>Loading interactive demo…</span>
        </div>
      }
      @case ('loaded') {
        @if (loadedComponent(); as cmp) {
          <ng-container *ngComponentOutlet="cmp; injector: loadedInjector() ?? undefined" />
        }
      }
      @case ('error') {
        <app-widget-error-fallback
          [error]="loadError()"
          [widgetName]="serviceId()"
          [compact]="true"
          (retry)="reload()"
        />
      }
      @default {
        <div
          class="rounded-lg border border-base-300 bg-base-200 p-4 text-xs text-base-content/80 space-y-1"
          data-testid="demo-host-unavailable"
        >
          <p class="m-0 font-semibold">No live demo registered for this API.</p>
          <p class="m-0 font-mono text-base-content/75">{{ section() }}/{{ serviceId() }}</p>
        </div>
      }
    }
  `,
})
export class DemoHostComponent {
  readonly section = input.required<DocsDemoSection>();
  readonly serviceId = input.required<string>();

  private readonly demoResolver = inject(DOCS_DEMO_RESOLVER);
  private readonly environmentInjector = inject(EnvironmentInjector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly reloadTick = signal(0);
  private loadToken = 0;
  private activeDemoInjector: EnvironmentInjector | null = null;

  readonly state = signal<DemoHostState>(this.isBrowser ? 'loading' : 'ssr');
  readonly loadedComponent = signal<Type<unknown> | null>(null);
  readonly loadedInjector = signal<EnvironmentInjector | null>(null);
  readonly loadError = signal<unknown>(null);

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.disposeInjector();
    });

    effect(() => {
      const section = this.section();
      const serviceId = this.serviceId();
      this.reloadTick();

      if (!this.isBrowser) {
        this.state.set('ssr');
        return;
      }

      const entry = this.demoResolver(section, serviceId);
      if (!entry) {
        this.loadToken++;
        this.loadedComponent.set(null);
        this.loadError.set(null);
        this.disposeInjector();
        this.state.set('unavailable');
        return;
      }

      void this.loadDemo(entry);
    });
  }

  reload(): void {
    this.reloadTick.update((tick) => tick + 1);
  }

  private async loadDemo(entry: DocsDemoEntry): Promise<void> {
    const token = ++this.loadToken;
    this.loadError.set(null);
    this.state.set('loading');

    try {
      const loaded = await entry.load();
      if (token !== this.loadToken) {
        return;
      }

      const childInjector = createEnvironmentInjector(
        [{ provide: DEMO_CARD_HIDE_DOCS_LINK, useValue: true }, ...(loaded.providers ?? [])],
        this.environmentInjector,
      );

      this.disposeInjector();
      this.activeDemoInjector = childInjector;
      this.loadedInjector.set(childInjector);
      this.loadedComponent.set(loaded.component);
      this.state.set('loaded');
    } catch (error) {
      if (token !== this.loadToken) {
        return;
      }
      this.disposeInjector();
      this.loadedComponent.set(null);
      this.loadError.set(error);
      this.state.set('error');
    }
  }

  private disposeInjector(): void {
    if (this.activeDemoInjector) {
      this.activeDemoInjector.destroy();
      this.activeDemoInjector = null;
    }
    this.loadedInjector.set(null);
  }
}
