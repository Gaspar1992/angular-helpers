import '@angular/compiler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApplicationRef,
  Component,
  createComponent,
  createEnvironmentInjector,
  EnvironmentInjector,
  inject,
  InjectionToken,
  provideZonelessChangeDetection,
} from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import type OLMap from 'ol/Map';
import Control from 'ol/control/Control';
import { registerOlControl } from './control-lifecycle.helper';
import { OlRotateControlComponent, ROTATE_CONTROL_MAP_SERVICE } from './rotate-control.component';

@Component({ selector: 'ol-control-helper-test-root', template: '' })
class RootComponent {}

let rootInjector: EnvironmentInjector | null = null;
const ensureRootInjector = async (): Promise<EnvironmentInjector> => {
  if (rootInjector) return rootInjector;
  const host = document.createElement('ol-control-helper-test-root');
  document.body.appendChild(host);
  const appRef = await bootstrapApplication(RootComponent, {
    providers: [provideZonelessChangeDetection()],
  });
  rootInjector = appRef.injector as EnvironmentInjector;
  return rootInjector;
};

interface TestMapService {
  getMap(): OLMap | null;
}

const TEST_MAP_SERVICE = new InjectionToken<TestMapService | null | undefined>('TEST_MAP_SERVICE');
const TEST_CONTROL_FACTORY = new InjectionToken<() => Control>('TEST_CONTROL_FACTORY');

@Component({ selector: 'ol-test-helper-host', template: '' })
class TestHelperHostComponent {
  constructor() {
    const mapService = inject(TEST_MAP_SERVICE, { optional: true });
    const createControl = inject(TEST_CONTROL_FACTORY);
    registerOlControl(mapService, createControl);
  }
}

