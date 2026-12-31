// OlWebGLTileLayerComponent
// GPU-accelerated tile layer with style expressions for color manipulation.

import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { OlMapService, OlZoneHelper, onMapReady } from '@angular-helpers/openlayers/core';
import type OLMap from 'ol/Map';
import WebGLTileLayer from 'ol/layer/WebGLTile';
import type { Style as WebGLTileStyle } from 'ol/layer/WebGLTile';
import WebGLVectorTileLayer from 'ol/layer/WebGLVectorTile';
import type { FlatStyleLike } from 'ol/style/flat';
import OSM, { ATTRIBUTION as OSM_ATTRIBUTION } from 'ol/source/OSM';
import XYZ from 'ol/source/XYZ';
import VectorTileSource from 'ol/source/VectorTile';
import MVT from 'ol/format/MVT';
import { expandUrl } from 'ol/uri';

type WebGLTileSourceType = 'osm' | 'xyz' | 'mvt';

function hasUrlChanged(currentUrls: string[] | null, nextUrl: string | undefined): boolean {
  if (nextUrl === undefined) return false;
  const expandedNext = expandUrl(nextUrl);
  if (!currentUrls || currentUrls.length !== expandedNext.length) return true;
  for (let i = 0; i < expandedNext.length; i++) {
    if (currentUrls[i] !== expandedNext[i]) return true;
  }
  return false;
}

function normalizeAttributions(
  value: string | string[] | null | undefined,
  isOsm: boolean,
): string[] | null {
  if (value === undefined) {
    return isOsm ? [OSM_ATTRIBUTION] : null;
  }
  if (!value) {
    return null;
  }
  return Array.isArray(value) ? value : [value];
}

function getCurrentAttributions(source: OSM | XYZ | VectorTileSource): string[] | null {
  const attrFn = source.getAttributions();
  if (!attrFn) return null;
  const resolved = attrFn({} as never);
  if (!resolved) return null;
  return Array.isArray(resolved) ? resolved : [resolved];
}

function areAttributionsEqual(current: string[] | null, next: string[] | null): boolean {
  if (current === null && next === null) return true;
  if (current === null || next === null) return false;
  if (current.length !== next.length) return false;
  for (let i = 0; i < current.length; i++) {
    if (current[i] !== next[i]) return false;
  }
  return true;
}

