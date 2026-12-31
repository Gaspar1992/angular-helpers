// OlVectorLayerComponent

import {
  ChangeDetectionStrategy,
  afterNextRender,
  Component,
  computed,
  contentChild,
  contentChildren,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import {
  type Coordinate,
  type Feature,
  type OlFeatureEvent,
  type Pixel,
  olFeatureToFeature,
  OlMapService,
  OlZoneHelper,
  resolveVectorSourceConfig,
} from '@angular-helpers/openlayers/core';
import type OLFeature from 'ol/Feature';
import type OLMap from 'ol/Map';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import { unByKey } from 'ol/Observable';
import type { EventsKey } from 'ol/events';
import FeatureFormat from 'ol/format/Feature';
import Translate, { type TranslateEvent } from 'ol/interaction/Translate';
import { transform } from 'ol/proj';
import { OlLayerService } from '../services/layer.service';
import type {
  AutoFitOptions,
  ClusterConfig,
  VectorLayerConfig,
  VectorSourceConfig,
} from '../models/layer.types';
import { OlClusterComponent } from './cluster.component';
import {
  computeGeometryAnchorCoordinate,
  OL_VECTOR_FEATURE,
  OL_VECTOR_LAYER_PROJECTION,
  type OlVectorFeatureProvider,
} from './vector-feature.token';

function unwrapDeclarativeOlFeature(olFeature: OLFeature, layerId: string): OLFeature | null {
  let current: OLFeature = olFeature;

  // Unwrap spider feature if it belongs to this layer (or has no layer id)
  const spiderFeature = current.get('spider-feature') as OLFeature | undefined;
  if (spiderFeature) {
    const spiderLayerId = current.get('cluster-layer-id') as string | undefined;
    if (spiderLayerId && spiderLayerId !== layerId) {
      return null;
    }
    current = spiderFeature;
  }

  // Unwrap single-item cluster feature; ignore multi-item clusters
  const clustered = current.get('features');
  if (Array.isArray(clustered)) {
    if (clustered.length !== 1) {
      return null;
    }
    current = clustered[0] as OLFeature;
  }

  return current;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-vector-layer',
  template: '<ng-content />',
  providers: [
    {
      provide: OL_VECTOR_LAYER_PROJECTION,
      useFactory: () => inject(OlVectorLayerComponent).layerProjection,
    },
  ],
})
export class OlVectorLayerComponent {
  private layerService = inject(OlLayerService);
  private mapService = inject(OlMapService);
  private zoneHelper = inject(OlZoneHelper);
  private destroyRef = inject(DestroyRef);
  id = input.required<string>();
  source = input<VectorSourceConfig | string | Feature[] | undefined>(undefined);
  features = input<Feature[] | undefined>(undefined);
  url = input<string>();
  format = input<'geojson' | 'topojson' | 'kml' | FeatureFormat>();
  zIndex = input<number>(0);
  opacity = input<number>(1);
  visible = input<boolean>(true);
  // oxlint-disable-next-line no-explicit-any
  style = input<any | ((feature: Feature, resolution: number) => any)>();
  cluster = input<ClusterConfig>();
  clusterComponent = contentChild(OlClusterComponent);
  featureComponents = contentChildren(OL_VECTOR_FEATURE);
  coordinateProjection = input<string>('EPSG:4326');
  autoFit = input<boolean | AutoFitOptions>(false);

  private readonly readyMap = signal<OLMap | null>(null);

  readonly resolvedSourceConfig = computed<VectorSourceConfig>(() =>
    resolveVectorSourceConfig(this.source(), {
      features: this.features(),
      url: this.url(),
      format: this.format(),
      coordinateProjection: this.coordinateProjection(),
      autoFit: this.autoFit(),
    }),
  );

  readonly layerProjection = computed<string>(
    () => this.resolvedSourceConfig().coordinateProjection ?? 'EPSG:4326',
  );

  readonly declarativeFeatures = computed<Feature[]>(() =>
    this.featureComponents()
      .map((cmp) => cmp.feature())
      .filter((feature): feature is Feature => feature !== null),
  );

  readonly combinedFeatures = computed<Feature[] | undefined>(() => {
    const configFeatures = this.resolvedSourceConfig().features;
    const childFeatures = this.declarativeFeatures();
    if (childFeatures.length === 0) {
      return configFeatures;
    }
    return configFeatures ? [...configFeatures, ...childFeatures] : childFeatures;
  });

