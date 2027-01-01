import { inject, Injectable, signal, computed } from '@angular/core';
import VectorLayer from 'ol/layer/Vector';
import TileLayer from 'ol/layer/Tile';
import ImageLayer from 'ol/layer/Image';
import OSM, { ATTRIBUTION as OSM_ATTRIBUTION } from 'ol/source/OSM';
import XYZ from 'ol/source/XYZ';
import TileWMS from 'ol/source/TileWMS';
import ImageWMS from 'ol/source/ImageWMS';
import ImageStatic from 'ol/source/ImageStatic';
import VectorSource from 'ol/source/Vector';
import type ClusterSource from 'ol/source/Cluster';
import FeatureFormat from 'ol/format/Feature';
import type BaseLayer from 'ol/layer/Base';
import type OLMap from 'ol/Map';
import { expandUrl } from 'ol/uri';
import {
  clearFeatureSyncCache,
  getMapViewProjection,
  OlMapService,
  OlZoneHelper,
  syncVectorSourceFeatures,
  type Extent,
} from '@angular-helpers/openlayers/core';
import type {
  VectorLayerConfig,
  HeatmapLayerConfig,
  SourceConfig,
  ImageSourceConfig,
  AnyLayerConfig,
  AutoFitOptions,
} from '../models/layer.types';
import { buildImageSource, buildTileSource } from '../utils/source-builders.util';
import { SpiderficationManager } from '../utils/spiderfication.manager';
import {
  buildClusterSource,
  CORE_LAYER_FACTORIES,
  DEFAULT_FORMAT_FACTORIES,
  OL_FORMAT_FACTORIES,
  OL_LAYER_FACTORIES,
} from '../registries/layer-registry';

const STYLE_PROP = '__angular_helpers_style__';

interface HeatmapLayerLike extends BaseLayer {
  setBlur(blur: number): void;
  setRadius(radius: number): void;
  getSource(): VectorSource | null;
}

function isHeatmapLayer(layer: BaseLayer): layer is HeatmapLayerLike {
  return (
    'setBlur' in layer &&
    typeof (layer as { setBlur?: unknown }).setBlur === 'function' &&
    'setRadius' in layer &&
    typeof (layer as { setRadius?: unknown }).setRadius === 'function'
  );
}

interface SourceWrapper {
  getSource?: () => unknown;
  clear?: (fast?: boolean) => void;
  dispose?: () => void;
}

function getLayerSource(layer: BaseLayer): SourceWrapper | null {
  if ('getSource' in layer && typeof (layer as { getSource?: unknown }).getSource === 'function') {
    return (layer as { getSource: () => SourceWrapper | null }).getSource();
  }
  return null;
}

function disposeSourceTree(source: SourceWrapper): void {
  if (typeof source.getSource === 'function') {
    const underlying = source.getSource() as SourceWrapper | null | undefined;
    if (underlying && typeof underlying.dispose === 'function') {
      clearFeatureSyncCache(underlying);
      underlying.clear?.(true);
      underlying.dispose();
    }
  }
  if (typeof source.dispose === 'function') {
    clearFeatureSyncCache(source);
    source.clear?.(true);
    source.dispose();
  }
}

type ConcreteTileSourceType = 'osm' | 'xyz' | 'wms';

function cloneSourceConfig(source: SourceConfig): SourceConfig {
  return {
    ...source,
    ...(Array.isArray(source.attributions) ? { attributions: [...source.attributions] } : {}),
    ...(source.params ? { params: { ...source.params } } : {}),
  };
}

function cloneImageSourceConfig(source: ImageSourceConfig): ImageSourceConfig {
  return {
    ...source,
    ...(source.params ? { params: { ...source.params } } : {}),
    ...(source.imageExtent ? { imageExtent: [...source.imageExtent] as Extent } : {}),
  };
}

function areExtentsEqual(
  current: readonly number[] | null | undefined,
  next: readonly number[] | null | undefined,
): boolean {
  if (!current && !next) return true;
  if (!current || !next || current.length !== next.length) return false;
  for (let i = 0; i < current.length; i++) {
    if (current[i] !== next[i]) return false;
  }
  return true;
}

