// OlInteractionService unit tests
import '@angular/compiler';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import VectorSource from 'ol/source/Vector';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '@angular-helpers/openlayers/layers';
import { OlInteractionService } from './interaction.service';
import { InteractionStateService } from './interaction-state.service';
import { SelectInteractionService } from './select-interaction.service';
import type { ManagedInteraction } from './types';

const createMapServiceStub = () => {
  let onReadyCb: ((m: unknown) => void) | null = null;
  const mapStub = {
    id: 'fake-map',
    addInteraction: vi.fn(),
    removeInteraction: vi.fn(),
  };
  return {
    map: mapStub,
    getMap() {
      return this.map;
    },
    onReady(cb: (m: unknown) => void) {
      onReadyCb = cb;
      cb(this.map);
    },
    invokeReady(m: unknown) {
      onReadyCb?.(m);
    },
  };
};

const passthroughZone = {
  runOutsideAngular: <T>(f: () => T) => f(),
  runInsideAngular: <T>(f: () => T) => f(),
};

const buildService = () => {
  const mapService = createMapServiceStub();
  const stateService = new InteractionStateService();
  const vectorSource = new VectorSource();
  const layerService = {
    getLayer: vi.fn((layerId: string) =>
      layerId === 'draw-layer' ? { getSource: () => vectorSource } : undefined,
    ),
  };

  // Select is injected eagerly; Draw and Modify are loaded lazily on demand
  const selectService = {
    createSelectInteraction: vi.fn((id: string, config: Record<string, unknown> = {}) => {
      const cleanup = vi.fn();
      const managed: ManagedInteraction = {
        id,
        type: 'select',
        olInteraction: {
          getFeatures: () => ({ clear: vi.fn() }),
        } as never,
        config: { active: true, ...config },
        cleanup,
      };
      stateService.addInteraction(managed);
    }),
  };

  const injector = Injector.create({
    providers: [
      { provide: OlMapService, useValue: mapService },
      { provide: OlZoneHelper, useValue: passthroughZone },
      { provide: InteractionStateService, useValue: stateService },
      { provide: SelectInteractionService, useValue: selectService },
      { provide: OlLayerService, useValue: layerService },
    ],
  });

  const svc = runInInjectionContext(injector, () => new OlInteractionService());
  return { svc, mapService, stateService, selectService, layerService };
};

