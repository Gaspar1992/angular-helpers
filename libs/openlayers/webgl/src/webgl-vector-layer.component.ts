// OlWebGLVectorLayerComponent (dedicated @angular-helpers/openlayers/webgl entry point)
// GPU-accelerated vector layer for large datasets (10k+ features).
// Uses FlatStyleLike instead of ol/style/Style. Must be manually disposed.

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import {
  clearFeatureSyncCache,
  getMapViewProjection,
  OlMapService,
  OlZoneHelper,
  onMapReady,
  resolveVectorSourceConfig,
  syncVectorSourceFeatures,
  type AutoFitOptions,
  type Feature,
  type VectorSourceConfig,
} from '@angular-helpers/openlayers/core';
import type OLMap from 'ol/Map';
import { unByKey } from 'ol/Observable';
import type { EventsKey } from 'ol/events';
import FeatureFormat from 'ol/format/Feature';
import GeoJSON from 'ol/format/GeoJSON';
import KML from 'ol/format/KML';
import TopoJSON from 'ol/format/TopoJSON';
import VectorSource from 'ol/source/Vector';
import WebGLVectorLayer from 'ol/layer/WebGLVector';
import type { FlatStyleLike } from 'ol/style/flat';

export const DEFAULT_WEBGL_FLAT_STYLE: FlatStyleLike = {
  'circle-radius': 5,
  'circle-fill-color': '#3b82f6',
};

interface SourceConfigKey {
  url: string | undefined;
  format: 'geojson' | 'topojson' | 'kml' | FeatureFormat | undefined;
  coordinateProjection: string | undefined;
}