function normalizeTileSourceType(type: SourceConfig['type']): ConcreteTileSourceType {
  if (type === 'xyz' || type === 'wms') {
    return type;
  }
  return 'osm';
}

function getTileSourceType(source: unknown): ConcreteTileSourceType | null {
  if (source instanceof OSM) return 'osm';
  if (source instanceof TileWMS) return 'wms';
  if (source instanceof XYZ) return 'xyz';
  return null;
}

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

function getCurrentAttributions(source: OSM | XYZ | TileWMS): string[] | null {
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

export interface LayerInfo {
  id: string;
  type: 'vector' | 'tile' | 'image' | 'heatmap';
  visible: boolean;
  opacity: number;
  zIndex: number;
}

@Injectable()
export class OlLayerService {
  private mapService = inject(OlMapService);
  private zoneHelper = inject(OlZoneHelper);
  private layerFactories = inject(OL_LAYER_FACTORIES, { optional: true }) ?? CORE_LAYER_FACTORIES;
  private formatFactories =
    inject(OL_FORMAT_FACTORIES, { optional: true }) ?? DEFAULT_FORMAT_FACTORIES;
  private layerCache = new Map<string, BaseLayer>();
  private pendingConfigs: AnyLayerConfig[] = [];
  private pendingAsyncLayerIds = new Set<string>();
  private heatmapBuilderPromise: Promise<
    (config: HeatmapLayerConfig, targetProjection?: string) => BaseLayer
  > | null = null;
  private layerState = signal<LayerInfo[]>([]);
  private spiderManager = new SpiderficationManager(this.layerCache);

  readonly layers = computed(() => this.layerState());
  readonly visibleLayers = computed(() => this.layerState().filter((l) => l.visible));
  readonly tileLayers = computed(() => this.layerState().filter((l) => l.type === 'tile'));
  readonly vectorLayers = computed(() => this.layerState().filter((l) => l.type === 'vector'));

  addLayer(config: AnyLayerConfig): { id: string } {
    if (this.layerCache.has(config.id)) {
      return { id: config.id };
    }

    const map = this.mapService.getMap();
    if (!map) {
      const queuedConfig: AnyLayerConfig =
        config.type === 'vector' && config.cluster
          ? { ...config, cluster: { ...config.cluster } }
          : config.type === 'tile'
            ? { ...config, source: cloneSourceConfig(config.source) }
            : config.type === 'image'
              ? { ...config, source: cloneImageSourceConfig(config.source) }
              : { ...config };
      this.pendingConfigs.push(queuedConfig);
      this.mapService.onReady((readyMap) => this.flushPending(readyMap));
      return { id: config.id };
    }

    return this.createLayer(config, map);
  }

  private flushPending(map: OLMap): void {
    const pending = this.pendingConfigs.splice(0);
    for (const config of pending) {
      if (!this.layerCache.has(config.id)) {
        this.createLayer(config, map);
      }
    }
  }

  private createVectorSource(config: VectorLayerConfig, map: OLMap): VectorSource {
    const sourceOptions: { url?: string; format?: FeatureFormat } = {};

    if (config.url) {
      sourceOptions.url = config.url;
    }

    const targetProj = getMapViewProjection(map);
    const sourceProj = config.coordinateProjection ?? 'EPSG:4326';
    const formatOptions = { dataProjection: sourceProj, featureProjection: targetProj };

    const fmt = config.format ?? (config.url ? 'geojson' : undefined);

    if (fmt) {
      if (fmt instanceof FeatureFormat) {
        sourceOptions.format = fmt;
      } else {
        const formatFactory = this.formatFactories[fmt];
        if (formatFactory) {
          sourceOptions.format = formatFactory(formatOptions);
        }
      }
    }

    return new VectorSource(sourceOptions);
  }

  private createLayer(config: AnyLayerConfig, map: OLMap): { id: string } {
    const factory = this.layerFactories[config.type];

    if (!factory && config.type === 'heatmap') {
      if (this.pendingAsyncLayerIds.has(config.id)) {
        return { id: config.id };
      }
      this.pendingAsyncLayerIds.add(config.id);
      const heatmapConfig: HeatmapLayerConfig = { ...(config as HeatmapLayerConfig) };
      this.pendingConfigs.push(heatmapConfig);

      this.heatmapBuilderPromise ??= import('../utils/heatmap-builder.impl')
        .then((m) => m.buildHeatmapLayerImpl)
        .catch((err) => {
          this.heatmapBuilderPromise = null;
          throw err;
        });

      void this.heatmapBuilderPromise
        .then((buildHeatmap) => {
          const idx = this.pendingConfigs.indexOf(heatmapConfig);
          if (idx !== -1) this.pendingConfigs.splice(idx, 1);
          if (!this.pendingAsyncLayerIds.delete(config.id) || this.layerCache.has(config.id)) {
            return;
          }
          this.zoneHelper.runOutsideAngular(() => {
            const layer = buildHeatmap(heatmapConfig, getMapViewProjection(map));
            map.addLayer(layer);
            this.layerCache.set(config.id, layer);
          });
          this.updateLayerState();
        })
        .catch(() => {
          const idx = this.pendingConfigs.indexOf(heatmapConfig);
          if (idx !== -1) this.pendingConfigs.splice(idx, 1);
          this.pendingAsyncLayerIds.delete(config.id);
        });

      return { id: config.id };
    }

    this.zoneHelper.runOutsideAngular(() => {
      if (!factory) {
        return;
      }

      const layer = factory(config, {
        map,
        createVectorSource: (vConfig, targetMap) => this.createVectorSource(vConfig, targetMap),
        spiderManager: this.spiderManager,
      });

      if (layer) {
        map.addLayer(layer);
        this.layerCache.set(config.id, layer);
      }
    });

    if (!this.layerCache.has(config.id)) {
      return { id: config.id };
    }

    this.updateLayerState();
    return { id: config.id };
  }

  getLayer(id: string): BaseLayer | undefined {
    return this.layerCache.get(id);
  }

  hasLayer(id: string): boolean {
    return this.layerCache.has(id);
  }

  removeLayer(id: string): void {
    this.pendingAsyncLayerIds.delete(id);
    const pendingIdx = this.pendingConfigs.findIndex((c) => c.id === id);
    if (pendingIdx !== -1) {
      this.pendingConfigs.splice(pendingIdx, 1);
      return;
    }

    const map = this.mapService.getMap();
    const layer = this.layerCache.get(id);
    if (map && layer) {
      this.zoneHelper.runOutsideAngular(() => {
        map.removeLayer(layer);

        // Explicitly dispose sources to prevent memory leaks
        const source = getLayerSource(layer);
        if (source) {
          disposeSourceTree(source);
        }

        layer.dispose();
      });
      this.layerCache.delete(id);
      this.updateLayerState();
    }
  }

  updateVectorLayerConfig(id: string, config: Partial<VectorLayerConfig>): void {
    const layer = this.layerCache.get(id);
    if (!layer) {
      const pending = this.pendingConfigs.find((c) => c.id === id);
      if (pending && pending.type === 'vector') {
        if ('url' in config) pending.url = config.url;
        if ('format' in config) pending.format = config.format;
        if ('coordinateProjection' in config) {
          pending.coordinateProjection = config.coordinateProjection;
        }
        if ('features' in config) pending.features = config.features;
        if ('cluster' in config) {
          pending.cluster = config.cluster ? { ...config.cluster } : config.cluster;
        }
        if ('style' in config) pending.style = config.style;
      }
      return;
    }
    if (!(layer instanceof VectorLayer)) return;

    const oldSource = layer.getSource();
    const map = this.mapService.getMap();
    const nextConfig = {
      ...(layer.get('cluster-config') ? { cluster: layer.get('cluster-config') } : {}),
      ...(layer.get('style-fn') !== undefined ? { style: layer.get('style-fn') } : {}),
      ...config,
    } as VectorLayerConfig;

    let nextSource: VectorSource;
    let clusterSource: ClusterSource | undefined;

    this.zoneHelper.runOutsideAngular(() => {
      nextSource = this.createVectorSource(nextConfig, map ?? ({} as OLMap));
      const clusterCfg = nextConfig.cluster;
      if (clusterCfg?.enabled) {
        clusterSource = buildClusterSource(
          nextSource,
          clusterCfg.distance ?? 40,
          clusterCfg.minDistance ?? 20,
        );
      }
    });

    if (clusterSource) {
      layer.setSource(clusterSource);
    } else {
      layer.setSource(nextSource!);
    }

    if (oldSource) {
      this.zoneHelper.runOutsideAngular(() => {
        disposeSourceTree(oldSource as unknown as SourceWrapper);
      });
    }

    layer.set('coordinate-projection', nextConfig.coordinateProjection ?? 'EPSG:4326');
    this.updateFeatures(id, nextConfig.features ?? []);
    this.updateLayerState();
  }

  updateTileLayerSource(id: string, source: SourceConfig): void {
    const layer = this.layerCache.get(id);
    if (!layer) {
      const pending = this.pendingConfigs.find((c) => c.id === id);
      if (pending && pending.type === 'tile') {
        pending.source = cloneSourceConfig(source);
      }
      return;
    }
    if (!(layer instanceof TileLayer)) return;

    const currentSource = layer.getSource();
    const currentType = getTileSourceType(currentSource);
    const nextType = normalizeTileSourceType(source.type);

    this.zoneHelper.runOutsideAngular(() => {
      if (!currentSource || currentType !== nextType) {
        const nextSource = buildTileSource(source);
        layer.setSource(nextSource);
        if (currentSource) {
          disposeSourceTree(currentSource as unknown as SourceWrapper);
        }
        return;
      }

      if (currentSource instanceof TileWMS) {
        currentSource.setParams(source.params ?? {});
        if (source.url !== undefined && hasUrlChanged(currentSource.getUrls(), source.url)) {
          currentSource.setUrl(source.url);
        }
      } else if (currentSource instanceof XYZ && !(currentSource instanceof OSM)) {
        if (source.url !== undefined && hasUrlChanged(currentSource.getUrls(), source.url)) {
          currentSource.setUrl(source.url);
        }
      }

      if (
        currentSource instanceof OSM ||
        currentSource instanceof XYZ ||
        currentSource instanceof TileWMS
      ) {
        const isOsm = currentSource instanceof OSM;
        const currentAttrs = getCurrentAttributions(currentSource);
        const nextAttrs = normalizeAttributions(source.attributions, isOsm);
        if (!areAttributionsEqual(currentAttrs, nextAttrs)) {
          currentSource.setAttributions(
            isOsm && source.attributions === undefined ? [OSM_ATTRIBUTION] : source.attributions,
          );
        }
      }
    });
  }

  updateImageLayerSource(id: string, source: ImageSourceConfig): void {
    const layer = this.layerCache.get(id);
    if (!layer) {
      const pending = this.pendingConfigs.find((c) => c.id === id);
      if (pending && pending.type === 'image') {
        pending.source = cloneImageSourceConfig(source);
      }
      return;
    }
    if (!(layer instanceof ImageLayer)) return;

    const currentSource = layer.getSource();
    const nextType = source.type === 'static' ? 'static' : 'wms';

    this.zoneHelper.runOutsideAngular(() => {
      if (currentSource instanceof ImageWMS && nextType === 'wms') {
        if (currentSource.getUrl() === source.url) {
          currentSource.setParams(source.params ?? {});
          return;
        }
      } else if (currentSource instanceof ImageStatic && nextType === 'static') {
        const nextExtent = source.imageExtent ?? [0, 0, 1, 1];
        if (
          currentSource.getUrl() === source.url &&
          areExtentsEqual(currentSource.getImageExtent(), nextExtent)
        ) {
          return;
        }
      }

      const nextSource = buildImageSource(source);
      layer.setSource(nextSource);
      if (currentSource) {
        disposeSourceTree(currentSource as unknown as SourceWrapper);
      }
    });
  }

  setVisibility(id: string, visible: boolean): void {
    const layer = this.layerCache.get(id);
    if (layer) {
      layer.setVisible(visible);
      this.updateLayerState();
    } else {
      const pending = this.pendingConfigs.find((c) => c.id === id);
      if (pending) pending.visible = visible;
    }
  }

  toggleVisibility(id: string): boolean {
    const layer = this.layerCache.get(id);
    if (layer) {
      const newVisible = !layer.getVisible();
      layer.setVisible(newVisible);
      this.updateLayerState();
      return newVisible;
    }
    return false;
  }

  setOpacity(id: string, opacity: number): void {
    const layer = this.layerCache.get(id);
    if (layer) {
      layer.setOpacity(opacity);
      this.updateLayerState();
    } else {
      const pending = this.pendingConfigs.find((c) => c.id === id);
      if (pending) pending.opacity = opacity;
    }
  }

  setZIndex(id: string, zIndex: number): void {
    const layer = this.layerCache.get(id);
    if (layer) {
      layer.setZIndex(zIndex);
      this.updateLayerState();
    } else {
      const pending = this.pendingConfigs.find((c) => c.id === id);
      if (pending) pending.zIndex = zIndex;
    }
  }

  setStyle(id: string, style: VectorLayerConfig['style']): void {
    const layer = this.layerCache.get(id);
    if (layer instanceof VectorLayer) {
      const setUserStyle = layer.get('set-user-style') as
        | ((nextStyle: VectorLayerConfig['style']) => void)
        | undefined;
      this.zoneHelper.runOutsideAngular(() => {
        if (typeof setUserStyle === 'function') {
          setUserStyle(style);
        }
        layer.changed();
      });
    } else if (!layer) {
      const pending = this.pendingConfigs.find((c) => c.id === id);
      if (pending && pending.type === 'vector') {
        (pending as VectorLayerConfig).style = style;
      }
    }
  }

  setClusterDistance(id: string, distance: number): void {
    const layer = this.layerCache.get(id);
    if (layer instanceof VectorLayer) {
      const source = layer.getSource();
      if (source && 'setDistance' in source) {
        (source as ClusterSource).setDistance(distance);
      }
    } else if (!layer) {
      const pending = this.pendingConfigs.find((c) => c.id === id);
      if (pending && pending.type === 'vector' && pending.cluster) {
        pending.cluster.distance = distance;
      }
    }
  }

  setClusterMinDistance(id: string, minDistance: number): void {
    const layer = this.layerCache.get(id);
    if (layer instanceof VectorLayer) {
      const source = layer.getSource();
      if (source && 'setMinDistance' in source) {
        (source as ClusterSource).setMinDistance(minDistance);
      }
    } else if (!layer) {
      const pending = this.pendingConfigs.find((c) => c.id === id);
      if (pending && pending.type === 'vector' && pending.cluster) {
        pending.cluster.minDistance = minDistance;
      }
    }
  }

  setHeatmapProperties(
    id: string,
    props: { blur?: number; radius?: number; weight?: HeatmapLayerConfig['weight'] },
  ): void {
    const layer = this.layerCache.get(id);
    if (layer && isHeatmapLayer(layer)) {
      this.zoneHelper.runOutsideAngular(() => {
        if (props.blur !== undefined) layer.setBlur(props.blur);
        if (props.radius !== undefined) layer.setRadius(props.radius);
        if ('weight' in props) {
          const setHeatmapWeight = layer.get('set-heatmap-weight') as
            | ((nextWeight: HeatmapLayerConfig['weight']) => boolean)
            | undefined;
          if (typeof setHeatmapWeight === 'function' && setHeatmapWeight(props.weight)) {
            layer.getSource()?.changed();
            layer.changed();
          }
        }
      });
    } else {
      const pending = this.pendingConfigs.find((c) => c.id === id);
      if (pending && pending.type === 'heatmap') {
        const heatmapConfig = pending as HeatmapLayerConfig;
        if (props.blur !== undefined) heatmapConfig.blur = props.blur;
        if (props.radius !== undefined) heatmapConfig.radius = props.radius;
        if ('weight' in props) heatmapConfig.weight = props.weight;
      }
    }
  }

  isVisible(id: string): boolean {
    return this.layerCache.get(id)?.getVisible() ?? false;
  }

  getOpacity(id: string): number {
    return this.layerCache.get(id)?.getOpacity() ?? 1;
  }

  getZIndex(id: string): number {
    return this.layerCache.get(id)?.getZIndex() ?? 0;
  }

  clearFeatures(id: string): void {
    const layer = this.layerCache.get(id);
    if (!layer) {
      const pending = this.pendingConfigs.find((c) => c.id === id);
      if (pending && (pending.type === 'vector' || pending.type === 'heatmap')) {
        pending.features = [];
      }
      return;
    }
    if (!(layer instanceof VectorLayer || isHeatmapLayer(layer))) return;
    const source = layer.getSource();
    if (!source) return;

    const clusterSource = source as unknown as { getSource?: () => VectorSource };
    const vectorSource = clusterSource.getSource
      ? clusterSource.getSource()
      : (source as VectorSource);

    if (vectorSource) {
      clearFeatureSyncCache(vectorSource);
      vectorSource.clear();
    }
  }

  updateFeatures(id: string, features: VectorLayerConfig['features']): void {
    const layer = this.layerCache.get(id);
    if (!layer) {
      const pending = this.pendingConfigs.find((c) => c.id === id);
      if (
        pending &&
        (pending.type === 'vector' || pending.type === 'heatmap') &&
        features !== undefined
      ) {
        pending.features = features;
      }
      return;
    }
    if (!(layer instanceof VectorLayer || isHeatmapLayer(layer))) return;

    const sourceProj = layer.get('coordinate-projection') ?? 'EPSG:4326';
    const map = this.mapService.getMap();
    const targetProj = getMapViewProjection(map);

    const source = layer.getSource();
    if (!source) return;

    const clusterSource = source as unknown as { getSource?: () => VectorSource };
    const vectorSource = clusterSource.getSource
      ? clusterSource.getSource()
      : (source as VectorSource);

    if (!(vectorSource instanceof VectorSource)) return;

    if (features) {
      this.zoneHelper.runOutsideAngular(() => {
        syncVectorSourceFeatures(vectorSource, features, {
          sourceProjection: sourceProj,
          targetProjection: targetProj,
          styleProp: STYLE_PROP,
        });
      });
    }
  }

  fitToLayer(id: string, options?: AutoFitOptions): void {
    const map = this.mapService.getMap();
    if (!map) return;

    const layer = this.layerCache.get(id);
    if (!layer || !(layer instanceof VectorLayer || isHeatmapLayer(layer))) return;

    const source = layer.getSource();
    if (!source) return;

    // Unwrap ClusterSource to the underlying VectorSource if necessary
    const vectorSource =
      'getSource' in source && typeof source.getSource === 'function' ? source.getSource() : source;

    if (!vectorSource || typeof vectorSource.getExtent !== 'function') return;

    const extent = vectorSource.getExtent();

    // Validate extent: must be of length 4, all elements finite, and not the default empty extent
    if (
      !extent ||
      extent.length !== 4 ||
      !extent.every((val: number) => isFinite(val)) ||
      (extent[0] === Infinity &&
        extent[1] === Infinity &&
        extent[2] === -Infinity &&
        extent[3] === -Infinity)
    ) {
      return;
    }

    const view = map.getView();
    if (!view) return;

    this.zoneHelper.runOutsideAngular(() => {
      view.fit(extent, {
        padding: options?.padding,
        duration: options?.duration,
      });
    });
  }

  private updateLayerState(): void {
    const layers: LayerInfo[] = [];
    this.layerCache.forEach((layer, id) => {
      let type = 'vector';
      if (isHeatmapLayer(layer)) type = 'heatmap';
      else if (layer instanceof TileLayer) type = 'tile';
      else if (layer instanceof ImageLayer) type = 'image';

      layers.push({
        id,
        type: type as 'vector' | 'tile' | 'image' | 'heatmap',
        visible: layer.getVisible(),
        opacity: layer.getOpacity(),
        zIndex: layer.getZIndex() ?? 0,
      });
    });
    this.layerState.set(layers.sort((a, b) => a.zIndex - b.zIndex));
  }
}
