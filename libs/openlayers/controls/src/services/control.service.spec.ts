// OlControlService unit tests
import '@angular/compiler';
import { describe, it, expect, vi } from 'vitest';
import { createEnvironmentInjector, EnvironmentInjector, Injector } from '@angular/core';
import type OLMap from 'ol/Map';
import Control from 'ol/control/Control';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlControlService } from './control.service';

const passthroughZone = {
  runOutsideAngular: <T>(f: () => T) => f(),
  runInsideAngular: <T>(f: () => T) => f(),
};

const createControlHarness = () => {
  const mapMock = {
    getView: () => null,
    addControl: vi.fn(),
    removeControl: vi.fn(),
  };
  const env = createEnvironmentInjector(
    [OlMapService, OlControlService, { provide: OlZoneHelper, useValue: passthroughZone }],
    Injector.create({ providers: [] }) as EnvironmentInjector,
  );
  const mapService = env.get(OlMapService);
  const svc = env.get(OlControlService);
  return { env, mapService, svc, mapMock };
};

describe('OlControlService', () => {
  it('addCustomControl is a no-op stub that does not throw', () => {
    const svc = new OlControlService();
    const el = document.createElement('div');
    expect(() => svc.addCustomControl(el, 'top-right')).not.toThrow();
  });

  it('removeCustomControl is a no-op stub that does not throw', () => {
    const svc = new OlControlService();
    const el = document.createElement('div');
    expect(() => svc.removeCustomControl(el)).not.toThrow();
  });

  it('cancels queued onReady and never adds a disposed Control when removeCustomControl runs before setMap', () => {
    const { env, mapService, svc, mapMock } = createControlHarness();
    const disposeSpy = vi.spyOn(Control.prototype, 'dispose');
    const el = document.createElement('div');

    svc.addCustomControl(el, 'top-right');
    expect((mapService as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(1);

    svc.removeCustomControl(el);
    expect((mapService as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(0);
    expect(disposeSpy).toHaveBeenCalledOnce();

    mapService.setMap(mapMock as unknown as OLMap);
    expect(mapMock.addControl).not.toHaveBeenCalled();

    disposeSpy.mockRestore();
    env.destroy();
  });

  it('cancels queued custom controls and disposes them when service DestroyRef destroys before setMap', () => {
    const { env, mapService, svc, mapMock } = createControlHarness();
    const disposeSpy = vi.spyOn(Control.prototype, 'dispose');
    const el = document.createElement('div');

    svc.addCustomControl(el, 'bottom-left');
    expect((mapService as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(1);

    env.destroy();
    expect((mapService as unknown as { readyCallbacks: unknown[] }).readyCallbacks).toHaveLength(0);
    expect(disposeSpy).toHaveBeenCalledOnce();

    mapService.setMap(mapMock as unknown as OLMap);
    expect(mapMock.addControl).not.toHaveBeenCalled();

    disposeSpy.mockRestore();
  });

  it('adds custom control when setMap runs and removes/disposes it on removeCustomControl', () => {
    const { env, mapService, svc, mapMock } = createControlHarness();
    const disposeSpy = vi.spyOn(Control.prototype, 'dispose');
    const el = document.createElement('div');

    svc.addCustomControl(el, 'top-left');
    mapService.setMap(mapMock as unknown as OLMap);

    expect(mapMock.addControl).toHaveBeenCalledOnce();
    const addedControl = mapMock.addControl.mock.calls[0][0] as Control;

    svc.removeCustomControl(el);
    expect(mapMock.removeControl).toHaveBeenCalledWith(addedControl);
    expect(disposeSpy).toHaveBeenCalledOnce();

    disposeSpy.mockRestore();
    env.destroy();
  });
});
