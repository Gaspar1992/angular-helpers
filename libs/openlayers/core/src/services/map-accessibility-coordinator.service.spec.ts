import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createEnvironmentInjector, EnvironmentInjector, Injector } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OLMap from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import { Point } from 'ol/geom';
import type VectorLayer from 'ol/layer/Vector';
import type VectorSource from 'ol/source/Vector';
import {
  getArrowKeyDelta,
  matchesAccessibilityKey,
  OL_A11Y_FOCUS_STYLE,
  OL_A11Y_PRIORITY_DECLARATIVE_LAYER,
  OL_A11Y_PRIORITY_DECLARATIVE_MOVE,
  OL_A11Y_PRIORITY_INTERACTION,
  OL_ACCESSIBILITY_OVERLAY_FLAG,
  OlMapAccessibilityCoordinator,
} from './map-accessibility-coordinator.service';
import { OlZoneHelper } from './zone-helper.service';

function createMapHost(withLiveRegion = true) {
  const host = document.createElement('div');
  const container = document.createElement('div');
  container.className = 'ol-map-container';
  host.appendChild(container);

  let liveRegion: HTMLElement | null = null;
  if (withLiveRegion) {
    liveRegion = document.createElement('div');
    liveRegion.setAttribute('role', 'status');
    liveRegion.setAttribute('aria-live', 'polite');
    liveRegion.setAttribute('aria-atomic', 'true');
    liveRegion.setAttribute('data-ol-live-region', '');
    host.appendChild(liveRegion);
  }

  document.body.appendChild(host);

  const map = new OLMap({
    target: container,
    view: new View({ center: [0, 0], resolution: 1 }),
    layers: [],
    controls: [],
  });

  return {
    host,
    container,
    liveRegion,
    map,
    cleanup: () => {
      map.setTarget(undefined);
      map.dispose();
      host.remove();
    },
  };
}

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      results.push(...collectTsFiles(fullPath));
    } else if (
      entry.endsWith('.ts') &&
      !entry.endsWith('.spec.ts') &&
      !entry.endsWith('.bench.ts')
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('OlMapAccessibilityCoordinator', () => {
  let zoneHelper: {
    runOutsideAngular: ReturnType<typeof vi.fn>;
    runInsideAngular: ReturnType<typeof vi.fn>;
  };
  let envInjector: EnvironmentInjector;
  let coordinator: OlMapAccessibilityCoordinator;
  let harness: ReturnType<typeof createMapHost>;

  beforeEach(() => {
    zoneHelper = {
      runOutsideAngular: vi.fn(<T>(fn: () => T) => fn()),
      runInsideAngular: vi.fn(<T>(fn: () => T) => fn()),
    };
    const parent = Injector.create({ providers: [] }) as EnvironmentInjector;
    envInjector = createEnvironmentInjector(
      [{ provide: OlZoneHelper, useValue: zoneHelper }, OlMapAccessibilityCoordinator],
      parent,
    );
    coordinator = envInjector.get(OlMapAccessibilityCoordinator);
    harness = createMapHost();
  });

  afterEach(() => {
    coordinator.detachAll();
    envInjector.destroy();
    harness.cleanup();
    vi.restoreAllMocks();
  });

  it('dispatches keydown to highest-priority mode without falling through to lower-priority modes', () => {
    const layerSpy = vi.fn(() => true);
    const interactionSpy = vi.fn(() => false);
    const restoreOverlaySpy = vi.fn();

    const unregLayer = coordinator.registerMode({
      id: 'layer:markers',
      map: harness.map,
      priority: OL_A11Y_PRIORITY_DECLARATIVE_LAYER,
      onKeyDown: layerSpy,
      onRestoreOverlay: restoreOverlaySpy,
    });

    const unregInteraction = coordinator.registerMode({
      id: 'interaction:draw',
      map: harness.map,
      priority: OL_A11Y_PRIORITY_INTERACTION,
      onKeyDown: interactionSpy,
    });

    expect(coordinator.hasHigherPriorityMode(harness.map, OL_A11Y_PRIORITY_DECLARATIVE_LAYER)).toBe(
      true,
    );
    expect(coordinator.hasHigherPriorityMode(harness.map, OL_A11Y_PRIORITY_DECLARATIVE_MOVE)).toBe(
      true,
    );
    expect(coordinator.hasHigherPriorityMode(harness.map, OL_A11Y_PRIORITY_INTERACTION)).toBe(
      false,
    );

    harness.container.focus();
    const keyEvent = new KeyboardEvent('keydown', { key: ']', bubbles: true, cancelable: true });
    harness.container.dispatchEvent(keyEvent);

    // Active interaction took precedence; passive layer did NOT receive the event
    expect(interactionSpy).toHaveBeenCalledTimes(1);
    expect(layerSpy).not.toHaveBeenCalled();
    expect(keyEvent.defaultPrevented).toBe(false);

    // Detaching the interaction restores the declarative layer overlay and resumes layer key handling
    unregInteraction();
    expect(restoreOverlaySpy).toHaveBeenCalledTimes(1);
    expect(coordinator.hasHigherPriorityMode(harness.map, OL_A11Y_PRIORITY_DECLARATIVE_LAYER)).toBe(
      false,
    );

    const resumedEvent = new KeyboardEvent('keydown', {
      key: ']',
      bubbles: true,
      cancelable: true,
    });
    harness.container.dispatchEvent(resumedEvent);
    expect(layerSpy).toHaveBeenCalledTimes(1);
    expect(resumedEvent.defaultPrevented).toBe(true);

    unregLayer();
  });

  it('manages shared overlay layer lifecycle and deduplicates repeated live-region messages', () => {
    const unreg = coordinator.registerMode({
      id: 'layer:overlay-test',
      map: harness.map,
      priority: OL_A11Y_PRIORITY_DECLARATIVE_LAYER,
      onKeyDown: () => false,
    });

    const f = new Feature({ geometry: new Point([10, 20]) });
    f.setStyle(OL_A11Y_FOCUS_STYLE);
    coordinator.setOverlayFeatures(harness.map, [f]);

    const overlayLayers = harness.map
      .getLayers()
      .getArray()
      .filter((l) => l.get(OL_ACCESSIBILITY_OVERLAY_FLAG) === true) as VectorLayer<VectorSource>[];
    expect(overlayLayers).toHaveLength(1);
    expect(overlayLayers[0].getSource()?.getFeatures()).toHaveLength(1);

    coordinator.clearOverlay(harness.map);
    expect(overlayLayers[0].getSource()?.getFeatures()).toHaveLength(0);

    // Repeated live-region announcements mutate text with ZWSP for Safari VoiceOver
    coordinator.announce(harness.map, 'Marker focused');
    const first = harness.liveRegion?.textContent;
    expect(first).toBe('Marker focused');

    coordinator.announce(harness.map, 'Marker focused');
    const second = harness.liveRegion?.textContent;
    expect(second).not.toBe(first);
    expect(second?.replace(/\u200B/g, '')).toBe('Marker focused');

    // Unregistering last mode removes the overlay layer
    unreg();
    const remainingOverlayLayers = harness.map
      .getLayers()
      .getArray()
      .filter((l) => l.get(OL_ACCESSIBILITY_OVERLAY_FLAG) === true);
    expect(remainingOverlayLayers).toHaveLength(0);
  });

  it('computes rotation-aware arrow key deltas and matches custom or default keybindings', () => {
    expect(getArrowKeyDelta('ArrowRight', 10, 2, 0)).toEqual([20, 0]);
    expect(getArrowKeyDelta('ArrowLeft', 10, 2, 0)).toEqual([-20, 0]);
    expect(getArrowKeyDelta('ArrowUp', 10, 2, 0)).toEqual([0, 20]);
    expect(getArrowKeyDelta('ArrowDown', 10, 2, 0)).toEqual([0, -20]);
    expect(getArrowKeyDelta('Enter', 10, 2, 0)).toBeNull();

    const rotated = getArrowKeyDelta('ArrowRight', 10, 1, Math.PI / 2);
    expect(rotated?.[0]).toBeCloseTo(0, 6);
    expect(rotated?.[1]).toBeCloseTo(10, 6);

    expect(matchesAccessibilityKey(']', undefined, [']', 'ArrowRight'])).toBe(true);
    expect(matchesAccessibilityKey('n', ['n'], [']'])).toBe(true);
    expect(matchesAccessibilityKey(']', ['n'], [']'])).toBe(false);
  });

  it('maintains an acyclic dependency graph between core, layers, and interactions entry points', () => {
    const openlayersRoot = resolve(__dirname, '../../..');
    const coreFiles = collectTsFiles(join(openlayersRoot, 'core/src'));
    const layersFiles = collectTsFiles(join(openlayersRoot, 'layers/src'));
    const interactionsFiles = collectTsFiles(join(openlayersRoot, 'interactions/src'));

    // core must never import from layers or interactions
    for (const file of coreFiles) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toMatch(
        /from\s+['"]@angular-helpers\/openlayers\/(layers|interactions)['"]/,
      );
    }

    // layers must never import from interactions
    for (const file of layersFiles) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toMatch(/from\s+['"]@angular-helpers\/openlayers\/interactions['"]/);
    }

    // Sanity check that interactions still exists and imports core/layers cleanly
    expect(interactionsFiles.length).toBeGreaterThan(0);
  });
});
