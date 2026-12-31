import { describe, it, expect, vi, afterEach } from 'vitest';
import OLMap from 'ol/Map';
import { transform, transformExtent } from 'ol/proj';
import { OlMapComponent } from './map.component';
import { OlMapService } from '../services/map.service';
import { OlZoneHelper } from '../services/zone-helper.service';
import type { Extent } from '../models/types';
import proj4 from 'proj4';
import { register } from 'ol/proj/proj4';
import { render } from '@angular-helpers/testing';

// Register custom UTM projection for tests
proj4.defs(
  'EPSG:25830',
  '+proj=utm +zone=30 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs',
);
register(proj4);

describe('OlMapComponent custom projections', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('should initialize dynamic projection helper methods correctly', async () => {
    const result = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        projection: 'EPSG:3857',
        coordinateProjection: 'EPSG:4326',
      },
    });

    const projected = (result.component as any).getProjectedCoordinate([-58.3816, -34.6037]);
    expect(Math.abs(projected[0])).toBeGreaterThan(1000);

    const external = (result.component as any).getExternalCoordinate(projected);
    expect(external[0]).toBeCloseTo(-58.3816, 4);
  });

  it('should bypass projection conversions if coordinateProjection matches map projection', async () => {
    const result = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        projection: 'EPSG:25830',
        coordinateProjection: 'EPSG:25830',
      },
    });

    const projected = (result.component as any).getProjectedCoordinate([440263, 4474328]);
    expect(projected).toEqual([440263, 4474328]);

    const external = (result.component as any).getExternalCoordinate([440263, 4474328]);
    expect(external).toEqual([440263, 4474328]);
  });

  it('should sync coordinateProjection to OlMapService and convert service navigation and bounds', async () => {
    vi.spyOn(OLMap.prototype, 'getSize').mockReturnValue([800, 600]);

    const { component, fixture } = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        center: [-58.3816, -34.6037],
        zoom: 10,
        projection: 'EPSG:3857',
        coordinateProjection: 'EPSG:4326',
      },
    });

    const localService = fixture.debugElement.injector.get(OlMapService);
    const activeService = component.mapService;
    const map = activeService.getMap()!;
    const view = map.getView();

    expect(localService.getCoordinateProjection()).toBe('EPSG:4326');
    expect(activeService.getCoordinateProjection()).toBe('EPSG:4326');
    expect(activeService.center()[0]).toBeCloseTo(-58.3816, 3);
    expect(activeService.center()[1]).toBeCloseTo(-34.6037, 3);

    // setCenter converts EPSG:4326 -> EPSG:3857
    activeService.setCenter([2.17, 41.38]);
    const expected3857 = transform([2.17, 41.38], 'EPSG:4326', 'EPSG:3857');
    expect(view.getCenter()![0]).toBeCloseTo(expected3857[0], 1);
    expect(view.getCenter()![1]).toBeCloseTo(expected3857[1], 1);

    // getViewState and getExtent convert EPSG:3857 -> EPSG:4326
    const state = activeService.getViewState();
    expect(state.center[0]).toBeCloseTo(2.17, 3);
    expect(state.center[1]).toBeCloseTo(41.38, 3);
    expect(state.extent).toBeDefined();
    expect(state.extent).toEqual(component.getBounds());
    expect(state.extent).toEqual(activeService.getExtent());

    // fitExtent converts EPSG:4326 -> EPSG:3857
    vi.useFakeTimers();
    const fitSpy = vi.spyOn(view, 'fit');
    const extent4326: Extent = [-10, 35, 5, 45];
    activeService.fitExtent(extent4326, { maxZoom: 12 });
    vi.runAllTimers();
    expect(fitSpy).toHaveBeenCalledWith(transformExtent(extent4326, 'EPSG:4326', 'EPSG:3857'), {
      maxZoom: 12,
    });
  });

  it('should skip projection conversion in OlMapService when coordinateProjection matches custom projection', async () => {
    vi.spyOn(OLMap.prototype, 'getSize').mockReturnValue([800, 600]);

    const { component } = await render(OlMapComponent, {
      providers: [OlMapService, OlZoneHelper],
      inputs: {
        center: [440263, 4474328],
        zoom: 10,
        projection: 'EPSG:25830',
        coordinateProjection: 'EPSG:25830',
      },
    });

    const service = component.mapService;
    const view = service.getMap()!.getView();
    service.setCenter([445000, 4479000]);

    expect(view.getCenter()).toEqual([445000, 4479000]);
    expect(service.getViewState().center).toEqual([445000, 4479000]);
    expect(service.getExtent()).toEqual(component.getBounds());
  });
});
