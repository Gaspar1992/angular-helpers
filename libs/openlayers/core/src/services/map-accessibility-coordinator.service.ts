// Shared map-level accessibility host coordinator for OpenLayers

import { DestroyRef, inject, Injectable } from '@angular/core';
import type OLMap from 'ol/Map';
import type Feature from 'ol/Feature';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style';
import { OlZoneHelper } from './zone-helper.service';

/** Layer property flag identifying the shared accessibility highlight overlay layer. */
export const OL_ACCESSIBILITY_OVERLAY_FLAG = '__ol_accessible_bridge_overlay__';

/** Priority for passive declarative vector layer keyboard navigation. */
export const OL_A11Y_PRIORITY_DECLARATIVE_LAYER = 10;

/** Priority for an active declarative vector layer move mode. */
export const OL_A11Y_PRIORITY_DECLARATIVE_MOVE = 20;

/** Priority for active map interaction tools (Select, Draw, Modify). */
export const OL_A11Y_PRIORITY_INTERACTION = 50;

/** High-contrast focus ring style for canvas-rendered focused features and vertices. */
export const OL_A11Y_FOCUS_STYLE = new Style({
  stroke: new Stroke({ color: '#2563eb', width: 3, lineDash: [6, 4] }),
  fill: new Fill({ color: 'rgba(37, 99, 235, 0.14)' }),
  image: new CircleStyle({
    radius: 10,
    fill: new Fill({ color: 'rgba(37, 99, 235, 0.25)' }),
    stroke: new Stroke({ color: '#2563eb', width: 2.5 }),
  }),
});

/** High-contrast picked-state highlight style for vertices and draggable features. */
export const OL_A11Y_PICKED_STYLE = new Style({
  stroke: new Stroke({ color: '#ea580c', width: 3.5 }),
  fill: new Fill({ color: 'rgba(234, 88, 12, 0.2)' }),
  image: new CircleStyle({
    radius: 11,
    fill: new Fill({ color: 'rgba(234, 88, 12, 0.35)' }),
    stroke: new Stroke({ color: '#ea580c', width: 3 }),
  }),
});

/** High-contrast crosshair and sketch preview style for keyboard drawing. */
export const OL_A11Y_CROSSHAIR_STYLE = new Style({
  image: new CircleStyle({
    radius: 8,
    fill: new Fill({ color: 'rgba(37, 99, 235, 0.2)' }),
    stroke: new Stroke({ color: '#1d4ed8', width: 2.5, lineDash: [3, 3] }),
  }),
  stroke: new Stroke({ color: '#2563eb', width: 2.5, lineDash: [5, 4] }),
  fill: new Fill({ color: 'rgba(37, 99, 235, 0.15)' }),
});

/**
 * Computes a map-rotation-aware coordinate delta in view units for an Arrow key press.
 */
export function getArrowKeyDelta(
  key: string,
  stepPixels: number,
  resolution: number,
  rotation: number,
): [number, number] | null {
  const dist = stepPixels * resolution;
  let dx = 0;
  let dy = 0;
  if (key === 'ArrowRight') dx = dist;
  else if (key === 'ArrowLeft') dx = -dist;
  else if (key === 'ArrowUp') dy = dist;
  else if (key === 'ArrowDown') dy = -dist;
  else return null;

  if (rotation !== 0) {
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    return [dx * cos - dy * sin, dx * sin + dy * cos];
  }
  return [dx, dy];
}

/**
 * Matches a keyboard event `key` against optional user-configured keybindings or defaults.
 */
export function matchesAccessibilityKey(
  key: string,
  configured: readonly string[] | undefined,
  defaults: readonly string[],
): boolean {
  const list = configured && configured.length > 0 ? configured : defaults;
  return list.includes(key);
}

/**
 * Registration contract for a keyboard/accessibility mode hosted on an OpenLayers map.
 */