/**
 * GPU-accelerated vector layer for rendering large datasets.
 *
 * Exported from `@angular-helpers/openlayers/webgl` so consumers can defer
 * WebGL shader bundles cleanly with Angular `@defer`.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-webgl-vector-layer',
  template: '',
})
export class OlWebGLVectorLayerComponent {
  private mapService = inject(OlMapService);
  private zoneHelper = inject(OlZoneHelper);

  id = input.required<string>();
  source = input<VectorSourceConfig | string | Feature[] | undefined>(undefined);
  features = input<Feature[]>([]);
  url = input<string>();
  format = input<'geojson' | 'topojson' | 'kml' | FeatureFormat>();
  coordinateProjection = input<string>('EPSG:4326');
  autoFit = input<boolean | AutoFitOptions>(false);
  flatStyle = input<FlatStyleLike>(DEFAULT_WEBGL_FLAT_STYLE);
  zIndex = input<number>(0);
  opacity = input<number>(1);
  visible = input<boolean>(true);
  disableHitDetection = input<boolean>(true);
  variables = input<Record<string, string | number | boolean | number[]>>();

  readonly resolvedSourceConfig = computed<VectorSourceConfig>(() =>
    resolveVectorSourceConfig(this.source(), {
      features: this.features(),
      url: this.url(),
      format: this.format(),
      coordinateProjection: this.coordinateProjection(),
      autoFit: this.autoFit(),
    }),
  );

  private readonly sourceConfigKey = computed<SourceConfigKey>(
    () => {
      const config = this.resolvedSourceConfig();
      return {
        url: config.url,
        format: config.format,
        coordinateProjection: config.coordinateProjection,
      };
    },
    {
      equal: (a, b) =>
        a.url === b.url &&
        a.format === b.format &&
        a.coordinateProjection === b.coordinateProjection,
    },
  );

  private readonly resolvedFeatures = computed<Feature[] | undefined>(
    () => this.resolvedSourceConfig().features,
  );

  private readonly resolvedAutoFit = computed<boolean | AutoFitOptions | undefined>(
    () => this.resolvedSourceConfig().autoFit,
  );

  private layer: WebGLVectorLayer | null = null;
  private vectorSource: VectorSource = new VectorSource();
  private activeMap: OLMap | null = null;
  private appliedSourceKey: SourceConfigKey | null = null;
  private fitListenerKey: EventsKey | null = null;

  constructor() {
    onMapReady(
      this.mapService,
      (map) => {
        this.activeMap = map;
        const config = this.resolvedSourceConfig();

        this.zoneHelper.runOutsideAngular(() => {
          if (config.url) {
            const oldSource = this.vectorSource;
            this.vectorSource = this.createVectorSource(config, map);
            this.disposeVectorSource(oldSource);
            if (config.features && config.features.length > 0) {
              this.syncFeatures(config.features, config.coordinateProjection, map);
            }
          } else {
            this.syncFeatures(config.features ?? [], config.coordinateProjection, map);
          }

          this.appliedSourceKey = {
            url: config.url,
            format: config.format,
            coordinateProjection: config.coordinateProjection,
          };

          try {
            this.layer = new WebGLVectorLayer({
              source: this.vectorSource,
              style: this.flatStyle(),
              visible: this.visible(),
              opacity: this.opacity(),
              zIndex: this.zIndex(),
              disableHitDetection: this.disableHitDetection(),
              ...(this.variables() ? { variables: this.variables() } : {}),
            });

            this.layer.set('id', this.id());
            map.addLayer(this.layer);
          } catch {
            // WebGL Vector Layer failed to initialize (e.g., not supported by browser)
          }

          this.setupAutoFit(map, config.url, config.autoFit);
        });
      },
      (map) => {
        this.activeMap = null;
        this.appliedSourceKey = null;
        this.zoneHelper.runOutsideAngular(() => {
          this.clearFitListener();
          if (map && this.layer) {
            map.removeLayer(this.layer);
          }
          if (this.vectorSource) {
            this.disposeVectorSource(this.vectorSource);
          }
          if (this.layer) {
            try {
              this.layer.dispose();
            } catch {
              // Ignore WebGL layer disposal errors
            }
            this.layer = null;
          }
        });
      },
    );

    effect(() => {
      const nextKey = this.sourceConfigKey();
      if (!this.layer || !this.appliedSourceKey) return;

      const prevKey = this.appliedSourceKey;
      if (
        nextKey.url === prevKey.url &&
        nextKey.format === prevKey.format &&
        nextKey.coordinateProjection === prevKey.coordinateProjection
      ) {
        return;
      }

      this.appliedSourceKey = nextKey;
      const config = untracked(() => this.resolvedSourceConfig());
      const map = this.activeMap ?? this.mapService.getMap();

      if (nextKey.url !== prevKey.url || Boolean(nextKey.url)) {
        this.zoneHelper.runOutsideAngular(() => {
          this.clearFitListener();
          const oldSource = this.vectorSource;
          const nextSource = this.createVectorSource(config, map);
          this.vectorSource = nextSource;

          if (this.layer && typeof this.layer.setSource === 'function') {
            this.layer.setSource(nextSource);
          }

          this.disposeVectorSource(oldSource);

          if (!config.url || (config.features && config.features.length > 0)) {
            this.syncFeatures(config.features ?? [], config.coordinateProjection, map);
          }

          if (map) {
            this.setupAutoFit(map, config.url, config.autoFit);
          }
        });
        return;
      }

      this.syncFeatures(config.features ?? [], config.coordinateProjection, map);
      if (map && config.autoFit) {
        this.fitToSource(map, config.autoFit);
      }
    });

    effect(() => {
      const currentFeatures = this.resolvedFeatures();
      if (!this.layer) return;

      const config = untracked(() => this.resolvedSourceConfig());
      if (config.url && (!currentFeatures || currentFeatures.length === 0)) {
        return;
      }

      const map = this.activeMap ?? this.mapService.getMap();
      this.syncFeatures(currentFeatures ?? [], config.coordinateProjection, map);
      if (map && !config.url && config.autoFit) {
        this.fitToSource(map, config.autoFit);
      }
    });

    effect(() => {
      const autoFit = this.resolvedAutoFit();
      if (!this.layer || !this.activeMap) return;

      const url = untracked(() => this.resolvedSourceConfig().url);
      this.zoneHelper.runOutsideAngular(() => {
        this.setupAutoFit(this.activeMap!, url, autoFit);
      });
    });

    effect(() => {
      const id = this.id();
      if (this.layer && typeof this.layer.set === 'function') {
        this.zoneHelper.runOutsideAngular(() => {
          this.layer?.set('id', id);
        });
      }
    });

    effect(() => {
      const style = this.flatStyle();
      if (this.layer) {
        this.zoneHelper.runOutsideAngular(() => {
          this.layer?.setStyle(style);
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
      const vars = this.variables();
      if (vars && this.layer) {
        this.zoneHelper.runOutsideAngular(() => {
          this.layer?.updateStyleVariables(vars);
        });
      }
    });
  }

  updateVariables(vars: Record<string, string | number | boolean | number[]>): void {
    if (this.layer) {
      this.zoneHelper.runOutsideAngular(() => {
        this.layer?.updateStyleVariables(vars);
      });
    }
  }

  private createVectorSource(config: VectorSourceConfig, map: OLMap | null): VectorSource {
    if (!config.url) {
      return new VectorSource();
    }

    const sourceProjection = config.coordinateProjection ?? 'EPSG:4326';
    const targetProjection = getMapViewProjection(map);
    const fmt = config.format ?? 'geojson';

    let format: FeatureFormat | undefined;
    if (fmt instanceof FeatureFormat) {
      format = fmt;
    } else if (fmt === 'topojson') {
      format = new TopoJSON({
        dataProjection: sourceProjection,
      });
    } else if (fmt === 'kml') {
      format = new KML();
    } else {
      format = new GeoJSON({
        dataProjection: sourceProjection,
        featureProjection: targetProjection,
      });
    }

    return new VectorSource({
      url: config.url,
      format,
    });
  }

  private disposeVectorSource(source: VectorSource): void {
    clearFeatureSyncCache(source);
    source.clear(true);
    source.dispose();
  }

  private clearFitListener(): void {
    if (this.fitListenerKey) {
      unByKey(this.fitListenerKey);
      this.fitListenerKey = null;
    }
  }

  private setupAutoFit(
    map: OLMap,
    url: string | undefined,
    autoFit: boolean | AutoFitOptions | undefined,
  ): void {
    this.clearFitListener();
    if (!autoFit) return;

    if (url) {
      this.fitListenerKey = this.vectorSource.on('featuresloadend', () => {
        if (!this.activeMap) return;
        const latestAutoFit = untracked(() => this.resolvedSourceConfig().autoFit);
        if (latestAutoFit) {
          this.fitToSource(this.activeMap, latestAutoFit);
        }
      });
      return;
    }

    this.fitToSource(map, autoFit);
  }

  private fitToSource(map: OLMap, autoFit: boolean | AutoFitOptions): void {
    const extent = this.vectorSource.getExtent();
    if (
      !extent ||
      extent.length !== 4 ||
      !extent.every((val) => Number.isFinite(val)) ||
      (extent[0] === Infinity &&
        extent[1] === Infinity &&
        extent[2] === -Infinity &&
        extent[3] === -Infinity)
    ) {
      return;
    }

    const view = typeof map.getView === 'function' ? map.getView() : null;
    if (!view || typeof view.fit !== 'function') return;

    const options = typeof autoFit === 'object' ? autoFit : undefined;
    this.zoneHelper.runOutsideAngular(() => {
      view.fit(extent, {
        padding: options?.padding,
        duration: options?.duration,
      });
    });
  }

  private syncFeatures(features: Feature[], sourceProjection?: string, map?: OLMap | null): void {
    const resolvedSourceProjection =
      sourceProjection ?? this.resolvedSourceConfig().coordinateProjection ?? 'EPSG:4326';
    const targetProjection = getMapViewProjection(
      map ?? this.activeMap ?? this.mapService.getMap(),
    );
    this.zoneHelper.runOutsideAngular(() => {
      syncVectorSourceFeatures(this.vectorSource, features ?? [], {
        sourceProjection: resolvedSourceProjection,
        targetProjection,
      });
    });
  }
}
