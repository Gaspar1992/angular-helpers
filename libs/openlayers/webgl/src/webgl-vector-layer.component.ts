// OlWebGLVectorLayerComponent (dedicated @angular-helpers/openlayers/webgl entry point)
// GPU-accelerated vector layer for large datasets (10k+ features).
// Uses FlatStyleLike instead of ol/style/Style. Must be manually disposed.

import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
} from '@angular/core';
import type { Feature } from '@angular-helpers/openlayers/core';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import {
  clearFeatureSyncCache,
  resolveVectorSourceConfig,
  syncVectorSourceFeatures,
  type AutoFitOptions,
  type VectorSourceConfig,
} from '@angular-helpers/openlayers/layers';
import VectorSource from 'ol/source/Vector';
import WebGLVectorLayer from 'ol/layer/WebGLVector';
import type { FlatStyleLike } from 'ol/style/flat';
import type FeatureFormat from 'ol/format/Feature';

export const DEFAULT_WEBGL_FLAT_STYLE: FlatStyleLike = {
  'circle-radius': 5,
  'circle-fill-color': '#3b82f6',
};

/**
 * GPU-accelerated vector layer for rendering large datasets.
 *
 * Exported from `@angular-helpers/openlayers/webgl` so consumers can defer
 * WebGL shader bundles cleanly with Angular `@defer`.
 */
@Component({
  selector: 'ol-webgl-vector-layer',
  template: '',
})
export class OlWebGLVectorLayerComponent {
  private mapService = inject(OlMapService);
  private zoneHelper = inject(OlZoneHelper);
  private destroyRef = inject(DestroyRef);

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

  private layer: WebGLVectorLayer | null = null;
  private vectorSource = new VectorSource();

  constructor() {
    afterNextRender(() => {
      const map = this.mapService.getMap();
      if (!map) return;

      this.syncFeatures(this.features());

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
    });

    effect(() => {
      const currentFeatures = this.features();
      if (this.layer) {
        this.syncFeatures(currentFeatures);
      }
    });

    effect(() => {
      const style = this.flatStyle();
      this.layer?.setStyle(style);
    });

    effect(() => {
      const opacity = this.opacity();
      this.layer?.setOpacity(opacity);
    });

    effect(() => {
      const visible = this.visible();
      this.layer?.setVisible(visible);
    });

    effect(() => {
      const zIndex = this.zIndex();
      this.layer?.setZIndex(zIndex);
    });

    effect(() => {
      const vars = this.variables();
      if (vars && this.layer) {
        this.layer.updateStyleVariables(vars);
      }
    });

    this.destroyRef.onDestroy(() => {
      const map = this.mapService.getMap();
      this.zoneHelper.runOutsideAngular(() => {
        if (map && this.layer) {
          map.removeLayer(this.layer);
        }
        if (this.vectorSource) {
          clearFeatureSyncCache(this.vectorSource);
          this.vectorSource.clear(true);
          this.vectorSource.dispose();
        }
        if (this.layer) {
          try {
            this.layer.dispose();
          } catch {
            // Ignore WebGL layer disposal errors
          }
        }
      });
    });
  }

  updateVariables(vars: Record<string, string | number | boolean | number[]>): void {
    if (this.layer) {
      this.layer.updateStyleVariables(vars);
    }
  }

  private syncFeatures(features: Feature[]): void {
    const sourceProjection = this.coordinateProjection();
    this.zoneHelper.runOutsideAngular(() => {
      syncVectorSourceFeatures(this.vectorSource, features ?? [], {
        sourceProjection,
        targetProjection: 'EPSG:3857',
      });
    });
  }
}
