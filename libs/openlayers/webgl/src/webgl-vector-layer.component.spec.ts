import '@angular/compiler';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import VectorSource from 'ol/source/Vector';
import WebGLVectorLayer from 'ol/layer/WebGLVector';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { OlWebGLVectorLayerComponent } from './webgl-vector-layer.component';

const passthroughZone = {
  runOutsideAngular: <T>(f: () => T) => f(),
  runInsideAngular: <T>(f: () => T) => f(),
};

describe('OlWebGLVectorLayerComponent (@angular-helpers/openlayers/webgl)', () => {
  let mapMock: {
    addLayer: ReturnType<typeof vi.fn>;
    removeLayer: ReturnType<typeof vi.fn>;
    getView: () => { getProjection: () => { getCode: () => string } };
  };
  let mapServiceMock: {
    getMap: () => typeof mapMock;
    onReady: (cb: (m: typeof mapMock) => void) => void;
  };

  beforeEach(() => {
    mapMock = {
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
      onReady: (cb) => cb(mapMock),
    };

    TestBed.configureTestingModule({
      imports: [OlWebGLVectorLayerComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: OlMapService, useValue: mapServiceMock },
        { provide: OlZoneHelper, useValue: passthroughZone },
      ],
    });
  });

  it('creates a WebGLVectorLayer, syncs features, updates variables/props, and disposes on destroy', () => {
    const fixture = TestBed.createComponent(OlWebGLVectorLayerComponent);
    fixture.componentRef.setInput('id', 'webgl-entry-layer');
    fixture.componentRef.setInput('flatStyle', {
      'circle-radius': ['var', 'radius'],
      'circle-fill-color': 'red',
    });
    fixture.componentRef.setInput('variables', { radius: 6 });
    fixture.componentRef.setInput('features', [
      { id: 'p1', geometry: { type: 'Point', coordinates: [-3.7, 40.4] }, properties: { n: 1 } },
    ]);
    fixture.componentRef.setInput('visible', true);
    fixture.componentRef.setInput('opacity', 0.8);
    fixture.componentRef.setInput('zIndex', 4);
    fixture.detectChanges();
    TestBed.flushEffects();

    expect(mapMock.addLayer).toHaveBeenCalledOnce();
    const layer = mapMock.addLayer.mock.calls[0][0] as WebGLVectorLayer;
    expect(layer).toBeInstanceOf(WebGLVectorLayer);
    expect(layer.getSource()).toBeInstanceOf(VectorSource);

    const updateVarsSpy = vi.spyOn(WebGLVectorLayer.prototype, 'updateStyleVariables');
    fixture.componentInstance.updateVariables({ radius: 10 });
    expect(updateVarsSpy).toHaveBeenCalledWith({ radius: 10 });

    const setStyleSpy = vi.spyOn(layer, 'setStyle');
    const updatedStyle = { 'circle-radius': 12, 'circle-fill-color': 'blue' };
    fixture.componentRef.setInput('flatStyle', updatedStyle);
    fixture.componentRef.setInput('visible', false);
    fixture.componentRef.setInput('opacity', 0.5);
    fixture.componentRef.setInput('zIndex', 9);
    fixture.detectChanges();
    TestBed.flushEffects();

    expect(setStyleSpy).toHaveBeenCalledWith(updatedStyle);
    expect(layer.getVisible()).toBe(false);
    expect(layer.getOpacity()).toBe(0.5);
    expect(layer.getZIndex()).toBe(9);

    const sourceClearSpy = vi.spyOn(VectorSource.prototype, 'clear');
    const sourceDisposeSpy = vi.spyOn(VectorSource.prototype, 'dispose');
    const layerDisposeSpy = vi.spyOn(WebGLVectorLayer.prototype, 'dispose');

    fixture.destroy();

    expect(mapMock.removeLayer).toHaveBeenCalledOnce();
    expect(sourceClearSpy).toHaveBeenCalledWith(true);
    expect(sourceDisposeSpy).toHaveBeenCalledOnce();
    expect(layerDisposeSpy).toHaveBeenCalledOnce();
  });

  it('resolves string URL source input into resolvedSourceConfig', () => {
    const fixture = TestBed.createComponent(OlWebGLVectorLayerComponent);
    fixture.componentRef.setInput('id', 'webgl-url-layer');
    fixture.componentRef.setInput('source', 'https://example.com/points.geojson');
    fixture.detectChanges();

    expect(fixture.componentInstance.resolvedSourceConfig().url).toBe(
      'https://example.com/points.geojson',
    );

    fixture.destroy();
  });
});