export interface OlAccessibilityModeRegistration {
  /** Globally unique mode identifier (e.g. `interaction:sel-1` or `layer:markers`). */
  id: string;
  /** Target OpenLayers map instance. */
  map: OLMap;
  /** Static priority or callback returning current dynamic priority (higher wins). */
  priority: number | (() => number);
  /** Keyboard handler invoked when this mode has top priority. Return `true` if handled. */
  onKeyDown: (event: KeyboardEvent) => boolean;
  /** Optional callback invoked when a higher-priority mode detaches and this mode becomes top. */
  onRestoreOverlay?: () => void;
  /** Optional zone helper so host DOM/OL listeners run outside Angular's zone. */
  zoneHelper?: OlZoneHelper;
}

interface RegisteredModeEntry extends OlAccessibilityModeRegistration {
  order: number;
}

interface MapAccessibilityBinding {
  container: HTMLElement | null;
  keydownHandler: ((event: KeyboardEvent) => void) | null;
  overlaySource: VectorSource | null;
  overlayLayer: VectorLayer<VectorSource> | null;
  fallbackLiveRegion: HTMLElement | null;
}

interface AnnouncementState {
  lastMessage: string | null;
  zwspToggle: boolean;
}

function resolveModePriority(mode: RegisteredModeEntry): number {
  return typeof mode.priority === 'function' ? mode.priority() : mode.priority;
}

/**
 * Shared map-level accessibility host coordinator for OpenLayers.
 *
 * Manages a single container `keydown` listener per map, a priority-ordered mode stack,
 * a shared canvas highlight overlay layer, and polite `role="status"` live-region
 * announcements (with Safari VoiceOver zero-width-space deduplication).
 *
 * Shared across `@angular-helpers/openlayers/layers` and `@angular-helpers/openlayers/interactions`
 * without circular entry-point dependencies.
 */
@Injectable({ providedIn: 'root' })
export class OlMapAccessibilityCoordinator {
  private readonly injectedZoneHelper = inject(OlZoneHelper, { optional: true });
  private readonly destroyRef = inject(DestroyRef, { optional: true });

  private readonly modes = new Map<string, RegisteredModeEntry>();
  private readonly mapBindings = new Map<OLMap, MapAccessibilityBinding>();
  private readonly announcementStates = new WeakMap<OLMap, AnnouncementState>();
  private registrationCounter = 0;

  constructor() {
    this.destroyRef?.onDestroy(() => {
      this.detachAll();
    });
  }

  /**
   * Registers a keyboard/accessibility mode for a map and returns a cleanup function.
   */
  registerMode(registration: OlAccessibilityModeRegistration): () => void {
    if (this.modes.has(registration.id)) {
      this.unregisterMode(registration.id);
    }

    const entry: RegisteredModeEntry = {
      ...registration,
      order: ++this.registrationCounter,
    };
    this.modes.set(registration.id, entry);
    this.ensureMapBinding(registration.map, registration.zoneHelper);

    return () => this.unregisterMode(registration.id);
  }

  /**
   * Unregisters a previously registered mode by ID and tears down map host resources
   * if no modes remain for that map.
   */
  unregisterMode(id: string): void {
    const entry = this.modes.get(id);
    if (!entry) return;

    this.modes.delete(id);

    const remaining = this.getModesForMap(entry.map);
    if (remaining.length === 0) {
      this.teardownMapBinding(entry.map);
    } else {
      this.clearOverlay(entry.map);
      const top = this.getTopModeForMap(remaining);
      top?.onRestoreOverlay?.();
    }
  }

  /**
   * Returns true if any registered mode for `map` currently has a priority strictly greater than `priority`.
   */
  hasHigherPriorityMode(map: OLMap, priority: number): boolean {
    for (const mode of this.modes.values()) {
      if (mode.map === map && resolveModePriority(mode) > priority) {
        return true;
      }
    }
    return false;
  }

  /**
   * Replaces all features on the shared accessibility highlight overlay layer for `map`.
   */
  setOverlayFeatures(map: OLMap, features: Feature[], zoneHelper?: OlZoneHelper): void {
    const overlaySource = this.ensureOverlaySource(map, zoneHelper);
    if (!overlaySource) return;
    this.runOutsideAngular(zoneHelper, () => {
      overlaySource.clear();
      if (features.length > 0) {
        overlaySource.addFeatures(features);
      }
    });
  }

