// OlTooltipDirective unit tests
import '@angular/compiler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApplicationRef,
  Component,
  EnvironmentInjector,
  createComponent,
  createEnvironmentInjector,
  provideZonelessChangeDetection,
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
  const appRef = await bootstrapApplication(RootComponent, {
    providers: [provideZonelessChangeDetection()],
  });
  rootInjector = appRef.injector as EnvironmentInjector;
  return rootInjector;
};

const passthroughZone = {
  runOutsideAngular: <T>(f: () => T) => f(),
  runInsideAngular: <T>(f: () => T) => f(),
};

const createMapStub = () => {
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

const buildHarness = async () => {
  const stub = createMapStub();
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

describe('OlTooltipDirective', () => {
  let harness: Awaited<ReturnType<typeof buildHarness>>;

  beforeEach(async () => {
    harness = await buildHarness();
  });

  it('registers a pointermove listener and appends a tooltip element to the viewport', () => {
    expect(harness.stub.map.on).toHaveBeenCalledWith('pointermove', expect.any(Function));
    expect(harness.stub.viewport.querySelector('[role="tooltip"]')).toBeTruthy();
  });

  it('displays tooltip for hovered feature on pointermove', () => {
    const feature = new OLFeature(new Point([0, 0]));
    feature.set('name', 'Buenos Aires');

    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (pixel: any, cb: Function) => {
        cb(feature);
      },
    );

    harness.stub.map.fire('pointermove', { pixel: [100, 200] });

    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tooltipEl.style.display).toBe('block');
    expect(tooltipEl.textContent).toBe('Buenos Aires');
    expect(tooltipEl.style.left).toBe('112px');
    expect(tooltipEl.style.top).toBe('212px');
  });

  it('hides tooltip when no feature is hovered', () => {
    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(() => {});

    harness.stub.map.fire('pointermove', { pixel: [50, 50] });

    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tooltipEl.style.display).toBe('none');
  });

  it('handles clustered features (multi-item and single-item)', () => {
    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;

    // Multi-item cluster
    const clusterFeatMulti = new OLFeature();
    clusterFeatMulti.set('features', [new OLFeature(), new OLFeature(), new OLFeature()]);

    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (pixel: any, cb: Function) => {
        cb(clusterFeatMulti);
      },
    );
    harness.stub.map.fire('pointermove', { pixel: [10, 10] });
    expect(tooltipEl.textContent).toBe('3 items');

    // Single-item cluster
    const singleChild = new OLFeature();
    singleChild.set('name', 'Single Point');
    const clusterFeatSingle = new OLFeature();
    clusterFeatSingle.set('features', [singleChild]);

    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (pixel: any, cb: Function) => {
        cb(clusterFeatSingle);
      },
    );
    harness.stub.map.fire('pointermove', { pixel: [10, 10] });
    expect(tooltipEl.textContent).toBe('Single Point');
  });

  it('handles spider features', () => {
    const original = new OLFeature();
    original.set('name', 'Spider Child');

    const spiderLegFeat = new OLFeature();
    spiderLegFeat.set('spider-feature', original);

    (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(
      (pixel: any, cb: Function) => {
        cb(spiderLegFeat);
      },
    );

    harness.stub.map.fire('pointermove', { pixel: [20, 20] });
    const tooltipEl = harness.stub.viewport.querySelector('[role="tooltip"]') as HTMLElement;
    expect(tooltipEl.textContent).toBe('Spider Child');
  });

  it('cleans up listener and tooltip element on destroy', () => {
    harness.componentRef.destroy();
    expect(harness.stub.map.un).toHaveBeenCalledWith('pointermove', expect.any(Function));
    expect(harness.stub.viewport.querySelector('[role="tooltip"]')).toBeNull();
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
    expect(tooltipEl.textContent).toBe('4 markers');

    harness.componentRef.setInput('olTooltipClusterLabel', '{count} puntos');
    harness.componentRef.changeDetectorRef.detectChanges();
    harness.stub.map.fire('pointermove', { pixel: [10, 10] });
    expect(tooltipEl.textContent).toBe('4 puntos');
  });

  it('keeps tooltip hoverable with pointerEvents auto and grace timer, and dismisses on Escape', () => {
    vi.useFakeTimers();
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
      expect(tooltipEl.style.display).toBe('block');

      // Pointer moves off feature onto the tooltip within grace period -> stays visible
      (harness.stub.map.forEachFeatureAtPixel as any).mockImplementation(() => {});
      harness.stub.map.fire('pointermove', { pixel: [105, 105] });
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
});