describe('OlInteractionService', () => {
  let ctx: ReturnType<typeof buildService>;

  beforeEach(() => {
    ctx = buildService();
  });

  it('exposes signals and observables delegated to the state service', () => {
    expect(ctx.svc.selectionCount()).toBe(0);
    expect(ctx.svc.hasSelection()).toBe(false);
    expect(ctx.svc.activeInteractions()).toEqual([]);
    expect(ctx.svc.selectedFeatures()).toEqual([]);
    expect(ctx.svc.drawStart$).toBeDefined();
    expect(ctx.svc.drawEnd$).toBeDefined();
    expect(ctx.svc.modify$).toBeDefined();
    expect((ctx.svc as any).hover$).toBeDefined();
  });

  it('enableSelect creates an interaction via SelectInteractionService and tracks it', () => {
    const handle = ctx.svc.enableSelect('s1', { multi: true });

    expect(ctx.selectService.createSelectInteraction).toHaveBeenCalledOnce();
    expect(ctx.svc.isActive('s1')).toBe(true);
    expect(typeof handle.cleanup).toBe('function');

    handle.cleanup();
    expect(ctx.svc.isActive('s1')).toBe(false);
  });

  it('enableSelect is idempotent for the same id and its cleanup disables the interaction', () => {
    ctx.svc.enableSelect('s1');
    const duplicateHandle = ctx.svc.enableSelect('s1');

    expect(ctx.selectService.createSelectInteraction).toHaveBeenCalledOnce();
    duplicateHandle.cleanup();
    expect(ctx.svc.isActive('s1')).toBe(false);
  });

  it('enableDraw lazily loads draw implementation and exposes isActive and cleanup', async () => {
    const handle = ctx.svc.enableDraw('d1', { type: 'Point' });

    await vi.waitFor(() => {
      expect(ctx.svc.isActive('d1')).toBe(true);
    });
    expect(handle.isActive()).toBe(true);
    expect(ctx.mapService.map.addInteraction).toHaveBeenCalledTimes(2);

    handle.cleanup();
    expect(ctx.svc.isActive('d1')).toBe(false);
    expect(ctx.mapService.map.removeInteraction).toHaveBeenCalledTimes(2);
  });

  it('enableDraw is idempotent for the same id while in-flight and after activation', async () => {
    ctx.svc.enableDraw('d1', { type: 'Point' });
    const inFlightDuplicate = ctx.svc.enableDraw('d1', { type: 'Point' });
    expect(inFlightDuplicate.isActive()).toBe(false);

    await vi.waitFor(() => {
      expect(ctx.svc.isActive('d1')).toBe(true);
    });
    const callsAfterFirst = ctx.mapService.map.addInteraction.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThan(0);

    const activeDuplicate = ctx.svc.enableDraw('d1', { type: 'Point' });
    expect(activeDuplicate.isActive()).toBe(false);
    expect(ctx.mapService.map.addInteraction).toHaveBeenCalledTimes(callsAfterFirst);

    activeDuplicate.cleanup();
    expect(ctx.svc.isActive('d1')).toBe(false);
  });

  it('disableInteraction cancels an in-flight enableDraw before attachment', async () => {
    ctx.svc.enableDraw('d-cancel', { type: 'Point' });
    ctx.svc.disableInteraction('d-cancel');

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ctx.mapService.map.addInteraction).not.toHaveBeenCalled();
    expect(ctx.svc.isActive('d-cancel')).toBe(false);
  });

  it('enableModify lazily loads modify implementation and tracks state', async () => {
    const handle = ctx.svc.enableModify('m1', { source: 'draw-layer' });

    await vi.waitFor(() => {
      expect(ctx.svc.isActive('m1')).toBe(true);
    });
    expect(ctx.mapService.map.addInteraction).toHaveBeenCalledTimes(2);

    handle.cleanup();
    expect(ctx.svc.isActive('m1')).toBe(false);
    expect(ctx.mapService.map.removeInteraction).toHaveBeenCalledTimes(2);
  });

  it('enableModify is idempotent for the same id while in-flight and after activation', async () => {
    ctx.svc.enableModify('m1', { source: 'draw-layer' });
    const inFlightDuplicate = ctx.svc.enableModify('m1', { source: 'draw-layer' });

    await vi.waitFor(() => {
      expect(ctx.svc.isActive('m1')).toBe(true);
    });
    const callsAfterFirst = ctx.mapService.map.addInteraction.mock.calls.length;
    expect(callsAfterFirst).toBeGreaterThan(0);

    const duplicateHandle = ctx.svc.enableModify('m1', { source: 'draw-layer' });
    expect(ctx.mapService.map.addInteraction).toHaveBeenCalledTimes(callsAfterFirst);

    inFlightDuplicate.cleanup();
    duplicateHandle.cleanup();
    expect(ctx.svc.isActive('m1')).toBe(false);
  });

  it('disableInteraction cancels an in-flight enableModify before attachment', async () => {
    ctx.svc.enableModify('m-cancel', { source: 'draw-layer' });
    ctx.svc.disableInteraction('m-cancel');

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ctx.mapService.map.addInteraction).not.toHaveBeenCalled();
    expect(ctx.svc.isActive('m-cancel')).toBe(false);
  });

  it('instantiates DrawInteractionService and ModifyInteractionService lazily when not pre-provided', async () => {
    const mapStub = {
      addInteraction: vi.fn(),
      removeInteraction: vi.fn(),
    };
    const mapService = {
      getMap: () => mapStub,
      onReady: (cb: (m: unknown) => void) => cb(mapStub),
    };
    const stateService = new InteractionStateService();
    const layerService = { getLayer: vi.fn().mockReturnValue(undefined) };

    const injector = Injector.create({
      providers: [
        { provide: OlMapService, useValue: mapService },
        { provide: OlZoneHelper, useValue: passthroughZone },
        { provide: InteractionStateService, useValue: stateService },
        { provide: SelectInteractionService, useValue: { createSelectInteraction: vi.fn() } },
        { provide: OlLayerService, useValue: layerService },
      ],
    });

    const svc = runInInjectionContext(injector, () => new OlInteractionService());
    svc.enableDraw('lazy-draw', { type: 'Point' });

    await vi.waitFor(() => {
      expect(svc.isActive('lazy-draw')).toBe(true);
    });
    expect(mapStub.addInteraction).toHaveBeenCalled();

    svc.disableInteraction('lazy-draw');
    expect(svc.isActive('lazy-draw')).toBe(false);
    expect(mapStub.removeInteraction).toHaveBeenCalled();
  });

  it('disableInteraction calls cleanup, removes from state, and clears selection if it was a select', () => {
    ctx.svc.enableSelect('s1');
    ctx.stateService.setSelectedFeatures([
      { id: '1', geometry: { type: 'Point', coordinates: [0, 0] } },
    ]);
    expect(ctx.svc.hasSelection()).toBe(true);

    const managed = ctx.stateService.findInteraction('s1');
    ctx.svc.disableInteraction('s1');

    expect(managed?.cleanup).toHaveBeenCalledOnce();
    expect(ctx.svc.isActive('s1')).toBe(false);
    expect(ctx.svc.hasSelection()).toBe(false);
  });

  it('disableInteraction does nothing when the id is unknown', () => {
    expect(() => ctx.svc.disableInteraction('missing')).not.toThrow();
  });

  it('disableInteraction does NOT clear selection when removing a non-select interaction', async () => {
    ctx.svc.enableDraw('d1', { type: 'Point' });
    await vi.waitFor(() => {
      expect(ctx.svc.isActive('d1')).toBe(true);
    });
    ctx.stateService.setSelectedFeatures([
      { id: '1', geometry: { type: 'Point', coordinates: [0, 0] } },
    ]);

    ctx.svc.disableInteraction('d1');
    expect(ctx.svc.hasSelection()).toBe(true);
  });

  it('disableAll removes every tracked and pending interaction', async () => {
    ctx.svc.enableSelect('s1', { exclusive: false });
    ctx.svc.enableDraw('d1', { type: 'Point', exclusive: false });
    ctx.svc.enableModify('m1', { source: 'draw-layer', exclusive: false });
    await vi.waitFor(() => {
      expect(ctx.svc.isActive('d1')).toBe(true);
      expect(ctx.svc.isActive('m1')).toBe(true);
    });

    ctx.svc.disableAll();

    expect(ctx.svc.activeInteractions()).toEqual([]);
    expect(ctx.svc.getInteractionState()).toEqual([]);
  });

  it('clearSelection clears OL select features and the state', () => {
    ctx.svc.enableSelect('s1');
    const select = ctx.stateService.findInteraction('s1')!.olInteraction as unknown as {
      getFeatures: () => { clear: ReturnType<typeof vi.fn> };
    };
    const featuresClear = vi.fn();
    select.getFeatures = () => ({ clear: featuresClear });

    ctx.stateService.setSelectedFeatures([
      { id: '1', geometry: { type: 'Point', coordinates: [0, 0] } },
    ]);
    ctx.svc.clearSelection();

    expect(featuresClear).toHaveBeenCalledOnce();
    expect(ctx.svc.hasSelection()).toBe(false);
  });

  it('clearSelection tolerates select interactions whose olInteraction has no getFeatures', () => {
    ctx.svc.enableSelect('s1');
    const managed = ctx.stateService.findInteraction('s1')!;
    (managed.olInteraction as unknown as { getFeatures?: unknown }).getFeatures = undefined;

    ctx.stateService.setSelectedFeatures([
      { id: '1', geometry: { type: 'Point', coordinates: [0, 0] } },
    ]);
    expect(() => ctx.svc.clearSelection()).not.toThrow();
    expect(ctx.svc.hasSelection()).toBe(false);
  });

  it('getInteractionState mirrors stateService.getInteractionState', async () => {
    ctx.svc.enableSelect('s1', { exclusive: false });
    ctx.svc.enableDraw('d1', { type: 'Point', exclusive: false });
    await vi.waitFor(() => {
      expect(ctx.svc.isActive('d1')).toBe(true);
    });

    expect(ctx.svc.getInteractionState()).toEqual([
      { id: 's1', type: 'select', active: true },
      { id: 'd1', type: 'draw', active: true },
    ]);
  });
});
