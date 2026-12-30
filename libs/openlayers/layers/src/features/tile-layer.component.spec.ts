import { describe, it, expect, vi, beforeEach } from 'vitest';
import type BaseLayer from 'ol/layer/Base';
import type OLMap from 'ol/Map';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { render } from '@angular-helpers/testing';
import { OlTileLayerComponent } from './tile-layer.component';
import { OlLayerService } from '../services/layer.service';

describe('OlTileLayerComponent', () => {
  let layerServiceMock: any;

  beforeEach(() => {
    layerServiceMock = {
      addLayer: vi.fn(),
      updateTileLayerSource: vi.fn(),
      setOpacity: vi.fn(),
      setVisibility: vi.fn(),
      setZIndex: vi.fn(),
      removeLayer: vi.fn(),
    };
  });

  it('initializes tile layer and registers with layerService', async () => {
    const { component } = await render(OlTileLayerComponent, {
      providers: [{ provide: OlLayerService, useValue: layerServiceMock }],
      inputs: {
        id: 'osm-layer',
        source: 'osm',
        zIndex: 1,
        opacity: 0.9,
        visible: true,
      },
    });

    expect(component).toBeTruthy();
    expect(layerServiceMock.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'osm-layer',
        type: 'tile',
        zIndex: 1,
        opacity: 0.9,
        visible: true,
      }),
    );
    expect(layerServiceMock.updateTileLayerSource).not.toHaveBeenCalled();
  });

  it('updates opacity, visibility, and zIndex via effects and cleans up on destroy', async () => {
    const { fixture } = await render(OlTileLayerComponent, {
      providers: [{ provide: OlLayerService, useValue: layerServiceMock }],
      inputs: {
        id: 'tile-dyn',
        source: 'xyz',
        url: 'https://tiles.example.com/{z}/{x}/{y}.png',
        zIndex: 0,
        opacity: 1,
        visible: true,
      },
    });

    fixture.componentRef.setInput('opacity', 0.5);
    fixture.detectChanges();
    expect(layerServiceMock.setOpacity).toHaveBeenCalledWith('tile-dyn', 0.5);

    fixture.componentRef.setInput('visible', false);
    fixture.detectChanges();
    expect(layerServiceMock.setVisibility).toHaveBeenCalledWith('tile-dyn', false);

    fixture.componentRef.setInput('zIndex', 4);
    fixture.detectChanges();
    expect(layerServiceMock.setZIndex).toHaveBeenCalledWith('tile-dyn', 4);

    fixture.destroy();
    expect(layerServiceMock.removeLayer).toHaveBeenCalledWith('tile-dyn');
  });

  it('calls updateTileLayerSource when params, url, attributions, or source change without removing or re-adding the layer', async () => {
    const { fixture } = await render(OlTileLayerComponent, {
      providers: [{ provide: OlLayerService, useValue: layerServiceMock }],
      inputs: {
        id: 'wms-layer',
        source: 'wms',
        url: 'https://wms.example.com/service',
        params: { LAYERS: 'base', TIME: '2026-01-01' },
        attributions: 'Initial Attribution',
      },
    });

    layerServiceMock.addLayer.mockClear();
    layerServiceMock.removeLayer.mockClear();
    layerServiceMock.updateTileLayerSource.mockClear();

    fixture.componentRef.setInput('params', { LAYERS: 'base', TIME: '2026-01-02' });
    fixture.detectChanges();
    expect(layerServiceMock.updateTileLayerSource).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.updateTileLayerSource).toHaveBeenLastCalledWith('wms-layer', {
      type: 'wms',
      url: 'https://wms.example.com/service',
      attributions: 'Initial Attribution',
      params: { LAYERS: 'base', TIME: '2026-01-02' },
    });

    fixture.componentRef.setInput('url', 'https://wms2.example.com/service');
    fixture.detectChanges();
    expect(layerServiceMock.updateTileLayerSource).toHaveBeenCalledTimes(2);
    expect(layerServiceMock.updateTileLayerSource).toHaveBeenLastCalledWith('wms-layer', {
      type: 'wms',
      url: 'https://wms2.example.com/service',
      attributions: 'Initial Attribution',
      params: { LAYERS: 'base', TIME: '2026-01-02' },
    });

    fixture.componentRef.setInput('attributions', 'Updated Attribution');
    fixture.detectChanges();
    expect(layerServiceMock.updateTileLayerSource).toHaveBeenCalledTimes(3);
    expect(layerServiceMock.updateTileLayerSource).toHaveBeenLastCalledWith('wms-layer', {
      type: 'wms',
      url: 'https://wms2.example.com/service',
      attributions: 'Updated Attribution',
      params: { LAYERS: 'base', TIME: '2026-01-02' },
    });

    fixture.componentRef.setInput('source', 'xyz');
    fixture.detectChanges();
    expect(layerServiceMock.updateTileLayerSource).toHaveBeenCalledTimes(4);
    expect(layerServiceMock.updateTileLayerSource).toHaveBeenLastCalledWith('wms-layer', {
      type: 'xyz',
      url: 'https://wms2.example.com/service',
      attributions: 'Updated Attribution',
      params: { LAYERS: 'base', TIME: '2026-01-02' },
    });

    expect(layerServiceMock.removeLayer).not.toHaveBeenCalled();
    expect(layerServiceMock.addLayer).not.toHaveBeenCalled();
  });

  it('removes the previous id and registers the new id when id changes, and removes tracked id on destroy', async () => {
    const { fixture } = await render(OlTileLayerComponent, {
      providers: [{ provide: OlLayerService, useValue: layerServiceMock }],
      inputs: {
        id: 'tile-v1',
        source: 'osm',
      },
    });

    layerServiceMock.addLayer.mockClear();
    layerServiceMock.removeLayer.mockClear();
    layerServiceMock.updateTileLayerSource.mockClear();

    fixture.componentRef.setInput('id', 'tile-v2');
    fixture.detectChanges();

    expect(layerServiceMock.removeLayer).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.removeLayer).toHaveBeenCalledWith('tile-v1');
    expect(layerServiceMock.addLayer).toHaveBeenCalledTimes(1);
    expect(layerServiceMock.addLayer).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'tile-v2', type: 'tile' }),
    );
    expect(layerServiceMock.updateTileLayerSource).not.toHaveBeenCalled();

    // Subsequent opacity change should not re-trigger source/id effect
    fixture.componentRef.setInput('opacity', 0.4);
    fixture.detectChanges();
    expect(layerServiceMock.updateTileLayerSource).not.toHaveBeenCalled();

    fixture.destroy();
    expect(layerServiceMock.removeLayer).toHaveBeenCalledTimes(2);
    expect(layerServiceMock.removeLayer).toHaveBeenLastCalledWith('tile-v2');
  });

  it('leaves exactly one active layer in layerCache and OLMap when id changes with real OlLayerService', async () => {
    const mapLayers: BaseLayer[] = [];
    const mockMap = {
      addLayer: vi.fn((l: BaseLayer) => mapLayers.push(l)),
      removeLayer: vi.fn((l: BaseLayer) => {
        const idx = mapLayers.indexOf(l);
        if (idx >= 0) mapLayers.splice(idx, 1);
      }),
      getLayers: () => mapLayers,
    } as unknown as OLMap;

    const { fixture } = await render(OlTileLayerComponent, {
      providers: [
        OlLayerService,
        {
          provide: OlMapService,
          useValue: {
            getMap: () => mockMap,
            onReady: (cb: (m: OLMap) => void) => cb(mockMap),
          },
        },
        {
          provide: OlZoneHelper,
          useValue: {
            runOutsideAngular: <T>(f: () => T) => f(),
            runInsideAngular: <T>(f: () => T) => f(),
          },
        },
      ],
      inputs: {
        id: 'basemap-a',
        source: 'osm',
      },
    });

    const layerService = fixture.debugElement.injector.get(OlLayerService);
    expect(layerService.hasLayer('basemap-a')).toBe(true);
    expect(layerService.layers()).toHaveLength(1);
    expect(mapLayers).toHaveLength(1);

    fixture.componentRef.setInput('id', 'basemap-b');
    fixture.detectChanges();

    expect(layerService.hasLayer('basemap-a')).toBe(false);
    expect(layerService.hasLayer('basemap-b')).toBe(true);
    expect(layerService.layers().map((l) => l.id)).toEqual(['basemap-b']);
    expect(mapLayers).toHaveLength(1);

    fixture.destroy();
    expect(layerService.hasLayer('basemap-b')).toBe(false);
    expect(layerService.layers()).toHaveLength(0);
    expect(mapLayers).toHaveLength(0);
  });
});