  private readonly declarativeFeatureMap = computed<ReadonlyMap<string, OlVectorFeatureProvider>>(
    () => {
      const byId = new Map<string, OlVectorFeatureProvider>();
      for (const cmp of this.featureComponents()) {
        const feat = cmp.feature();
        if (feat?.id) {
          byId.set(feat.id, cmp);
        }
      }
      return byId;
    },
  );

  private readonly hasClickObservers = computed<boolean>(() =>
    this.featureComponents().some((cmp) => cmp.observedEvents().has('click')),
  );

  private readonly hasDblClickObservers = computed<boolean>(() =>
    this.featureComponents().some((cmp) => cmp.observedEvents().has('dblclick')),
  );

  private readonly hasHoverObservers = computed<boolean>(() =>
    this.featureComponents().some((cmp) => {
      const events = cmp.observedEvents();
      return events.has('pointerenter') || events.has('pointerleave');
    }),
  );

  private readonly hasDraggableFeatures = computed<boolean>(() =>
    this.featureComponents().some((cmp) => cmp.draggable()),
  );

  private readonly sourceConfigKey = computed(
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

  constructor() {
    let hadDeclarativeFeatures = false;
    let destroyed = false;
    let unsubscribeReady: (() => void) | undefined;

    // Initialize layer after DOM is ready
    afterNextRender(() => {
      if (destroyed) return;
      const clusterCmp = this.clusterComponent();
      const resolvedClusterConfig: ClusterConfig | undefined =
        this.cluster() ??
        (clusterCmp
          ? {
              enabled: true,
              distance: clusterCmp.distance(),
              minDistance: clusterCmp.minDistance(),
              showCount: clusterCmp.showCount(),
              featureStyle: clusterCmp.featureStyle(),
              spiderfyOnSelect: clusterCmp.spiderfyOnSelect(),
              onSpiderfyClick: (f) => clusterCmp.spiderfyClick.emit(f),
            }
          : undefined);

      const config = this.resolvedSourceConfig();
      const initialFeatures = this.combinedFeatures();
      if (this.declarativeFeatures().length > 0) {
        hadDeclarativeFeatures = true;
      }
      this.layerService.addLayer({
        id: this.id(),
        type: 'vector',
        features: initialFeatures,
        url: config.url,
        format: config.format,
        zIndex: this.zIndex(),
        opacity: this.opacity(),
        visible: this.visible(),
        style: this.style(),
        cluster: resolvedClusterConfig,
        coordinateProjection: config.coordinateProjection,
        autoFit: config.autoFit,
      } as VectorLayerConfig);

      const attachMap = (map: OLMap) => {
        if (destroyed) return;
        this.readyMap.set(map);
        const autoFitActive = config.autoFit;
        if (autoFitActive) {
          const parsedOptions = typeof autoFitActive === 'object' ? autoFitActive : undefined;
          this.setupFitListener(config.url, parsedOptions);
        }
      };

      const map = this.mapService.getMap();
      if (map) {
        attachMap(map);
      } else {
        const cleanup = this.mapService.onReady((ready) => {
          attachMap(ready);
        }, this.destroyRef);
        if (typeof cleanup === 'function') {
          if (destroyed) {
            cleanup();
          } else {
            unsubscribeReady = cleanup;
          }
        }
      }
    });

    // Effect to sync features when input or projected child features change
    effect(() => {
      const config = this.resolvedSourceConfig();
      const childFeatures = this.declarativeFeatures();
      const hasChildren = childFeatures.length > 0;
      const mergedFeatures = this.combinedFeatures();
      const currentFeatures =
        mergedFeatures !== undefined ? mergedFeatures : hadDeclarativeFeatures ? [] : undefined;

      if (hasChildren) {
        hadDeclarativeFeatures = true;
      }

      if (currentFeatures === undefined && config.url) {
        return;
      }
      this.layerService.updateFeatures(this.id(), currentFeatures);

      // Fit to layer reactively if autoFit is active
      if (this.layerService.getLayer(this.id())) {
        const autoFitActive = config.autoFit;
        if (autoFitActive) {
          const parsedOptions = typeof autoFitActive === 'object' ? autoFitActive : undefined;
          queueMicrotask(() => {
            this.layerService.fitToLayer(this.id(), parsedOptions);
          });
        }
      }
    });

    let isInitialConfigSync = true;
    effect(() => {
      const { url, format, coordinateProjection } = this.sourceConfigKey();
      if (isInitialConfigSync) {
        isInitialConfigSync = false;
        return;
      }

      this.layerService.updateVectorLayerConfig(this.id(), {
        url,
        format,
        coordinateProjection,
        features: untracked(() => this.combinedFeatures()),
      });
    });

    effect(() => {
      this.layerService.setOpacity(this.id(), this.opacity());
    });

    effect(() => {
      this.layerService.setVisibility(this.id(), this.visible());
    });

    effect(() => {
      this.layerService.setZIndex(this.id(), this.zIndex());
    });

    effect(() => {
      this.layerService.setStyle(this.id(), this.style());
    });

    // Reactive cluster distance updates
    effect(() => {
      const clusterCmp = this.clusterComponent();
      if (clusterCmp) {
        const dist = clusterCmp.distance();
        const minDst = clusterCmp.minDistance();
        // Since we are inside effect, these will trigger when distance changes
        this.layerService.setClusterDistance(this.id(), dist);
        this.layerService.setClusterMinDistance(this.id(), minDst);
      }
    });

    // Delegated click listener (at most one per vector layer, only when observed)
    effect((onCleanup) => {
      const map = this.readyMap();
      const active = this.hasClickObservers();
      if (!map || !active || typeof map.on !== 'function') return;

      let key: EventsKey | null = null;
      this.zoneHelper.runOutsideAngular(() => {
        key = map.on('click', (event: MapBrowserEvent) => {
          const hit = this.resolveDeclarativeHit(map, event.pixel);
          if (!hit || !hit.provider.hasObserver('click')) return;
          const feature = this.convertDeclarativeHit(hit.olFeature, map);
          const payload = this.buildFeatureEvent(feature, map, event);
          this.zoneHelper.runInsideAngular(() =>
            hit.provider.dispatchFeatureEvent('click', payload),
          );
        });
      });

      onCleanup(() => {
        if (key) {
          this.zoneHelper.runOutsideAngular(() => unByKey(key!));
        }
      });
    });

    // Delegated dblclick listener (at most one per vector layer, only when observed)
    effect((onCleanup) => {
      const map = this.readyMap();
      const active = this.hasDblClickObservers();
      if (!map || !active || typeof map.on !== 'function') return;

      let key: EventsKey | null = null;
      this.zoneHelper.runOutsideAngular(() => {
        key = map.on('dblclick', (event: MapBrowserEvent) => {
          const hit = this.resolveDeclarativeHit(map, event.pixel);
          if (!hit || !hit.provider.hasObserver('dblclick')) return;
          const feature = this.convertDeclarativeHit(hit.olFeature, map);
          const payload = this.buildFeatureEvent(feature, map, event);
          this.zoneHelper.runInsideAngular(() =>
            hit.provider.dispatchFeatureEvent('dblclick', payload),
          );
        });
      });

      onCleanup(() => {
        if (key) {
          this.zoneHelper.runOutsideAngular(() => unByKey(key!));
        }
      });
    });

    // Delegated pointermove listener for pointerEnter / pointerLeave transitions
    effect((onCleanup) => {
      const map = this.readyMap();
      const active = this.hasHoverObservers();
      if (!map || !active || typeof map.on !== 'function') return;

      let hoveredProvider: OlVectorFeatureProvider | null = null;
      let key: EventsKey | null = null;
      let rafId: number | null = null;
      let pendingEvent: MapBrowserEvent | null = null;
      let disposed = false;

      const cancelPendingFrame = () => {
        if (rafId !== null) {
          if (typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(rafId);
          }
          rafId = null;
        }
        pendingEvent = null;
      };

      const processHoverEvent = (event: MapBrowserEvent) => {
        if (disposed) return;

        const hit = this.resolveDeclarativeHit(map, event.pixel);
        const nextProvider = hit?.provider ?? null;
        if (nextProvider === hoveredProvider) return;

        const prevProvider = hoveredProvider;
        hoveredProvider = nextProvider;

        if (prevProvider && prevProvider.hasObserver('pointerleave')) {
          const prevFeature = prevProvider.feature();
          if (prevFeature) {
            const leavePayload = this.buildFeatureEvent(prevFeature, map, event);
            this.zoneHelper.runInsideAngular(() =>
              prevProvider.dispatchFeatureEvent('pointerleave', leavePayload),
            );
          }
        }

        if (!disposed && hit && nextProvider && nextProvider.hasObserver('pointerenter')) {
          const enterFeature = this.convertDeclarativeHit(hit.olFeature, map);
          const enterPayload = this.buildFeatureEvent(enterFeature, map, event);
          this.zoneHelper.runInsideAngular(() =>
            nextProvider.dispatchFeatureEvent('pointerenter', enterPayload),
          );
        }
      };

      this.zoneHelper.runOutsideAngular(() => {
        key = map.on('pointermove', (event: MapBrowserEvent) => {
          if (event.dragging) {
            cancelPendingFrame();
            return;
          }

          pendingEvent = event;
          if (rafId !== null) return;

          if (typeof requestAnimationFrame !== 'function') {
            const latestEvent = pendingEvent;
            pendingEvent = null;
            if (latestEvent) {
              this.zoneHelper.runOutsideAngular(() => processHoverEvent(latestEvent));
            }
            return;
          }

          this.zoneHelper.runOutsideAngular(() => {
            rafId = requestAnimationFrame(() => {
              rafId = null;
              const latestEvent = pendingEvent;
              pendingEvent = null;
              if (latestEvent) {
                processHoverEvent(latestEvent);
              }
            });
          });
        });
      });

      onCleanup(() => {
        disposed = true;
        cancelPendingFrame();
        hoveredProvider = null;
        if (key) {
          this.zoneHelper.runOutsideAngular(() => unByKey(key!));
        }
      });
    });

    // Single OpenLayers Translate interaction for draggable declarative features
    effect((onCleanup) => {
      const map = this.readyMap();
      const active = this.hasDraggableFeatures();
      if (!map || !active || typeof map.addInteraction !== 'function') return;

      let translate: Translate | null = null;
      const keys: EventsKey[] = [];

      this.zoneHelper.runOutsideAngular(() => {
        translate = new Translate({
          layers: (candidateLayer) => candidateLayer === this.layerService.getLayer(this.id()),
          filter: (olFeature) => {
            const unwrapped = unwrapDeclarativeOlFeature(olFeature as OLFeature, this.id());
            if (!unwrapped) return false;
            const featureId = unwrapped.getId()?.toString();
            if (!featureId) return false;
            const provider = this.declarativeFeatureMap().get(featureId);
            return provider !== undefined && provider.draggable();
          },
        });

        keys.push(
          translate.on('translatestart', (event: TranslateEvent) => {
            this.handleTranslateEvent('dragstart', event, map);
          }),
          translate.on('translating', (event: TranslateEvent) => {
            this.handleTranslateEvent('drag', event, map);
          }),
          translate.on('translateend', (event: TranslateEvent) => {
            this.handleTranslateEvent('dragend', event, map);
          }),
        );

        map.addInteraction(translate);
      });

      onCleanup(() => {
        this.zoneHelper.runOutsideAngular(() => {
          unByKey(keys);
          if (translate) {
            if (typeof map.removeInteraction === 'function') {
              map.removeInteraction(translate);
            }
            translate.dispose();
          }
        });
      });
    });

    // Cleanup when component is destroyed
    this.destroyRef.onDestroy(() => {
      destroyed = true;
      unsubscribeReady?.();
      unsubscribeReady = undefined;
      this.layerService.removeLayer(this.id());
    });
  }

  private setupFitListener(url: string | undefined, parsedOptions: AutoFitOptions | undefined) {
    const layer = this.layerService.getLayer(this.id());
    if (layer && 'getSource' in layer && typeof layer.getSource === 'function') {
      type EventSourceLike = {
        getSource?: () => EventSourceLike | null | undefined;
        on?: (event: string, cb: () => void) => void;
      };
      const source = (layer as { getSource: () => EventSourceLike | null }).getSource();
      if (source) {
        const vectorSource = typeof source.getSource === 'function' ? source.getSource() : source;

        if (vectorSource) {
          if (url) {
            vectorSource.on?.('featuresloadend', () => {
              this.layerService.fitToLayer(this.id(), parsedOptions);
            });
          } else {
            this.layerService.fitToLayer(this.id(), parsedOptions);
          }
        }
      }
    }
  }

  private getMapViewProjection(map: OLMap): string {
    return (
      (typeof map.getView === 'function' ? map.getView()?.getProjection()?.getCode() : undefined) ??
      'EPSG:3857'
    );
  }

  private toExternalCoordinate(coord: number[], map: OLMap): Coordinate {
    const targetProj = this.layerProjection();
    const sourceProj = this.getMapViewProjection(map);
    if (sourceProj === targetProj) {
      return [coord[0], coord[1]];
    }
    const transformed = transform(coord, sourceProj, targetProj);
    return [transformed[0], transformed[1]];
  }

  private resolveDeclarativeHit(
    map: OLMap,
    pixel: number[],
  ): { olFeature: OLFeature; provider: OlVectorFeatureProvider } | null {
    if (typeof map.forEachFeatureAtPixel !== 'function') return null;

    const layer = this.layerService.getLayer(this.id());
    if (!layer) return null;

    const layerId = this.id();
    const byId = this.declarativeFeatureMap();

    let matched: {
      olFeature: OLFeature;
      provider: OlVectorFeatureProvider;
    } | null = null;

    try {
      map.forEachFeatureAtPixel(
        pixel,
        (candidate) => {
          const unwrapped = unwrapDeclarativeOlFeature(candidate as OLFeature, layerId);
          if (!unwrapped) return undefined;

          const featureId = unwrapped.getId()?.toString();
          if (!featureId) return undefined;

          const provider = byId.get(featureId);
          if (!provider) return undefined;

          matched = { olFeature: unwrapped, provider };
          return true;
        },
        {
          layerFilter: (candidateLayer) =>
            candidateLayer === layer || candidateLayer.get('is-spider-layer') === true,
        },
      );
    } catch {
      return null;
    }

    return matched;
  }

  private convertDeclarativeHit(olFeature: OLFeature, map: OLMap): Feature {
    return olFeatureToFeature(olFeature, {
      sourceProjection: this.layerProjection(),
      targetProjection: this.getMapViewProjection(map),
    });
  }

  private buildFeatureEvent(feature: Feature, map: OLMap, event: MapBrowserEvent): OlFeatureEvent {
    return {
      feature,
      coordinate: this.toExternalCoordinate(event.coordinate, map),
      pixel: [event.pixel[0], event.pixel[1]] as Pixel,
      ...(event.originalEvent ? { originalEvent: event.originalEvent } : {}),
    };
  }

  private handleTranslateEvent(
    type: 'dragstart' | 'drag' | 'dragend',
    event: TranslateEvent,
    map: OLMap,
  ): void {
    const features = event.features?.getArray?.() ?? [];
    if (features.length === 0) return;

    const layerId = this.id();
    const byId = this.declarativeFeatureMap();
    const coordProj = this.layerProjection();
    const viewProj = this.getMapViewProjection(map);

    for (let i = 0; i < features.length; i++) {
      const unwrapped = unwrapDeclarativeOlFeature(features[i] as OLFeature, layerId);
      if (!unwrapped) continue;

      const featureId = unwrapped.getId()?.toString();
      if (!featureId) continue;

      const provider = byId.get(featureId);
      if (!provider || !provider.draggable()) continue;

      const feature = olFeatureToFeature(unwrapped, {
        sourceProjection: coordProj,
        targetProjection: viewProj,
      });
      const coordinate =
        computeGeometryAnchorCoordinate(feature.geometry) ??
        this.toExternalCoordinate(event.coordinate, map);

      if (type === 'dragend') {
        this.zoneHelper.runInsideAngular(() => {
          provider.commitDraggedGeometry(feature.geometry, coordinate);
          if (provider.hasObserver('dragend')) {
            provider.dispatchDragEvent('dragend', { feature, coordinate });
          }
        });
      } else {
        const shouldEnterAngular = provider.hasObserver(type) || provider.hasActiveAnchor();
        if (shouldEnterAngular) {
          this.zoneHelper.runInsideAngular(() => {
            provider.setDragAnchorCoordinate(coordinate);
            if (provider.hasObserver(type)) {
              provider.dispatchDragEvent(type, { feature, coordinate });
            }
          });
        } else {
          provider.setDragAnchorCoordinate(coordinate);
        }
      }
    }
  }
}