/**
 * GPU-accelerated tile layer with color/brightness/contrast expressions.
 *
 * Supports the same tile sources as `ol-tile-layer` but renders via WebGL,
 * enabling GPU-powered color manipulation (brightness, contrast, saturation, gamma).
 *
 * @usageNotes
 * ```html
 * <ol-webgl-tile-layer
 *   id="satellite-webgl"
 *   source="xyz"
 *   [url]="'https://server.arcgisonline.com/.../{z}/{y}/{x}'"
 *   [tileStyle]="{ brightness: 0.1, contrast: 0.2 }">
 * </ol-webgl-tile-layer>
 * ```
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-webgl-tile-layer',
  template: '',
})
export class OlWebGLTileLayerComponent {
  private mapService = inject(OlMapService);
  private zoneHelper = inject(OlZoneHelper);

  /** Unique layer identifier */
  id = input.required<string>();
  /** Tile source type */
  source = input.required<WebGLTileSourceType>();
  /** Tile URL template (required for 'xyz' and 'mvt') */
  url = input<string>();
  /** Attribution text */
  attributions = input<string | string[]>();
  /** WebGL tile style (raster expressions) or flat style (MVT) */
  tileStyle = input<WebGLTileStyle | FlatStyleLike>();
  /** Z-index for layer ordering */
  zIndex = input<number>(0);
  /** Opacity (0–1) */
  opacity = input<number>(1);
  /** Layer visibility */
  visible = input<boolean>(true);
  /** Preload low-res tiles up to this many zoom levels */
  preload = input<number>(0);
  /** Style variables for dynamic expressions (e.g. `['var', 'brightness']`) */
  variables = input<Record<string, string | number | boolean | number[]>>();

  // oxlint-disable-next-line no-explicit-any
  private layer: WebGLTileLayer | WebGLVectorTileLayer<any, any> | null = null;
  private sourceInstance: OSM | XYZ | VectorTileSource | null = null;
  private activeMap: OLMap | null = null;
  private mountedSourceType: WebGLTileSourceType | null = null;
  private appliedUrl: string | undefined = undefined;
  private appliedAttributions: string | string[] | undefined = undefined;

  constructor() {
    onMapReady(
      this.mapService,
      (map) => {
        this.activeMap = map;
        this.mountLayer(map);
      },
      (map) => {
        this.activeMap = null;
        this.disposeLayer(map);
      },
    );

    effect(() => {
      const sourceType = this.source();
      const url = this.url();
      const attributions = this.attributions();
      if (!this.activeMap || !this.layer || !this.mountedSourceType) return;

      if (sourceType !== this.mountedSourceType) {
        this.disposeLayer(this.activeMap);
        this.mountLayer(this.activeMap);
        return;
      }

      if (url === this.appliedUrl && attributions === this.appliedAttributions) {
        return;
      }

      const currentSource = this.sourceInstance;
      this.appliedUrl = url;
      this.appliedAttributions = attributions;
      if (!currentSource) return;

      this.zoneHelper.runOutsideAngular(() => {
        if (
          (currentSource instanceof XYZ && !(currentSource instanceof OSM)) ||
          currentSource instanceof VectorTileSource
        ) {
          if (url !== undefined && hasUrlChanged(currentSource.getUrls(), url)) {
            currentSource.setUrl(url);
          }
        }

        const isOsm = currentSource instanceof OSM;
        const currentAttrs = getCurrentAttributions(currentSource);
        const nextAttrs = normalizeAttributions(attributions, isOsm);
        if (!areAttributionsEqual(currentAttrs, nextAttrs)) {
          currentSource.setAttributions(
            isOsm && attributions === undefined ? [OSM_ATTRIBUTION] : attributions,
          );
        }
      });
    });

    effect(() => {
      const currentId = this.id();
      if (this.layer && typeof this.layer.set === 'function') {
        this.zoneHelper.runOutsideAngular(() => {
          this.layer?.set('id', currentId);
        });
      }
    });

    effect(() => {
      const opacity = this.opacity();
      if (this.layer) {
        this.zoneHelper.runOutsideAngular(() => {
          this.layer?.setOpacity(opacity);
        });
      }
    });

    effect(() => {
      const visible = this.visible();
      if (this.layer) {
        this.zoneHelper.runOutsideAngular(() => {
          this.layer?.setVisible(visible);
        });
      }
    });

    effect(() => {
      const zIndex = this.zIndex();
      if (this.layer) {
        this.zoneHelper.runOutsideAngular(() => {
          this.layer?.setZIndex(zIndex);
        });
      }
    });

    effect(() => {
      const style = this.tileStyle();
      const sourceType = this.source();
      if (style && this.layer) {
        this.zoneHelper.runOutsideAngular(() => {
          if (sourceType === 'mvt') {
            (this.layer as WebGLVectorTileLayer).setStyle(style as FlatStyleLike);
          } else {
            (this.layer as WebGLTileLayer).setStyle(style as WebGLTileStyle);
          }
        });
      }
    });

    effect(() => {
      const vars = this.variables();
      if (vars && this.layer) {
        this.zoneHelper.runOutsideAngular(() => {
          // oxlint-disable-next-line no-explicit-any
          this.layer?.updateStyleVariables(vars as any);
        });
      }
    });
  }

  /**
   * Imperatively update style variables without triggering Angular change detection.
   * Ideal for 60FPS animations where you don't want to use the declarative [variables] input.
   */
  updateVariables(vars: Record<string, string | number | boolean | number[]>): void {
    if (this.layer) {
      this.zoneHelper.runOutsideAngular(() => {
        // oxlint-disable-next-line no-explicit-any
        this.layer?.updateStyleVariables(vars as any);
      });
    }
  }

  private mountLayer(map: OLMap): void {
    const sourceType = untracked(() => this.source());
    const url = untracked(() => this.url());
    const attributions = untracked(() => this.attributions());
    const visible = untracked(() => this.visible());
    const opacity = untracked(() => this.opacity());
    const zIndex = untracked(() => this.zIndex());
    const preload = untracked(() => this.preload());
    const tileStyle = untracked(() => this.tileStyle());
    const variables = untracked(() => this.variables());
    const id = untracked(() => this.id());

    this.zoneHelper.runOutsideAngular(() => {
      let tileSource: OSM | XYZ | VectorTileSource;
      switch (sourceType) {
        case 'mvt':
          tileSource = new VectorTileSource({
            format: new MVT(),
            url,
            attributions,
          });
          this.layer = new WebGLVectorTileLayer({
            // oxlint-disable-next-line no-explicit-any
            source: tileSource as any,
            visible,
            opacity,
            zIndex,
            style: (tileStyle as FlatStyleLike) || {},
            ...(variables ? { variables } : {}),
          });
          break;
        case 'xyz':
          tileSource = new XYZ({
            url,
            attributions,
          });
          this.layer = new WebGLTileLayer({
            // oxlint-disable-next-line no-explicit-any
            source: tileSource as any,
            visible,
            opacity,
            zIndex,
            preload,
            ...(tileStyle ? { style: tileStyle as WebGLTileStyle } : {}),
            ...(variables ? { variables } : {}),
          });
          break;
        case 'osm':
        default:
          tileSource = new OSM({
            attributions,
          });
          this.layer = new WebGLTileLayer({
            // oxlint-disable-next-line no-explicit-any
            source: tileSource as any,
            visible,
            opacity,
            zIndex,
            preload,
            ...(tileStyle ? { style: tileStyle as WebGLTileStyle } : {}),
            ...(variables ? { variables } : {}),
          });
          break;
      }

      this.sourceInstance = tileSource;
      this.mountedSourceType = sourceType;
      this.appliedUrl = url;
      this.appliedAttributions = attributions;

      if (this.layer) {
        this.layer.set('id', id);
        // oxlint-disable-next-line no-explicit-any
        map.addLayer(this.layer as any);
      }
    });
  }

  private disposeLayer(map: OLMap | null): void {
    const currentLayer = this.layer;
    const currentSource = this.sourceInstance;
    this.layer = null;
    this.sourceInstance = null;
    this.mountedSourceType = null;
    this.appliedUrl = undefined;
    this.appliedAttributions = undefined;

    this.zoneHelper.runOutsideAngular(() => {
      if (map && currentLayer) {
        map.removeLayer(currentLayer);
      }
      if (currentSource && typeof currentSource.dispose === 'function') {
        currentSource.dispose();
      }
      if (currentLayer && typeof currentLayer.dispose === 'function') {
        try {
          currentLayer.dispose();
        } catch {
          // Ignore WebGL layer disposal errors
        }
      }
    });
  }
}
