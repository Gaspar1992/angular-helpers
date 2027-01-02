// Shared accessible interaction bridge for OpenLayers map tools

import { DestroyRef, inject, Injectable } from '@angular/core';
import type OLMap from 'ol/Map';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import type { Feature as OLFeature } from 'ol';
import Feature from 'ol/Feature';
import {
  Circle as CircleGeom,
  LineString,
  MultiLineString,
  MultiPoint,
  MultiPolygon,
  Point,
  Polygon,
} from 'ol/geom';
import type Select from 'ol/interaction/Select';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style';
import { unByKey } from 'ol/Observable';
import type { EventsKey } from 'ol/events';
import { olFeatureToFeature, OlZoneHelper } from '@angular-helpers/openlayers/core';
import type {
  AccessibleInteractionConfig,
  AccessibleInteractionMessages,
  AccessibleKeybindings,
  DrawConfig,
  ModifyConfig,
  SelectConfig,
} from '../models/interaction.types';
import { InteractionStateService } from './interaction-state.service';
import {
  createDonutGeometry,
  createEllipseGeometry,
  finalizeDrawnFeature,
} from './draw-geometry.util';

const DEFAULT_STEP_PIXELS = 10;
const DEFAULT_LARGE_STEP_PIXELS = 40;
const DEFAULT_PICK_TOLERANCE_PIXELS = 12;
const DOUBLE_ENTER_THRESHOLD_MS = 450;

const DEFAULT_SELECT_NEXT_KEYS = [']', 'ArrowRight', 'ArrowDown'];
const DEFAULT_SELECT_PREV_KEYS = ['[', 'ArrowLeft', 'ArrowUp'];
const DEFAULT_MODIFY_NEXT_KEYS = [']'];
const DEFAULT_MODIFY_PREV_KEYS = ['['];
const DEFAULT_ACTIVATE_KEYS = ['Enter', ' '];
const DEFAULT_UNDO_KEYS = ['Backspace'];
const DEFAULT_FINISH_KEYS = ['f', 'F'];
const DEFAULT_CANCEL_KEYS = ['Escape'];

const ARROW_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

const OVERLAY_FOCUS_STYLE = new Style({
  stroke: new Stroke({ color: '#2563eb', width: 3, lineDash: [6, 4] }),
  fill: new Fill({ color: 'rgba(37, 99, 235, 0.14)' }),
  image: new CircleStyle({
    radius: 10,
    fill: new Fill({ color: 'rgba(37, 99, 235, 0.25)' }),
    stroke: new Stroke({ color: '#2563eb', width: 2.5 }),
  }),
});

const OVERLAY_PICKED_STYLE = new Style({
  image: new CircleStyle({
    radius: 11,
    fill: new Fill({ color: 'rgba(234, 88, 12, 0.35)' }),
    stroke: new Stroke({ color: '#ea580c', width: 3 }),
  }),
});

const OVERLAY_CROSSHAIR_STYLE = new Style({
  image: new CircleStyle({
    radius: 8,
    fill: new Fill({ color: 'rgba(37, 99, 235, 0.2)' }),
    stroke: new Stroke({ color: '#1d4ed8', width: 2.5, lineDash: [3, 3] }),
  }),
  stroke: new Stroke({ color: '#2563eb', width: 2.5, lineDash: [5, 4] }),
  fill: new Fill({ color: 'rgba(37, 99, 235, 0.15)' }),
});

type VertexRef =
  | { kind: 'Point'; feature: OLFeature; coordinate: [number, number] }
  | { kind: 'LineString'; feature: OLFeature; index: number; coordinate: [number, number] }
  | {
      kind: 'Polygon';
      feature: OLFeature;
      ringIndex: number;
      index: number;
      coordinate: [number, number];
    }
  | { kind: 'MultiPoint'; feature: OLFeature; index: number; coordinate: [number, number] }
  | {
      kind: 'MultiLineString';
      feature: OLFeature;
      partIndex: number;
      index: number;
      coordinate: [number, number];
    }
  | {
      kind: 'MultiPolygon';
      feature: OLFeature;
      partIndex: number;
      ringIndex: number;
      index: number;
      coordinate: [number, number];
    }
  | { kind: 'CircleCenter'; feature: OLFeature; coordinate: [number, number] }
  | { kind: 'CircleRadius'; feature: OLFeature; coordinate: [number, number] };

interface SelectModeState {
  kind: 'select';
  id: string;
  map: OLMap;
  select: Select;
  config: SelectConfig;
  focusedIndex: number;
  focusedFeature: OLFeature | null;
}

export interface AccessibleDrawSketchContext {
  reason: 'move' | 'vertex' | 'undo';
  vertexCount: number;
  cursor: [number, number] | null;
}

export interface AccessibleDrawCallbacks {
  onSketchChange?: (
    geometry: Point | LineString | Polygon | CircleGeom | null,
    context: AccessibleDrawSketchContext,
  ) => void;
  onDrawEnd?: (feature: OLFeature, geometry: Point | LineString | Polygon | CircleGeom) => void;
  onDrawCancel?: () => void;
}

interface DrawModeState {
  kind: 'draw';
  id: string;
  map: OLMap;
  source: VectorSource;
  config: DrawConfig;
  callbacks?: AccessibleDrawCallbacks;
  cursor: [number, number] | null;
  vertices: [number, number][];
  sketchFeature: OLFeature | null;
  lastActivateAt: number;
  lastActivateCoord: [number, number] | null;
}

interface ModifyModeState {
  kind: 'modify';
  id: string;
  map: OLMap;
  source: VectorSource;
  config: ModifyConfig;
  focusedVertexIndex: number;
  pickedVertex: VertexRef | null;
  originalCoordinate: [number, number] | null;
  clickKey: EventsKey | null;
}

type ActiveModeState = SelectModeState | DrawModeState | ModifyModeState;

