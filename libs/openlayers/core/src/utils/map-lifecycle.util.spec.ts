import '@angular/compiler';
import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type OLMap from 'ol/Map';
import { OlMapService } from '../services/map.service';
import { OlZoneHelper } from '../services/zone-helper.service';
import { getMapViewProjection, onMapReady, type MapReadyService } from './map-lifecycle.util';

const passthroughZone = {
  runOutsideAngular: <T>(f: () => T) => f(),
  runInsideAngular: <T>(f: () => T) => f(),
};

const createMockMap = (projectionCode?: string): OLMap =>
  ({
    getView: () =>
      projectionCode
        ? {
            getProjection: () => ({
              getCode: () => projectionCode,
            }),
            getCenter: () => [0, 0],
            getZoom: () => 2,
            getRotation: () => 0,
            getResolution: () => 1,
          }
        : null,
  }) as unknown as OLMap;

describe('map-lifecycle.util', () => {
  describe('getMapViewProjection', () => {
    it('returns the active map view projection code when available', () => {
      const map = createMockMap('EPSG:4326');
      expect(getMapViewProjection(map)).toBe('EPSG:4326');
    });

    it('falls back to EPSG:3857 when map, view, or projection is missing', () => {
      expect(getMapViewProjection(null)).toBe('EPSG:3857');
      expect(getMapViewProjection(undefined)).toBe('EPSG:3857');
      expect(getMapViewProjection(createMockMap(undefined))).toBe('EPSG:3857');
      expect(getMapViewProjection({} as OLMap)).toBe('EPSG:3857');
    });

    it('supports a custom fallback projection', () => {
      expect(getMapViewProjection(null, 'EPSG:4326')).toBe('EPSG:4326');
    });
  });

  describe('onMapReady', () => {
    it('waits for OlMapService.setMap() and invokes onReady once, then calls onDestroy with the attached map', () => {
      const onReadySpy = vi.fn();
      const onDestroySpy = vi.fn();

      @Component({ selector: 'ol-test-deferred-ready', template: '' })
      class DeferredHostComponent {
        private mapService = inject(OlMapService);
        constructor() {
          onMapReady(this.mapService, onReadySpy, onDestroySpy);
        }
      }

      TestBed.configureTestingModule({
        imports: [DeferredHostComponent],
        providers: [OlMapService, { provide: OlZoneHelper, useValue: passthroughZone }],
      });

      const mapService = TestBed.inject(OlMapService);
      const fixture = TestBed.createComponent(DeferredHostComponent);
      fixture.detectChanges();
      TestBed.tick();

      expect(onReadySpy).not.toHaveBeenCalled();

      const map = createMockMap('EPSG:3857');
      mapService.setMap(map);

      expect(onReadySpy).toHaveBeenCalledTimes(1);
      expect(onReadySpy).toHaveBeenCalledWith(map);

      fixture.destroy();
      expect(onDestroySpy).toHaveBeenCalledTimes(1);
      expect(onDestroySpy).toHaveBeenCalledWith(map);
    });

    it('cancels subscription and never invokes onReady if destroyed before OlMapService.setMap()', () => {
      const onReadySpy = vi.fn();
      const onDestroySpy = vi.fn();

      @Component({ selector: 'ol-test-destroyed-before-ready', template: '' })
      class DestroyedEarlyComponent {
        private mapService = inject(OlMapService);
        constructor() {
          onMapReady(this.mapService, onReadySpy, onDestroySpy);
        }
      }

      TestBed.configureTestingModule({
        imports: [DestroyedEarlyComponent],
        providers: [OlMapService, { provide: OlZoneHelper, useValue: passthroughZone }],
      });

      const mapService = TestBed.inject(OlMapService);
      const fixture = TestBed.createComponent(DestroyedEarlyComponent);
      fixture.detectChanges();
      TestBed.tick();

      fixture.destroy();
      expect(onDestroySpy).toHaveBeenCalledWith(null);

      mapService.setMap(createMockMap('EPSG:3857'));
      expect(onReadySpy).not.toHaveBeenCalled();
    });

    it('falls back to getMap() when MapReadyService does not implement onReady', () => {
      const onReadySpy = vi.fn();
      const map = createMockMap('EPSG:3857');
      const minimalService: MapReadyService = {
        getMap: () => map,
      };

      @Component({ selector: 'ol-test-fallback-ready', template: '' })
      class FallbackComponent {
        constructor() {
          onMapReady(minimalService, onReadySpy);
        }
      }

      TestBed.configureTestingModule({
        imports: [FallbackComponent],
      });

      const fixture = TestBed.createComponent(FallbackComponent);
      fixture.detectChanges();
      TestBed.tick();

      expect(onReadySpy).toHaveBeenCalledOnce();
      expect(onReadySpy).toHaveBeenCalledWith(map);

      fixture.destroy();
    });

    it('invokes onReady immediately when getMap() returns a map even if setMap() was not called', () => {
      const onReadySpy = vi.fn();
      const map = createMockMap('EPSG:3857');

      @Component({ selector: 'ol-test-spied-getmap-ready', template: '' })
      class SpiedGetMapComponent {
        private mapService = inject(OlMapService);
        constructor() {
          onMapReady(this.mapService, onReadySpy);
        }
      }

      TestBed.configureTestingModule({
        imports: [SpiedGetMapComponent],
        providers: [OlMapService, { provide: OlZoneHelper, useValue: passthroughZone }],
      });

      const mapService = TestBed.inject(OlMapService);
      vi.spyOn(mapService, 'getMap').mockReturnValue(map);

      const fixture = TestBed.createComponent(SpiedGetMapComponent);
      fixture.detectChanges();
      TestBed.tick();

      expect(onReadySpy).toHaveBeenCalledOnce();
      expect(onReadySpy).toHaveBeenCalledWith(map);

      fixture.destroy();
    });
  });
});
