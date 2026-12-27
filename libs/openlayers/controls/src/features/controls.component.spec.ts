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
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlAttributionControlComponent } from './attribution-control.component';
import { OlFullscreenControlComponent } from './fullscreen-control.component';
import { OlRotateControlComponent, ROTATE_CONTROL_MAP_SERVICE } from './rotate-control.component';
import { OlScaleLineControlComponent } from './scale-line-control.component';
import { OlZoomControlComponent } from './zoom-control.component';
import { OlGeolocationControlComponent } from './geolocation-control.component';

import Attribution from 'ol/control/Attribution';
import FullScreen from 'ol/control/FullScreen';
import Rotate from 'ol/control/Rotate';
import ScaleLine from 'ol/control/ScaleLine';
import Zoom from 'ol/control/Zoom';
import Control from 'ol/control/Control';
import Geolocation from 'ol/Geolocation';
import Polygon from 'ol/geom/Polygon';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';

@Component({ selector: 'ol-controls-test-root', template: '' })
class RootComponent {}

let rootInjector: EnvironmentInjector | null = null;
const ensureRootInjector = async (): Promise<EnvironmentInjector> => {
  if (rootInjector) return rootInjector;
  const host = document.createElement('ol-controls-test-root');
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

describe('Map Control Components', () => {
  let mapMock: any;
  let mapServiceMock: any;

  beforeEach(() => {
    mapMock = {
      addControl: vi.fn(),
      removeControl: vi.fn(),
      addLayer: vi.fn(),
      removeLayer: vi.fn(),
      getView: () => ({
        getProjection: () => ({
          getCode: () => 'EPSG:3857',
        }),
      }),
    };
    mapServiceMock = {
      getMap: () => mapMock,
      onReady: (cb: any) => cb(mapMock),
    };
  });

  const runControlTest = async (componentClass: any, controlClass: any, inputs: any = {}) => {
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        { provide: OlMapService, useValue: mapServiceMock },
        { provide: ROTATE_CONTROL_MAP_SERVICE, useValue: mapServiceMock },
        { provide: OlZoneHelper, useValue: passthroughZone },
      ],
      parent,
    );

    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(componentClass, {
      environmentInjector: env,
      hostElement: host,
    });

    Object.keys(inputs).forEach((key) => {
      componentRef.setInput(key, inputs[key]);
    });

    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const disposeSpy = vi.spyOn(controlClass.prototype, 'dispose');

    componentRef.destroy();

    expect(mapMock.removeControl).toHaveBeenCalled();
    expect(disposeSpy).toHaveBeenCalledOnce();
  };

  it('OlAttributionControlComponent disposes of native control on destroy', async () => {
    await runControlTest(OlAttributionControlComponent, Attribution);
  });

  it('OlFullscreenControlComponent disposes of native control on destroy', async () => {
    await runControlTest(OlFullscreenControlComponent, FullScreen);
  });

  it('OlRotateControlComponent disposes of native control on destroy', async () => {
    await runControlTest(OlRotateControlComponent, Rotate);
  });

  it('OlScaleLineControlComponent disposes of native control on destroy', async () => {
    await runControlTest(OlScaleLineControlComponent, ScaleLine);
  });

  it('OlZoomControlComponent disposes of native control on destroy', async () => {
    await runControlTest(OlZoomControlComponent, Zoom);
  });

  it('OlGeolocationControlComponent disposes of all native resources on destroy', async () => {
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        { provide: OlMapService, useValue: mapServiceMock },
        { provide: OlZoneHelper, useValue: passthroughZone },
      ],
      parent,
    );

    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(OlGeolocationControlComponent, {
      environmentInjector: env,
      hostElement: host,
    });

    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const controlDisposeSpy = vi.spyOn(Control.prototype, 'dispose');
    const geolocationDisposeSpy = vi.spyOn(Geolocation.prototype, 'dispose');
    const layerDisposeSpy = vi.spyOn(VectorLayer.prototype, 'dispose');
    const sourceDisposeSpy = vi.spyOn(VectorSource.prototype, 'dispose');
    const sourceClearSpy = vi.spyOn(VectorSource.prototype, 'clear');

    componentRef.destroy();

    expect(mapMock.removeControl).toHaveBeenCalled();
    expect(mapMock.removeLayer).toHaveBeenCalled();
    expect(controlDisposeSpy).toHaveBeenCalledOnce();
    expect(geolocationDisposeSpy).toHaveBeenCalledOnce();
    expect(layerDisposeSpy).toHaveBeenCalledOnce();
    expect(sourceDisposeSpy).toHaveBeenCalledOnce();
    expect(sourceClearSpy).toHaveBeenCalledWith(true);
  });

  it('OlGeolocationControlComponent handles toggleTracking, position changes, and accuracyGeometry changes', async () => {
    const animateSpy = vi.fn();
    mapMock.getView = () => ({
      getProjection: () => ({
        getCode: () => 'EPSG:3857',
      }),
      animate: animateSpy,
    });

    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        { provide: OlMapService, useValue: mapServiceMock },
        { provide: OlZoneHelper, useValue: passthroughZone },
      ],
      parent,
    );

    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(OlGeolocationControlComponent, {
      environmentInjector: env,
      hostElement: host,
    });

    componentRef.setInput('position', 'bottom-left');
    const emittedStates: boolean[] = [];
    componentRef.instance.trackingChange.subscribe((state) => emittedStates.push(state));

    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const geolocation: Geolocation = (componentRef.instance as any).geolocation;
    const positionFeature = (componentRef.instance as any).positionFeature;
    const accuracyFeature = (componentRef.instance as any).accuracyFeature;

    // Trigger accuracyGeometry event with null and with a geometry
    vi.spyOn(geolocation, 'getAccuracyGeometry').mockReturnValue(null);
    geolocation.dispatchEvent('change:accuracyGeometry');
    expect(accuracyFeature.getGeometry()).toBeUndefined();

    const fakeGeom = new Polygon([
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    ]);
    vi.spyOn(geolocation, 'getAccuracyGeometry').mockReturnValue(fakeGeom);
    geolocation.dispatchEvent('change:accuracyGeometry');
    expect(accuracyFeature.getGeometry()).toBe(fakeGeom);

    // Position change when tracking is false
    vi.spyOn(geolocation, 'getPosition').mockReturnValue([10, 20]);
    geolocation.dispatchEvent('change:position');
    expect(positionFeature.getGeometry()).toBeDefined();
    expect(animateSpy).not.toHaveBeenCalled();

    // Toggle tracking ON when position is available -> animates view with zoom 15
    componentRef.instance.toggleTracking();
    expect(emittedStates).toEqual([true]);
    expect(animateSpy).toHaveBeenCalledWith({ center: [10, 20], zoom: 15, duration: 500 });

    // Position change when tracking is true -> animates view
    animateSpy.mockClear();
    vi.spyOn(geolocation, 'getPosition').mockReturnValue([30, 40]);
    geolocation.dispatchEvent('change:position');
    expect(animateSpy).toHaveBeenCalledWith({ center: [30, 40], duration: 500 });

    // Position change when coordinates are undefined
    animateSpy.mockClear();
    vi.spyOn(geolocation, 'getPosition').mockReturnValue(undefined);
    geolocation.dispatchEvent('change:position');
    expect(positionFeature.getGeometry()).toBeUndefined();
    expect(animateSpy).not.toHaveBeenCalled();

    // Toggle tracking OFF -> clears geometries
    componentRef.instance.toggleTracking();
    expect(emittedStates).toEqual([true, false]);
    expect(positionFeature.getGeometry()).toBeUndefined();
    expect(accuracyFeature.getGeometry()).toBeUndefined();

    // Toggle tracking ON when position is undefined -> does not animate
    componentRef.instance.toggleTracking();
    expect(animateSpy).not.toHaveBeenCalled();

    componentRef.destroy();
  });

  it('OlGeolocationControlComponent gracefully handles missing map', async () => {
    mapServiceMock.getMap = () => null;
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        { provide: OlMapService, useValue: mapServiceMock },
        { provide: OlZoneHelper, useValue: passthroughZone },
      ],
      parent,
    );

    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(OlGeolocationControlComponent, {
      environmentInjector: env,
      hostElement: host,
    });

    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(() => componentRef.instance.toggleTracking()).not.toThrow();
    expect(() => componentRef.destroy()).not.toThrow();
  });

  it('OlGeolocationControlComponent exposes accessible label, aria-pressed state, decorative SVG aria-hidden, and >=24px target size', async () => {
    const parent = await ensureRootInjector();
    const env = createEnvironmentInjector(
      [
        { provide: OlMapService, useValue: mapServiceMock },
        { provide: OlZoneHelper, useValue: passthroughZone },
      ],
      parent,
    );

    const appRef = parent.get(ApplicationRef);
    const host = document.createElement('div');
    document.body.appendChild(host);

    const componentRef = createComponent(OlGeolocationControlComponent, {
      environmentInjector: env,
      hostElement: host,
    });

    appRef.attachView(componentRef.hostView);
    componentRef.changeDetectorRef.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));

    const button = host.querySelector('button') as HTMLButtonElement;
    const svg = host.querySelector('svg.geolocation-icon');

    expect(button.getAttribute('aria-label')).toBe('Track location');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');

    const styles = ((OlGeolocationControlComponent as any).ɵcmp?.styles ?? [])
      .join('\n')
      .replaceAll('--%NS%', '--');
    expect(styles).toContain('min-width: 24px');
    expect(styles).toContain('min-height: 24px');
    expect(styles).toContain(':focus-visible');
    expect(styles).toContain('var(--ol-control-bg, rgba(255, 255, 255, 0.95))');
    expect(styles).toContain('var(--ol-control-color, #333333)');
    expect(styles).toContain('var(--ol-control-active-color, #1d4ed8)');
    expect(styles).toContain('var(--ol-control-shadow, 0 1px 4px rgba(0, 0, 0, 0.3))');
    expect(styles).toContain('var(--ol-control-focus-ring, #0b57d0)');

    // Verify >= 3:1 non-text contrast for default (#333333) and active (#1d4ed8) icons over dark #111111 tiles
    const toLinear = (c: number): number => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const luminance = ([r, g, b]: [number, number, number]): number =>
      0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
    const contrast = (a: [number, number, number], b: [number, number, number]): number => {
      const l1 = luminance(a);
      const l2 = luminance(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const darkTileSurface: [number, number, number] = [
      255 * 0.95 + 0x11 * 0.05,
      255 * 0.95 + 0x11 * 0.05,
      255 * 0.95 + 0x11 * 0.05,
    ];
    expect(contrast([0x33, 0x33, 0x33], darkTileSurface)).toBeGreaterThanOrEqual(3);
    expect(contrast([0x1d, 0x4e, 0xd8], darkTileSurface)).toBeGreaterThanOrEqual(3);

    componentRef.instance.toggleTracking();
    componentRef.changeDetectorRef.detectChanges();

    expect(button.getAttribute('aria-label')).toBe('Stop tracking location');
    expect(button.getAttribute('aria-pressed')).toBe('true');

    componentRef.destroy();
  });
});