interface MapBinding {
  container: HTMLElement | null;
  keydownHandler: ((event: KeyboardEvent) => void) | null;
  overlaySource: VectorSource | null;
  overlayLayer: VectorLayer<VectorSource> | null;
  fallbackLiveRegion: HTMLElement | null;
}

function getFeatureLabel(feature: OLFeature, fallbackIndex?: number): string {
  const name = feature.get('name') ?? feature.get('title') ?? feature.get('label');
  if (typeof name === 'string' && name.trim().length > 0) {
    return name.trim();
  }
  const id = feature.getId();
  if (id !== undefined && id !== null && String(id).trim().length > 0) {
    return String(id);
  }
  return fallbackIndex !== undefined ? `Feature ${fallbackIndex + 1}` : 'Feature';
}

function formatCoordinate(coord: [number, number]): string {
  return `${Math.round(coord[0])}, ${Math.round(coord[1])}`;
}

function extractVertices(source: VectorSource): VertexRef[] {
  const vertices: VertexRef[] = [];
  for (const feature of source.getFeatures()) {
    const geom = feature.getGeometry();
    if (!geom) continue;
    const type = geom.getType();

    if (type === 'Point') {
      const c = (geom as Point).getCoordinates();
      if (c.length >= 2) {
        vertices.push({ kind: 'Point', feature, coordinate: [c[0], c[1]] });
      }
    } else if (type === 'LineString') {
      const coords = (geom as LineString).getCoordinates();
      for (let i = 0; i < coords.length; i++) {
        vertices.push({
          kind: 'LineString',
          feature,
          index: i,
          coordinate: [coords[i][0], coords[i][1]],
        });
      }
    } else if (type === 'Polygon') {
      const rings = (geom as Polygon).getCoordinates();
      for (let r = 0; r < rings.length; r++) {
        const ring = rings[r];
        const limit =
          ring.length > 1 &&
          ring[0][0] === ring[ring.length - 1][0] &&
          ring[0][1] === ring[ring.length - 1][1]
            ? ring.length - 1
            : ring.length;
        for (let i = 0; i < limit; i++) {
          vertices.push({
            kind: 'Polygon',
            feature,
            ringIndex: r,
            index: i,
            coordinate: [ring[i][0], ring[i][1]],
          });
        }
      }
    } else if (type === 'MultiPoint') {
      const coords = (geom as MultiPoint).getCoordinates();
      for (let i = 0; i < coords.length; i++) {
        vertices.push({
          kind: 'MultiPoint',
          feature,
          index: i,
          coordinate: [coords[i][0], coords[i][1]],
        });
      }
    } else if (type === 'MultiLineString') {
      const lines = (geom as MultiLineString).getCoordinates();
      for (let p = 0; p < lines.length; p++) {
        for (let i = 0; i < lines[p].length; i++) {
          vertices.push({
            kind: 'MultiLineString',
            feature,
            partIndex: p,
            index: i,
            coordinate: [lines[p][i][0], lines[p][i][1]],
          });
        }
      }
    } else if (type === 'MultiPolygon') {
      const polys = (geom as MultiPolygon).getCoordinates();
      for (let p = 0; p < polys.length; p++) {
        for (let r = 0; r < polys[p].length; r++) {
          const ring = polys[p][r];
          const limit =
            ring.length > 1 &&
            ring[0][0] === ring[ring.length - 1][0] &&
            ring[0][1] === ring[ring.length - 1][1]
              ? ring.length - 1
              : ring.length;
          for (let i = 0; i < limit; i++) {
            vertices.push({
              kind: 'MultiPolygon',
              feature,
              partIndex: p,
              ringIndex: r,
              index: i,
              coordinate: [ring[i][0], ring[i][1]],
            });
          }
        }
      }
    } else if (type === 'Circle') {
      const circle = geom as CircleGeom;
      const center = circle.getCenter();
      const radius = circle.getRadius();
      vertices.push({
        kind: 'CircleCenter',
        feature,
        coordinate: [center[0], center[1]],
      });
      vertices.push({
        kind: 'CircleRadius',
        feature,
        coordinate: [center[0] + radius, center[1]],
      });
    }
  }
  return vertices;
}

function applyVertexCoordinate(ref: VertexRef, target: [number, number]): void {
  const geom = ref.feature.getGeometry();
  if (!geom) return;
  const next: [number, number] = [target[0], target[1]];

  switch (ref.kind) {
    case 'Point':
      (geom as Point).setCoordinates(next);
      break;
    case 'LineString': {
      const coords = (geom as LineString).getCoordinates().map((c) => [...c]);
      coords[ref.index] = next;
      (geom as LineString).setCoordinates(coords);
      break;
    }
    case 'Polygon': {
      const rings = (geom as Polygon).getCoordinates().map((r) => r.map((c) => [...c]));
      const ring = rings[ref.ringIndex];
      if (!ring || ref.index >= ring.length) return;
      ring[ref.index] = next;
      if (ref.index === 0 && ring.length > 1) {
        ring[ring.length - 1] = [...next];
      }
      (geom as Polygon).setCoordinates(rings);
      break;
    }
    case 'MultiPoint': {
      const coords = (geom as MultiPoint).getCoordinates().map((c) => [...c]);
      coords[ref.index] = next;
      (geom as MultiPoint).setCoordinates(coords);
      break;
    }
    case 'MultiLineString': {
      const lines = (geom as MultiLineString).getCoordinates().map((l) => l.map((c) => [...c]));
      lines[ref.partIndex][ref.index] = next;
      (geom as MultiLineString).setCoordinates(lines);
      break;
    }
    case 'MultiPolygon': {
      const polys = (geom as MultiPolygon)
        .getCoordinates()
        .map((p) => p.map((r) => r.map((c) => [...c])));
      const ring = polys[ref.partIndex]?.[ref.ringIndex];
      if (!ring || ref.index >= ring.length) return;
      ring[ref.index] = next;
      if (ref.index === 0 && ring.length > 1) {
        ring[ring.length - 1] = [...next];
      }
      (geom as MultiPolygon).setCoordinates(polys);
      break;
    }
    case 'CircleCenter':
      (geom as CircleGeom).setCenter(next);
      break;
    case 'CircleRadius': {
      const circle = geom as CircleGeom;
      const center = circle.getCenter();
      const radius = Math.hypot(next[0] - center[0], next[1] - center[1]);
      circle.setRadius(radius);
      break;
    }
  }

  ref.coordinate = next;
}

