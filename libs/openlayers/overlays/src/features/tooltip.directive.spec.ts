// OlTooltipDirective unit tests
import '@angular/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApplicationRef,
  Component,
  EnvironmentInjector,
  createComponent,
  createEnvironmentInjector,
} from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import type OLMap from 'ol/Map';
import OLFeature from 'ol/Feature';
import Point from 'ol/geom/Point';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlTooltipDirective } from './tooltip.directive';

@Component({ selector: 'ol-tooltip-test-root', template: '' })
class RootComponent {}

@Component({
  selector: 'ol-tooltip-host',
  hostDirectives: [
    {
      directive: OlTooltipDirective,
      inputs: ['olTooltip', 'olTooltipLayer', 'olTooltipClusterLabel'],
    },
  ],
  template: '',
})
class HostComponent {}

let rootInjector: EnvironmentInjector | null = null;
const ensureRootInjector = async (): Promise<EnvironmentInjector> => {
  if (rootInjector) return rootInjector;
  const host = document.createElement('ol-tooltip-test-root');
  document.body.appendChild(host);
  const appRef = await bootstrapApplication(RootComponent);
  rootInjector = appRef.injector as EnvironmentInjector;
  return rootInjector;
};

const passthroughZone = {
  runOutsideAngular: <T>(f: () => T) => f(),
  runInsideAngular: <T>(f: () => T) => f(),
};

const createMapStub = (options?: { targetElement?: HTMLElement | null }) => {
  let stored: OLMap | null = null;
  let onReadyCb: ((m: OLMap) => void) | null = null;
  const viewport = document.createElement('div');
  document.body.appendChild(viewport);
  const handlers = new Map<string, Array<(event: unknown) => void>>();
  const map = {
    on: vi.fn((name: string, h: (event: unknown) => void) => {
      const list = handlers.get(name) ?? [];
      list.push(h);
      handlers.set(name, list);
    }),
    un: vi.fn((name: string, h: (event: unknown) => void) => {
      const list = handlers.get(name) ?? [];
      const idx = list.indexOf(h);
      if (idx >= 0) list.splice(idx, 1);
    }),
    getViewport: () => viewport,
    ...(options && 'targetElement' in options
      ? { getTargetElement: () => options.targetElement ?? null }
      : {}),
    forEachFeatureAtPixel: vi.fn(),
    fire: (name: string, event: unknown) => {
      for (const h of handlers.get(name) ?? []) h(event);
    },
  } as unknown as OLMap & { fire: (name: string, event: unknown) => void };
  const mapService = {
    getMap: () => stored,
    onReady: (cb: (m: OLMap) => void) => {
      if (stored) cb(stored);
      else onReadyCb = cb;
    },
    setReady: (m: OLMap) => {
      stored = m;
      onReadyCb?.(m);
    },
  };
  return { map, mapService, viewport };
};

const buildHarness = async (options?: { targetElement?: HTMLElement | null }) => {
  const stub = createMapStub(options);
  const parent = await ensureRootInjector();
  const env = createEnvironmentInjector(
    [
      { provide: OlMapService, useValue: stub.mapService },
      { provide: OlZoneHelper, useValue: passthroughZone },
    ],
    parent,
  );
  stub.mapService.setReady(stub.map);

  const appRef = parent.get(ApplicationRef);
  const host = document.createElement('div');
  document.body.appendChild(host);

  const componentRef = createComponent(HostComponent, {
    environmentInjector: env,
    hostElement: host,
  });
  appRef.attachView(componentRef.hostView);
  componentRef.setInput('olTooltip', 'name');
  componentRef.changeDetectorRef.detectChanges();

  return { stub, componentRef, host };
};