  /**
   * Clears all features from the shared accessibility highlight overlay layer for `map`.
   */
  clearOverlay(map: OLMap): void {
    const binding = this.mapBindings.get(map);
    binding?.overlaySource?.clear();
  }

  /**
   * Announces a polite status message in the map's `role="status"` live region.
   * Ensures non-empty text mutation for repeated messages so Safari VoiceOver re-announces them.
   */
  announce(map: OLMap, message: string): void {
    const trimmed = message.trim();
    if (!trimmed) return;

    const liveRegion = this.resolveLiveRegion(map);
    if (!liveRegion) return;

    let state = this.announcementStates.get(map);
    if (!state) {
      state = { lastMessage: null, zwspToggle: false };
      this.announcementStates.set(map, state);
    }

    if (trimmed === state.lastMessage) {
      state.zwspToggle = !state.zwspToggle;
      liveRegion.textContent = state.zwspToggle ? `${trimmed}\u200B` : trimmed;
    } else {
      state.zwspToggle = false;
      state.lastMessage = trimmed;
      liveRegion.textContent = trimmed;
    }
  }

  /**
   * Detaches all registered modes and tears down all map host bindings.
   */
  detachAll(): void {
    for (const id of Array.from(this.modes.keys())) {
      this.unregisterMode(id);
    }
  }

  private runOutsideAngular<T>(zoneHelper: OlZoneHelper | undefined, fn: () => T): T {
    const helper = zoneHelper ?? this.injectedZoneHelper;
    return helper ? helper.runOutsideAngular(fn) : fn();
  }

  private getModesForMap(map: OLMap): RegisteredModeEntry[] {
    const list: RegisteredModeEntry[] = [];
    for (const mode of this.modes.values()) {
      if (mode.map === map) {
        list.push(mode);
      }
    }
    return list;
  }

  private getTopModeForMap(modes: RegisteredModeEntry[]): RegisteredModeEntry | null {
    let top: RegisteredModeEntry | null = null;
    let topPriority = Number.NEGATIVE_INFINITY;
    for (const mode of modes) {
      const p = resolveModePriority(mode);
      if (!top || p > topPriority || (p === topPriority && mode.order > top.order)) {
        top = mode;
        topPriority = p;
      }
    }
    return top;
  }

  private ensureMapBinding(map: OLMap, zoneHelper?: OlZoneHelper): MapAccessibilityBinding {
    const existing = this.mapBindings.get(map);
    if (existing) {
      return existing;
    }

    const container =
      (typeof map.getTargetElement === 'function' ? map.getTargetElement() : null) ?? null;
    const binding: MapAccessibilityBinding = {
      container,
      keydownHandler: null,
      overlaySource: null,
      overlayLayer: null,
      fallbackLiveRegion: null,
    };

    if (container) {
      if (!container.hasAttribute('tabindex')) {
        container.setAttribute('tabindex', '0');
      }

      const handler = (event: KeyboardEvent) => {
        this.handleKeyDown(map, container, event);
      };
      binding.keydownHandler = handler;

      this.runOutsideAngular(zoneHelper, () => {
        container.addEventListener('keydown', handler);
      });
    }

    this.mapBindings.set(map, binding);
    return binding;
  }

  private teardownMapBinding(map: OLMap): void {
    const binding = this.mapBindings.get(map);
    if (!binding) return;

    if (binding.container && binding.keydownHandler) {
      binding.container.removeEventListener('keydown', binding.keydownHandler);
      binding.keydownHandler = null;
    }

    if (binding.overlayLayer) {
      if (typeof map.removeLayer === 'function') {
        map.removeLayer(binding.overlayLayer);
      }
      binding.overlaySource?.clear();
      binding.overlayLayer.dispose();
      binding.overlayLayer = null;
      binding.overlaySource = null;
    }

    if (binding.fallbackLiveRegion) {
      binding.fallbackLiveRegion.remove();
      binding.fallbackLiveRegion = null;
    }

    this.mapBindings.delete(map);
  }

