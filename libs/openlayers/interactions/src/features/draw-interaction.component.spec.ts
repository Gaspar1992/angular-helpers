import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@angular-helpers/testing';
import { Subject } from 'rxjs';
import VectorSource from 'ol/source/Vector';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '@angular-helpers/openlayers/layers';
import { OlDrawInteractionComponent } from './draw-interaction.component';
import { OlInteractionService } from '../services/interaction.service';
import { InteractionStateService } from '../services/interaction-state.service';
import { SelectInteractionService } from '../services/select-interaction.service';

describe('OlDrawInteractionComponent', () => {
  let interactionServiceMock: any;
  let drawStart$: Subject<any>;
  let drawEnd$: Subject<any>;

  beforeEach(() => {
    drawStart$ = new Subject<any>();
    drawEnd$ = new Subject<any>();

    interactionServiceMock = {
      enableDraw: vi.fn(),
      disableInteraction: vi.fn(),
      drawStart$,
      drawEnd$,
    };
  });

  it('enables draw interaction when active is true', async () => {
    const { component } = await render(OlDrawInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'draw-point',
        type: 'Point',
        active: true,
        freehand: false,
        snapTolerance: 10,
      },
    });

    expect(component).toBeTruthy();
    expect(interactionServiceMock.enableDraw).toHaveBeenCalledWith('draw-point', {
      type: 'Point',
      source: undefined,
      freehand: false,
      snapTolerance: 10,
    });
  });

  it('disables interaction when active is false or component is destroyed', async () => {
    const { fixture } = await render(OlDrawInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'draw-poly',
        type: 'Polygon',
        active: true,
      },
    });

    fixture.componentRef.setInput('active', false);
    fixture.detectChanges();
    expect(interactionServiceMock.disableInteraction).toHaveBeenCalledWith('draw-poly');

    fixture.destroy();
    expect(interactionServiceMock.disableInteraction).toHaveBeenCalledWith('draw-poly');
  });

  it('cleans up previous handle before re-enabling on live config changes while active', async () => {
    const callOrder: string[] = [];
    const firstCleanup = vi.fn(() => callOrder.push('cleanup:1'));
    const secondCleanup = vi.fn(() => callOrder.push('cleanup:2'));

    interactionServiceMock.enableDraw
      .mockImplementationOnce((id: string, config: { type: string }) => {
        callOrder.push(`enable:${id}:${config.type}`);
        return { cleanup: firstCleanup, isActive: () => true };
      })
      .mockImplementationOnce((id: string, config: { type: string }) => {
        callOrder.push(`enable:${id}:${config.type}`);
        return { cleanup: secondCleanup, isActive: () => true };
      });

    const { fixture } = await render(OlDrawInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'draw-live',
        type: 'Point',
        active: true,
      },
    });

    fixture.componentRef.setInput('type', 'Polygon');
    fixture.detectChanges();

    expect(firstCleanup).toHaveBeenCalledOnce();
    expect(callOrder).toEqual(['enable:draw-live:Point', 'cleanup:1', 'enable:draw-live:Polygon']);

    fixture.destroy();
    expect(secondCleanup).toHaveBeenCalledOnce();
  });

  it('disables the previous id before enabling the new id and cleans up the latest id on destroy', async () => {
    const callOrder: string[] = [];
    interactionServiceMock.enableDraw.mockImplementation((id: string) => {
      callOrder.push(`enable:${id}`);
      return {
        cleanup: () => {
          callOrder.push(`cleanup:${id}`);
          interactionServiceMock.disableInteraction(id);
        },
        isActive: () => true,
      };
    });

    const { fixture } = await render(OlDrawInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'draw-a',
        type: 'Point',
        active: true,
      },
    });

    fixture.componentRef.setInput('id', 'draw-b');
    fixture.detectChanges();

    expect(callOrder).toEqual(['enable:draw-a', 'cleanup:draw-a', 'enable:draw-b']);
    expect(interactionServiceMock.disableInteraction).toHaveBeenCalledWith('draw-a');

    fixture.destroy();
    expect(callOrder).toEqual([
      'enable:draw-a',
      'cleanup:draw-a',
      'enable:draw-b',
      'cleanup:draw-b',
    ]);
    expect(interactionServiceMock.disableInteraction).toHaveBeenLastCalledWith('draw-b');
  });

  it('falls back to disableInteraction on destroy when active and mocked enableDraw returns undefined', async () => {
    const { fixture } = await render(OlDrawInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'draw-destroy',
        type: 'Point',
        active: true,
      },
    });

    fixture.destroy();
    expect(interactionServiceMock.disableInteraction).toHaveBeenCalledWith('draw-destroy');
  });

  it('applies live config updates and id changes with real OlInteractionService', async () => {
    const mapStub = {
      id: 'test-map',
      addInteraction: vi.fn(),
      removeInteraction: vi.fn(),
    };
    const mapServiceStub = {
      getMap: () => mapStub,
      onReady: (cb: (m: unknown) => void) => {
        cb(mapStub);
      },
    };
    const zoneHelperStub = {
      runOutsideAngular: <T>(fn: () => T) => fn(),
      runInsideAngular: <T>(fn: () => T) => fn(),
    };
    const stateService = new InteractionStateService();
    const vectorSource = new VectorSource();
    const layerServiceStub = {
      getLayer: vi.fn(() => ({ getSource: () => vectorSource })),
    };

    const { fixture } = await render(OlDrawInteractionComponent, {
      providers: [
        OlInteractionService,
        { provide: OlMapService, useValue: mapServiceStub },
        { provide: OlZoneHelper, useValue: zoneHelperStub },
        { provide: InteractionStateService, useValue: stateService },
        { provide: SelectInteractionService, useValue: { createSelectInteraction: vi.fn() } },
        { provide: OlLayerService, useValue: layerServiceStub },
      ],
      inputs: {
        id: 'draw-real',
        type: 'Point',
        active: true,
      },
    });

    await vi.waitFor(() => {
      expect(stateService.findInteraction('draw-real')?.config).toMatchObject({ type: 'Point' });
    });

    fixture.componentRef.setInput('type', 'Polygon');
    fixture.detectChanges();

    await vi.waitFor(() => {
      expect(stateService.findInteraction('draw-real')?.config).toMatchObject({ type: 'Polygon' });
    });

    fixture.componentRef.setInput('id', 'draw-real-2');
    fixture.detectChanges();

    expect(stateService.findInteraction('draw-real')).toBeUndefined();
    await vi.waitFor(() => {
      expect(stateService.findInteraction('draw-real-2')?.config).toMatchObject({
        type: 'Polygon',
      });
    });

    fixture.destroy();
    expect(stateService.findInteraction('draw-real-2')).toBeUndefined();
  });

  it('emits drawStart and drawEnd outputs when service emits matching events', async () => {
    const startEvents: any[] = [];
    const endEvents: any[] = [];

    await render(OlDrawInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'draw-line',
        type: 'LineString',
        active: true,
      },
      outputs: {
        drawStart: (e) => startEvents.push(e),
        drawEnd: (e) => endEvents.push(e),
      },
    });

    drawStart$.next({ interactionId: 'draw-line', feature: {} as any });
    drawStart$.next({ interactionId: 'other-draw', feature: {} as any });

    drawEnd$.next({ interactionId: 'draw-line', feature: {} as any, type: 'LineString' });

    expect(startEvents).toHaveLength(1);
    expect(endEvents).toHaveLength(1);
  });
});
