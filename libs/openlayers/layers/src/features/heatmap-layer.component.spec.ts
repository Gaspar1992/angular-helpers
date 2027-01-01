import { describe, it, expect, vi, beforeEach } from 'vitest';
import { signal } from '@angular/core';
import { render } from '@angular-helpers/testing';
import type OLMap from 'ol/Map';
import type BaseLayer from 'ol/layer/Base';
import type HeatmapLayer from 'ol/layer/Heatmap';
import type Point from 'ol/geom/Point';
import type OLFeature from 'ol/Feature';
import { OlHeatmapLayerComponent } from './heatmap-layer.component';
import { OlLayerService } from '../services/layer.service';
import { OlMapService, OlZoneHelper, type Feature } from '@angular-helpers/openlayers/core';

describe('OlHeatmapLayerComponent', () => {
  let layerServiceMock: any;
  let mapServiceMock: any;

  beforeEach(() => {
    layerServiceMock = {
      addLayer: vi.fn(),
      getLayer: vi.fn().mockReturnValue({}),
      updateFeatures: vi.fn(),
      setOpacity: vi.fn(),
      setVisibility: vi.fn(),
      setZIndex: vi.fn(),
      setHeatmapProperties: vi.fn(),
      removeLayer: vi.fn(),
    };

    mapServiceMock = {
      resolution: vi.fn().mockReturnValue(2),
    };
  });

  it('initializes heatmap layer with pixel-based blur and radius', async () => {
    const { component } = await render(OlHeatmapLayerComponent, {
      providers: [
        { provide: OlLayerService, useValue: layerServiceMock },
        { provide: OlMapService, useValue: mapServiceMock },
      ],
      inputs: {
        id: 'heat-layer-1',
        features: [],
        blur: 15,
        radius: 8,
        radiusUnit: 'pixels',
        zIndex: 3,
        opacity: 0.8,
        visible: true,
      },
    });

    expect(component).toBeTruthy();
    expect(layerServiceMock.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'heat-layer-1',
        type: 'heatmap',
        blur: 15,
        radius: 8,
        zIndex: 3,
        opacity: 0.8,
      }),
    );
  });

  it('computes meter-based scaled blur and radius using map resolution', async () => {
    await render(OlHeatmapLayerComponent, {
      providers: [
        { provide: OlLayerService, useValue: layerServiceMock },
        { provide: OlMapService, useValue: mapServiceMock },
      ],
      inputs: {
        id: 'heat-meter',
        radius: 20,
        blur: 10,
        radiusUnit: 'meters',
      },
    });

    // With resolution = 2, radius 20/2 = 10, blur 10/2 = 5
    expect(layerServiceMock.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'heat-meter',
        radius: 10,
        blur: 5,
      }),
    );
  });

  it('guards meter-based scaled blur and radius when resolution is zero, negative, or non-finite', async () => {
    const resolutionSig = signal<number>(0);
    mapServiceMock = { resolution: resolutionSig };

    const { fixture } = await render(OlHeatmapLayerComponent, {
      providers: [
        { provide: OlLayerService, useValue: layerServiceMock },
        { provide: OlMapService, useValue: mapServiceMock },
      ],
      inputs: {
        id: 'heat-guard',
        radius: 24,
        blur: 12,
        radiusUnit: 'meters',
      },
    });

    expect(layerServiceMock.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'heat-guard',
        radius: 24,
        blur: 12,
      }),
    );

    for (const invalidRes of [-5, Number.NaN, Number.POSITIVE_INFINITY]) {
      resolutionSig.set(invalidRes);
      fixture.detectChanges();
      expect(layerServiceMock.setHeatmapProperties).toHaveBeenLastCalledWith(
        'heat-guard',
        expect.objectContaining({
          radius: 24,
          blur: 12,
        }),
      );
    }

    resolutionSig.set(4);
    fixture.detectChanges();
    expect(layerServiceMock.setHeatmapProperties).toHaveBeenLastCalledWith(
      'heat-guard',
      expect.objectContaining({
        radius: 6,
        blur: 3,
      }),
    );
  });

  it('reacts to feature updates and property changes, cleans up on destroy', async () => {
    const { fixture } = await render(OlHeatmapLayerComponent, {
      providers: [
        { provide: OlLayerService, useValue: layerServiceMock },
        { provide: OlMapService, useValue: mapServiceMock },
      ],
      inputs: {
        id: 'heat-dyn',
        features: [],
        blur: 15,
        radius: 8,
      },
    });

    const newFeatures: Feature[] = [{ id: 'f1', geometry: { type: 'Point', coordinates: [1, 2] } }];
    fixture.componentRef.setInput('features', newFeatures);
    fixture.detectChanges();
    expect(layerServiceMock.updateFeatures).toHaveBeenCalledWith('heat-dyn', newFeatures);

    fixture.componentRef.setInput('opacity', 0.6);
    fixture.detectChanges();
    expect(layerServiceMock.setOpacity).toHaveBeenCalledWith('heat-dyn', 0.6);

    fixture.componentRef.setInput('visible', false);
    fixture.detectChanges();
    expect(layerServiceMock.setVisibility).toHaveBeenCalledWith('heat-dyn', false);

    fixture.destroy();
    expect(layerServiceMock.removeLayer).toHaveBeenCalledWith('heat-dyn');
  });

  describe('integration with real OlLayerService and ol/layer/Heatmap', () => {
    const waitForLayerMount = async (service: OlLayerService, id: string): Promise<void> => {
      await vi.waitFor(() => {
        expect(service.hasLayer(id)).toBe(true);
      });
    };

    const createRealMapStub = (projectionCode = 'EPSG:3857'): OLMap => {
      const layers: BaseLayer[] = [];
      return {
        addLayer: vi.fn((l: BaseLayer) => layers.push(l)),
        removeLayer: vi.fn((l: BaseLayer) => {
          const idx = layers.indexOf(l);
          if (idx >= 0) layers.splice(idx, 1);
        }),
        getLayers: () => layers,
        getView: () => ({
          getProjection: () => ({ getCode: () => projectionCode }),
        }),
      } as unknown as OLMap;
    };

    it('syncs features across async mount, updates typed weights without TypeError, and respects custom projection', async () => {
      const map = createRealMapStub('EPSG:4326');
      const resolutionSig = signal<number>(0);

      const { fixture } = await render(OlHeatmapLayerComponent, {
        providers: [
          OlLayerService,
          {
            provide: OlMapService,
            useValue: {
              getMap: () => map,
              onReady: (cb: (m: OLMap) => void) => cb(map),
              resolution: resolutionSig,
            },
          },
          {
            provide: OlZoneHelper,
            useValue: {
              runOutsideAngular: <T>(fn: () => T) => fn(),
              runInsideAngular: <T>(fn: () => T) => fn(),
            },
          },
        ],
        inputs: {
          id: 'heat-real',
          features: [
            {
              id: 'initial',
              geometry: { type: 'Point', coordinates: [-3.7, 40.4] },
              properties: { intensity: 0.4, weight: 0.25 },
            },
          ],
          radius: 16,
          blur: 8,
          radiusUnit: 'meters',
          weight: 'intensity',
        },
      });

      const layerService = fixture.debugElement.injector.get(OlLayerService);

      // Update features immediately while async chunk load is pending
      const pendingFeatures: Feature[] = [
        {
          id: 'pending-pt',
          geometry: { type: 'Point', coordinates: [2.35, 48.85] },
          properties: { intensity: 0.8, weight: 0.3 },
        },
      ];
      fixture.componentRef.setInput('features', pendingFeatures);
      fixture.detectChanges();

      await waitForLayerMount(layerService, 'heat-real');
      const layer = layerService.getLayer('heat-real') as HeatmapLayer;
      expect(layer).toBeTruthy();

      // Guarded resolution=0 should produce finite fallback radius & blur
      expect(layer.getRadius()).toBe(16);
      expect(layer.getBlur()).toBe(8);

      // Pending feature update should have mounted accurately in EPSG:4326
      const source = layer.getSource()!;
      expect(source.getFeatures()).toHaveLength(1);
      const mountedFeature = source.getFeatureById('pending-pt')!;
      expect(mountedFeature).toBeTruthy();
      expect((mountedFeature.getGeometry() as Point).getCoordinates()).toEqual([2.35, 48.85]);

      const weightDelegate = (layer as unknown as { weight_: (f: OLFeature) => number }).weight_;
      expect(weightDelegate(mountedFeature)).toBeCloseTo(0.8);

      // Dynamically switch weight to typed callback receiving wrapper Feature
      fixture.componentRef.setInput(
        'weight',
        (f: Feature) => Number(f.properties?.['intensity'] ?? 0) * 0.5,
      );
      fixture.detectChanges();
      expect(weightDelegate(mountedFeature)).toBeCloseTo(0.4);

      // Dynamically switch weight to undefined -> falls back to 'weight' property
      fixture.componentRef.setInput('weight', undefined);
      fixture.detectChanges();
      expect(weightDelegate(mountedFeature)).toBeCloseTo(0.3);

      // Update features after mount
      const postMountFeatures: Feature[] = [
        ...pendingFeatures,
        {
          id: 'post-pt',
          geometry: { type: 'Point', coordinates: [13.4, 52.52] },
          properties: { weight: 0.9 },
        },
      ];
      fixture.componentRef.setInput('features', postMountFeatures);
      fixture.detectChanges();
      expect(source.getFeatures()).toHaveLength(2);
      const postFeature = source.getFeatureById('post-pt')!;
      expect(postFeature).toBeTruthy();
      expect((postFeature.getGeometry() as Point).getCoordinates()).toEqual([13.4, 52.52]);

      // Positive resolution scales meter radius/blur accurately
      resolutionSig.set(2);
      fixture.detectChanges();
      expect(layer.getRadius()).toBe(8);
      expect(layer.getBlur()).toBe(4);

      fixture.destroy();
      expect(layerService.hasLayer('heat-real')).toBe(false);
    });
  });
});