describe('registerOlControl', () => {
  let mapMock: { addControl: ReturnType<typeof vi.fn>; removeControl: ReturnType<typeof vi.fn> };
  let zoneHelperMock: {
    runOutsideAngular: ReturnType<typeof vi.fn>;
    runInsideAngular: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    mapMock = {
      addControl: vi.fn(),
      removeControl: vi.fn(),
    };
    zoneHelperMock = {
      runOutsideAngular: vi.fn(<T>(fn: () => T) => fn()),
      runInsideAngular: vi.fn(<T>(fn: () => T) => fn()),
    };
  });

  it('mounts and disposes control outside Angular with exact side-effect order', async () => {
    const order: string[] = [];
    const control = new Control({ element: document.createElement('div') });
    vi.spyOn(control, 'dispose').mockImplementation(() => {
      order.push('dispose');
    });
    mapMock.addControl.mockImplementation(() => {
      order.push('addControl');
    });
    mapMock.removeControl.mockImplementation(() => {
      order.push('removeControl');
    });

    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        { provide: TEST_MAP_SERVICE, useValue: { getMap: () => mapMock as unknown as OLMap } },
        {
          provide: TEST_CONTROL_FACTORY,
          useValue: () => {
            order.push('createControl');
            return control;
          },
        },
        { provide: OlZoneHelper, useValue: zoneHelperMock },
      ],
      parent,
    );

    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(TestHelperHostComponent, {
      environmentInjector: env,
      hostElement: host,
    });
    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(zoneHelperMock.runOutsideAngular).toHaveBeenCalledTimes(1);
    expect(mapMock.addControl).toHaveBeenCalledWith(control);

    componentRef.destroy();

    expect(zoneHelperMock.runOutsideAngular).toHaveBeenCalledTimes(2);
    expect(mapMock.removeControl).toHaveBeenCalledWith(control);
    expect(order).toEqual(['createControl', 'addControl', 'removeControl', 'dispose']);
  });

  it('returns early without error when mapService is null or undefined', async () => {
    const createControl = vi.fn(() => new Control({ element: document.createElement('div') }));
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        { provide: TEST_MAP_SERVICE, useValue: null },
        { provide: TEST_CONTROL_FACTORY, useValue: createControl },
        { provide: OlZoneHelper, useValue: zoneHelperMock },
      ],
      parent,
    );

    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(TestHelperHostComponent, {
      environmentInjector: env,
      hostElement: host,
    });
    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(() => componentRef.destroy()).not.toThrow();
    expect(createControl).not.toHaveBeenCalled();
    expect(zoneHelperMock.runOutsideAngular).not.toHaveBeenCalled();
  });

  it('allows OlRotateControlComponent to render cleanly without ROTATE_CONTROL_MAP_SERVICE', async () => {
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [{ provide: OlZoneHelper, useValue: zoneHelperMock }],
      parent,
    );

    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(OlRotateControlComponent, {
      environmentInjector: env,
      hostElement: host,
    });
    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(() => componentRef.destroy()).not.toThrow();
    expect(zoneHelperMock.runOutsideAngular).not.toHaveBeenCalled();
  });

  it('skips creating control when mapService.getMap() returns null', async () => {
    const createControl = vi.fn(() => new Control({ element: document.createElement('div') }));
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        { provide: TEST_MAP_SERVICE, useValue: { getMap: () => null } },
        { provide: TEST_CONTROL_FACTORY, useValue: createControl },
        { provide: OlZoneHelper, useValue: zoneHelperMock },
      ],
      parent,
    );

    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(TestHelperHostComponent, {
      environmentInjector: env,
      hostElement: host,
    });
    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(createControl).not.toHaveBeenCalled();
    expect(() => componentRef.destroy()).not.toThrow();
    expect(zoneHelperMock.runOutsideAngular).not.toHaveBeenCalled();
  });

  it('skips creating control when component is destroyed before afterNextRender runs', async () => {
    const createControl = vi.fn(() => new Control({ element: document.createElement('div') }));
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        { provide: TEST_MAP_SERVICE, useValue: { getMap: () => mapMock as unknown as OLMap } },
        { provide: TEST_CONTROL_FACTORY, useValue: createControl },
        { provide: OlZoneHelper, useValue: zoneHelperMock },
      ],
      parent,
    );

    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(TestHelperHostComponent, {
      environmentInjector: env,
      hostElement: host,
    });
    componentRef.destroy();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(createControl).not.toHaveBeenCalled();
    expect(mapMock.addControl).not.toHaveBeenCalled();
    expect(mapMock.removeControl).not.toHaveBeenCalled();
  });

  it('attaches control via mapService.onReady() when map initializes after afterNextRender', async () => {
    const control = new Control({ element: document.createElement('div') });
    const createControl = vi.fn(() => control);
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        OlMapService,
        {
          provide: TEST_MAP_SERVICE,
          useExisting: OlMapService,
        },
        { provide: TEST_CONTROL_FACTORY, useValue: createControl },
        { provide: OlZoneHelper, useValue: zoneHelperMock },
      ],
      parent,
    );

    const mapService = env.get(OlMapService);
    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(TestHelperHostComponent, {
      environmentInjector: env,
      hostElement: host,
    });
    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Map is not ready yet
    expect(createControl).not.toHaveBeenCalled();
    expect(mapMock.addControl).not.toHaveBeenCalled();

    // Map initializes later -> onReady callback fires and attaches the control
    mapService.setMap({
      ...mapMock,
      getView: () => null,
    } as unknown as OLMap);

    expect(createControl).toHaveBeenCalledTimes(1);
    expect(mapMock.addControl).toHaveBeenCalledWith(control);

    componentRef.destroy();
    expect(mapMock.removeControl).toHaveBeenCalledWith(control);
  });

  it('cancels pending onReady registration if component is destroyed before map initializes', async () => {
    const createControl = vi.fn(() => new Control({ element: document.createElement('div') }));
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        OlMapService,
        {
          provide: TEST_MAP_SERVICE,
          useExisting: OlMapService,
        },
        { provide: TEST_CONTROL_FACTORY, useValue: createControl },
        { provide: OlZoneHelper, useValue: zoneHelperMock },
      ],
      parent,
    );

    const mapService = env.get(OlMapService);
    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(TestHelperHostComponent, {
      environmentInjector: env,
      hostElement: host,
    });
    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Destroy before mapService.setMap() is ever called
    componentRef.destroy();

    mapService.setMap({
      ...mapMock,
      getView: () => null,
    } as unknown as OLMap);

    expect(createControl).not.toHaveBeenCalled();
    expect(mapMock.addControl).not.toHaveBeenCalled();
  });

  it('prefers nearest OlMapService over ROTATE_CONTROL_MAP_SERVICE in OlRotateControlComponent', async () => {
    const fallbackMapMock = {
      addControl: vi.fn(),
      removeControl: vi.fn(),
    };
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        {
          provide: OlMapService,
          useValue: {
            getMap: () => mapMock as unknown as OLMap,
            onReady: (cb: (map: OLMap) => void) => {
              cb(mapMock as unknown as OLMap);
              return () => {};
            },
          },
        },
        {
          provide: ROTATE_CONTROL_MAP_SERVICE,
          useValue: {
            getMap: () => fallbackMapMock as unknown as OLMap,
            onReady: (cb: (map: OLMap) => void) => {
              cb(fallbackMapMock as unknown as OLMap);
              return () => {};
            },
          },
        },
        { provide: OlZoneHelper, useValue: zoneHelperMock },
      ],
      parent,
    );

    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(OlRotateControlComponent, {
      environmentInjector: env,
      hostElement: host,
    });
    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mapMock.addControl).toHaveBeenCalledTimes(1);
    expect(fallbackMapMock.addControl).not.toHaveBeenCalled();

    componentRef.destroy();
    expect(mapMock.removeControl).toHaveBeenCalledTimes(1);
    expect(fallbackMapMock.removeControl).not.toHaveBeenCalled();
  });
});