const instrumentTooltipWrites = (tooltipEl: HTMLElement) => {
  const counts = {
    display: 0,
    textContent: 0,
    left: 0,
    top: 0,
    transform: 0,
  };

  const origStyle = tooltipEl.style;
  const styleProxy = new Proxy(origStyle, {
    set(target, prop, value) {
      if (prop === 'display') counts.display++;
      if (prop === 'left') counts.left++;
      if (prop === 'top') counts.top++;
      if (prop === 'transform') counts.transform++;
      (target as unknown as Record<PropertyKey, unknown>)[prop] = value;
      return true;
    },
    get(target, prop) {
      const val = (target as unknown as Record<PropertyKey, unknown>)[prop];
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
  Object.defineProperty(tooltipEl, 'style', {
    configurable: true,
    get: () => styleProxy,
  });

  const origTextDesc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
  Object.defineProperty(tooltipEl, 'textContent', {
    configurable: true,
    get: () => origTextDesc?.get?.call(tooltipEl) ?? null,
    set: (v: string | null) => {
      counts.textContent++;
      origTextDesc?.set?.call(tooltipEl, v);
    },
  });

  return counts;
};

describe('OlTooltipDirective', () => {
  let harness: Awaited<ReturnType<typeof buildHarness>>;
  let rafQueue: Array<{ id: number; cb: FrameRequestCallback }>;
  let nextRafId: number;
  let rafSpy: ReturnType<typeof vi.fn>;
  let cafSpy: ReturnType<typeof vi.fn>;

  const flushAnimationFrame = () => {
    const batch = rafQueue;
    rafQueue = [];
    for (const entry of batch) {
      entry.cb(16);
    }
  };

  beforeEach(async () => {
    rafQueue = [];
    nextRafId = 1;
    rafSpy = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    cafSpy = vi.fn((id: number) => {
      rafQueue = rafQueue.filter((entry) => entry.id !== id);
    });
    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cafSpy);

    harness = await buildHarness();
  });

  afterEach(() => {
    harness.componentRef.destroy();
    harness.stub.viewport.remove();
    harness.host.remove();
    vi.unstubAllGlobals();
  });

  it('registers a pointermove listener and appends an anchored tooltip element to the viewport', () => {
    expect(harness.stub.map.on).toHaveBeenCalledWith('pointermove', expect.any(Function));
    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tooltipEl).toBeTruthy();
    expect(tooltipEl.className).toBe('ol-tooltip');
    expect(tooltipEl.style.left).toBe('0px');
    expect(tooltipEl.style.top).toBe('0px');
    expect(tooltipEl.style.willChange).toBe('transform');
    expect(tooltipEl.style.display).toBe('none');
  });

  it('displays tooltip for hovered feature on pointermove using GPU-composited transform', () => {
    const feature = new OLFeature(new Point([0, 0]));
    feature.set('name', 'Buenos Aires');

    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (_pixel: any, cb: Function) => {
        cb(feature);
      },
    );

    harness.stub.map.fire('pointermove', { pixel: [100, 200] });
    flushAnimationFrame();

    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tooltipEl.style.display).toBe('block');
    expect(tooltipEl.textContent).toBe('Buenos Aires');
    expect(tooltipEl.style.transform).toBe('translate3d(112px, 212px, 0)');
  });

  it('hides tooltip when no feature is hovered', () => {
    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(() => {});

    harness.stub.map.fire('pointermove', { pixel: [50, 50] });
    flushAnimationFrame();

    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tooltipEl.style.display).toBe('none');
  });

  it('handles clustered features (multi-item and single-item)', () => {
    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;

    // Multi-item cluster
    const clusterFeatMulti = new OLFeature();
    clusterFeatMulti.set('features', [new OLFeature(), new OLFeature(), new OLFeature()]);

    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (_pixel: any, cb: Function) => {
        cb(clusterFeatMulti);
      },
    );
    harness.stub.map.fire('pointermove', { pixel: [10, 10] });
    flushAnimationFrame();
    expect(tooltipEl.textContent).toBe('3 items');

    // Single-item cluster
    const singleChild = new OLFeature();
    singleChild.set('name', 'Single Point');
    const clusterFeatSingle = new OLFeature();
    clusterFeatSingle.set('features', [singleChild]);

    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (_pixel: any, cb: Function) => {
        cb(clusterFeatSingle);
      },
    );
    harness.stub.map.fire('pointermove', { pixel: [10, 10] });
    flushAnimationFrame();
    expect(tooltipEl.textContent).toBe('Single Point');
  });

  it('handles spider features', () => {
    const original = new OLFeature();
    original.set('name', 'Spider Child');

    const spiderLegFeat = new OLFeature();
    spiderLegFeat.set('spider-feature', original);

    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (_pixel: any, cb: Function) => {
        cb(spiderLegFeat);
      },
    );

    harness.stub.map.fire('pointermove', { pixel: [20, 20] });
    flushAnimationFrame();
    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tooltipEl.textContent).toBe('Spider Child');
  });

  it('suppresses hit detection during 200 dragging pointermove events and hides a visible tooltip once', () => {
    const feature = new OLFeature(new Point([0, 0]));
    feature.set('name', 'Buenos Aires');
    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (_pixel: any, cb: Function) => {
        cb(feature);
      },
    );

    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;

    // Show tooltip first
    harness.stub.map.fire('pointermove', { pixel: [10, 20], dragging: false });
    flushAnimationFrame();
    expect(tooltipEl.style.display).toBe('block');

    // Queue a non-dragging frame that should be cancelled when dragging begins
    harness.stub.map.fire('pointermove', { pixel: [15, 25], dragging: false });

    (harness.stub.map.forEachFeatureAtPixel as any).mockClear();
    const writes = instrumentTooltipWrites(tooltipEl);

    for (let i = 0; i < 200; i++) {
      harness.stub.map.fire('pointermove', { pixel: [100 + i, 200 + i], dragging: true });
    }
    flushAnimationFrame();

    expect(harness.stub.map.forEachFeatureAtPixel).not.toHaveBeenCalled();
    expect(cafSpy).toHaveBeenCalledTimes(1);
    expect(tooltipEl.style.display).toBe('none');
    expect(writes.display).toBe(1);
    expect(writes.textContent).toBe(0);
    expect(writes.left).toBe(0);
    expect(writes.top).toBe(0);
    expect(writes.transform).toBe(0);
  });

  it('coalesces multiple pointermove events in the same animation frame using the latest pixel', () => {
    const feature = new OLFeature(new Point([0, 0]));
    feature.set('name', 'Córdoba');
    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (_pixel: any, cb: Function) => {
        cb(feature);
      },
    );

    harness.stub.map.fire('pointermove', { pixel: [10, 20], dragging: false });
    harness.stub.map.fire('pointermove', { pixel: [30, 40], dragging: false });
    harness.stub.map.fire('pointermove', { pixel: [50, 60], dragging: false });

    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(harness.stub.map.forEachFeatureAtPixel).not.toHaveBeenCalled();

    flushAnimationFrame();

    expect(harness.stub.map.forEachFeatureAtPixel).toHaveBeenCalledTimes(1);
    expect(harness.stub.map.forEachFeatureAtPixel).toHaveBeenCalledWith(
      [50, 60],
      expect.any(Function),
      expect.any(Object),
    );
    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tooltipEl.style.transform).toBe('translate3d(62px, 72px, 0)');
  });

  it('writes style.display 0 times when hovering empty map space while already hidden', () => {
    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(() => {});
    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    const writes = instrumentTooltipWrites(tooltipEl);

    for (let i = 0; i < 20; i++) {
      harness.stub.map.fire('pointermove', { pixel: [i * 5, i * 5], dragging: false });
      flushAnimationFrame();
    }

    expect(writes.display).toBe(0);
    expect(writes.textContent).toBe(0);
    expect(writes.left).toBe(0);
    expect(writes.top).toBe(0);
    expect(writes.transform).toBe(0);
  });

  it('deduplicates textContent and display writes while updating only transform across frames on the same feature', () => {
    const feature = new OLFeature(new Point([0, 0]));
    feature.set('name', 'Mendoza');
    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (_pixel: any, cb: Function) => {
        cb(feature);
      },
    );

    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    const writes = instrumentTooltipWrites(tooltipEl);

    // Move across 5 frames on the same feature, with frame 4 repeating frame 3's pixel
    const pixels: Array<[number, number]> = [
      [10, 20],
      [20, 30],
      [30, 40],
      [30, 40],
      [40, 50],
    ];
    for (const pixel of pixels) {
      harness.stub.map.fire('pointermove', { pixel, dragging: false });
      flushAnimationFrame();
    }

    expect(writes.display).toBe(1);
    expect(writes.textContent).toBe(1);
    expect(writes.left).toBe(0);
    expect(writes.top).toBe(0);
    expect(writes.transform).toBe(4);
    expect(tooltipEl.style.transform).toBe('translate3d(52px, 62px, 0)');
  });

  it('falls back synchronously when requestAnimationFrame is unavailable (SSR/non-browser)', () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    const feature = new OLFeature(new Point([0, 0]));
    feature.set('name', 'Rosario');
    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (_pixel: any, cb: Function) => {
        cb(feature);
      },
    );

    harness.stub.map.fire('pointermove', { pixel: [15, 25], dragging: false });

    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tooltipEl.style.display).toBe('block');
    expect(tooltipEl.textContent).toBe('Rosario');
    expect(tooltipEl.style.transform).toBe('translate3d(27px, 37px, 0)');
  });

  it('cancels queued animation frame, removes listener, and removes tooltip element on destroy', () => {
    harness.stub.map.fire('pointermove', { pixel: [10, 20], dragging: false });
    expect(rafQueue).toHaveLength(1);

    harness.componentRef.destroy();

    expect(cafSpy).toHaveBeenCalledTimes(1);
    expect(rafQueue).toHaveLength(0);
    expect(harness.stub.map.un).toHaveBeenCalledWith('pointermove', expect.any(Function));
    expect(harness.stub.viewport.querySelector('[role="tooltip"]')).toBeNull();
    expect(harness.stub.map.forEachFeatureAtPixel).not.toHaveBeenCalled();
  });

  it('leaves zero tooltip nodes and zero listeners when destroyed before setMap runs', async () => {
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [OlMapService, { provide: OlZoneHelper, useValue: passthroughZone }],
      parent,
    );
    const mapService = env.get(OlMapService);
    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const stub = createMapStub();
    const viewportAddListenerSpy = vi.spyOn(stub.viewport, 'addEventListener');
    const docAddListenerSpy = vi.spyOn(document, 'addEventListener');

    const componentRef = createComponent(HostComponent, {
      environmentInjector: env,
      hostElement: host,
    });
    appRef.attachView(componentRef.hostView);
    componentRef.setInput('olTooltip', 'name');
    componentRef.changeDetectorRef.detectChanges();

    expect((mapService as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(1);

    componentRef.destroy();
    expect((mapService as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(0);

    viewportAddListenerSpy.mockClear();
    docAddListenerSpy.mockClear();
    mapService.setMap({ ...stub.map, getView: () => null } as unknown as OLMap);

    expect(stub.viewport.querySelector('.ol-tooltip')).toBeNull();
    expect(stub.map.on).not.toHaveBeenCalled();
    expect(viewportAddListenerSpy).not.toHaveBeenCalledWith('focus', expect.any(Function));
    expect(viewportAddListenerSpy).not.toHaveBeenCalledWith('blur', expect.any(Function));
    expect(docAddListenerSpy).not.toHaveBeenCalledWith('keydown', expect.any(Function));

    viewportAddListenerSpy.mockRestore();
    docAddListenerSpy.mockRestore();
    stub.viewport.remove();
    host.remove();
  });

  it('supports custom olTooltipClusterLabel formatter and string template', () => {
    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    const clusterFeat = new OLFeature();
    clusterFeat.set('features', [
      new OLFeature(),
      new OLFeature(),
      new OLFeature(),
      new OLFeature(),
    ]);

    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (_pixel: any, cb: Function) => {
        cb(clusterFeat);
      },
    );

    harness.componentRef.setInput('olTooltipClusterLabel', (count: number) => `${count} markers`);
    harness.componentRef.changeDetectorRef.detectChanges();
    harness.stub.map.fire('pointermove', { pixel: [10, 10] });
    flushAnimationFrame();
    expect(tooltipEl.textContent).toBe('4 markers');

    harness.componentRef.setInput('olTooltipClusterLabel', '{count} puntos');
    harness.componentRef.changeDetectorRef.detectChanges();
    harness.stub.map.fire('pointermove', { pixel: [10, 10] });
    flushAnimationFrame();
    expect(tooltipEl.textContent).toBe('4 puntos');
  });

  it('keeps tooltip hoverable with pointerEvents auto and grace timer, and dismisses on Escape', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
      expect(tooltipEl.style.pointerEvents).toBe('auto');

      const feature = new OLFeature(new Point([0, 0]));
      feature.set('name', 'Córdoba');

      (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
        (_pixel: any, cb: Function) => {
          cb(feature);
        },
      );
      harness.stub.map.fire('pointermove', { pixel: [100, 100] });
      flushAnimationFrame();
      expect(tooltipEl.style.display).toBe('block');

      // Pointer moves off feature onto the tooltip within grace period -> stays visible
      (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(() => {});
      harness.stub.map.fire('pointermove', { pixel: [105, 105] });
      flushAnimationFrame();
      tooltipEl.dispatchEvent(new MouseEvent('mouseenter'));
      vi.advanceTimersByTime(300);
      expect(tooltipEl.style.display).toBe('block');

      // Escape dismisses immediately without moving pointer
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(tooltipEl.style.display).toBe('none');

      // Show again and leave tooltip -> hides after grace timer
      (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
        (_pixel: any, cb: Function) => {
          cb(feature);
        },
      );
      harness.stub.map.fire('pointermove', { pixel: [100, 100] });
      flushAnimationFrame();
      tooltipEl.dispatchEvent(new MouseEvent('mouseenter'));
      tooltipEl.dispatchEvent(new MouseEvent('mouseleave'));
      vi.advanceTimersByTime(200);
      expect(tooltipEl.style.display).toBe('none');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows and clears tooltip on map viewport keyboard focus and blur', () => {
    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    expect(harness.stub.viewport.getAttribute('tabindex')).toBe('0');

    const feature = new OLFeature(new Point([0, 0]));
    feature.set('name', 'Rosario');

    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (_pixel: any, cb: Function) => {
        cb(feature);
      },
    );

    harness.stub.viewport.dispatchEvent(new FocusEvent('focus'));
    expect(tooltipEl.style.display).toBe('block');
    expect(tooltipEl.textContent).toBe('Rosario');
    expect(harness.stub.viewport.getAttribute('aria-describedby')).toBe(tooltipEl.id);

    harness.stub.viewport.dispatchEvent(new FocusEvent('blur'));
    expect(tooltipEl.style.display).toBe('none');
    expect(harness.stub.viewport.getAttribute('aria-describedby')).toBeNull();
  });

  it('reuses an existing tabindex on map.getTargetElement() without adding a second tabindex to the viewport', async () => {
    const targetElement = document.createElement('div');
    targetElement.setAttribute('tabindex', '0');
    document.body.appendChild(targetElement);

    const targetHarness = await buildHarness({ targetElement });
    try {
      const tooltipEl = targetHarness.stub.viewport.querySelector(
        '[role="tooltip"]',
      ) as HTMLElement;
      expect(targetElement.getAttribute('tabindex')).toBe('0');
      expect(targetHarness.stub.viewport.hasAttribute('tabindex')).toBe(false);

      const feature = new OLFeature(new Point([0, 0]));
      feature.set('name', 'Mendoza');
      (targetHarness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
        (_pixel: any, cb: Function) => {
          cb(feature);
        },
      );

      targetElement.dispatchEvent(new FocusEvent('focus'));
      expect(tooltipEl.style.display).toBe('block');
      expect(tooltipEl.textContent).toBe('Mendoza');
      expect(targetElement.getAttribute('aria-describedby')).toBe(tooltipEl.id);
      expect(targetHarness.stub.viewport.getAttribute('aria-describedby')).toBeNull();

      targetElement.dispatchEvent(new FocusEvent('blur'));
      expect(tooltipEl.style.display).toBe('none');
      expect(targetElement.getAttribute('aria-describedby')).toBeNull();

      // Re-focus before destroy to verify dispose cleans up aria-describedby on targetElement
      targetElement.dispatchEvent(new FocusEvent('focus'));
      expect(targetElement.getAttribute('aria-describedby')).toBe(tooltipEl.id);
    } finally {
      targetHarness.componentRef.destroy();
      expect(targetElement.getAttribute('aria-describedby')).toBeNull();
      targetHarness.stub.viewport.remove();
      targetHarness.host.remove();
      targetElement.remove();
    }
  });

  it('falls back to viewport tabindex when map.getTargetElement() lacks tabindex', async () => {
    const targetElement = document.createElement('div');
    document.body.appendChild(targetElement);

    const targetHarness = await buildHarness({ targetElement });
    try {
      expect(targetElement.hasAttribute('tabindex')).toBe(false);
      expect(targetHarness.stub.viewport.getAttribute('tabindex')).toBe('0');
    } finally {
      targetHarness.componentRef.destroy();
      targetHarness.stub.viewport.remove();
      targetHarness.host.remove();
      targetElement.remove();
    }
  });

  it('preserves pre-existing aria-describedby tokens across focus, repeated focus, blur, Escape, and destroy', async () => {
    const targetElement = document.createElement('div');
    targetElement.setAttribute('tabindex', '0');
    targetElement.setAttribute('aria-describedby', 'ol-map-hint-1');
    document.body.appendChild(targetElement);

    const targetHarness = await buildHarness({ targetElement });
    try {
      const tooltipEl = targetHarness.stub.viewport.querySelector(
        '[role="tooltip"]',
      ) as HTMLElement;

      const feature = new OLFeature(new Point([0, 0]));
      feature.set('name', 'Salta');
      (targetHarness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
        (_pixel: any, cb: Function) => {
          cb(feature);
        },
      );

      // Focus appends tooltip.id after existing hintId
      targetElement.dispatchEvent(new FocusEvent('focus'));
      expect(tooltipEl.style.display).toBe('block');
      expect(targetElement.getAttribute('aria-describedby')).toBe(`ol-map-hint-1 ${tooltipEl.id}`);

      // Repeated focus while focused does not duplicate tooltip.id
      targetElement.dispatchEvent(new FocusEvent('focus'));
      expect(targetElement.getAttribute('aria-describedby')).toBe(`ol-map-hint-1 ${tooltipEl.id}`);

      // Blur removes only tooltip.id and preserves hintId
      targetElement.dispatchEvent(new FocusEvent('blur'));
      expect(tooltipEl.style.display).toBe('none');
      expect(targetElement.getAttribute('aria-describedby')).toBe('ol-map-hint-1');

      // Focus then Escape removes only tooltip.id and preserves hintId
      targetElement.dispatchEvent(new FocusEvent('focus'));
      expect(targetElement.getAttribute('aria-describedby')).toBe(`ol-map-hint-1 ${tooltipEl.id}`);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(tooltipEl.style.display).toBe('none');
      expect(targetElement.getAttribute('aria-describedby')).toBe('ol-map-hint-1');

      // Focus then destroy removes only tooltip.id and preserves hintId
      targetElement.dispatchEvent(new FocusEvent('focus'));
      expect(targetElement.getAttribute('aria-describedby')).toBe(`ol-map-hint-1 ${tooltipEl.id}`);
    } finally {
      targetHarness.componentRef.destroy();
      expect(targetElement.getAttribute('aria-describedby')).toBe('ol-map-hint-1');
      targetHarness.stub.viewport.remove();
      targetHarness.host.remove();
      targetElement.remove();
    }
  });

  it('preserves multiple external aria-describedby IDs when showing, hiding, or disposing a tooltip', async () => {
    const targetElement = document.createElement('div');
    targetElement.setAttribute('tabindex', '0');
    targetElement.setAttribute('aria-describedby', 'ol-map-hint-1  external-tooltip-99');
    document.body.appendChild(targetElement);

    const targetHarness = await buildHarness({ targetElement });
    try {
      const tooltipEl = targetHarness.stub.viewport.querySelector(
        '[role="tooltip"]',
      ) as HTMLElement;

      const feature = new OLFeature(new Point([0, 0]));
      feature.set('name', 'Neuquén');
      (targetHarness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
        (_pixel: any, cb: Function) => {
          cb(feature);
        },
      );

      targetElement.dispatchEvent(new FocusEvent('focus'));
      expect(targetElement.getAttribute('aria-describedby')).toBe(
        `ol-map-hint-1 external-tooltip-99 ${tooltipEl.id}`,
      );

      targetElement.dispatchEvent(new FocusEvent('blur'));
      expect(targetElement.getAttribute('aria-describedby')).toBe(
        'ol-map-hint-1 external-tooltip-99',
      );
    } finally {
      targetHarness.componentRef.destroy();
      expect(targetElement.getAttribute('aria-describedby')).toBe(
        'ol-map-hint-1 external-tooltip-99',
      );
      targetHarness.stub.viewport.remove();
      targetHarness.host.remove();
      targetElement.remove();
    }
  });
});
