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
  getArrowKeyDelta,
  getDefaultMapAccessibilityCoordinator,
  matchesAccessibilityKey,
  OL_A11Y_FOCUS_STYLE,
  OL_A11Y_PICKED_STYLE,
  OL_A11Y_PRIORITY_DECLARATIVE_LAYER,
  OL_A11Y_PRIORITY_DECLARATIVE_MOVE,
  type OlFeatureEvent,
  olFeatureToFeature,
  OlMapAccessibilityCoordinator,
  OlMapService,
  OlZoneHelper,
  type Pixel,
  resolveVectorSourceConfig,
} from '@angular-helpers/openlayers/core';
import OLFeature from 'ol/Feature';
import type OLMap from 'ol/Map';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import { unByKey } from 'ol/Observable';
import type { EventsKey } from 'ol/events';
import { getCenter } from 'ol/extent';
import FeatureFormat from 'ol/format/Feature';
import { Circle as CircleGeom, type Geometry as OLGeometry, Point } from 'ol/geom';
import Translate, { type TranslateEvent } from 'ol/interaction/Translate';
import { get as getProjection, transform } from 'ol/proj';
import type VectorSource from 'ol/source/Vector';
import { OlLayerService } from '../services/layer.service';
import type {
  AutoFitOptions,
  ClusterConfig,
  VectorLayerAccessibilityConfig,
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

const DEFAULT_STEP_PIXELS = 10;
const DEFAULT_LARGE_STEP_PIXELS = 40;
const TRANSLATE_CLICK_GUARD_MS = 100;

const DEFAULT_NEXT_KEYS = [']', 'ArrowRight', 'ArrowDown'] as const;
const DEFAULT_PREV_KEYS = ['[', 'ArrowLeft', 'ArrowUp'] as const;
const DEFAULT_ACTIVATE_KEYS = ['Enter', ' '] as const;
const DEFAULT_MOVE_KEYS = ['m', 'M'] as const;
const DEFAULT_CANCEL_KEYS = ['Escape'] as const;
const ARROW_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

interface PickedFeatureMoveState {
  featureId: string;
  provider: OlVectorFeatureProvider;
  olFeature: OLFeature;
  originalGeometry: OLGeometry | null;
  hadKeyboardFocus: boolean;
}

function getGeometryViewCenter(geom: OLGeometry): [number, number] | null {
  if (geom instanceof Point) {
    const c = geom.getCoordinates();
    return c.length >= 2 ? [c[0], c[1]] : null;
  }
  if (geom instanceof CircleGeom) {
    const c = geom.getCenter();
    return c.length >= 2 ? [c[0], c[1]] : null;
  }
  const extent = geom.getExtent();
  const center = getCenter(extent);
  return Number.isFinite(center[0]) && Number.isFinite(center[1]) ? [center[0], center[1]] : null;
}

function formatAnnouncementCoordinate(coord: Coordinate, projectionCode: string): string {
  const units = getProjection(projectionCode)?.getUnits();
  if (units === 'degrees') {
    return `${coord[0].toFixed(4)}, ${coord[1].toFixed(4)}`;
  }
  return `${Math.round(coord[0])}, ${Math.round(coord[1])}`;
}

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
  private accessibilityCoordinator =
    inject(OlMapAccessibilityCoordinator, { optional: true }) ??
    getDefaultMapAccessibilityCoordinator();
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
  /**
   * Keyboard navigation, activation, and single-pointer relocation config for declarative features.
   * Enabled by default whenever child features observe click/dblclick or set `[draggable]="true"`.
   * Set to `false` or `{ enabled: false }` to opt out.
   */
  accessibility = input<boolean | VectorLayerAccessibilityConfig>(true);

  private readonly readyMap = signal<OLMap | null>(null);
  private focusedFeatureId: string | null = null;
  private pickedMoveState: PickedFeatureMoveState | null = null;
  private lastTranslateEndAt = 0;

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

  private readonly resolvedAccessibilityConfig = computed<VectorLayerAccessibilityConfig | null>(
    () => {
      const cfg = this.accessibility();
      if (cfg === false) return null;
      if (cfg === true) return { enabled: true };
      return cfg.enabled === false ? null : cfg;
    },
  );

  private readonly interactiveFeatureEntries = computed<
    Array<{ id: string; provider: OlVectorFeatureProvider }>
  >(() => {
    const entries: Array<{ id: string; provider: OlVectorFeatureProvider }> = [];
    for (const cmp of this.featureComponents()) {
      const feat = cmp.feature();
      if (!feat?.id) continue;
      const events = cmp.observedEvents();
      if (events.has('click') || events.has('dblclick') || cmp.draggable()) {
        entries.push({ id: feat.id, provider: cmp });
      }
    }
    return entries;
  });

  private readonly hasAccessibleDeclarativeFeatures = computed<boolean>(
    () =>
      this.resolvedAccessibilityConfig() !== null &&
      (this.hasClickObservers() || this.hasDblClickObservers() || this.hasDraggableFeatures()),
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

    // Delegated click listener (at most one per vector layer, active for click observers or single-pointer draggable relocation)
    effect((onCleanup) => {
      const map = this.readyMap();
      const active =
        this.hasClickObservers() ||
        (this.hasDraggableFeatures() && this.resolvedAccessibilityConfig() !== null);
      if (!map || !active || typeof map.on !== 'function') return;

      let key: EventsKey | null = null;
      this.zoneHelper.runOutsideAngular(() => {
        key = map.on('click', (event: MapBrowserEvent) => {
          const a11yEnabled = this.resolvedAccessibilityConfig() !== null;
          const canUseSinglePointerPick =
            a11yEnabled &&
            !this.accessibilityCoordinator.hasHigherPriorityMode(
              map,
              OL_A11Y_PRIORITY_DECLARATIVE_MOVE,
            );

          if (canUseSinglePointerPick && this.pickedMoveState) {
            this.placePickedFeatureAtCoordinate(map, event.coordinate);
            return;
          }

          const hit = this.resolveDeclarativeHit(map, event.pixel);
          if (!hit) return;

          const shouldDispatchClick = hit.provider.hasObserver('click');
          const shouldPickDraggable =
            canUseSinglePointerPick &&
            hit.provider.draggable() &&
            Date.now() - this.lastTranslateEndAt > TRANSLATE_CLICK_GUARD_MS;

          if (!shouldDispatchClick && !shouldPickDraggable) return;

          const feature = this.convertDeclarativeHit(hit.olFeature, map);
          if (shouldDispatchClick) {
            const payload = this.buildFeatureEvent(feature, map, event);
            this.zoneHelper.runInsideAngular(() =>
              hit.provider.dispatchFeatureEvent('click', payload),
            );
          }

          if (shouldPickDraggable && feature.id) {
            this.beginMoveMode(
              map,
              feature.id,
              hit.provider,
              hit.olFeature,
              this.focusedFeatureId === feature.id,
            );
          }
        });
      });

      onCleanup(() => {
        if (key) {
          this.zoneHelper.runOutsideAngular(() => unByKey(key!));
        }
      });
    });

    // Shared map accessibility coordinator mode for keyboard navigation, activation, and move mode
    effect((onCleanup) => {
      const map = this.readyMap();
      const active = this.hasAccessibleDeclarativeFeatures();
      const layerId = this.id();
      if (!map || !active) {
        this.pickedMoveState = null;
        this.focusedFeatureId = null;
        return;
      }

      const unregister = this.accessibilityCoordinator.registerMode({
        id: `declarative-layer:${layerId}`,
        map,
        priority: () =>
          this.pickedMoveState
            ? OL_A11Y_PRIORITY_DECLARATIVE_MOVE
            : OL_A11Y_PRIORITY_DECLARATIVE_LAYER,
        zoneHelper: this.zoneHelper,
        onKeyDown: (event) => this.handleAccessibleKeyDown(map, event),
        onRestoreOverlay: () => this.restoreAccessibleOverlay(map),
      });

      onCleanup(() => {
        this.pickedMoveState = null;
        this.focusedFeatureId = null;
        unregister();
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
    if (this.pickedMoveState) {
      this.pickedMoveState = null;
      this.accessibilityCoordinator.clearOverlay(map);
    }
    if (type === 'dragend') {
      this.lastTranslateEndAt = Date.now();
    }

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

  // =========================================================================
  // ACCESSIBLE KEYBOARD & SINGLE-POINTER BRIDGE (WCAG 2.2 SC 2.1.1 / 2.5.7 / 4.1.3)
  // =========================================================================

  private getUnderlyingVectorSource(): VectorSource | null {
    const layer = this.layerService.getLayer(this.id());
    if (!layer || !('getSource' in layer) || typeof layer.getSource !== 'function') {
      return null;
    }
    type SourceLike = {
      getSource?: () => VectorSource | null | undefined;
      getFeatureById?: (id: string | number) => OLFeature | null;
    };
    const source = (layer as { getSource: () => SourceLike | null }).getSource();
    if (!source) return null;
    if (typeof source.getSource === 'function') {
      return source.getSource() ?? null;
    }
    return source as unknown as VectorSource;
  }

  private getLiveOlFeature(featureId: string): OLFeature | null {
    const source = this.getUnderlyingVectorSource();
    if (!source || typeof source.getFeatureById !== 'function') return null;
    return source.getFeatureById(featureId) ?? null;
  }

  private renderFeatureOverlay(map: OLMap, olFeature: OLFeature, picked: boolean): void {
    const geom = olFeature.getGeometry();
    if (!geom) {
      this.accessibilityCoordinator.clearOverlay(map);
      return;
    }
    const highlight = new OLFeature({ geometry: geom.clone() });
    highlight.setStyle(picked ? OL_A11Y_PICKED_STYLE : OL_A11Y_FOCUS_STYLE);
    this.accessibilityCoordinator.setOverlayFeatures(map, [highlight], this.zoneHelper);
  }

  private restoreAccessibleOverlay(map: OLMap): void {
    if (this.pickedMoveState) {
      this.renderFeatureOverlay(map, this.pickedMoveState.olFeature, true);
      return;
    }
    if (this.focusedFeatureId) {
      const olFeature = this.getLiveOlFeature(this.focusedFeatureId);
      if (olFeature) {
        this.renderFeatureOverlay(map, olFeature, false);
      }
    }
  }

  private handleAccessibleKeyDown(map: OLMap, event: KeyboardEvent): boolean {
    const a11y = this.resolvedAccessibilityConfig();
    if (!a11y) return false;

    const keybindings = a11y.keybindings;
    const key = event.key;

    // Active move mode handles arrows, Enter/Space commit, and Escape cancel
    if (this.pickedMoveState) {
      if (ARROW_KEYS.has(key)) {
        this.nudgePickedFeature(map, key, event.shiftKey, a11y);
        return true;
      }

      if (matchesAccessibilityKey(key, keybindings?.activate, DEFAULT_ACTIVATE_KEYS)) {
        this.commitPickedFeature(map);
        return true;
      }

      if (matchesAccessibilityKey(key, keybindings?.cancel, DEFAULT_CANCEL_KEYS)) {
        this.cancelPickedFeature(map);
        return true;
      }

      return false;
    }

    // Passive focus & activation mode
    if (matchesAccessibilityKey(key, keybindings?.next, DEFAULT_NEXT_KEYS)) {
      this.cycleDeclarativeFeature(map, 1);
      return true;
    }

    if (matchesAccessibilityKey(key, keybindings?.previous, DEFAULT_PREV_KEYS)) {
      this.cycleDeclarativeFeature(map, -1);
      return true;
    }

    if (event.shiftKey && key === 'Enter') {
      this.activateFocusedFeature(map, 'dblclick', event);
      return true;
    }

    if (matchesAccessibilityKey(key, keybindings?.activate, DEFAULT_ACTIVATE_KEYS)) {
      this.activateFocusedFeature(map, 'click', event);
      return true;
    }

    if (matchesAccessibilityKey(key, keybindings?.move, DEFAULT_MOVE_KEYS)) {
      this.startKeyboardMoveMode(map);
      return true;
    }

    if (matchesAccessibilityKey(key, keybindings?.cancel, DEFAULT_CANCEL_KEYS)) {
      if (this.focusedFeatureId) {
        this.focusedFeatureId = null;
        this.accessibilityCoordinator.clearOverlay(map);
        this.accessibilityCoordinator.announce(map, 'Feature focus cleared.');
        return true;
      }
      return false;
    }

    return false;
  }

  private cycleDeclarativeFeature(map: OLMap, delta: 1 | -1): void {
    const entries = this.interactiveFeatureEntries();
    if (entries.length === 0) {
      this.focusedFeatureId = null;
      this.accessibilityCoordinator.clearOverlay(map);
      this.accessibilityCoordinator.announce(map, 'No interactive features available.');
      return;
    }

    const currentIndex = this.focusedFeatureId
      ? entries.findIndex((entry) => entry.id === this.focusedFeatureId)
      : -1;

    const nextIndex =
      currentIndex < 0
        ? delta > 0
          ? 0
          : entries.length - 1
        : (currentIndex + delta + entries.length) % entries.length;

    const target = entries[nextIndex];
    this.focusedFeatureId = target.id;

    const olFeature = this.getLiveOlFeature(target.id);
    if (olFeature) {
      this.renderFeatureOverlay(map, olFeature, false);
    }

    const label = target.provider.accessibleLabel();
    const dragHint = target.provider.draggable()
      ? ', draggable. Press Enter to activate or M to move.'
      : '. Press Enter to activate.';
    this.accessibilityCoordinator.announce(
      map,
      `${label}, feature ${nextIndex + 1} of ${entries.length}${dragHint}`,
    );
  }

  private resolveFocusedEntry(
    preferDraggable = false,
  ): { id: string; provider: OlVectorFeatureProvider } | null {
    const entries = this.interactiveFeatureEntries();
    if (entries.length === 0) return null;

    if (this.focusedFeatureId) {
      const existing = entries.find((entry) => entry.id === this.focusedFeatureId);
      if (existing) return existing;
    }

    const fallback = preferDraggable
      ? (entries.find((entry) => entry.provider.draggable()) ?? entries[0])
      : entries[0];
    this.focusedFeatureId = fallback.id;
    return fallback;
  }

  private activateFocusedFeature(
    map: OLMap,
    type: 'click' | 'dblclick',
    originalEvent: KeyboardEvent,
  ): void {
    const entry = this.resolveFocusedEntry();
    if (!entry) {
      this.accessibilityCoordinator.announce(map, 'No interactive features available.');
      return;
    }

    const olFeature = this.getLiveOlFeature(entry.id);
    if (olFeature) {
      this.renderFeatureOverlay(map, olFeature, false);
    }

    if (!entry.provider.hasObserver(type)) {
      return;
    }

    const feature = olFeature
      ? this.convertDeclarativeHit(olFeature, map)
      : entry.provider.feature();
    if (!feature) return;

    const externalCoord =
      computeGeometryAnchorCoordinate(feature.geometry) ?? ([0, 0] as Coordinate);
    const geomCenter = olFeature?.getGeometry()
      ? getGeometryViewCenter(olFeature.getGeometry()!)
      : null;
    const rawPixel =
      geomCenter && typeof map.getPixelFromCoordinate === 'function'
        ? map.getPixelFromCoordinate(geomCenter)
        : null;
    const pixel: Pixel =
      rawPixel && Number.isFinite(rawPixel[0]) && Number.isFinite(rawPixel[1])
        ? [rawPixel[0], rawPixel[1]]
        : [0, 0];

    const payload: OlFeatureEvent = {
      feature,
      coordinate: externalCoord,
      pixel,
      originalEvent,
    };

    this.zoneHelper.runInsideAngular(() => {
      entry.provider.dispatchFeatureEvent(type, payload);
    });

    const label = entry.provider.accessibleLabel();
    this.accessibilityCoordinator.announce(
      map,
      type === 'dblclick' ? `Double-clicked ${label}.` : `Activated ${label}.`,
    );
  }

  private startKeyboardMoveMode(map: OLMap): void {
    const entry = this.resolveFocusedEntry(true);
    if (!entry) {
      this.accessibilityCoordinator.announce(map, 'No interactive features available.');
      return;
    }

    const label = entry.provider.accessibleLabel();
    if (!entry.provider.draggable()) {
      this.accessibilityCoordinator.announce(map, `${label} is not draggable.`);
      return;
    }

    const olFeature = this.getLiveOlFeature(entry.id);
    if (!olFeature) return;

    this.beginMoveMode(map, entry.id, entry.provider, olFeature, true);
  }

  private beginMoveMode(
    map: OLMap,
    featureId: string,
    provider: OlVectorFeatureProvider,
    olFeature: OLFeature,
    hadKeyboardFocus: boolean,
  ): void {
    const geom = olFeature.getGeometry();
    this.pickedMoveState = {
      featureId,
      provider,
      olFeature,
      originalGeometry: geom ? geom.clone() : null,
      hadKeyboardFocus,
    };

    this.renderFeatureOverlay(map, olFeature, true);

    const feature = this.convertDeclarativeHit(olFeature, map);
    const coordinate = computeGeometryAnchorCoordinate(feature.geometry) ?? ([0, 0] as Coordinate);
    this.emitMoveProgress('dragstart', provider, feature, coordinate);

    const label = provider.accessibleLabel();
    this.accessibilityCoordinator.announce(
      map,
      `Move mode active for ${label}. Use arrow keys to nudge, Shift with arrows for larger steps, click a destination or press Enter to place, or press Escape to cancel.`,
    );
  }

  private nudgePickedFeature(
    map: OLMap,
    key: string,
    shiftKey: boolean,
    a11y: VectorLayerAccessibilityConfig,
  ): void {
    const picked = this.validatePickedMoveState(map);
    if (!picked) return;

    const geom = picked.olFeature.getGeometry();
    if (!geom) return;

    const view = typeof map.getView === 'function' ? map.getView() : null;
    const resolution = view?.getResolution?.() ?? 1;
    const rotation = view?.getRotation?.() ?? 0;
    const stepPx = shiftKey
      ? (a11y.largeStepPixels ?? DEFAULT_LARGE_STEP_PIXELS)
      : (a11y.stepPixels ?? DEFAULT_STEP_PIXELS);
    const delta = getArrowKeyDelta(key, stepPx, resolution, rotation);
    if (!delta) return;

    this.zoneHelper.runOutsideAngular(() => {
      geom.translate(delta[0], delta[1]);
    });
    this.renderFeatureOverlay(map, picked.olFeature, true);

    const feature = this.convertDeclarativeHit(picked.olFeature, map);
    const coordinate = computeGeometryAnchorCoordinate(feature.geometry) ?? ([0, 0] as Coordinate);
    this.emitMoveProgress('drag', picked.provider, feature, coordinate);

    const label = picked.provider.accessibleLabel();
    this.accessibilityCoordinator.announce(
      map,
      `Moved ${label} to ${formatAnnouncementCoordinate(coordinate, this.layerProjection())}.`,
    );
  }

  private placePickedFeatureAtCoordinate(map: OLMap, targetViewCoord: number[]): void {
    const picked = this.validatePickedMoveState(map);
    if (!picked || !targetViewCoord || targetViewCoord.length < 2) return;

    const geom = picked.olFeature.getGeometry();
    if (!geom) return;

    const currentCenter = getGeometryViewCenter(geom);
    if (currentCenter) {
      const dx = targetViewCoord[0] - currentCenter[0];
      const dy = targetViewCoord[1] - currentCenter[1];
      this.zoneHelper.runOutsideAngular(() => {
        geom.translate(dx, dy);
      });
    }

    const feature = this.convertDeclarativeHit(picked.olFeature, map);
    const coordinate =
      computeGeometryAnchorCoordinate(feature.geometry) ??
      this.toExternalCoordinate(targetViewCoord, map);

    this.emitMoveProgress('drag', picked.provider, feature, coordinate);
    this.finalizePickedFeature(map, picked, feature, coordinate);
  }

  private commitPickedFeature(map: OLMap): void {
    const picked = this.validatePickedMoveState(map);
    if (!picked) return;

    const feature = this.convertDeclarativeHit(picked.olFeature, map);
    const coordinate = computeGeometryAnchorCoordinate(feature.geometry) ?? ([0, 0] as Coordinate);
    this.finalizePickedFeature(map, picked, feature, coordinate);
  }

  private finalizePickedFeature(
    map: OLMap,
    picked: PickedFeatureMoveState,
    feature: Feature,
    coordinate: Coordinate,
  ): void {
    this.pickedMoveState = null;

    this.zoneHelper.runInsideAngular(() => {
      picked.provider.commitDraggedGeometry(feature.geometry, coordinate);
      if (picked.provider.hasObserver('dragend')) {
        picked.provider.dispatchDragEvent('dragend', { feature, coordinate });
      }
    });

    if (picked.hadKeyboardFocus && this.focusedFeatureId === picked.featureId) {
      this.renderFeatureOverlay(map, picked.olFeature, false);
    } else {
      this.accessibilityCoordinator.clearOverlay(map);
    }

    const label = picked.provider.accessibleLabel();
    this.accessibilityCoordinator.announce(
      map,
      `Placed ${label} at ${formatAnnouncementCoordinate(coordinate, this.layerProjection())}.`,
    );
  }

  private cancelPickedFeature(map: OLMap): void {
    const picked = this.pickedMoveState;
    if (!picked) return;

    this.pickedMoveState = null;

    if (picked.originalGeometry) {
      this.zoneHelper.runOutsideAngular(() => {
        picked.olFeature.setGeometry(picked.originalGeometry!.clone());
      });
    }

    if (picked.provider.hasActiveAnchor()) {
      this.zoneHelper.runInsideAngular(() => {
        picked.provider.setDragAnchorCoordinate(null);
      });
    } else {
      picked.provider.setDragAnchorCoordinate(null);
    }

    if (picked.hadKeyboardFocus && this.focusedFeatureId === picked.featureId) {
      this.renderFeatureOverlay(map, picked.olFeature, false);
    } else {
      this.accessibilityCoordinator.clearOverlay(map);
    }

    const label = picked.provider.accessibleLabel();
    this.accessibilityCoordinator.announce(map, `Cancelled moving ${label}.`);
  }

  private validatePickedMoveState(map: OLMap): PickedFeatureMoveState | null {
    const picked = this.pickedMoveState;
    if (!picked) return null;

    const currentProvider = this.declarativeFeatureMap().get(picked.featureId);
    if (!currentProvider || !currentProvider.draggable()) {
      this.pickedMoveState = null;
      this.accessibilityCoordinator.clearOverlay(map);
      return null;
    }

    return picked;
  }

  private emitMoveProgress(
    type: 'dragstart' | 'drag',
    provider: OlVectorFeatureProvider,
    feature: Feature,
    coordinate: Coordinate,
  ): void {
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