function getDeltaFromArrowKey(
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

function matchesKey(key: string, configured: string[] | undefined, defaults: string[]): boolean {
  const list = configured && configured.length > 0 ? configured : defaults;
  return list.includes(key);
}

/**
 * Shared accessibility bridge for OpenLayers select, draw, and modify interactions.
 *
 * Provides keyboard navigation and activation (WCAG 2.2 SC 2.1.1), single-pointer
 * click-to-pick and click-to-place vertex editing (WCAG 2.2 SC 2.5.7), and polite
 * `role="status"` live-region announcements (WCAG 2.2 SC 4.1.3) without requiring
 * custom accessibility code in consuming applications.
 */
@Injectable()
export class OlAccessibleInteractionBridge {
  private readonly stateService = inject(InteractionStateService);
  private readonly zoneHelper = inject(OlZoneHelper);
  private readonly destroyRef = inject(DestroyRef, { optional: true });

  private readonly activeModes = new Map<string, ActiveModeState>();
  private readonly mapBindings = new Map<OLMap, MapBinding>();
  private lastAnnouncedMessage: string | null = null;
  private zwspToggle = false;

  constructor() {
    this.destroyRef?.onDestroy(() => {
      this.detachAll();
    });
  }

  /**
   * Attaches keyboard feature cycling and activation for an active Select interaction.
   * Returns a cleanup function that removes all listeners and visual highlights.
   */
  attachSelect(id: string, map: OLMap, select: Select, config: SelectConfig): () => void {
    if (config.accessibility?.enabled === false || config.condition === 'pointerMove') {
      return () => {};
    }

    const mode: SelectModeState = {
      kind: 'select',
      id,
      map,
      select,
      config,
      focusedIndex: -1,
      focusedFeature: null,
    };

    this.registerMode(id, mode);
    this.announce(
      map,
      config.accessibility?.messages?.selectModeActive ??
        'Feature selection active. Use bracket or arrow keys to cycle features, Enter or Space to toggle selection, and Escape to clear.',
    );

    return () => this.detachMode(id);
  }

  /**
   * Attaches keyboard crosshair movement and discrete geometry vertex placement for Draw.
   * Respects the WCAG 2.2 SC 2.1.1 path-dependent exception when `config.freehand` is true.
   */
  attachDraw(
    id: string,
    map: OLMap,
    source: VectorSource,
    config: DrawConfig,
    callbacks?: AccessibleDrawCallbacks,
  ): () => void {
    if (config.accessibility?.enabled === false || config.freehand === true) {
      return () => {};
    }

    const center = map.getView?.()?.getCenter?.();
    const initialCursor: [number, number] =
      center && center.length >= 2 ? [center[0], center[1]] : [0, 0];

    const mode: DrawModeState = {
      kind: 'draw',
      id,
      map,
      source,
      config,
      callbacks,
      cursor: initialCursor,
      vertices: [],
      sketchFeature: null,
      lastActivateAt: 0,
      lastActivateCoord: null,
    };

    this.registerMode(id, mode);
    this.renderDrawOverlay(mode);
    const activeMsg = config.accessibility?.messages?.drawModeActive
      ? config.accessibility.messages.drawModeActive(config.type)
      : `Drawing ${config.type} active. Use arrow keys to move crosshair, Shift with arrows for larger steps, Enter or Space to place a vertex, Backspace to undo, F to finish, and Escape to cancel.`;
    this.announce(map, activeMsg);

    return () => this.detachMode(id);
  }

  /**
   * Attaches single-pointer click-to-pick / click-to-place and keyboard vertex editing for Modify.
   */
  attachModify(id: string, map: OLMap, source: VectorSource, config: ModifyConfig): () => void {
    if (config.accessibility?.enabled === false) {
      return () => {};
    }

    const mode: ModifyModeState = {
      kind: 'modify',
      id,
      map,
      source,
      config,
      focusedVertexIndex: -1,
      pickedVertex: null,
      originalCoordinate: null,
      clickKey: null,
    };

    this.registerMode(id, mode);

    if (typeof map.on === 'function') {
      this.zoneHelper.runOutsideAngular(() => {
        mode.clickKey = map.on('singleclick', (event) => {
          this.handleModifySingleClick(mode, event);
        });
      });
    }

    this.announce(
      map,
      config.accessibility?.messages?.modifyModeActive ??
        'Vertex editing active. Click a vertex to pick it up and click again to place it, or use bracket keys to cycle vertices, arrow keys to nudge, Enter to commit, and Escape to cancel.',
    );

    return () => this.detachMode(id);
  }

  /**
   * Detaches all active accessible modes and cleans up listeners, overlays, and fallback live regions.
   */
  detachAll(): void {
    for (const id of Array.from(this.activeModes.keys())) {
      this.detachMode(id);
    }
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

    if (trimmed === this.lastAnnouncedMessage) {
      this.zwspToggle = !this.zwspToggle;
      liveRegion.textContent = this.zwspToggle ? `${trimmed}\u200B` : trimmed;
    } else {
      this.zwspToggle = false;
      this.lastAnnouncedMessage = trimmed;
      liveRegion.textContent = trimmed;
    }
  }

  private registerMode(id: string, mode: ActiveModeState): void {
    if (this.activeModes.has(id)) {
      this.detachMode(id);
    }
    this.activeModes.set(id, mode);
    this.ensureMapBinding(mode.map);
  }

  private detachMode(id: string): void {
    const mode = this.activeModes.get(id);
    if (!mode) return;

    if (mode.kind === 'modify' && mode.clickKey) {
      unByKey(mode.clickKey);
      mode.clickKey = null;
    }

    this.activeModes.delete(id);

    const remainingForMap = this.getModesForMap(mode.map);
    if (remainingForMap.length === 0) {
      this.teardownMapBinding(mode.map);
    } else {
      const top = remainingForMap[remainingForMap.length - 1];
      this.clearOverlay(mode.map);
      if (top.kind === 'draw') {
        this.renderDrawOverlay(top);
      }
    }
  }

  private getModesForMap(map: OLMap): ActiveModeState[] {
    const modes: ActiveModeState[] = [];
    for (const mode of this.activeModes.values()) {
      if (mode.map === map) {
        modes.push(mode);
      }
    }
    return modes;
  }

  private ensureMapBinding(map: OLMap): MapBinding {
    const existing = this.mapBindings.get(map);
    if (existing) {
      return existing;
    }

    const container =
      (typeof map.getTargetElement === 'function' ? map.getTargetElement() : null) ?? null;
    const binding: MapBinding = {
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

      this.zoneHelper.runOutsideAngular(() => {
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

  private ensureOverlaySource(map: OLMap): VectorSource | null {
    if (typeof map.addLayer !== 'function') {
      return null;
    }
    const binding = this.ensureMapBinding(map);
    if (binding.overlaySource) {
      return binding.overlaySource;
    }

    const overlaySource = new VectorSource();
    const overlayLayer = new VectorLayer({
      source: overlaySource,
      zIndex: 9999,
    });
    overlayLayer.set('__ol_accessible_bridge_overlay__', true);

    this.zoneHelper.runOutsideAngular(() => {
      map.addLayer(overlayLayer);
    });

    binding.overlaySource = overlaySource;
    binding.overlayLayer = overlayLayer;
    return overlaySource;
  }

  private clearOverlay(map: OLMap): void {
    const binding = this.mapBindings.get(map);
    binding?.overlaySource?.clear();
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

    const activeMode = modes[modes.length - 1];
    let handled = false;

    if (activeMode.kind === 'select') {
      handled = this.handleSelectKeyDown(activeMode, event);
    } else if (activeMode.kind === 'draw') {
      handled = this.handleDrawKeyDown(activeMode, event);
    } else if (activeMode.kind === 'modify') {
      handled = this.handleModifyKeyDown(activeMode, event);
    }

    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  // =========================================================================
  // SELECT MODE (Keyboard feature cycling & activation)
  // =========================================================================

  private getSelectableFeatures(mode: SelectModeState): OLFeature[] {
    const layers = mode.map.getLayers?.()?.getArray?.() ?? [];
    const filterIds = mode.config.layers;
    const features: OLFeature[] = [];

    for (const layer of layers) {
      if (layer.get('__ol_accessible_bridge_overlay__')) continue;
      if (filterIds && filterIds.length > 0) {
        const layerId = layer.get('id') as string | undefined;
        if (!layerId || !filterIds.includes(layerId)) continue;
      }
      const source = (layer as VectorLayer<VectorSource>).getSource?.();
      if (source && typeof source.getFeatures === 'function') {
        features.push(...source.getFeatures());
      }
    }

    return features;
  }

  private handleSelectKeyDown(mode: SelectModeState, event: KeyboardEvent): boolean {
    const keybindings: AccessibleKeybindings | undefined = mode.config.accessibility?.keybindings;
    const messages: AccessibleInteractionMessages | undefined = mode.config.accessibility?.messages;
    const key = event.key;

    if (matchesKey(key, keybindings?.next, DEFAULT_SELECT_NEXT_KEYS)) {
      this.cycleSelectFeature(mode, 1, messages);
      return true;
    }

    if (matchesKey(key, keybindings?.previous, DEFAULT_SELECT_PREV_KEYS)) {
      this.cycleSelectFeature(mode, -1, messages);
      return true;
    }

    if (matchesKey(key, keybindings?.activate, DEFAULT_ACTIVATE_KEYS)) {
      this.toggleSelectFeature(mode, messages);
      return true;
    }

    if (matchesKey(key, keybindings?.cancel, DEFAULT_CANCEL_KEYS)) {
      this.clearSelectFeatures(mode, messages);
      return true;
    }

    return false;
  }

  private cycleSelectFeature(
    mode: SelectModeState,
    delta: 1 | -1,
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    const features = this.getSelectableFeatures(mode);
    if (features.length === 0) {
      mode.focusedIndex = -1;
      mode.focusedFeature = null;
      this.clearOverlay(mode.map);
      this.announce(mode.map, messages?.noFeaturesAvailable ?? 'No selectable features available.');
      return;
    }

    if (mode.focusedIndex < 0 || mode.focusedIndex >= features.length) {
      mode.focusedIndex = delta > 0 ? 0 : features.length - 1;
    } else {
      mode.focusedIndex = (mode.focusedIndex + delta + features.length) % features.length;
    }

    const focused = features[mode.focusedIndex];
    mode.focusedFeature = focused;
    this.renderSelectFocusOverlay(mode.map, focused);

    const isSelected = mode.select.getFeatures().getArray().includes(focused);
    const label = getFeatureLabel(focused, mode.focusedIndex);
    const announcement = messages?.featureFocused
      ? messages.featureFocused(label, mode.focusedIndex + 1, features.length, isSelected)
      : `${label}, feature ${mode.focusedIndex + 1} of ${features.length}${isSelected ? ', selected' : ''}.`;
    this.announce(mode.map, announcement);
  }

  private toggleSelectFeature(
    mode: SelectModeState,
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    const features = this.getSelectableFeatures(mode);
    if (features.length === 0) {
      this.announce(mode.map, messages?.noFeaturesAvailable ?? 'No selectable features available.');
      return;
    }

    if (!mode.focusedFeature || !features.includes(mode.focusedFeature)) {
      mode.focusedIndex = 0;
      mode.focusedFeature = features[0];
      this.renderSelectFocusOverlay(mode.map, mode.focusedFeature);
    }

    const target = mode.focusedFeature;
    const collection = mode.select.getFeatures();
    const currentArray = collection.getArray();
    const isAlreadySelected = currentArray.includes(target);

    const selectedOl: OLFeature[] = [];
    const deselectedOl: OLFeature[] = [];

    if (isAlreadySelected) {
      collection.remove(target);
      deselectedOl.push(target);
    } else {
      if (!mode.config.multi) {
        deselectedOl.push(...currentArray);
        collection.clear();
      }
      collection.push(target);
      selectedOl.push(target);
    }

    const allFeatures = collection.getArray().map((f) => olFeatureToFeature(f));
    const selectedConverted = selectedOl.map((f) => olFeatureToFeature(f));
    const deselectedConverted = deselectedOl.map((f) => olFeatureToFeature(f));

    this.zoneHelper.runInsideAngular(() => {
      this.stateService.setSelectedFeatures(allFeatures);
      this.stateService.emitSelect({
        interactionId: mode.id,
        selected: selectedConverted,
        deselected: deselectedConverted,
      });
    });

    const label = getFeatureLabel(target, mode.focusedIndex);
    if (isAlreadySelected) {
      this.announce(
        mode.map,
        messages?.featureDeselected ? messages.featureDeselected(label) : `Deselected ${label}.`,
      );
    } else {
      this.announce(
        mode.map,
        messages?.featureSelected ? messages.featureSelected(label) : `Selected ${label}.`,
      );
    }
  }

  private clearSelectFeatures(
    mode: SelectModeState,
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    const collection = mode.select.getFeatures();
    const previous = [...collection.getArray()];
    collection.clear();
    mode.focusedIndex = -1;
    mode.focusedFeature = null;
    this.clearOverlay(mode.map);

    if (previous.length > 0) {
      const deselectedConverted = previous.map((f) => olFeatureToFeature(f));
      this.zoneHelper.runInsideAngular(() => {
        this.stateService.setSelectedFeatures([]);
        this.stateService.emitSelect({
          interactionId: mode.id,
          selected: [],
          deselected: deselectedConverted,
        });
      });
    }

    this.announce(mode.map, messages?.selectionCleared ?? 'Selection cleared.');
  }

  private renderSelectFocusOverlay(map: OLMap, feature: OLFeature): void {
    const overlaySource = this.ensureOverlaySource(map);
    if (!overlaySource) return;
    overlaySource.clear();

    const geom = feature.getGeometry();
    if (!geom) return;
    const highlight = new Feature({ geometry: geom.clone() });
    highlight.setStyle(OVERLAY_FOCUS_STYLE);
    overlaySource.addFeature(highlight);
  }

  // =========================================================================
  // DRAW MODE (Keyboard crosshair & discrete geometry drawing)
  // =========================================================================

  private handleDrawKeyDown(mode: DrawModeState, event: KeyboardEvent): boolean {
    const a11y: AccessibleInteractionConfig | undefined = mode.config.accessibility;
    const keybindings = a11y?.keybindings;
    const messages = a11y?.messages;
    const key = event.key;

    if (ARROW_KEYS.has(key)) {
      const view = mode.map.getView?.();
      const resolution = view?.getResolution?.() ?? 1;
      const rotation = view?.getRotation?.() ?? 0;
      const stepPx = event.shiftKey
        ? (a11y?.largeStepPixels ?? DEFAULT_LARGE_STEP_PIXELS)
        : (a11y?.stepPixels ?? DEFAULT_STEP_PIXELS);
      const delta = getDeltaFromArrowKey(key, stepPx, resolution, rotation);
      if (!delta) return false;

      if (!mode.cursor) {
        const center = view?.getCenter?.();
        mode.cursor = center && center.length >= 2 ? [center[0], center[1]] : [0, 0];
      }
      mode.cursor = [mode.cursor[0] + delta[0], mode.cursor[1] + delta[1]];
      this.renderDrawOverlay(mode);
      if (mode.vertices.length > 0) {
        mode.callbacks?.onSketchChange?.(this.buildPreviewGeometry(mode, true), {
          reason: 'move',
          vertexCount: mode.vertices.length,
          cursor: [mode.cursor[0], mode.cursor[1]],
        });
      }
      return true;
    }

    if (matchesKey(key, keybindings?.activate, DEFAULT_ACTIVATE_KEYS)) {
      this.handleDrawPlaceVertex(mode, key === 'Enter', messages);
      return true;
    }

    if (matchesKey(key, keybindings?.undo, DEFAULT_UNDO_KEYS)) {
      this.handleDrawUndo(mode, messages);
      return true;
    }

    if (matchesKey(key, keybindings?.finish, DEFAULT_FINISH_KEYS)) {
      this.finishDrawGeometry(mode, messages);
      return true;
    }

    if (matchesKey(key, keybindings?.cancel, DEFAULT_CANCEL_KEYS)) {
      this.cancelDrawGeometry(mode, messages);
      return true;
    }

    return false;
  }

  private handleDrawPlaceVertex(
    mode: DrawModeState,
    isEnterKey: boolean,
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    const view = mode.map.getView?.();
    if (!mode.cursor) {
      const center = view?.getCenter?.();
      mode.cursor = center && center.length >= 2 ? [center[0], center[1]] : [0, 0];
    }

    const currentCoord: [number, number] = [mode.cursor[0], mode.cursor[1]];
    const now = Date.now();
    const geomType = mode.config.type;

    // Double-Enter at the same coordinate finishes multi-vertex geometries
    if (
      isEnterKey &&
      (geomType === 'LineString' || geomType === 'Polygon') &&
      mode.lastActivateCoord &&
      mode.lastActivateCoord[0] === currentCoord[0] &&
      mode.lastActivateCoord[1] === currentCoord[1] &&
      now - mode.lastActivateAt <= DOUBLE_ENTER_THRESHOLD_MS &&
      this.canFinishDraw(mode)
    ) {
      this.finishDrawGeometry(mode, messages);
      return;
    }

    mode.lastActivateAt = now;
    mode.lastActivateCoord = currentCoord;

    const isFirstVertex = mode.vertices.length === 0;
    mode.vertices.push(currentCoord);

    if (isFirstVertex) {
      const initialGeometry = this.buildDrawGeometry(geomType, mode.vertices);
      mode.sketchFeature = new Feature({ geometry: initialGeometry });
      const converted = olFeatureToFeature(mode.sketchFeature);
      this.zoneHelper.runInsideAngular(() => {
        this.stateService.emitDrawStart({ interactionId: mode.id, feature: converted });
      });
    }

    if (geomType === 'Point') {
      this.finishDrawGeometry(mode, messages);
      return;
    }

    if (
      (geomType === 'Circle' || geomType === 'Ellipse' || geomType === 'Donut') &&
      mode.vertices.length >= 2
    ) {
      this.finishDrawGeometry(mode, messages);
      return;
    }

    this.renderDrawOverlay(mode);
    const placedMsg = messages?.vertexPlaced
      ? messages.vertexPlaced(mode.vertices.length, geomType)
      : `Placed vertex ${mode.vertices.length} for ${geomType}.`;
    this.announce(mode.map, placedMsg);
    mode.callbacks?.onSketchChange?.(this.buildPreviewGeometry(mode, false), {
      reason: 'vertex',
      vertexCount: mode.vertices.length,
      cursor: mode.cursor ? [mode.cursor[0], mode.cursor[1]] : null,
    });
  }

  private handleDrawUndo(
    mode: DrawModeState,
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    if (mode.vertices.length === 0) return;

    mode.vertices.pop();
    if (mode.vertices.length === 0) {
      mode.sketchFeature = null;
    }
    this.renderDrawOverlay(mode);

    const undoMsg = messages?.vertexUndone
      ? messages.vertexUndone(mode.vertices.length)
      : `Undid last vertex. ${mode.vertices.length} remaining.`;
    this.announce(mode.map, undoMsg);
    mode.callbacks?.onSketchChange?.(this.buildPreviewGeometry(mode, false), {
      reason: 'undo',
      vertexCount: mode.vertices.length,
      cursor: mode.cursor ? [mode.cursor[0], mode.cursor[1]] : null,
    });
  }

  private canFinishDraw(mode: DrawModeState): boolean {
    switch (mode.config.type) {
      case 'Point':
        return mode.vertices.length >= 1;
      case 'LineString':
      case 'Circle':
      case 'Ellipse':
      case 'Donut':
        return mode.vertices.length >= 2;
      case 'Polygon':
        return mode.vertices.length >= 3;
    }
  }

  private finishDrawGeometry(
    mode: DrawModeState,
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    if (!this.canFinishDraw(mode)) return;

    const geomType = mode.config.type;
    const finalGeometry = this.buildDrawGeometry(geomType, mode.vertices);
    const olFeature = mode.sketchFeature ?? new Feature();
    olFeature.setGeometry(finalGeometry);

    mode.source.addFeature(olFeature);

    const drawEndEvent = finalizeDrawnFeature(olFeature, mode.id, geomType);

    mode.vertices = [];
    mode.sketchFeature = null;
    mode.lastActivateAt = 0;
    mode.lastActivateCoord = null;
    this.renderDrawOverlay(mode);

    this.zoneHelper.runInsideAngular(() => {
      this.stateService.emitDrawEnd(drawEndEvent);
    });

    const finishedMsg = messages?.drawFinished
      ? messages.drawFinished(geomType)
      : `Finished drawing ${geomType}.`;
    this.announce(mode.map, finishedMsg);
    mode.callbacks?.onDrawEnd?.(olFeature, finalGeometry);
  }

  private cancelDrawGeometry(
    mode: DrawModeState,
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    if (mode.vertices.length === 0 && !mode.sketchFeature) return;

    mode.vertices = [];
    mode.sketchFeature = null;
    mode.lastActivateAt = 0;
    mode.lastActivateCoord = null;
    this.renderDrawOverlay(mode);

    const cancelMsg = messages?.drawCancelled
      ? messages.drawCancelled(mode.config.type)
      : `Cancelled drawing ${mode.config.type}.`;
    this.announce(mode.map, cancelMsg);
    mode.callbacks?.onDrawCancel?.();
  }

  private buildDrawGeometry(
    type: DrawConfig['type'],
    vertices: [number, number][],
  ): Point | LineString | Polygon | CircleGeom {
    const first = vertices[0] ?? [0, 0];
    const second = vertices[1] ?? first;

    switch (type) {
      case 'Point':
        return new Point(first);
      case 'LineString':
        return new LineString(vertices.map((v) => [...v]));
      case 'Polygon': {
        const ring = vertices.map((v) => [...v]);
        if (ring.length >= 3) {
          ring.push([...ring[0]]);
        }
        return new Polygon([ring]);
      }
      case 'Circle': {
        const radius = Math.hypot(second[0] - first[0], second[1] - first[1]);
        return new CircleGeom(first, radius);
      }
      case 'Ellipse':
        return createEllipseGeometry(first, second);
      case 'Donut':
        return createDonutGeometry(first, second);
    }
  }

  private buildPreviewGeometry(
    mode: DrawModeState,
    includeCursor: boolean,
  ): Point | LineString | Polygon | CircleGeom | null {
    if (mode.vertices.length === 0) return null;
    const coords: [number, number][] =
      includeCursor && mode.cursor ? [...mode.vertices, mode.cursor] : [...mode.vertices];
    if (mode.config.type === 'Polygon' && coords.length < 3) {
      return new LineString(coords);
    }
    return this.buildDrawGeometry(mode.config.type, coords);
  }

  private renderDrawOverlay(mode: DrawModeState): void {
    const overlaySource = this.ensureOverlaySource(mode.map);
    if (!overlaySource) return;
    overlaySource.clear();

    if (mode.cursor) {
      const crosshair = new Feature({ geometry: new Point(mode.cursor) });
      crosshair.setStyle(OVERLAY_CROSSHAIR_STYLE);
      overlaySource.addFeature(crosshair);
    }

    if (mode.vertices.length > 0 && mode.cursor) {
      const previewGeom = this.buildPreviewGeometry(mode, true);
      if (previewGeom) {
        const previewFeature = new Feature({ geometry: previewGeom });
        previewFeature.setStyle(OVERLAY_CROSSHAIR_STYLE);
        overlaySource.addFeature(previewFeature);
      }
    }
  }

  // =========================================================================
  // MODIFY MODE (Single-pointer click-to-pick/place + keyboard vertex editing)
  // =========================================================================

  private handleModifySingleClick(
    mode: ModifyModeState,
    event: MapBrowserEvent<PointerEvent | KeyboardEvent | WheelEvent>,
  ): void {
    const messages = mode.config.accessibility?.messages;
    const coord = event.coordinate;
    if (!coord || coord.length < 2) return;
    const clickCoord: [number, number] = [coord[0], coord[1]];

    if (mode.pickedVertex) {
      this.commitPickedVertex(mode, clickCoord, messages);
      return;
    }

    const vertices = extractVertices(mode.source);
    if (vertices.length === 0) {
      this.announce(mode.map, messages?.noVerticesAvailable ?? 'No editable vertices available.');
      return;
    }

    const tolerancePx =
      mode.config.accessibility?.pickTolerancePixels ??
      mode.config.snapTolerance ??
      DEFAULT_PICK_TOLERANCE_PIXELS;

    const nearest = this.findNearestVertex(
      mode.map,
      vertices,
      event.pixel,
      clickCoord,
      tolerancePx,
    );
    if (!nearest) return;

    mode.focusedVertexIndex = nearest.index;
    this.pickVertex(mode, nearest.vertex, nearest.index, messages);
  }

  private findNearestVertex(
    map: OLMap,
    vertices: VertexRef[],
    clickPixel: number[] | undefined,
    clickCoord: [number, number],
    tolerancePx: number,
  ): { vertex: VertexRef; index: number } | null {
    let bestIndex = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    const resolution = map.getView?.()?.getResolution?.() ?? 1;

    for (let i = 0; i < vertices.length; i++) {
      const v = vertices[i];
      let distPx: number;
      const vPixel =
        clickPixel && typeof map.getPixelFromCoordinate === 'function'
          ? map.getPixelFromCoordinate(v.coordinate)
          : null;

      if (
        clickPixel &&
        vPixel &&
        Number.isFinite(vPixel[0]) &&
        Number.isFinite(vPixel[1]) &&
        Number.isFinite(clickPixel[0]) &&
        Number.isFinite(clickPixel[1])
      ) {
        distPx = Math.hypot(vPixel[0] - clickPixel[0], vPixel[1] - clickPixel[1]);
      } else {
        const coordDist = Math.hypot(
          v.coordinate[0] - clickCoord[0],
          v.coordinate[1] - clickCoord[1],
        );
        distPx = resolution > 0 ? coordDist / resolution : coordDist;
      }

      if (distPx <= tolerancePx && distPx < bestDist) {
        bestDist = distPx;
        bestIndex = i;
      }
    }

    return bestIndex >= 0 ? { vertex: vertices[bestIndex], index: bestIndex } : null;
  }

  private handleModifyKeyDown(mode: ModifyModeState, event: KeyboardEvent): boolean {
    const a11y = mode.config.accessibility;
    const keybindings = a11y?.keybindings;
    const messages = a11y?.messages;
    const key = event.key;

    if (matchesKey(key, keybindings?.next, DEFAULT_MODIFY_NEXT_KEYS)) {
      this.cycleModifyVertex(mode, 1, messages);
      return true;
    }

    if (matchesKey(key, keybindings?.previous, DEFAULT_MODIFY_PREV_KEYS)) {
      this.cycleModifyVertex(mode, -1, messages);
      return true;
    }

    if (ARROW_KEYS.has(key)) {
      this.nudgeModifyVertex(mode, key, event.shiftKey, a11y, messages);
      return true;
    }

    if (matchesKey(key, keybindings?.activate, DEFAULT_ACTIVATE_KEYS)) {
      this.activateModifyVertex(mode, messages);
      return true;
    }

    if (matchesKey(key, keybindings?.cancel, DEFAULT_CANCEL_KEYS)) {
      this.cancelModifyVertex(mode, messages);
      return true;
    }

    return false;
  }

  private cycleModifyVertex(
    mode: ModifyModeState,
    delta: 1 | -1,
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    // If a vertex is currently picked, revert before cycling to another vertex
    if (mode.pickedVertex && mode.originalCoordinate) {
      applyVertexCoordinate(mode.pickedVertex, mode.originalCoordinate);
      mode.pickedVertex = null;
      mode.originalCoordinate = null;
    }

    const vertices = extractVertices(mode.source);
    if (vertices.length === 0) {
      mode.focusedVertexIndex = -1;
      this.clearOverlay(mode.map);
      this.announce(mode.map, messages?.noVerticesAvailable ?? 'No editable vertices available.');
      return;
    }

    if (mode.focusedVertexIndex < 0 || mode.focusedVertexIndex >= vertices.length) {
      mode.focusedVertexIndex = delta > 0 ? 0 : vertices.length - 1;
    } else {
      mode.focusedVertexIndex =
        (mode.focusedVertexIndex + delta + vertices.length) % vertices.length;
    }

    const vertex = vertices[mode.focusedVertexIndex];
    this.renderVertexOverlay(mode.map, vertex.coordinate, false);

    const label = getFeatureLabel(vertex.feature);
    const msg = messages?.vertexFocused
      ? messages.vertexFocused(mode.focusedVertexIndex + 1, vertices.length, label)
      : `Focused vertex ${mode.focusedVertexIndex + 1} of ${vertices.length} on ${label}.`;
    this.announce(mode.map, msg);
  }

  private pickVertex(
    mode: ModifyModeState,
    vertex: VertexRef,
    vertexIndex: number,
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    mode.pickedVertex = vertex;
    mode.originalCoordinate = [vertex.coordinate[0], vertex.coordinate[1]];
    this.renderVertexOverlay(mode.map, vertex.coordinate, true);

    const converted = olFeatureToFeature(vertex.feature);
    this.zoneHelper.runInsideAngular(() => {
      this.stateService.emitModify({
        interactionId: mode.id,
        features: [converted],
        type: 'modifystart',
      });
    });

    const label = getFeatureLabel(vertex.feature);
    const msg = messages?.vertexPicked
      ? messages.vertexPicked(vertexIndex + 1, label)
      : `Picked vertex ${vertexIndex + 1} on ${label}. Click a destination or use arrow keys and press Enter to place, or press Escape to cancel.`;
    this.announce(mode.map, msg);
  }

  private nudgeModifyVertex(
    mode: ModifyModeState,
    key: string,
    shiftKey: boolean,
    a11y: AccessibleInteractionConfig | undefined,
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    if (!mode.pickedVertex) {
      const vertices = extractVertices(mode.source);
      if (vertices.length === 0) {
        this.announce(mode.map, messages?.noVerticesAvailable ?? 'No editable vertices available.');
        return;
      }
      if (mode.focusedVertexIndex < 0 || mode.focusedVertexIndex >= vertices.length) {
        mode.focusedVertexIndex = 0;
      }
      this.pickVertex(mode, vertices[mode.focusedVertexIndex], mode.focusedVertexIndex, messages);
    }

    if (!mode.pickedVertex) return;

    const view = mode.map.getView?.();
    const resolution = view?.getResolution?.() ?? 1;
    const rotation = view?.getRotation?.() ?? 0;
    const stepPx = shiftKey
      ? (a11y?.largeStepPixels ?? DEFAULT_LARGE_STEP_PIXELS)
      : (a11y?.stepPixels ?? DEFAULT_STEP_PIXELS);
    const delta = getDeltaFromArrowKey(key, stepPx, resolution, rotation);
    if (!delta) return;

    const nextCoord: [number, number] = [
      mode.pickedVertex.coordinate[0] + delta[0],
      mode.pickedVertex.coordinate[1] + delta[1],
    ];
    applyVertexCoordinate(mode.pickedVertex, nextCoord);
    this.renderVertexOverlay(mode.map, nextCoord, true);

    const msg = messages?.vertexNudged
      ? messages.vertexNudged(nextCoord)
      : `Moved vertex to ${formatCoordinate(nextCoord)}.`;
    this.announce(mode.map, msg);
  }

  private activateModifyVertex(
    mode: ModifyModeState,
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    if (mode.pickedVertex) {
      this.commitPickedVertex(mode, mode.pickedVertex.coordinate, messages);
      return;
    }

    const vertices = extractVertices(mode.source);
    if (vertices.length === 0) {
      this.announce(mode.map, messages?.noVerticesAvailable ?? 'No editable vertices available.');
      return;
    }

    if (mode.focusedVertexIndex < 0 || mode.focusedVertexIndex >= vertices.length) {
      mode.focusedVertexIndex = 0;
    }
    this.pickVertex(mode, vertices[mode.focusedVertexIndex], mode.focusedVertexIndex, messages);
  }

  private commitPickedVertex(
    mode: ModifyModeState,
    targetCoord: [number, number],
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    const picked = mode.pickedVertex;
    if (!picked) return;

    applyVertexCoordinate(picked, targetCoord);
    mode.pickedVertex = null;
    mode.originalCoordinate = null;
    this.renderVertexOverlay(mode.map, targetCoord, false);

    const converted = olFeatureToFeature(picked.feature);
    this.zoneHelper.runInsideAngular(() => {
      this.stateService.emitModify({
        interactionId: mode.id,
        features: [converted],
        type: 'modifyend',
      });
    });

    const msg = messages?.vertexPlacedAt
      ? messages.vertexPlacedAt(targetCoord)
      : `Placed vertex at ${formatCoordinate(targetCoord)}.`;
    this.announce(mode.map, msg);
  }

  private cancelModifyVertex(
    mode: ModifyModeState,
    messages: AccessibleInteractionMessages | undefined,
  ): void {
    if (mode.pickedVertex && mode.originalCoordinate) {
      applyVertexCoordinate(mode.pickedVertex, mode.originalCoordinate);
      const reverted = mode.originalCoordinate;
      mode.pickedVertex = null;
      mode.originalCoordinate = null;
      this.renderVertexOverlay(mode.map, reverted, false);
      this.announce(mode.map, messages?.vertexCancelled ?? 'Vertex move cancelled.');
      return;
    }

    if (mode.focusedVertexIndex >= 0) {
      mode.focusedVertexIndex = -1;
      this.clearOverlay(mode.map);
      this.announce(mode.map, messages?.vertexCancelled ?? 'Vertex editing cancelled.');
    }
  }

  private renderVertexOverlay(map: OLMap, coordinate: [number, number], picked: boolean): void {
    const overlaySource = this.ensureOverlaySource(map);
    if (!overlaySource) return;
    overlaySource.clear();

    const marker = new Feature({ geometry: new Point(coordinate) });
    marker.setStyle(picked ? OVERLAY_PICKED_STYLE : OVERLAY_FOCUS_STYLE);
    overlaySource.addFeature(marker);
  }
}
