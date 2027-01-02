import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '@angular-helpers/testing';
import { Subject } from 'rxjs';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlSelectInteractionComponent } from './select-interaction.component';
import { OlInteractionService } from '../services/interaction.service';
import { InteractionStateService } from '../services/interaction-state.service';
import { SelectInteractionService } from '../services/select-interaction.service';
import type { ManagedInteraction } from '../services/types';

describe('OlSelectInteractionComponent', () => {
  let interactionServiceMock: any;
  let select$: Subject<any>;
  let hover$: Subject<any>;

  beforeEach(() => {
    select$ = new Subject<any>();
    hover$ = new Subject<any>();

    interactionServiceMock = {
      enableSelect: vi.fn(),
      disableInteraction: vi.fn(),
      select$,
      hover$,
    };
  });

  it('enables select interaction when active is true', async () => {
    const { component } = await render(OlSelectInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'select-1',
        layers: ['layer-1'],
        multi: true,
        hitTolerance: 5,
        condition: 'click',
        active: true,
      },
    });

    expect(component).toBeTruthy();
    expect(interactionServiceMock.enableSelect).toHaveBeenCalledWith('select-1', {
      layers: ['layer-1'],
      multi: true,
      hitTolerance: 5,
      condition: 'click',
    });
  });

  it('disables interaction when active is toggled false and on destroy', async () => {
    const { fixture } = await render(OlSelectInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'select-toggle',
        active: true,
      },
    });

    fixture.componentRef.setInput('active', false);
    fixture.detectChanges();
    expect(interactionServiceMock.disableInteraction).toHaveBeenCalledWith('select-toggle');

    fixture.destroy();
    expect(interactionServiceMock.disableInteraction).toHaveBeenCalledWith('select-toggle');
  });

  it('cleans up previous handle before re-enabling on live config changes while active', async () => {
    const callOrder: string[] = [];
    const firstCleanup = vi.fn(() => callOrder.push('cleanup:1'));
    const secondCleanup = vi.fn(() => callOrder.push('cleanup:2'));

    interactionServiceMock.enableSelect
      .mockImplementationOnce((id: string, config: { multi?: boolean }) => {
        callOrder.push(`enable:${id}:${config.multi}`);
        return { cleanup: firstCleanup };
      })
      .mockImplementationOnce((id: string, config: { multi?: boolean }) => {
        callOrder.push(`enable:${id}:${config.multi}`);
        return { cleanup: secondCleanup };
      });

    const { fixture } = await render(OlSelectInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'select-live',
        multi: false,
        active: true,
      },
    });

    fixture.componentRef.setInput('multi', true);
    fixture.detectChanges();

    expect(firstCleanup).toHaveBeenCalledOnce();
    expect(callOrder).toEqual(['enable:select-live:false', 'cleanup:1', 'enable:select-live:true']);

    fixture.destroy();
    expect(secondCleanup).toHaveBeenCalledOnce();
  });

  it('disables the previous id before enabling the new id and cleans up the latest id on destroy', async () => {
    const callOrder: string[] = [];
    interactionServiceMock.enableSelect.mockImplementation((id: string) => {
      callOrder.push(`enable:${id}`);
      return {
        cleanup: () => {
          callOrder.push(`cleanup:${id}`);
          interactionServiceMock.disableInteraction(id);
        },
      };
    });

    const { fixture } = await render(OlSelectInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'select-a',
        active: true,
      },
    });

    fixture.componentRef.setInput('id', 'select-b');
    fixture.detectChanges();

    expect(callOrder).toEqual(['enable:select-a', 'cleanup:select-a', 'enable:select-b']);
    expect(interactionServiceMock.disableInteraction).toHaveBeenCalledWith('select-a');

    fixture.destroy();
    expect(callOrder).toEqual([
      'enable:select-a',
      'cleanup:select-a',
      'enable:select-b',
      'cleanup:select-b',
    ]);
    expect(interactionServiceMock.disableInteraction).toHaveBeenLastCalledWith('select-b');
  });

  it('falls back to disableInteraction on destroy when active and mocked enableSelect returns undefined', async () => {
    const { fixture } = await render(OlSelectInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'select-destroy',
        active: true,
      },
    });

    fixture.destroy();
    expect(interactionServiceMock.disableInteraction).toHaveBeenCalledWith('select-destroy');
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
    const selectServiceStub = {
      createSelectInteraction: vi.fn((id: string, config: Record<string, unknown> = {}) => {
        const managed: ManagedInteraction = {
          id,
          type: 'select',
          olInteraction: {
            getFeatures: () => ({ clear: vi.fn() }),
          } as never,
          config: { active: true, ...config },
          cleanup: vi.fn(),
        };
        stateService.addInteraction(managed);
      }),
    };

    const { fixture } = await render(OlSelectInteractionComponent, {
      providers: [
        OlInteractionService,
        { provide: OlMapService, useValue: mapServiceStub },
        { provide: OlZoneHelper, useValue: zoneHelperStub },
        { provide: InteractionStateService, useValue: stateService },
        { provide: SelectInteractionService, useValue: selectServiceStub },
      ],
      inputs: {
        id: 'select-real',
        multi: false,
        hitTolerance: 4,
        active: true,
      },
    });

    expect(stateService.findInteraction('select-real')?.config).toMatchObject({
      multi: false,
      hitTolerance: 4,
    });

    fixture.componentRef.setInput('multi', true);
    fixture.componentRef.setInput('hitTolerance', 12);
    fixture.detectChanges();

    expect(stateService.findInteraction('select-real')?.config).toMatchObject({
      multi: true,
      hitTolerance: 12,
    });

    fixture.componentRef.setInput('id', 'select-real-2');
    fixture.detectChanges();

    expect(stateService.findInteraction('select-real')).toBeUndefined();
    expect(stateService.findInteraction('select-real-2')?.config).toMatchObject({
      multi: true,
      hitTolerance: 12,
    });

    fixture.destroy();
    expect(stateService.findInteraction('select-real-2')).toBeUndefined();
  });

  it('emits selectEvent and hoverEvent when matching events arrive', async () => {
    const selectEvents: any[] = [];
    const hoverEvents: any[] = [];

    await render(OlSelectInteractionComponent, {
      providers: [{ provide: OlInteractionService, useValue: interactionServiceMock }],
      inputs: {
        id: 'select-events',
        active: true,
      },
      outputs: {
        selectEvent: (e) => selectEvents.push(e),
        hoverEvent: (e) => hoverEvents.push(e),
      },
    });

    select$.next({ interactionId: 'select-events', selected: [], deselected: [] });
    select$.next({ interactionId: 'other-select', selected: [], deselected: [] });

    hover$.next({ interactionId: 'select-events', hoveredId: 'h1', feature: null });

    expect(selectEvents).toHaveLength(1);
    expect(hoverEvents).toHaveLength(1);
  });
});
