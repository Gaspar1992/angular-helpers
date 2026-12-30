import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, afterEach } from 'vitest';
import { OPENLAYERS_SUB_ENTRY_POINTS } from './public-api';
import { provideOpenLayers, OlMapService, type Feature } from '@angular-helpers/openlayers/core';
import { withControls, ROTATE_CONTROL_MAP_SERVICE } from '@angular-helpers/openlayers/controls';
import {
  withInteractions,
  withSelectInteraction,
  withDrawInteraction,
} from '@angular-helpers/openlayers/interactions';

describe('OpenLayers DX Hardening (T1)', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('withControls binds ROTATE_CONTROL_MAP_SERVICE to OlMapService', () => {
    TestBed.configureTestingModule({
      providers: [provideOpenLayers(withControls())],
    });

    const mapService = TestBed.inject(OlMapService);
    const rotateMapService = TestBed.inject(ROTATE_CONTROL_MAP_SERVICE);

    expect(rotateMapService).toBe(mapService);
  });

  it('withInteractions accepts OlFeature<"interactions"> helpers inside provideOpenLayers', () => {
    expect(() => {
      TestBed.configureTestingModule({
        providers: [
          provideOpenLayers(
            withInteractions(),
            withSelectInteraction('sel-1', { multi: true }),
            withDrawInteraction('draw-1', { type: 'Point' }),
          ),
        ],
      });
      TestBed.inject(OlMapService);
    }).not.toThrow();
  });

  it('Feature<P> supports strongly typed properties', () => {
    interface ParcelProps extends Record<string, unknown> {
      parcelId: string;
      areaSqM: number;
    }

    const feature: Feature<ParcelProps> = {
      id: 'p-1',
      geometry: { type: 'Point', coordinates: [0, 0] },
      properties: {
        parcelId: 'A-100',
        areaSqM: 420,
      },
    };

    expect(feature.properties?.parcelId).toBe('A-100');
    expect(feature.properties?.areaSqM).toBe(420);
  });

  it('OPENLAYERS_SUB_ENTRY_POINTS matches all secondary entry points in package.json', () => {
    const packageJsonPath = resolve(process.cwd(), 'libs/openlayers/package.json');
    const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as {
      name: string;
      exports: Record<string, string>;
    };

    const expectedSubEntryPoints = Object.keys(pkg.exports)
      .filter((key) => key !== '.')
      .map((key) => `${pkg.name}${key.slice(1)}`)
      .sort();

    expect([...OPENLAYERS_SUB_ENTRY_POINTS].sort()).toEqual(expectedSubEntryPoints);
    expect(OPENLAYERS_SUB_ENTRY_POINTS).toContain('@angular-helpers/openlayers/webgl');
  });
});
