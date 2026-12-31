import { describe, it, expect, vi, beforeEach } from 'vitest';
import type BaseLayer from 'ol/layer/Base';
import type ImageLayer from 'ol/layer/Image';
import ImageStatic from 'ol/source/ImageStatic';
import ImageWMS from 'ol/source/ImageWMS';
import type OLMap from 'ol/Map';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { render } from '@angular-helpers/testing';
import { OlImageLayerComponent } from './image-layer.component';
import { OlLayerService } from '../services/layer.service';

describe('OlImageLayerComponent', () => {
  let layerServiceMock: {
    addLayer: ReturnType<typeof vi.fn>;
    updateImageLayerSource: ReturnType<typeof vi.fn>;
    setOpacity: ReturnType<typeof vi.fn>;
    setVisibility: ReturnType<typeof vi.fn>;
    setZIndex: ReturnType<typeof vi.fn>;
    removeLayer: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    layerServiceMock = {
      addLayer: vi.fn(),
      updateImageLayerSource: vi.fn(),
      setOpacity: vi.fn(),
      setVisibility: vi.fn(),
      setZIndex: vi.fn(),
      removeLayer: vi.fn(),
    };
  });

  it('adds image layer on render and removes on destroy', async () => {
    const { component, fixture } = await render(OlImageLayerComponent, {
      providers: [{ provide: OlLayerService, useValue: layerServiceMock }],
      inputs: {
        id: 'wms-img',
        sourceType: 'wms',
        url: 'https://wms.example.com',
        zIndex: 2,
        opacity: 0.75,
        visible: true,
      },
    });

    expect(component).toBeTruthy();
    expect(layerServiceMock.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'wms-img',
        type: 'image',
        zIndex: 2,
        opacity: 0.75,
        visible: true,
      }),
    );
    expect(layerServiceMock.updateImageLayerSource).not.toHaveBeenCalled();

    fixture.destroy();
    expect(layerServiceMock.removeLayer).toHaveBeenCalledWith('wms-img');
  });

  it('updates opacity, visibility, zIndex, and source inputs reactively via effects', async () => {
    const { fixture } = await render(OlImageLayerComponent, {
      providers: [{ provide: OlLayerService, useValue: layerServiceMock }],
      inputs: {
        id: 'radar',
        sourceType: 'wms',
        url: 'https://wms.example.com/radar',
        params: { LAYERS: 'precip', TIME: '2026-01-01' },
        zIndex: 1,
        opacity: 1,
        visible: true,
      },
    });

    layerServiceMock.addLayer.mockClear();
    layerServiceMock.removeLayer.mockClear();
    layerServiceMock.updateImageLayerSource.mockClear();

    fixture.componentRef.setInput('opacity', 0.4);
    fixture.detectChanges();
    expect(layerServiceMock.setOpacity).toHaveBeenCalledWith('radar', 0.4);

    fixture.componentRef.setInput('visible', false);
    fixture.detectChanges();
    expect(layerServiceMock.setVisibility).toHaveBeenCalledWith('radar', false);

    fixture.componentRef.setInput('zIndex', 8);
    fixture.detectChanges();
    expect(layerServiceMock.setZIndex).toHaveBeenCalledWith('radar', 8);

    fixture.componentRef.setInput('params', { LAYERS: 'precip', TIME: '2026-01-02' });
    fixture.detectChanges();
    expect(layerServiceMock.updateImageLayerSource).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.updateImageLayerSource).toHaveBeenLastCalledWith('radar', {
      type: 'wms',
      url: 'https://wms.example.com/radar',
      params: { LAYERS: 'precip', TIME: '2026-01-02' },
      imageExtent: undefined,
    });

    fixture.componentRef.setInput('url', 'https://wms2.example.com/radar');
    fixture.detectChanges();
    expect(layerServiceMock.updateImageLayerSource).toHaveBeenCalledTimes(2);

    fixture.componentRef.setInput('sourceType', 'static');
    fixture.componentRef.setInput('imageExtent', [0, 0, 100, 100]);
    fixture.detectChanges();
    expect(layerServiceMock.updateImageLayerSource).toHaveBeenCalledTimes(3);
    expect(layerServiceMock.updateImageLayerSource).toHaveBeenLastCalledWith('radar', {
      type: 'static',
      url: 'https://wms2.example.com/radar',
      params: { LAYERS: 'precip', TIME: '2026-01-02' },
      imageExtent: [0, 0, 100, 100],
    });

    expect(layerServiceMock.removeLayer).not.toHaveBeenCalled();
    expect(layerServiceMock.addLayer).not.toHaveBeenCalled();

    fixture.destroy();
  });

  it('removes previous id and registers new id when id changes, and applies updates both before and after map readiness with real OlLayerService', async () => {
    const mapLayers: BaseLayer[] = [];
    const mockMap = {
      addLayer: vi.fn((l: BaseLayer) => mapLayers.push(l)),
      removeLayer: vi.fn((l: BaseLayer) => {
        const idx = mapLayers.indexOf(l);
        if (idx >= 0) mapLayers.splice(idx, 1);
      }),
      getView: () => ({
        getCenter: () => [0, 0],
        getZoom: () => 2,
        getRotation: () => 0,
        getResolution: () => 1,
      }),
    } as unknown as OLMap;

    const { fixture } = await render(OlImageLayerComponent, {
      providers: [
        OlMapService,
        OlLayerService,
        {
          provide: OlZoneHelper,
          useValue: {
            runOutsideAngular: <T>(f: () => T) => f(),
            runInsideAngular: <T>(f: () => T) => f(),
          },
        },
      ],
      inputs: {
        id: 'img-v1',
        sourceType: 'wms',
        url: 'https://wms.example.com/v1',
        params: { LAYERS: 'a' },
        opacity: 1,
        visible: true,
        zIndex: 1,
      },
    });

    const mapService = fixture.debugElement.injector.get(OlMapService);
    const layerService = fixture.debugElement.injector.get(OlLayerService);

    // Mutate inputs BEFORE map is ready
    fixture.componentRef.setInput('params', { LAYERS: 'b' });
    fixture.componentRef.setInput('opacity', 0.6);
    fixture.componentRef.setInput('visible', false);
    fixture.componentRef.setInput('zIndex', 5);
    fixture.detectChanges();

    expect(mapLayers).toHaveLength(0);

    // Map becomes ready -> pending updates are flushed onto the created ImageLayer
    mapService.setMap(mockMap);
    expect(mapLayers).toHaveLength(1);
    const layer = layerService.getLayer('img-v1') as ImageLayer<ImageWMS>;
    expect(layer.getOpacity()).toBe(0.6);
    expect(layer.getVisible()).toBe(false);
    expect(layer.getZIndex()).toBe(5);
    expect((layer.getSource() as ImageWMS).getParams()).toEqual({ LAYERS: 'b' });

    // Switch to static after map is ready
    fixture.componentRef.setInput('sourceType', 'static');
    fixture.componentRef.setInput('url', 'https://cdn.example.com/overlay.png');
    fixture.componentRef.setInput('imageExtent', [-10, -20, 10, 20]);
    fixture.detectChanges();

    const staticSource = layer.getSource() as unknown as ImageStatic;
    expect(staticSource).toBeInstanceOf(ImageStatic);
    expect(staticSource.getUrl()).toBe('https://cdn.example.com/overlay.png');
    expect(staticSource.getImageExtent()).toEqual([-10, -20, 10, 20]);

    // Change id -> old layer removed, new layer registered
    fixture.componentRef.setInput('id', 'img-v2');
    fixture.detectChanges();

    expect(layerService.hasLayer('img-v1')).toBe(false);
    expect(layerService.hasLayer('img-v2')).toBe(true);
    expect(mapLayers).toHaveLength(1);

    fixture.destroy();
    expect(layerService.hasLayer('img-v2')).toBe(false);
    expect(mapLayers).toHaveLength(0);
  });
});
