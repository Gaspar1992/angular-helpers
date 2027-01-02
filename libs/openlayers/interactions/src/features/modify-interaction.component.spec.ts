import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@angular-helpers/testing';
import { Subject } from 'rxjs';
import VectorSource from 'ol/source/Vector';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlLayerService } from '@angular-helpers/openlayers/layers';
import { OlModifyInteractionComponent } from './modify-interaction.component';
import { OlInteractionService } from '../services/interaction.service';
import { InteractionStateService } from '../services/interaction-state.service';
import { SelectInteractionService } from '../services/select-interaction.service';

describe('OlModifyInteractionComponent', () => {
  let interactionServiceMock: any;
  let modify$: Subject<any>;

  beforeEach(() => {
    modify$ = new Subject<any>();

    interactionServiceMock = {
      enableModify: vi.fn(),
      disableInteraction: vi.fn(),
      modify$,
    };
  });

  it('enables modify interaction when active is true', async () => {
    const { component } = await render(OlModifyInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'modify-1',
        source: 'vector-source-1',
        snapTolerance: 12,
        active: true,
      },
    });

    expect(component).toBeTruthy();
    expect(interactionServiceMock.enableModify).toHaveBeenCalledWith('modify-1', {
      source: 'vector-source-1',
      snapTolerance: 12,
    });
  });

  it('disables interaction when active is false and on destroy', async () => {
    const { fixture } = await render(OlModifyInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'modify-toggle',
        active: true,
      },
    });

    fixture.componentRef.setInput('active', false);
    fixture.detectChanges();
    expect(interactionServiceMock.disableInteraction).toHaveBeenCalledWith('modify-toggle');

    fixture.destroy();
    expect(interactionServiceMock.disableInteraction).toHaveBeenCalledWith('modify-toggle');
  });

  it('cleans up previous handle before re-enabling on live config changes while active', async () => {
    const callOrder: string[] = [];
    const firstCleanup = vi.fn(() => callOrder.push('cleanup:1'));
    const secondCleanup = vi.fn(() => callOrder.push('cleanup:2'));

    interactionServiceMock.enableModify
      .mockImplementationOnce((id: string, config: { snapTolerance?: number }) => {
        callOrder.push(`enable:${id}:${config.snapTolerance}`);
        return { cleanup: firstCleanup };
      })
      .mockImplementationOnce((id: string, config: { snapTolerance?: number }) => {
        callOrder.push(`enable:${id}:${config.snapTolerance}`);
        return { cleanup: secondCleanup };
      });

    const { fixture } = await render(OlModifyInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'modify-live',
        snapTolerance: 10,
        active: true,
      },
    });

    fixture.componentRef.setInput('snapTolerance', 24);
    fixture.detectChanges();

    expect(firstCleanup).toHaveBeenCalledOnce();
    expect(callOrder).toEqual(['enable:modify-live:10', 'cleanup:1', 'enable:modify-live:24']);

    fixture.destroy();
    expect(secondCleanup).toHaveBeenCalledOnce();
  });

  it('disables the previous id before enabling the new id and cleans up the latest id on destroy', async () => {
    const callOrder: string[] = [];
    interactionServiceMock.enableModify.mockImplementation((id: string) => {
      callOrder.push(`enable:${id}`);
      return {
        cleanup: () => {
          callOrder.push(`cleanup:${id}`);
          interactionServiceMock.disableInteraction(id);
        },
      };
    });

    const { fixture } = await render(OlModifyInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'modify-a',
        active: true,
      },
    });

    fixture.componentRef.setInput('id', 'modify-b');
    fixture.detectChanges();

    expect(callOrder).toEqual(['enable:modify-a', 'cleanup:modify-a', 'enable:modify-b']);
    expect(interactionServiceMock.disableInteraction).toHaveBeenCalledWith('modify-a');

    fixture.destroy();
    expect(callOrder).toEqual([
      'enable:modify-a',
      'cleanup:modify-a',
      'enable:modify-b',
      'cleanup:modify-b',
    ]);
    expect(interactionServiceMock.disableInteraction).toHaveBeenLastCalledWith('modify-b');
  });

  it('falls back to disableInteraction on destroy when active and mocked enableModify returns undefined', async () => {
    const { fixture } = await render(OlModifyInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'modify-destroy',
        active: true,
      },
    });

    fixture.destroy();
    expect(interactionServiceMock.disableInteraction).toHaveBeenCalledWith('modify-destroy');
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

    const { fixture } = await render(OlModifyInteractionComponent, {
      providers: [
        OlInteractionService,
        { provide: OlMapService, useValue: mapServiceStub },
        { provide: OlZoneHelper, useValue: zoneHelperStub },
        { provide: InteractionStateService, useValue: stateService },
        { provide: SelectInteractionService, useValue: { createSelectInteraction: vi.fn() } },
        { provide: OlLayerService, useValue: layerServiceStub },
      ],
      inputs: {
        id: 'modify-real',
        source: 'draw-layer',
        snapTolerance: 8,
        active: true,
      },
    });

    await vi.waitFor(() => {
      expect(stateService.findInteraction('modify-real')?.config).toMatchObject({
        snapTolerance: 8,
      });
    });

    fixture.componentRef.setInput('snapTolerance', 20);
    fixture.detectChanges();

    await vi.waitFor(() => {
      expect(stateService.findInteraction('modify-real')?.config).toMatchObject({
        snapTolerance: 20,
      });
    });

    fixture.componentRef.setInput('id', 'modify-real-2');
    fixture.detectChanges();

    expect(stateService.findInteraction('modify-real')).toBeUndefined();
    await vi.waitFor(() => {
      expect(stateService.findInteraction('modify-real-2')?.config).toMatchObject({
        snapTolerance: 20,
      });
    });

    fixture.destroy();
    expect(stateService.findInteraction('modify-real-2')).toBeUndefined();
  });

  it('emits modifyEvent when matching event arrives', async () => {
    const events: any[] = [];

    await render(OlModifyInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'mod-listen',
        active: true,
      },
      outputs: {
        modifyEvent: (e) => events.push(e),
      },
    });

    modify$.next({ interactionId: 'mod-listen', features: [], type: 'modifystart' });
    modify$.next({ interactionId: 'other-mod', features: [], type: 'modifystart' });

    expect(events).toHaveLength(1);
    expect(events[0].interactionId).toBe('mod-listen');
  });
});
