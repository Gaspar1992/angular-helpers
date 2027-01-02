import type { ServiceDoc } from '../../models/doc-meta.model';

export const BROWSER_WEB_APIS_OBSERVER_SERVICES: ServiceDoc[] = [
  {
    id: 'intersection-observer',
    name: 'IntersectionObserverService',
    symbolKind: 'service',
    apiName: 'Intersection Observer',
    description:
      'Wraps the IntersectionObserver API with an Observable-based interface. Detects when elements enter or leave the viewport with configurable thresholds and root margins.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/observers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    related: ['resize-observer', 'mutation-observer', 'page-visibility'],
    notes: [
      'Automatically disconnects when the component is destroyed via DestroyRef.',
      'Use observeVisibility() for a simple boolean stream.',
    ],
    category: 'observer',
    methods: [
      {
        name: 'observe',
        signature:
          'observe(element: Element, options: IntersectionObserverOptions): Observable<IntersectionObserverEntry[]>',
        description:
          'Observes an element with IntersectionObserver and emits IntersectionObserverEntry[] on intersection changes.',
        returns: 'Observable<IntersectionObserverEntry[]>',
      },
      {
        name: 'observeVisibility',
        signature:
          'observeVisibility(element: Element, options: IntersectionObserverOptions): Observable<boolean>',
        description:
          'Observes an element and emits a boolean indicating whether it is currently intersecting the viewport.',
        returns: 'Observable<boolean>',
      },
    ],
    example: `import { Component, inject, signal, ElementRef } from '@angular/core';
import { IntersectionObserverService } from '@angular-helpers/browser-web-apis/observers';

@Component({
  selector: 'app-intersection-observer-demo',
  providers: [IntersectionObserverService],
  template: \`<section><h2>IntersectionObserverService</h2></section>\`,
})
export class LazyImageComponent {
  private io = inject(IntersectionObserverService);
  private el = inject(ElementRef);
  isVisible = signal(false);

  ngAfterViewInit() {
    this.io.observeVisibility(this.el.nativeElement, { threshold: 0.5 })
      .subscribe(visible => this.isVisible.set(visible));
  }
}`,
    fnVersion: {
      name: 'injectIntersectionObserver',
      importPath: '@angular-helpers/browser-web-apis/observers',
      returnType: 'IntersectionRef',
      description:
        'Observes when an element enters or leaves the viewport. Returns reactive signals updated automatically — no subscriptions, no teardown code needed.',
      fields: [
        {
          name: 'isIntersecting',
          type: 'Signal<boolean>',
          description: 'True while the element intersects the viewport at the given threshold.',
        },
        {
          name: 'isVisible',
          type: 'Signal<boolean>',
          description: 'Alias for isIntersecting — convenient for template bindings.',
        },
      ],
      example: `import { Component, inject, ElementRef } from '@angular/core';
import { injectIntersectionObserver } from '@angular-helpers/browser-web-apis/observers';

@Component({
  selector: 'app-intersection-observer-fn-demo',
  template: \`<p>@if (io.isVisible()) { ... }</p>\`,
})
export class LazyCardComponent {
  private el = inject(ElementRef);
  protected io = injectIntersectionObserver(this.el, { threshold: 0.25 });

}`,
    },
  },
  {
    id: 'resize-observer',
    name: 'ResizeObserverService',
    symbolKind: 'service',
    apiName: 'Resize Observer',
    description:
      'Wraps the ResizeObserver API. Emits element size information whenever the observed element changes dimensions.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/observers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    related: ['intersection-observer', 'mutation-observer', 'inject-element-bounding'],
    notes: ['Automatically disconnects on component destroy.'],
    category: 'observer',
    methods: [
      {
        name: 'observe',
        signature:
          'observe(element: Element, options: ResizeObserverOptions): Observable<ResizeObserverEntry[]>',
        description:
          'Observes an element with ResizeObserver and emits ResizeObserverEntry[] on size changes.',
        returns: 'Observable<ResizeObserverEntry[]>',
      },
      {
        name: 'observeSize',
        signature:
          'observeSize(element: Element, options: ResizeObserverOptions): Observable<ElementSize>',
        description:
          'Observes an element and emits its updated width and height as an ElementSize object.',
        returns: 'Observable<ElementSize>',
      },
    ],
    example: `import { Component, inject, signal, ElementRef } from '@angular/core';
import { ResizeObserverService, type ElementSize } from '@angular-helpers/browser-web-apis/observers';

@Component({
  selector: 'app-resize-observer-demo',
  providers: [ResizeObserverService],
  template: \`<section><h2>ResizeObserverService</h2></section>\`,
})
export class ResponsiveComponent {
  private ro = inject(ResizeObserverService);
  private el = inject(ElementRef);
  size = signal<ElementSize | null>(null);

  ngAfterViewInit() {
    this.ro.observeSize(this.el.nativeElement)
      .subscribe(s => this.size.set(s));
  }
}`,
    fnVersion: {
      name: 'injectResizeObserver',
      importPath: '@angular-helpers/browser-web-apis/observers',
      returnType: 'ResizeRef',
      description:
        "Reactively tracks an element's dimensions. Returns signals for width, height, and box sizes that update on every resize — no subscriptions or cleanup needed.",
      fields: [
        {
          name: 'width',
          type: 'Signal<number>',
          description: 'Content-box width in pixels.',
        },
        {
          name: 'height',
          type: 'Signal<number>',
          description: 'Content-box height in pixels.',
        },
        {
          name: 'inlineSize',
          type: 'Signal<number>',
          description: 'Border-box inline size (logical width).',
        },
        {
          name: 'blockSize',
          type: 'Signal<number>',
          description: 'Border-box block size (logical height).',
        },
        {
          name: 'size',
          type: 'Signal<ElementSize | null>',
          description: 'Full size snapshot; null before first observation.',
        },
      ],
      example: `import { Component, inject, ElementRef } from '@angular/core';
import { injectResizeObserver } from '@angular-helpers/browser-web-apis/observers';

@Component({
  selector: 'app-resize-observer-fn-demo',
  template: \`<p>{{ ro.width() }}px × {{ ro.height() }}px</p>\`,
})
export class ResponsiveComponent {
  private el = inject(ElementRef);
  protected ro = injectResizeObserver(this.el);

}`,
    },
  },
  {
    id: 'mutation-observer',
    name: 'MutationObserverService',
    symbolKind: 'service',
    apiName: 'Mutation Observer',
    description:
      'Wraps the MutationObserver API with an Observable-based interface. Detects DOM mutations such as child additions, attribute changes, and text content modifications.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/observers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Automatically disconnects when the subscription is closed.',
      'Use with subtree: true to observe deep DOM changes.',
    ],
    category: 'observer',
    methods: [
      {
        name: 'observe',
        signature:
          'observe(target: Node, options?: MutationObserverOptions): Observable<MutationRecord[]>',
        description:
          'Observes DOM mutations on the target Node and emits MutationRecord[] batches until unsubscribed.',
        returns: 'Observable<MutationRecord[]>',
      },
    ],
    example: `import { Component, inject, ElementRef } from '@angular/core';
import { MutationObserverService } from '@angular-helpers/browser-web-apis/observers';

@Component({
  selector: 'app-mutation-observer-demo',
  providers: [MutationObserverService],
  template: \`<section><h2>MutationObserverService</h2></section>\`,
})
export class DomWatcherComponent {
  private mo = inject(MutationObserverService);
  private el = inject(ElementRef);

  ngAfterViewInit() {
    this.mo.observe(this.el.nativeElement, { childList: true, subtree: true })
      .subscribe(mutations => console.log('DOM changed:', mutations));
  }
}`,
    fnVersion: {
      name: 'injectMutationObserver',
      importPath: '@angular-helpers/browser-web-apis/observers',
      returnType: 'MutationRef',
      description:
        'Reactively tracks DOM mutations on an element. Returns signals updated automatically on each mutation batch — no subscriptions or teardown needed.',
      fields: [
        {
          name: 'mutations',
          type: 'Signal<MutationRecord[]>',
          description: 'The latest batch of MutationRecords.',
        },
        {
          name: 'mutationCount',
          type: 'Signal<number>',
          description: 'Number of records in the latest mutation batch.',
        },
      ],
      example: `import { Component, inject, ElementRef } from '@angular/core';
import { injectMutationObserver } from '@angular-helpers/browser-web-apis/observers';

@Component({
  selector: 'app-mutation-observer-fn-demo',
  template: \`<p>{{ mo.mutationCount() }} mutations detected</p>\`,
})
export class DomWatcherComponent {
  private el = inject(ElementRef);
  protected mo = injectMutationObserver(this.el, { childList: true });

}`,
    },
  },
  {
    id: 'performance-observer',
    name: 'PerformanceObserverService',
    symbolKind: 'service',
    apiName: 'Performance Observer',
    description:
      'Wraps the PerformanceObserver API for monitoring performance entries such as LCP, FID, CLS, navigation timing, and resource loading metrics.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/observers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Use buffered: true to receive entries logged before the observer was created.',
      'Entry types vary by browser — use getSupportedEntryTypes() to check.',
    ],
    category: 'observer',
    methods: [
      {
        name: 'observe',
        signature: 'observe(config: PerformanceObserverConfig): Observable<PerformanceEntryList>',
        description:
          'Observes browser performance entries matching the provided PerformanceObserverConfig and emits PerformanceEntryList batches.',
        returns: 'Observable<PerformanceEntryList>',
      },
      {
        name: 'observeByType',
        signature:
          'observeByType(type: PerformanceEntryType, buffered: any): Observable<PerformanceEntryList>',
        description:
          'Convenience wrapper to observe a single PerformanceEntryType with optional buffered entries.',
        returns: 'Observable<PerformanceEntryList>',
      },
      {
        name: 'getSupportedEntryTypes',
        signature: 'getSupportedEntryTypes(): PerformanceEntryType[]',
        description:
          'Returns the list of PerformanceEntryType values supported by the current browser.',
        returns: 'PerformanceEntryType[]',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { PerformanceObserverService } from '@angular-helpers/browser-web-apis/observers';

@Component({
  selector: 'app-performance-observer-demo',
  providers: [PerformanceObserverService],
  template: \`<section><h2>PerformanceObserverService</h2></section>\`,
})
export class MetricsComponent {
  private perf = inject(PerformanceObserverService);

  ngOnInit() {
    this.perf.observeByType('largest-contentful-paint')
      .subscribe(entries => console.log('LCP:', entries));
  }
}`,
    fnVersion: {
      name: 'injectPerformanceObserver',
      importPath: '@angular-helpers/browser-web-apis/observers',
      returnType: 'PerformanceObserverRef',
      description:
        'Tracks performance entries as reactive signals. Automatically updates when new entries are observed.',
      fields: [
        {
          name: 'entries',
          type: 'Signal<PerformanceEntryList>',
          description: 'The latest batch of performance entries.',
        },
        {
          name: 'entryCount',
          type: 'Signal<number>',
          description: 'Number of entries in the latest batch.',
        },
        {
          name: 'latestEntry',
          type: 'Signal<PerformanceEntry | undefined>',
          description: 'The most recent performance entry.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectPerformanceObserver } from '@angular-helpers/browser-web-apis/observers';

@Component({
  selector: 'app-performance-observer-fn-demo',
  template: \`<p>{{ perf.entryCount() }} entries observed</p>\`,
})
export class MetricsComponent {
  protected perf = injectPerformanceObserver({ type: 'navigation', buffered: true });

}`,
    },
  },
  {
    id: 'inject-active-element',
    name: 'injectActiveElement',
    symbolKind: 'function',
    apiName: 'injectActiveElement',
    description: `Tracks the currently focused DOM element reactively via passive \`focusin\` and \`focusout\` document listeners, with optional open Shadow DOM traversal.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    notes: [
      'Traverses open shadow roots by default (deep: true); pass { deep: false } to stay in the light DOM.',
      'SSR-safe: returns a readonly Signal holding null on the server without attaching listeners.',
      'Automatically cleans up listeners via DestroyRef and accepts an optional { injector }.',
    ],
    methods: [
      {
        name: 'injectActiveElement',
        signature: 'injectActiveElement(options?: ActiveElementOptions): Signal<Element | null>',
        description:
          'Returns a readonly signal containing the currently focused Element or null when no element is focused.',
        returns: 'Signal<Element | null>',
      },
    ],
    fnVersion: {
      name: 'injectActiveElement',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'Signal<Element | null>',
      description: 'Reactive signal tracking document.activeElement across focus transitions.',
      fields: [
        {
          name: 'deep',
          type: 'boolean',
          description:
            'Optional option (default: true) to traverse open shadow roots for the deepest focused element.',
        },
        {
          name: 'injector',
          type: 'Injector',
          description: 'Optional Angular Injector when invoked outside an injection context.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectActiveElement } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-active-element-fn-demo',
  template: \`
    <input placeholder="Focus me" />
    <p>Active tag: {{ activeElement()?.tagName ?? 'none' }}</p>
  \`,
})
export class ActiveElementFnDemoComponent {
  protected readonly activeElement = injectActiveElement({ deep: true });
}`,
    },
    example: `import { Component, computed } from '@angular/core';
import { injectActiveElement } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-focus-tracker',
  template: \`
    <input placeholder="Focus me" />
    <p>Focused tag: {{ focusedTag() }}</p>
  \`,
})
export class FocusTrackerComponent {
  readonly activeElement = injectActiveElement();
  readonly focusedTag = computed(() => this.activeElement()?.tagName ?? 'NONE');
}`,
  },
  {
    id: 'inject-click-outside',
    name: 'injectClickOutside',
    symbolKind: 'function',
    apiName: 'injectClickOutside',
    description: `Detects pointer or click interactions outside a target element or Signal target, with Shadow DOM \`composedPath()\` support and ignored elements/selectors.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    notes: [
      'Supports static Elements, ElementRef, and reactive Signal<ElementRef | Element | undefined> targets such as viewChild().',
      'Pass options.ignore with CSS selectors, Elements, ElementRefs, or Signals (e.g., a trigger button) to exclude clicks from firing the handler.',
      'In click mode, ignores pointer drags that start inside the target or ignored elements while preserving keyboard/programmatic clicks (event.detail === 0).',
      'Set options.detectIframe to true to also trigger the handler with a FocusEvent when window focus moves to an outside embedded iframe.',
      'Returns an idempotent cleanup function and automatically removes document and window listeners on DestroyRef teardown.',
    ],
    methods: [
      {
        name: 'injectClickOutside',
        signature:
          'injectClickOutside(target: ElementInput, handler: (event: MouseEvent | PointerEvent | FocusEvent) => void, options?: ClickOutsideOptions): EventListenerCleanup',
        description:
          'Registers document (and optional window blur) listeners that invoke handler when clicks occur outside the target element.',
        returns: 'EventListenerCleanup',
      },
    ],
    fnVersion: {
      name: 'injectClickOutside',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'EventListenerCleanup',
      description: 'Detects clicks outside a target element and returns a manual cleanup callback.',
      fields: [
        {
          name: 'ignore',
          type: 'readonly ClickOutsideIgnoreTarget[]',
          description:
            'Optional list of elements, ElementRefs, Signals, or CSS selectors to ignore.',
        },
        {
          name: 'event',
          type: "'click' | 'pointerdown' | 'mousedown'",
          description: "Document event type to listen for (default: 'click').",
        },
        {
          name: 'capture',
          type: 'boolean',
          description: 'Whether to listen in the capture phase (default: true).',
        },
        {
          name: 'detectIframe',
          type: 'boolean',
          description:
            'Whether to detect clicks inside outside embedded iframes via window blur focus checks (default: false).',
        },
      ],
      example: `import { Component, ElementRef, signal, viewChild } from '@angular/core';
import { injectClickOutside } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-click-outside-fn-demo',
  template: \`
    <div #menu>
      <button (click)="open.set(!open())">Toggle Menu</button>
      @if (open()) {
        <p>Click outside to close</p>
      }
    </div>
  \`,
})
export class ClickOutsideFnDemoComponent {
  protected readonly menuRef = viewChild<ElementRef<HTMLElement>>('menu');
  protected readonly open = signal(true);
  protected readonly stop = injectClickOutside(this.menuRef, () => this.open.set(false));
}`,
    },
    example: `import { Component, ElementRef, signal, viewChild } from '@angular/core';
import { injectClickOutside } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-dropdown',
  template: \`
    <button #trigger (click)="open.set(!open())">Toggle menu</button>
    @if (open()) {
      <div #panel role="menu">Dropdown content</div>
    }
  \`,
})
export class DropdownComponent {
  readonly open = signal(false);
  readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  readonly trigger = viewChild<ElementRef<HTMLElement>>('trigger');

  constructor() {
    injectClickOutside(this.panel, () => this.open.set(false), {
      ignore: [this.trigger],
    });
  }
}`,
  },
  {
    id: 'inject-element-bounding',
    name: 'injectElementBounding',
    symbolKind: 'function',
    apiName: 'injectElementBounding',
    description: `Tracks reactive \`DOMRect\` coordinates (\`x\`, \`y\`, \`top\`, \`right\`, \`bottom\`, \`left\`, \`width\`, \`height\`) of an element by combining \`ResizeObserver\` with passive window scroll and resize listeners.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    notes: [
      'Accepts static Elements, ElementRef, or reactive viewChild() Signal targets.',
      'SSR-safe: returns 0 for all coordinate signals and a no-op update() callback on the server.',
      'Call bounds.update() to force an immediate recalculation after programmatic layout changes.',
    ],
    methods: [
      {
        name: 'injectElementBounding',
        signature:
          'injectElementBounding(target: ElementInput, options?: ElementBoundingOptions): ElementBoundingRef',
        description:
          'Creates reactive signals for all DOMRect coordinates and a manual update() trigger.',
        returns: 'ElementBoundingRef',
      },
      {
        name: 'update',
        signature: 'update(): void',
        description: 'Re-measures getBoundingClientRect() on the resolved target element.',
        returns: 'void',
      },
    ],
    fnVersion: {
      name: 'injectElementBounding',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'ElementBoundingRef',
      description:
        'Reactive DOMRect coordinates and dimensions for a DOM element or Signal target.',
      fields: [
        {
          name: 'x / y',
          type: 'Signal<number>',
          description: 'Horizontal and vertical viewport coordinates of the element.',
        },
        {
          name: 'top / right / bottom / left',
          type: 'Signal<number>',
          description: 'Bounding box edge offsets relative to the viewport.',
        },
        {
          name: 'width / height',
          type: 'Signal<number>',
          description: 'Measured border-box width and height in pixels.',
        },
        {
          name: 'update',
          type: '() => void',
          description: 'Manually recalculates the bounding rect on demand.',
        },
      ],
      example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectElementBounding } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-element-bounding-fn-demo',
  template: \`
    <div #box style="padding: 1rem; border: 1px solid">
      Size: {{ rect.width() }} × {{ rect.height() }}
    </div>
  \`,
})
export class ElementBoundingFnDemoComponent {
  protected readonly boxRef = viewChild<ElementRef<HTMLElement>>('box');
  protected readonly rect = injectElementBounding(this.boxRef);
}`,
    },
    example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectElementBounding } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-measured-card',
  template: \`
    <div #card>
      Size: {{ bounds.width() }} x {{ bounds.height() }} (top: {{ bounds.top() }})
    </div>
  \`,
})
export class MeasuredCardComponent {
  readonly card = viewChild<ElementRef<HTMLDivElement>>('card');
  readonly bounds = injectElementBounding(this.card);
}`,
  },
  {
    id: 'inject-event-listener',
    name: 'injectEventListener',
    symbolKind: 'function',
    apiName: 'injectEventListener',
    description: `Attaches a strongly typed DOM event listener to \`Window\`, \`Document\`, \`Element\`, \`ElementRef\`, \`EventTarget\`, or a reactive \`Signal\` target with automatic \`DestroyRef\` cleanup.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    notes: [
      'Overloaded for WindowEventMap, DocumentEventMap, HTMLElementEventMap, SVGElementEventMap, and custom events.',
      'Re-attaches automatically when a Signal target changes and detaches cleanly on DestroyRef teardown.',
      'SSR-safe: returns a no-op cleanup function on the server without touching DOM APIs.',
    ],
    methods: [
      {
        name: 'injectEventListener',
        signature:
          'injectEventListener<K>(target: EventTargetInput, event: K, listener: (event) => void, options?: InjectEventListenerOptions): EventListenerCleanup',
        description:
          'Registers a typed event listener and returns an idempotent cleanup callback to stop listening early.',
        returns: 'EventListenerCleanup',
      },
    ],
    fnVersion: {
      name: 'injectEventListener',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'EventListenerCleanup',
      description: 'Typed DOM event listener with reactive Signal target and DestroyRef cleanup.',
      fields: [
        {
          name: 'passive / capture / once',
          type: 'AddEventListenerOptions',
          description: 'Standard native addEventListener options forwarded directly.',
        },
        {
          name: 'injector',
          type: 'Injector',
          description: 'Optional Angular Injector when invoked outside an injection context.',
        },
      ],
      example: `import { Component, signal } from '@angular/core';
import { injectEventListener } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-event-listener-fn-demo',
  template: \`<p>Last key: {{ lastKey() || 'Press any key' }}</p>\`,
})
export class EventListenerFnDemoComponent {
  protected readonly lastKey = signal('');
  protected readonly stop = injectEventListener(document, 'keydown', (e) =>
    this.lastKey.set(e.key),
  );
}`,
    },
    example: `import { Component, DOCUMENT, inject, signal } from '@angular/core';
import { injectEventListener } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-shortcut-listener',
  template: \`<p>Last key pressed: {{ lastKey() }}</p>\`,
})
export class ShortcutListenerComponent {
  private readonly doc = inject(DOCUMENT);
  readonly lastKey = signal('none');

  constructor() {
    injectEventListener(this.doc, 'keydown', (event) => {
      this.lastKey.set(event.key);
    });
  }
}`,
  },
  {
    id: 'inject-window-size',
    name: 'injectWindowSize',
    symbolKind: 'function',
    apiName: 'injectWindowSize',
    description: `Tracks reactive viewport \`width\` and \`height\` signals using passive \`resize\` and optional \`orientationchange\` listeners on \`WINDOW\`.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-window-scroll', 'inject-media-query', 'inject-element-bounding'],
    notes: [
      'SSR-safe: returns initialWidth and initialHeight (default 0) on the server without reading window.',
      'Set includeScrollbar: false to measure document.documentElement.clientWidth / clientHeight instead of window.innerWidth / innerHeight.',
      'Automatically removes window listeners when the owning DestroyRef is destroyed.',
    ],
    methods: [
      {
        name: 'injectWindowSize',
        signature: 'injectWindowSize(options?: WindowSizeOptions): WindowSizeRef',
        description:
          'Returns readonly width and height signals that update on viewport resize and orientation changes.',
        returns: 'WindowSizeRef',
      },
    ],
    fnVersion: {
      name: 'injectWindowSize',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'WindowSizeRef',
      description: 'Reactive viewport width and height signals with SSR fallback options.',
      fields: [
        {
          name: 'width',
          type: 'Signal<number>',
          description: 'Current viewport width in pixels.',
        },
        {
          name: 'height',
          type: 'Signal<number>',
          description: 'Current viewport height in pixels.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectWindowSize } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-window-size-fn-demo',
  template: \`<p>Viewport: {{ size.width() }} × {{ size.height() }}</p>\`,
})
export class WindowSizeFnDemoComponent {
  protected readonly size = injectWindowSize({ initialWidth: 1280, initialHeight: 720 });
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectWindowSize } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-viewport-size',
  template: \`<p>Viewport: {{ viewport.width() }} x {{ viewport.height() }}px</p>\`,
})
export class ViewportSizeComponent {
  readonly viewport = injectWindowSize({ initialWidth: 1280, initialHeight: 720 });
}`,
  },
  {
    id: 'inject-media-query',
    name: 'injectMediaQuery',
    symbolKind: 'function',
    apiName: 'injectMediaQuery',
    description: `Evaluates a static or reactive \`Signal<string>\` CSS media query via \`window.matchMedia()\` and returns a readonly \`Signal<boolean>\` (or a \`Pausable\` \`MediaQueryRef\` when \`{ controls: true }\` is passed).`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-window-size', 'core/pausable'],
    notes: [
      'Accepts either a static string or a reactive Signal<string> (MaybeSignal<string>) and re-subscribes when the query changes.',
      'Pass { controls: true } to receive a MediaQueryRef with isActive, pause(), resume(), stop(), and isSupported.',
      'SSR-safe: returns options.defaultValue (default false) on the server.',
    ],
    methods: [
      {
        name: 'injectMediaQuery',
        signature:
          'injectMediaQuery(query: MaybeSignal<string>, options?: MediaQueryOptions): Signal<boolean> | MediaQueryRef',
        description:
          'Returns a reactive boolean signal (or MediaQueryRef when controls: true) reflecting whether the media query matches.',
        returns: 'Signal<boolean> | MediaQueryRef',
      },
    ],
    fnVersion: {
      name: 'injectMediaQuery',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'Signal<boolean> | MediaQueryRef',
      description: 'Reactive CSS media query matcher with optional Pausable controls.',
      fields: [
        {
          name: 'value',
          type: 'Signal<boolean>',
          description: 'Present when controls: true; indicates whether the media query matches.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'Present when controls: true; true when window.matchMedia is available.',
        },
        {
          name: 'isActive / pause / resume / stop',
          type: 'Pausable',
          description:
            'Present when controls: true; lifecycle controls for the media query listener.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectMediaQuery } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-media-query-fn-demo',
  template: \`<p>Compact layout: {{ isCompact() }}</p>\`,
})
export class MediaQueryFnDemoComponent {
  protected readonly isCompact = injectMediaQuery('(max-width: 768px)');
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectMediaQuery } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-responsive-nav',
  template: \`
    <p>Layout: {{ isMobile() ? 'Compact' : 'Desktop' }}</p>
    <p>Dark mode: {{ darkMode.value() ? 'On' : 'Off' }}</p>
  \`,
})
export class ResponsiveNavComponent {
  readonly isMobile = injectMediaQuery('(max-width: 768px)');
  readonly darkMode = injectMediaQuery('(prefers-color-scheme: dark)', { controls: true });
}`,
  },
  {
    id: 'inject-mouse-position',
    name: 'injectMousePosition',
    symbolKind: 'function',
    apiName: 'injectMousePosition',
    description: `Tracks mouse pointer coordinates (\`x\`, \`y\`, \`clientX\`, \`clientY\`, \`pageX\`, \`pageY\`, \`screenX\`, \`screenY\`) using a shared passive \`mousemove\` listener coalesced per animation frame outside \`NgZone\`.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    notes: [
      'Shares a single passive window mousemove listener across consumers and coalesces updates via requestAnimationFrame by default.',
      'Pass { controls: true } to receive a MousePositionRef implementing Pausable (pause/resume/stop).',
      'SSR-safe: returns zeroed coordinates on the server without accessing window.',
    ],
    methods: [
      {
        name: 'injectMousePosition',
        signature:
          'injectMousePosition(options?: MousePositionOptions): Signal<MousePosition> | MousePositionRef',
        description:
          'Returns a reactive MousePosition signal (or MousePositionRef when controls: true).',
        returns: 'Signal<MousePosition> | MousePositionRef',
      },
    ],
    fnVersion: {
      name: 'injectMousePosition',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'Signal<MousePosition> | MousePositionRef',
      description:
        'Frame-coalesced reactive mouse pointer coordinates with optional Pausable controls.',
      fields: [
        {
          name: 'x / y',
          type: 'number',
          description: 'Viewport-relative pointer coordinates (aliases of clientX / clientY).',
        },
        {
          name: 'pageX / pageY',
          type: 'number',
          description: 'Document-relative pointer coordinates.',
        },
        {
          name: 'screenX / screenY',
          type: 'number',
          description: 'Screen-relative pointer coordinates.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectMousePosition } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-mouse-position-fn-demo',
  template: \`<p>Pointer: ({{ pointer.x() }}, {{ pointer.y() }})</p>\`,
})
export class MousePositionFnDemoComponent {
  protected readonly pointer = injectMousePosition();
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectMousePosition } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-pointer-hud',
  template: \`
    <p>Cursor: {{ pointer.value().x }}, {{ pointer.value().y }}</p>
    <button (click)="pointer.isActive() ? pointer.pause() : pointer.resume()">
      {{ pointer.isActive() ? 'Pause' : 'Resume' }}
    </button>
  \`,
})
export class PointerHudComponent {
  readonly pointer = injectMousePosition({ controls: true });
}`,
  },
  {
    id: 'inject-window-scroll',
    name: 'injectWindowScroll',
    symbolKind: 'function',
    apiName: 'injectWindowScroll',
    description: `Tracks reactive window scroll coordinates (\`x\`, \`y\`) via a shared passive \`scroll\` listener coalesced to at most one signal flush per animation frame outside \`NgZone\`.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-scroll', 'inject-infinite-scroll', 'inject-window-size', 'core/pausable'],
    notes: [
      'Shares one passive window scroll listener per Window and avoids change detection storms with rAF coalescing.',
      'Pass { controls: true } for a Pausable WindowScrollRef with pause(), resume(), and stop().',
      'SSR-safe: returns { x: 0, y: 0 } on the server without touching window.',
    ],
    methods: [
      {
        name: 'injectWindowScroll',
        signature:
          'injectWindowScroll(options?: WindowScrollOptions): Signal<ScrollPosition> | WindowScrollRef',
        description:
          'Returns a reactive ScrollPosition signal (or WindowScrollRef when controls: true).',
        returns: 'Signal<ScrollPosition> | WindowScrollRef',
      },
    ],
    fnVersion: {
      name: 'injectWindowScroll',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'Signal<ScrollPosition> | WindowScrollRef',
      description:
        'Frame-coalesced reactive window scroll coordinates with optional Pausable controls.',
      fields: [
        {
          name: 'x',
          type: 'number',
          description: 'Horizontal scroll offset in pixels (window.scrollX).',
        },
        {
          name: 'y',
          type: 'number',
          description: 'Vertical scroll offset in pixels (window.scrollY).',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectWindowScroll } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-window-scroll-fn-demo',
  template: \`<p>Scroll: ({{ scroll.x() }}, {{ scroll.y() }})</p>\`,
})
export class WindowScrollFnDemoComponent {
  protected readonly scroll = injectWindowScroll();
}`,
    },
    example: `import { Component, computed } from '@angular/core';
import { injectWindowScroll } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-sticky-header',
  template: \`
    <header [class.elevated]="isScrolled()">
      Scroll Y: {{ scroll().y }}px
    </header>
  \`,
})
export class StickyHeaderComponent {
  readonly scroll = injectWindowScroll();
  readonly isScrolled = computed(() => this.scroll().y > 24);
}`,
  },
  {
    id: 'inject-scroll',
    name: 'injectScroll',
    apiName: 'injectScroll',
    symbolKind: 'function',
    description: `Tracks reactive scroll coordinates (\`x\`, \`y\`), scrolling activity (\`isScrolling\`), edge arrival state (\`arrivedState\`), and movement \`directions\` for any \`HTMLElement\`, \`SVGElement\`, \`Window\`, \`Document\`, \`ElementRef\`, or deferred \`Signal\` target.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-infinite-scroll', 'inject-window-scroll', 'inject-element-bounding'],
    notes: [
      'Attaches passive scroll listeners outside NgZone by default and coalesces rapid scroll bursts via requestAnimationFrame or optional throttle.',
      'Supports deferred viewChild() signals, edge offset thresholds, idle stop detection, measure(), programmatic scrollTo(), and Pausable controls.',
      'SSR-safe: returns safe default signal values and no-op controls on the server without touching browser globals.',
    ],
    methods: [
      {
        name: 'injectScroll',
        signature: 'injectScroll(target: ScrollTargetInput, options?: ScrollOptions): ScrollRef',
        description:
          'Returns a ScrollRef with reactive x, y, isScrolling, arrivedState, directions, measure(), scrollTo(), and Pausable controls.',
        returns: 'ScrollRef',
      },
    ],
    fnVersion: {
      name: 'injectScroll',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'ScrollRef',
      description:
        'Composable reactive scroll state for overflow containers, Window, and Document targets.',
      fields: [
        {
          name: 'x',
          type: 'Signal<number>',
          description: 'Horizontal scroll offset in pixels.',
        },
        {
          name: 'y',
          type: 'Signal<number>',
          description: 'Vertical scroll offset in pixels.',
        },
        {
          name: 'isScrolling',
          type: 'Signal<boolean>',
          description: 'Whether the target is actively scrolling (clears after idle ms).',
        },
        {
          name: 'arrivedState',
          type: 'Signal<ScrollEdges>',
          description: 'Whether scroll has reached top, bottom, left, or right edges.',
        },
        {
          name: 'directions',
          type: 'Signal<ScrollEdges>',
          description: 'Direction of the most recent scroll movement.',
        },
        {
          name: 'measure',
          type: '() => void',
          description: 'Synchronously re-measures scroll coordinates and arrivedState.',
        },
        {
          name: 'scrollTo',
          type: '(options: ScrollToPositionOptions) => void',
          description: 'Programmatically scrolls the target using the configured behavior.',
        },
      ],
      example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectScroll } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-scroll-panel-demo',
  template: \`
    <div #panel style="height: 240px; overflow: auto">
      <p>Y: {{ scroll.y() }}px (at top: {{ scroll.arrivedState().top }})</p>
    </div>
    <button type="button" (click)="scroll.scrollTo({ y: 0, behavior: 'smooth' })">
      Back to top
    </button>
  \`,
})
export class ScrollPanelDemoComponent {
  readonly panel = viewChild<ElementRef<HTMLDivElement>>('panel');
  readonly scroll = injectScroll(this.panel, { offset: { bottom: 32 } });
}`,
    },
    example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectScroll } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-scrollable-table',
  template: \`
    <section [class.has-shadow]="!scroll.arrivedState().top">
      <div #viewport style="max-height: 320px; overflow-y: auto">
        <p>Scrolling: {{ scroll.isScrolling() }} · Y: {{ scroll.y() }}px</p>
      </div>
      <button type="button" (click)="scroll.scrollTo({ y: 0 })">Top</button>
    </section>
  \`,
})
export class ScrollableTableComponent {
  readonly viewport = viewChild<ElementRef<HTMLDivElement>>('viewport');
  readonly scroll = injectScroll(this.viewport, { behavior: 'smooth', idle: 150 });
}`,
  },
  {
    id: 'inject-infinite-scroll',
    name: 'injectInfiniteScroll',
    apiName: 'injectInfiniteScroll',
    symbolKind: 'function',
    description: `Layers guarded async pagination on top of \`injectScroll\`, invoking \`onLoadMore\` when a scrollable container approaches the configured \`direction\` edge within \`distance\` pixels.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-scroll', 'inject-window-scroll', 'core/pausable'],
    notes: [
      'Prevents overlapping concurrent async loads with isLoading and an optional interval cooldown.',
      'Re-checks automatically after a load completes when initial content still does not fill the container.',
      'Exposes reset() for filter/query resets and Pausable controls (pause, resume, stop, isActive).',
    ],
    methods: [
      {
        name: 'injectInfiniteScroll',
        signature:
          'injectInfiniteScroll(target: ScrollTargetInput, onLoadMore: (state: ScrollRef) => void | Promise<void>, options?: InfiniteScrollOptions): InfiniteScrollRef',
        description:
          'Returns an InfiniteScrollRef with isLoading, reset(), underlying scroll state, and Pausable controls.',
        returns: 'InfiniteScrollRef',
      },
    ],
    fnVersion: {
      name: 'injectInfiniteScroll',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'InfiniteScrollRef',
      description:
        'Guarded async infinite pagination helper built on injectScroll with distance, direction, interval, and canLoadMore controls.',
      fields: [
        {
          name: 'isLoading',
          type: 'Signal<boolean>',
          description: 'Whether an onLoadMore call or cooldown interval is currently pending.',
        },
        {
          name: 'reset',
          type: '() => void',
          description: 'Re-measures scroll state and re-evaluates whether more items should load.',
        },
        {
          name: 'scroll',
          type: 'ScrollRef',
          description: 'Underlying ScrollRef tracking the container scroll state.',
        },
      ],
      example: `import { Component, ElementRef, signal, viewChild } from '@angular/core';
import { injectInfiniteScroll } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-infinite-feed-demo',
  template: \`
    <div #feed style="height: 320px; overflow-y: auto">
      @for (item of items(); track item) {
        <div>Item {{ item }}</div>
      }
      @if (infinite.isLoading()) {
        <p>Loading more...</p>
      }
    </div>
  \`,
})
export class InfiniteFeedDemoComponent {
  readonly feed = viewChild<ElementRef<HTMLDivElement>>('feed');
  readonly items = signal<number[]>([1, 2, 3, 4, 5]);
  readonly infinite = injectInfiniteScroll(
    this.feed,
    async () => {
      const nextStart = this.items().length + 1;
      this.items.update((list) => [...list, nextStart, nextStart + 1, nextStart + 2]);
    },
    {
      distance: 64,
      canLoadMore: () => this.items().length < 50,
    },
  );
}`,
    },
    example: `import { Component, ElementRef, signal, viewChild } from '@angular/core';
import { injectInfiniteScroll } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-paginated-list',
  template: \`
    <button type="button" (click)="reload()">Reset</button>
    <div #list style="height: 360px; overflow-y: auto">
      @for (record of records(); track record) {
        <div>Record #{{ record }}</div>
      }
      @if (infinite.isLoading()) {
        <p>Loading...</p>
      }
    </div>
  \`,
})
export class PaginatedListComponent {
  readonly list = viewChild<ElementRef<HTMLDivElement>>('list');
  readonly records = signal<number[]>([1, 2, 3]);
  readonly infinite = injectInfiniteScroll(
    this.list,
    async () => {
      const start = this.records().length + 1;
      this.records.update((items) => [...items, start, start + 1, start + 2]);
    },
    {
      distance: 80,
      interval: 150,
      canLoadMore: () => this.records().length < 30,
    },
  );

  reload(): void {
    this.records.set([]);
    this.infinite.reset();
  }
}`,
  },
  {
    id: 'inject-key-stroke',
    name: 'injectKeyStroke',
    symbolKind: 'function',
    apiName: 'injectKeyStroke',
    description: `Listens for matching keyboard events on \`window\` or a custom target with optional repeat deduplication (\`dedupe\`), editable-element filtering (\`ignoreInputs\`), and \`Pausable\` lifecycle controls.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    notes: [
      'Exported from @angular-helpers/browser-web-apis/dom and also re-exported from @angular-helpers/browser-web-apis.',
      'Accepts a single KeyboardEvent.key string, an array of key strings, a predicate function (event) => boolean, or true to match any key.',
      'Pass { dedupe: true } to ignore repeated keydown events while held, and { ignoreInputs: true } to skip events from input, textarea, select, or contenteditable targets.',
      'SSR-safe: returns an inert Pausable handle on the server without accessing window or document.',
    ],
    methods: [
      {
        name: 'injectKeyStroke',
        signature:
          'injectKeyStroke(key: KeyFilter, handler: (event: KeyboardEvent) => void, options?: KeyStrokeOptions): KeyStrokeRef',
        description:
          'Registers a keyboard listener for matching keys and returns a Pausable lifecycle handle (isActive, pause, resume, stop).',
        returns: 'KeyStrokeRef',
      },
    ],
    fnVersion: {
      name: 'injectKeyStroke',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'KeyStrokeRef',
      description:
        'Signal-friendly keyboard shortcut listener with repeat deduplication, input filtering, and Pausable controls.',
      fields: [
        {
          name: 'isActive / pause / resume / stop',
          type: 'Pausable',
          description:
            'Lifecycle controls for pausing, resuming, or stopping the keyboard listener.',
        },
      ],
      example: "injectKeyStroke('Escape', () => closeModal(), { dedupe: true });",
    },
    example: `import { Component, signal } from '@angular/core';
import { injectKeyStroke } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-shortcut-demo',
  template: \`
    <p>Search modal: {{ open() ? 'Open' : 'Closed' }}</p>
  \`,
})
export class ShortcutDemoComponent {
  readonly open = signal(false);

  constructor() {
    injectKeyStroke(
      (event) => (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k',
      (event) => {
        event.preventDefault();
        this.open.update((v) => !v);
      },
      { dedupe: true },
    );
  }
}`,
  },
  {
    id: 'inject-magic-keys',
    name: 'injectMagicKeys',
    symbolKind: 'function',
    apiName: 'injectMagicKeys',
    description: `Tracks pressed keyboard keys and multi-key chords reactively via a Proxy-backed map of cached \`Signal<boolean>\` entries and a \`current: Signal<ReadonlySet<string>>\` with alias normalization and \`Pausable\` controls.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    notes: [
      'Exported from @angular-helpers/browser-web-apis/dom and also re-exported from @angular-helpers/browser-web-apis.',
      'Normalizes common aliases (ctrl -> control, cmd/command -> meta, opt/option -> alt, esc -> escape, space -> " ") and supports custom aliasMap overrides.',
      'Handles macOS Meta keyup quirks for non-modifier keys and resets active keys automatically on window blur and focus.',
      'SSR-safe: returns inert signals and no-op Pausable controls on the server without accessing window or document.',
    ],
    methods: [
      {
        name: 'injectMagicKeys',
        signature: 'injectMagicKeys(options?: MagicKeysOptions): MagicKeysRef',
        description:
          'Returns a Proxy-backed MagicKeysRef where any key or chord property (e.g. keys["ctrl_k"], keys["meta_k"], keys["escape"]) resolves to a cached Signal<boolean>.',
        returns: 'MagicKeysRef',
      },
    ],
    fnVersion: {
      name: 'injectMagicKeys',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'MagicKeysRef',
      description:
        'Proxy-backed reactive keyboard state and multi-key chord signals with alias normalization and Pausable controls.',
      fields: [
        {
          name: 'current',
          type: 'Signal<ReadonlySet<string>>',
          description:
            'Readonly signal containing the set of currently pressed normalized key names.',
        },
        {
          name: '[chord]',
          type: 'Signal<boolean>',
          description:
            'Dynamic cached Signal<boolean> for any key or chord property (e.g. keys["ctrl_k"], keys["shift_ctrl_a"]).',
        },
        {
          name: 'isActive / pause / resume / stop',
          type: 'Pausable',
          description: 'Lifecycle controls for pausing, resuming, or stopping keyboard tracking.',
        },
      ],
      example: 'const keys = injectMagicKeys({ ignoreInputs: true });',
    },
    example: `import { Component, computed } from '@angular/core';
import { injectMagicKeys } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-command-palette-hint',
  template: \`
    <p>Command+K pressed: {{ isCommandK() }}</p>
    <p>Active keys: {{ activeKeyList() }}</p>
  \`,
})
export class CommandPaletteHintComponent {
  readonly keys = injectMagicKeys({ ignoreInputs: true });
  readonly isCommandK = computed(() => this.keys['meta_k']() || this.keys['ctrl_k']());
  readonly activeKeyList = computed(() => Array.from(this.keys.current()).join(' + '));
}`,
  },
  {
    id: 'inject-key-modifier',
    name: 'injectKeyModifier',
    symbolKind: 'function',
    apiName: 'injectKeyModifier',
    description: `Tracks the active state of a standard DOM modifier key (\`Shift\`, \`Control\`, \`Alt\`, \`Meta\`, \`CapsLock\`, etc.) using \`getModifierState()\` across keyboard, pointer, and window \`blur\` events.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    notes: [
      'Exported from @angular-helpers/browser-web-apis/dom and also re-exported from @angular-helpers/browser-web-apis.',
      'Queries event.getModifierState(modifier) on keydown, keyup, and mousedown by default, resetting to false on window blur.',
      'Pass { controls: true } to receive a KeyModifierRef with value: Signal<boolean> and Pausable lifecycle controls.',
      'SSR-safe: returns an inert Signal<boolean> (or inert KeyModifierRef) on the server without accessing window or document.',
    ],
    methods: [
      {
        name: 'injectKeyModifier',
        signature:
          'injectKeyModifier(modifier: KeyModifier, options?: KeyModifierOptions): Signal<boolean> | KeyModifierRef',
        description:
          'Returns a reactive Signal<boolean> indicating whether the specified modifier key is active, or a KeyModifierRef when controls: true.',
        returns: 'Signal<boolean> | KeyModifierRef',
      },
    ],
    fnVersion: {
      name: 'injectKeyModifier',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'Signal<boolean> | KeyModifierRef',
      description:
        'Reactive modifier key state signal (Shift, Control, Alt, Meta, CapsLock) with optional Pausable controls.',
      fields: [
        {
          name: 'value',
          type: 'Signal<boolean>',
          description: 'Present when controls: true; indicates whether the modifier key is active.',
        },
        {
          name: 'isActive / pause / resume / stop',
          type: 'Pausable',
          description: 'Present when controls: true; lifecycle controls for modifier tracking.',
        },
      ],
      example: "const capsLock = injectKeyModifier('CapsLock');",
    },
    example: `import { Component } from '@angular/core';
import { injectKeyModifier } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-password-hint',
  template: \`
    @if (capsLock()) {
      <p role="status">Caps Lock is on</p>
    }
  \`,
})
export class PasswordHintComponent {
  readonly capsLock = injectKeyModifier('CapsLock');
}`,
  },
  {
    id: 'inject-drop-zone',
    name: 'injectDropZone',
    symbolKind: 'function',
    apiName: 'injectDropZone',
    description: `Creates a reactive drag-and-drop file zone on a target element (\`Element\`, \`ElementRef\`, or \`viewChild()\` \`Signal\`) with nested-child hover flicker prevention, MIME/\`multiple\` validation, and Safari \`DataTransferItemList\` quirk handling.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-file-dialog', 'inject-event-listener', 'file-system-access'],
    notes: [
      'Exported from @angular-helpers/browser-web-apis/dom and also re-exported from @angular-helpers/browser-web-apis.',
      'Composes dragenter, dragover, dragleave, and drop listeners via injectEventListener with an enter/leave depth counter so dragging across nested child elements does not flicker isOverDropZone.',
      'Supports MIME string/prefix/wildcard dataTypes, custom predicate or checkValidity(items), multiple enforcement, and shorthand onDrop callback.',
      'SSR-safe: returns default signals and a no-op stop() on the server without touching the DOM.',
    ],
    methods: [
      {
        name: 'injectDropZone',
        signature:
          'injectDropZone(target: ElementInput, options?: DropZoneOptions | ((files: File[] | null, event: DragEvent) => void)): DropZoneRef',
        description:
          'Attaches drag-and-drop listeners to the target element and returns reactive files and isOverDropZone signals plus a manual stop() cleanup.',
        returns: 'DropZoneRef',
      },
      {
        name: 'stop',
        signature: 'stop(): void',
        description:
          'Manually removes all drag-and-drop listeners and resets isOverDropZone to false.',
        returns: 'void',
      },
    ],
    fnVersion: {
      name: 'injectDropZone',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'DropZoneRef',
      description:
        'Reactive drag-and-drop file zone with nested-child flicker prevention and MIME/multiple validation.',
      fields: [
        {
          name: 'files',
          type: 'Signal<File[] | null>',
          description: 'Most recently dropped valid files, or null before any drop.',
        },
        {
          name: 'isOverDropZone',
          type: 'Signal<boolean>',
          description: 'Whether a valid drag operation is currently hovering over the target.',
        },
        {
          name: 'stop',
          type: '() => void',
          description: 'Manually removes listeners and resets hover state.',
        },
      ],
      example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectDropZone } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-drop-zone-fn-demo',
  template: \`
    <div #zone [class.active]="dropZone.isOverDropZone()">
      Drop images here ({{ dropZone.files()?.length ?? 0 }} files)
    </div>
  \`,
})
export class DropZoneFnDemoComponent {
  protected readonly zoneRef = viewChild<ElementRef<HTMLElement>>('zone');
  protected readonly dropZone = injectDropZone(this.zoneRef, {
    dataTypes: ['image/*'],
  });
}`,
    },
    example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectDropZone } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-file-drop-zone',
  template: \`
    <div #zone [class.over]="dropZone.isOverDropZone()">
      @if (dropZone.isOverDropZone()) {
        <p>Release to upload files</p>
      } @else {
        <p>Drag and drop files here</p>
      }
      @if (dropZone.files(); as dropped) {
        <ul>
          @for (file of dropped; track file.name) {
            <li>{{ file.name }} ({{ file.size }} bytes)</li>
          }
        </ul>
      }
    </div>
  \`,
})
export class FileDropZoneComponent {
  readonly zone = viewChild<ElementRef<HTMLDivElement>>('zone');
  readonly dropZone = injectDropZone(this.zone, {
    dataTypes: ['image/*', 'application/pdf'],
    multiple: true,
  });
}`,
  },
  {
    id: 'inject-file-dialog',
    name: 'injectFileDialog',
    symbolKind: 'function',
    apiName: 'injectFileDialog',
    description: `Cross-browser native file picker primitive wrapping a detached \`<input type="file">\` created via \`DOCUMENT\` (or an optional caller-supplied \`HTMLInputElement\`) with reactive \`files\`, per-call \`open()\` overrides, \`reset()\`, \`onChange\`, and \`onCancel\`.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-drop-zone', 'file-system-access', 'inject-event-listener'],
    notes: [
      'Exported from @angular-helpers/browser-web-apis/dom and also re-exported from @angular-helpers/browser-web-apis.',
      'Works across Chromium, Firefox, Safari, and mobile browsers without requiring the Chromium-only File System Access API.',
      'Supports accept, multiple, capture, directory (webkitdirectory), reset, initialFiles, and non-mutating per-call overrides in open(localOptions?).',
      'SSR-safe: returns safe defaults and no-op controls on the server without touching the DOM.',
    ],
    methods: [
      {
        name: 'injectFileDialog',
        signature: 'injectFileDialog(options?: FileDialogOptions): FileDialogRef',
        description:
          'Creates a reactive file dialog controller backed by a detached or caller-supplied file input.',
        returns: 'FileDialogRef',
      },
      {
        name: 'open',
        signature: 'open(localOptions?: FileDialogOpenOptions): void',
        description:
          'Opens the native file picker dialog, optionally overriding accept, multiple, capture, directory, or reset for this call.',
        returns: 'void',
      },
      {
        name: 'reset',
        signature: 'reset(): void',
        description: 'Clears the selected files signal and resets the underlying input value.',
        returns: 'void',
      },
      {
        name: 'stop',
        signature: 'stop(): void',
        description: 'Removes input listeners, clears callbacks, and releases the input reference.',
        returns: 'void',
      },
    ],
    fnVersion: {
      name: 'injectFileDialog',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'FileDialogRef',
      description:
        'Cross-browser reactive file picker primitive wrapping a detached <input type="file">.',
      fields: [
        {
          name: 'files',
          type: 'Signal<FileList | null>',
          description: 'Currently selected FileList, or null before selection or after reset().',
        },
        {
          name: 'open',
          type: '(localOptions?: FileDialogOpenOptions) => void',
          description: 'Opens the native file picker with optional per-call overrides.',
        },
        {
          name: 'reset',
          type: '() => void',
          description: 'Clears the selected files and resets input.value.',
        },
        {
          name: 'onChange / onCancel',
          type: '(listener) => () => void',
          description: 'Registers change or cancel callbacks and returns an unsubscribe function.',
        },
        {
          name: 'stop',
          type: '() => void',
          description: 'Cleans up listeners and releases the detached input element.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectFileDialog } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-file-dialog-fn-demo',
  template: \`
    <button type="button" (click)="dialog.open()">Choose files</button>
    <button type="button" (click)="dialog.reset()">Reset</button>
    <p>Selected: {{ dialog.files()?.length ?? 0 }}</p>
  \`,
})
export class FileDialogFnDemoComponent {
  protected readonly dialog = injectFileDialog({ accept: 'image/*', multiple: true });
}`,
    },
    example: `import { Component, computed } from '@angular/core';
import { injectFileDialog } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-file-picker',
  template: \`
    <button type="button" (click)="dialog.open({ accept: 'image/*' })">Select images</button>
    <button type="button" (click)="dialog.reset()">Clear</button>
    <ul>
      @for (file of fileList(); track file.name) {
        <li>{{ file.name }}</li>
      }
    </ul>
  \`,
})
export class FilePickerComponent {
  readonly dialog = injectFileDialog({ multiple: true });
  readonly fileList = computed(() => Array.from(this.dialog.files() ?? []));
}`,
  },
  {
    id: 'inject-focus-trap',
    name: 'injectFocusTrap',
    symbolKind: 'function',
    apiName: 'injectFocusTrap',
    description: `WCAG 2.2-compliant keyboard focus trap primitive for modals, dialogs, and drawers. Traps \`Tab\` and \`Shift+Tab\` navigation inside a target \`ElementInput\` across light DOM, open shadow roots, and slotted elements, with \`autoFocus\`, \`initialFocus\`, \`restoreFocus\`, and \`onEscape\` support.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/a11y',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-scroll-lock', 'inject-active-element', 'inject-click-outside'],
    notes: [
      'Exported from @angular-helpers/browser-web-apis/a11y and also re-exported from @angular-helpers/browser-web-apis.',
      'Discovers visible focusable elements in DOM order across light DOM, open shadow roots, and slotted nodes while skipping hidden, inert, disabled, and negative-tabindex elements.',
      'Safely handles empty containers by applying a temporary tabindex="-1" and removing it on deactivate() or DestroyRef cleanup.',
      'SSR-safe: returns a no-op FocusTrapRef with isActive() === false on the server without attaching listeners.',
    ],
    methods: [
      {
        name: 'injectFocusTrap',
        signature:
          'injectFocusTrap(target: ElementInput, options?: FocusTrapOptions): FocusTrapRef',
        description:
          'Creates a reactive keyboard focus trap handle bound to a target Element, ElementRef, or Signal.',
        returns: 'FocusTrapRef',
      },
      {
        name: 'activate',
        signature: 'activate(): void',
        description:
          'Activates the focus trap, records the previously focused element, attaches keyboard listeners, and optionally moves focus inside.',
        returns: 'void',
      },
      {
        name: 'deactivate',
        signature: 'deactivate(): void',
        description:
          'Deactivates the focus trap, detaches listeners, cleans up any temporary tabindex, and optionally restores prior focus.',
        returns: 'void',
      },
      {
        name: 'focusFirst',
        signature: 'focusFirst(): void',
        description:
          'Moves focus to the first visible focusable element inside the trap container, or the container itself when empty.',
        returns: 'void',
      },
    ],
    fnVersion: {
      name: 'injectFocusTrap',
      importPath: '@angular-helpers/browser-web-apis/a11y',
      returnType: 'FocusTrapRef',
      description:
        'Signal-driven keyboard focus trap primitive with Shadow DOM traversal, Escape handling, and automatic focus restoration.',
      fields: [
        {
          name: 'isActive',
          type: 'Signal<boolean>',
          description: 'Readonly signal indicating whether the focus trap is currently active.',
        },
        {
          name: 'activate',
          type: '() => void',
          description: 'Activates the trap and moves focus inside when autoFocus is enabled.',
        },
        {
          name: 'deactivate',
          type: '() => void',
          description:
            'Deactivates the trap and restores prior focus when restoreFocus is enabled.',
        },
        {
          name: 'focusFirst',
          type: '() => void',
          description: 'Focuses the first focusable descendant or falls back to the container.',
        },
      ],
      example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectFocusTrap } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-modal-focus-trap',
  template: \`
    <div #dialog role="dialog" aria-modal="true">
      <button type="button" (click)="trap.deactivate()">Close</button>
    </div>
  \`,
})
export class ModalFocusTrapComponent {
  readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  readonly trap = injectFocusTrap(this.dialog, {
    onEscape: () => this.trap.deactivate(),
  });
}`,
    },
    example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectFocusTrap } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-accessible-dialog',
  template: \`
    <button type="button" (click)="trap.activate()">Open Dialog</button>
    <div #panel role="dialog" aria-modal="true">
      <input data-initial placeholder="Your name" />
      <button type="button" (click)="trap.deactivate()">Done</button>
    </div>
  \`,
})
export class AccessibleDialogComponent {
  readonly panel = viewChild<ElementRef<HTMLElement>>('panel');
  readonly trap = injectFocusTrap(this.panel, {
    initialFocus: '[data-initial]',
    onEscape: () => this.trap.deactivate(),
  });
}`,
  },
  {
    id: 'inject-scroll-lock',
    name: 'injectScrollLock',
    symbolKind: 'function',
    apiName: 'injectScrollLock',
    description: `Reference-counted scroll lock primitive for modals, drawers, and nested overlays. Locks scrolling on \`document.documentElement\` (or a custom \`ElementInput\`) with automatic scrollbar-width \`padding-right\` compensation and \`DestroyRef\` cleanup.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-focus-trap', 'inject-window-scroll', 'inject-scroll'],
    notes: [
      'Exported from @angular-helpers/browser-web-apis/dom and also re-exported from @angular-helpers/browser-web-apis.',
      'Uses a WeakMap reference count per element so nested overlays keep scrolling locked without double-compensating padding-right until the final lock releases.',
      'Compensates vertical scrollbar width on document.documentElement and document.body by default (compensateScrollbar: true) to avoid horizontal layout shift.',
      'SSR-safe: returns a no-op ScrollLockRef with isLocked() === false on the server without touching document styles.',
    ],
    methods: [
      {
        name: 'injectScrollLock',
        signature:
          'injectScrollLock(target?: ElementInput | null, options?: ScrollLockOptions): ScrollLockRef',
        description:
          'Creates a reference-counted scroll lock handle for document.documentElement or a custom target element.',
        returns: 'ScrollLockRef',
      },
      {
        name: 'lock',
        signature: 'lock(): void',
        description: 'Acquires a scroll lock on the target element (idempotent per instance).',
        returns: 'void',
      },
      {
        name: 'unlock',
        signature: 'unlock(): void',
        description:
          'Releases this instance lock and restores original inline styles when the last active lock on the element releases.',
        returns: 'void',
      },
      {
        name: 'toggle',
        signature: 'toggle(): void',
        description: 'Toggles the scroll lock between locked and unlocked states.',
        returns: 'void',
      },
    ],
    fnVersion: {
      name: 'injectScrollLock',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'ScrollLockRef',
      description:
        'Reference-counted scroll lock primitive with scrollbar width compensation for nested overlays.',
      fields: [
        {
          name: 'isLocked',
          type: 'Signal<boolean>',
          description: 'Readonly signal indicating whether this instance currently holds a lock.',
        },
        {
          name: 'lock',
          type: '() => void',
          description: 'Acquires a scroll lock on the target element.',
        },
        {
          name: 'unlock',
          type: '() => void',
          description: 'Releases this instance scroll lock.',
        },
        {
          name: 'toggle',
          type: '() => void',
          description: 'Toggles between locked and unlocked states.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectScrollLock } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-scroll-lock-fn-demo',
  template: \`
    <button type="button" (click)="scrollLock.toggle()">
      {{ scrollLock.isLocked() ? 'Unlock scroll' : 'Lock scroll' }}
    </button>
  \`,
})
export class ScrollLockFnDemoComponent {
  protected readonly scrollLock = injectScrollLock();
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectScrollLock } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-drawer-scroll-lock',
  template: \`
    <button type="button" (click)="scrollLock.lock()">Open Drawer</button>
    <button type="button" (click)="scrollLock.unlock()">Close Drawer</button>
    <p>Locked: {{ scrollLock.isLocked() }}</p>
  \`,
})
export class DrawerScrollLockComponent {
  readonly scrollLock = injectScrollLock(undefined, { compensateScrollbar: true });
}`,
  },
  {
    id: 'inject-view-transition',
    name: 'injectViewTransition',
    symbolKind: 'function',
    apiName: 'injectViewTransition',
    description: `SSR-safe, motion-accessible signal primitive wrapping \`document.startViewTransition()\` with Angular \`ApplicationRef.tick()\` render coordination, automatic \`prefers-reduced-motion: reduce\` bypass (WCAG 2.2 SC 2.3.3), CSS View Transitions Level 2 \`types\` support with safe Level 1 fallback, and automatic \`DestroyRef\` cleanup.`,
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport:
      'Chrome 111+, Edge 111+, Safari 18+, Firefox 144+ (immediate fallback elsewhere + SSR)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['browser-capability', 'inject-event-listener'],
    notes: [
      'Exported from @angular-helpers/browser-web-apis/dom and also re-exported from @angular-helpers/browser-web-apis.',
      'Flushes ApplicationRef.tick() after updateCallback settles so the browser snapshots the updated Angular view before animating.',
      'Respects prefers-reduced-motion: reduce by default (respectReducedMotion: true), bypassing document.startViewTransition and executing the callback immediately.',
      'Supports CSS View Transitions Level 2 types metadata via start(cb, { types: [...] }) with automatic fallback to the Level 1 callback-only overload.',
      'SSR-safe: executes updateCallback immediately on the server or unsupported browsers without touching the DOM.',
    ],
    methods: [
      {
        name: 'injectViewTransition',
        signature: 'injectViewTransition(options?: ViewTransitionOptions): ViewTransitionRef',
        description:
          'Creates a reactive View Transitions API controller bound to the current injection context.',
        returns: 'ViewTransitionRef',
      },
      {
        name: 'start',
        signature:
          'start(updateCallback: ViewTransitionUpdateCallback, options?: ViewTransitionStartOptions): ViewTransitionHandle',
        description:
          'Runs updateCallback inside a browser view transition (or immediately on fallback / reduced motion) and flushes Angular rendering.',
        returns: 'ViewTransitionHandle',
      },
      {
        name: 'skipTransition',
        signature: 'skipTransition(): void',
        description:
          'Skips the currently active transition animation (if any) and resets isTransitioning to false.',
        returns: 'void',
      },
    ],
    fnVersion: {
      name: 'injectViewTransition',
      importPath: '@angular-helpers/browser-web-apis/dom',
      returnType: 'ViewTransitionRef',
      description:
        'SSR-safe, motion-accessible signal primitive wrapping document.startViewTransition() with Angular render coordination.',
      fields: [
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description:
            'Whether document.startViewTransition is available in the current browser runtime.',
        },
        {
          name: 'isTransitioning',
          type: 'Signal<boolean>',
          description:
            'Whether a view transition started by this instance is currently in progress.',
        },
        {
          name: 'start',
          type: '(updateCallback: ViewTransitionUpdateCallback, options?: ViewTransitionStartOptions) => ViewTransitionHandle',
          description:
            'Starts a view transition (or runs updateCallback directly on fallback / reduced motion).',
        },
        {
          name: 'skipTransition',
          type: '() => void',
          description: 'Skips any active view transition and resets isTransitioning.',
        },
      ],
      example: `import { Component, signal } from '@angular/core';
import { injectViewTransition } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-view-transition-fn-demo',
  template: \`
    <button type="button" (click)="toggleLayout()">
      Switch layout ({{ vt.isTransitioning() ? 'Animating...' : layout() }})
    </button>
  \`,
})
export class ViewTransitionFnDemoComponent {
  protected readonly layout = signal<'grid' | 'list'>('grid');
  protected readonly vt = injectViewTransition();

  protected toggleLayout(): void {
    this.vt.start(() => {
      this.layout.update((current) => (current === 'grid' ? 'list' : 'grid'));
    });
  }
}`,
    },
    example: `import { Component, signal } from '@angular/core';
import { injectViewTransition } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-view-transition-demo',
  template: \`
    <button type="button" (click)="nextStep()">Next step</button>
    <p>Step: {{ step() }} (supported: {{ vt.isSupported() }})</p>
  \`,
})
export class ViewTransitionDemoComponent {
  readonly step = signal(1);
  readonly vt = injectViewTransition();

  nextStep(): void {
    this.vt.start(
      () => {
        this.step.update((n) => n + 1);
      },
      { types: ['slide-forward'] },
    );
  }
}`,
  },
  {
    id: 'inject-live-announcer',
    name: 'injectLiveAnnouncer',
    symbolKind: 'function',
    apiName: 'injectLiveAnnouncer',
    description:
      'Functional signal wrapper around `LiveAnnouncerService` for announcing dynamic status updates to screen readers (WCAG 2.2 criterion 4.1.3 Status Messages).',
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/a11y',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['live-announcer-service', 'inject-focus-trap', 'inject-inert-outside'],
    notes: [
      'Exported from @angular-helpers/browser-web-apis/a11y and also re-exported from @angular-helpers/browser-web-apis.',
      'Uses LiveAnnouncerService under the hood with a shared ARIA live region.',
      'SSR-safe: returns a no-op LiveAnnouncerRef on the server without touching the DOM.',
    ],
    methods: [
      {
        name: 'injectLiveAnnouncer',
        signature: 'injectLiveAnnouncer(options?: LiveAnnouncerOptions): LiveAnnouncerRef',
        description:
          'Returns a reactive handle for announcing polite or assertive status messages to assistive technologies.',
        returns: 'LiveAnnouncerRef',
      },
      {
        name: 'announce',
        signature: 'announce(message: string, politeness?: LiveAnnouncerPoliteness): void',
        description: 'Announces a message via the shared ARIA live region.',
        returns: 'void',
      },
      {
        name: 'clear',
        signature: 'clear(): void',
        description: 'Clears the current live region message and cancels any pending timer.',
        returns: 'void',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectLiveAnnouncer } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-save-status',
  template: \`
    <button type="button" (click)="save()">Save</button>
    <p>Last announcement: {{ announcer.lastMessage() ?? 'none' }}</p>
  \`,
})
export class SaveStatusComponent {
  readonly announcer = injectLiveAnnouncer({ defaultPoliteness: 'polite' });

  save(): void {
    this.announcer.announce('Changes saved');
  }
}`,
  },
  {
    id: 'inject-roving-tabindex',
    name: 'injectRovingTabindex',
    symbolKind: 'function',
    apiName: 'injectRovingTabindex',
    description:
      'Manages roving `tabindex` (`0` on the active item, `-1` on inactive items) and keyboard navigation (Arrow keys, `Home`, `End`) across horizontal, vertical, or grid composite widgets (WCAG 2.2 criteria 2.1.1 and 2.4.3).',
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/a11y',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-focus-trap', 'inject-focus-modality', 'inject-focus-within'],
    notes: [
      'Exported from @angular-helpers/browser-web-apis/a11y and also re-exported from @angular-helpers/browser-web-apis.',
      'Supports horizontal, vertical, and grid orientations with automatic RTL detection.',
      'Runs keydown and focusin listeners outside NgZone by default and re-enters only when activeIndex changes.',
      'SSR-safe: returns a no-op RovingTabindexRef on the server without attaching listeners.',
    ],
    methods: [
      {
        name: 'injectRovingTabindex',
        signature:
          'injectRovingTabindex(target: ElementInput, options?: RovingTabindexOptions): RovingTabindexRef',
        description:
          'Creates a roving tabindex controller bound to a container Element, ElementRef, or Signal.',
        returns: 'RovingTabindexRef',
      },
      {
        name: 'setActiveIndex',
        signature: 'setActiveIndex(index: number, options?: { focus?: boolean }): void',
        description:
          'Updates the active item index, syncs tabindex attributes, and optionally focuses the item.',
        returns: 'void',
      },
      {
        name: 'focusActive',
        signature: 'focusActive(): void',
        description: 'Moves DOM focus to the currently active item.',
        returns: 'void',
      },
      {
        name: 'syncTabindex',
        signature: 'syncTabindex(): void',
        description:
          'Re-synchronizes tabindex="0" and tabindex="-1" attributes across current items.',
        returns: 'void',
      },
    ],
    example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectRovingTabindex } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-toolbar',
  template: \`
    <div #toolbar role="toolbar" aria-label="Formatting">
      <button type="button">Bold</button>
      <button type="button">Italic</button>
      <button type="button">Underline</button>
    </div>
  \`,
})
export class ToolbarComponent {
  readonly toolbar = viewChild<ElementRef<HTMLElement>>('toolbar');
  readonly roving = injectRovingTabindex(this.toolbar, {
    orientation: 'horizontal',
    loop: true,
  });
}`,
  },
  {
    id: 'inject-focus-modality',
    name: 'injectFocusModality',
    symbolKind: 'function',
    apiName: 'injectFocusModality',
    description:
      "Tracks the active focus input modality (`'keyboard'`, `'mouse'`, `'touch'`, `'programmatic'`, or `null`) and derived `isFocusVisible` state via shared per-`Document` listeners cached in a `WeakMap` (WCAG 2.2 criteria 2.4.7 and 2.4.11).",
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/a11y',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-focus-within', 'inject-focus-trap', 'inject-roving-tabindex'],
    notes: [
      'Exported from @angular-helpers/browser-web-apis/a11y and also re-exported from @angular-helpers/browser-web-apis.',
      'Shares a single reference-counted set of capture/passive listeners per Document.',
      'SSR-safe: returns static null / false signals on the server without attaching listeners.',
    ],
    methods: [
      {
        name: 'injectFocusModality',
        signature: 'injectFocusModality(options?: FocusModalityOptions): FocusModalityRef',
        description:
          'Returns readonly signals for the current focus input modality and whether focus indicators should be visible.',
        returns: 'FocusModalityRef',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectFocusModality } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-focus-badge',
  template: \`
    <span [attr.data-focus-visible]="focus.isFocusVisible()">
      Modality: {{ focus.modality() ?? 'none' }}
    </span>
  \`,
})
export class FocusBadgeComponent {
  readonly focus = injectFocusModality();
}`,
  },
  {
    id: 'inject-focus-within',
    name: 'injectFocusWithin',
    symbolKind: 'function',
    apiName: 'injectFocusWithin',
    description:
      'Tracks whether DOM focus currently resides inside a target container element (including across open shadow DOM boundaries) as a readonly `Signal<boolean>`.',
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/a11y',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-focus-modality', 'inject-focus-trap', 'inject-active-element'],
    notes: [
      'Exported from @angular-helpers/browser-web-apis/a11y and also re-exported from @angular-helpers/browser-web-apis.',
      'Runs focusin and focusout listeners outside NgZone by default and re-enters only when the boolean changes.',
      'SSR-safe: returns a readonly Signal<boolean> initialized to false on the server.',
    ],
    methods: [
      {
        name: 'injectFocusWithin',
        signature:
          'injectFocusWithin(target: ElementInput, options?: FocusWithinOptions): Signal<boolean>',
        description:
          'Returns a readonly signal that is true while focus is inside the target element.',
        returns: 'Signal<boolean>',
      },
    ],
    example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectFocusWithin } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-search-box',
  template: \`
    <div #container [class.focused]="isFocused()">
      <input type="search" placeholder="Search..." />
    </div>
  \`,
})
export class SearchBoxComponent {
  readonly container = viewChild<ElementRef<HTMLElement>>('container');
  readonly isFocused = injectFocusWithin(this.container);
}`,
  },
  {
    id: 'inject-inert-outside',
    name: 'injectInertOutside',
    symbolKind: 'function',
    apiName: 'injectInertOutside',
    description:
      'Isolates a modal or overlay container by applying the native `inert` attribute to sibling subtrees outside the target container up to `document.body` (or a custom `root`), with `WeakMap` reference counting and live-region preservation.',
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/a11y',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-focus-trap', 'inject-scroll-lock', 'inject-live-announcer'],
    notes: [
      'Exported from @angular-helpers/browser-web-apis/a11y and also re-exported from @angular-helpers/browser-web-apis.',
      'Preserves ARIA live regions by default so screen reader announcements remain audible.',
      'Automatically releases locks on DestroyRef teardown and restores original inert attributes.',
      'SSR-safe: returns a no-op InertOutsideRef on the server without touching the DOM.',
    ],
    methods: [
      {
        name: 'injectInertOutside',
        signature:
          'injectInertOutside(target: ElementInput, options?: InertOutsideOptions): InertOutsideRef',
        description:
          'Creates a reference-counted inert isolation handle for a modal or overlay container.',
        returns: 'InertOutsideRef',
      },
      {
        name: 'activate',
        signature: 'activate(): void',
        description: 'Applies the native inert attribute to outside sibling subtrees.',
        returns: 'void',
      },
      {
        name: 'deactivate',
        signature: 'deactivate(): void',
        description: 'Releases this instance inert locks and restores original state when last.',
        returns: 'void',
      },
      {
        name: 'toggle',
        signature: 'toggle(): void',
        description: 'Toggles between active and inactive inert isolation states.',
        returns: 'void',
      },
    ],
    example: `import { Component, ElementRef, viewChild } from '@angular/core';
import { injectInertOutside } from '@angular-helpers/browser-web-apis/a11y';

@Component({
  selector: 'app-modal-inert',
  template: \`
    <div #dialog role="dialog" aria-modal="true">
      <button type="button" (click)="isolation.deactivate()">Close</button>
    </div>
  \`,
})
export class ModalInertComponent {
  readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  readonly isolation = injectInertOutside(this.dialog);
}`,
  },
  {
    id: 'inject-prefers-contrast',
    name: 'injectPrefersContrast',
    symbolKind: 'function',
    apiName: 'injectPrefersContrast',
    description:
      "Tracks the user's `prefers-contrast` media query preference reactively (`'no-preference' | 'more' | 'less' | 'custom'`). Layers on top of `injectMediaQuery`.",
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-forced-colors', 'inject-reduced-motion', 'inject-media-query'],
    notes: [
      'Exported from @angular-helpers/browser-web-apis/dom and also re-exported from @angular-helpers/browser-web-apis.',
      "SSR-safe: returns options.defaultValue (or 'no-preference') on the server.",
    ],
    methods: [
      {
        name: 'injectPrefersContrast',
        signature:
          'injectPrefersContrast(options?: PrefersContrastOptions): Signal<PrefersContrastValue>',
        description: 'Returns a readonly signal tracking the CSS prefers-contrast media query.',
        returns: 'Signal<PrefersContrastValue>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectPrefersContrast } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-contrast-status',
  template: \`<p>Contrast preference: {{ contrast() }}</p>\`,
})
export class ContrastStatusComponent {
  readonly contrast = injectPrefersContrast();
}`,
  },
  {
    id: 'inject-forced-colors',
    name: 'injectForcedColors',
    symbolKind: 'function',
    apiName: 'injectForcedColors',
    description:
      'Tracks the user `forced-colors: active` preference reactively via media query. Layers on top of `injectMediaQuery`.',
    scope: 'injection-context',
    importPath: '@angular-helpers/browser-web-apis/dom',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'observer',
    ssrSupport: 'ssr-safe',
    related: ['inject-prefers-contrast', 'inject-reduced-motion', 'inject-media-query'],
    notes: [
      'Exported from @angular-helpers/browser-web-apis/dom and also re-exported from @angular-helpers/browser-web-apis.',
      'SSR-safe: returns options.defaultValue (or false) on the server.',
    ],
    methods: [
      {
        name: 'injectForcedColors',
        signature: 'injectForcedColors(options?: ForcedColorsOptions): Signal<boolean>',
        description: 'Returns a readonly signal that is true when forced-colors: active matches.',
        returns: 'Signal<boolean>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectForcedColors } from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-forced-colors-status',
  template: \`<p>Forced colors active: {{ forcedColors() }}</p>\`,
})
export class ForcedColorsStatusComponent {
  readonly forcedColors = injectForcedColors();
}`,
  },
];