  private resolveLiveRegion(map: OLMap): HTMLElement | null {
    const binding = this.mapBindings.get(map);
    const container =
      binding?.container ??
      (typeof map.getTargetElement === 'function' ? map.getTargetElement() : null);

    if (!container) return null;

    const existing =
      container.parentElement?.querySelector<HTMLElement>('[data-ol-live-region]') ??
      container.querySelector<HTMLElement>('[data-ol-live-region]');
    if (existing) {
      return existing;
    }

    if (binding?.fallbackLiveRegion) {
      return binding.fallbackLiveRegion;
    }

    if (typeof document === 'undefined') {
      return null;
    }

    const region = document.createElement('div');
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    region.setAttribute('data-ol-live-region', 'bridge');
    region.style.position = 'absolute';
    region.style.width = '1px';
    region.style.height = '1px';
    region.style.overflow = 'hidden';
    region.style.clip = 'rect(0, 0, 0, 0)';
    region.style.whiteSpace = 'nowrap';
    region.style.border = '0';

    const host = container.parentElement ?? container;
    host.appendChild(region);

    if (binding) {
      binding.fallbackLiveRegion = region;
    }
    return region;
  }

  private ensureOverlaySource(map: OLMap, zoneHelper?: OlZoneHelper): VectorSource | null {
    if (typeof map.addLayer !== 'function') {
      return null;
    }
    const binding = this.ensureMapBinding(map, zoneHelper);
    if (binding.overlaySource) {
      return binding.overlaySource;
    }

    const overlaySource = new VectorSource();
    const overlayLayer = new VectorLayer({
      source: overlaySource,
      zIndex: 9999,
    });
    overlayLayer.set(OL_ACCESSIBILITY_OVERLAY_FLAG, true);

    this.runOutsideAngular(zoneHelper, () => {
      map.addLayer(overlayLayer);
    });

    binding.overlaySource = overlaySource;
    binding.overlayLayer = overlayLayer;
    return overlaySource;
  }

  private handleKeyDown(map: OLMap, container: HTMLElement, event: KeyboardEvent): void {
    if (typeof document !== 'undefined') {
      const activeEl = document.activeElement;
      if (activeEl !== container && !container.contains(activeEl)) {
        return;
      }
    }

    const modes = this.getModesForMap(map);
    if (modes.length === 0) return;

    // Determine maximum active priority; strictly lower-priority modes do not intercept keys
    let maxPriority = Number.NEGATIVE_INFINITY;
    for (const mode of modes) {
      const p = resolveModePriority(mode);
      if (p > maxPriority) {
        maxPriority = p;
      }
    }

    const topTierModes = modes
      .filter((mode) => resolveModePriority(mode) === maxPriority)
      .sort((a, b) => b.order - a.order);

    for (const mode of topTierModes) {
      if (mode.onKeyDown(event)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
  }
}

let fallbackCoordinator: OlMapAccessibilityCoordinator | null = null;

/**
 * Returns a shared standalone coordinator instance when Angular DI does not provide
 * `OlMapAccessibilityCoordinator` (for example in isolated unit-test injectors).
 */
export function getDefaultMapAccessibilityCoordinator(): OlMapAccessibilityCoordinator {
  if (!fallbackCoordinator) {
    // Instantiate outside an injection context safely without invoking inject()
    fallbackCoordinator = Object.assign(
      Object.create(OlMapAccessibilityCoordinator.prototype) as object,
      {
        injectedZoneHelper: null,
        destroyRef: null,
        modes: new Map<string, RegisteredModeEntry>(),
        mapBindings: new Map<OLMap, MapAccessibilityBinding>(),
        announcementStates: new WeakMap<OLMap, AnnouncementState>(),
        registrationCounter: 0,
      },
    ) as unknown as OlMapAccessibilityCoordinator;
  }
  return fallbackCoordinator;
}
