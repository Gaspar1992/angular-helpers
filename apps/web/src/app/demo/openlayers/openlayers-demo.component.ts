import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  inputBinding,
  outputBinding,
  runInInjectionContext,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import {
  OlMapComponent,
  OlMapService,
  OlTimeService,
  type MapClickEvent,
} from '@angular-helpers/openlayers/core';
import { fromLonLat, transformExtent } from 'ol/proj';
import {
  OlVectorLayerComponent,
  OlClusterComponent,
  OlHeatmapLayerComponent,
  OlLayerService,
} from '@angular-helpers/openlayers/layers';
import { OlWebGLVectorLayerComponent } from '@angular-helpers/openlayers/webgl';
import type { TileLayerConfig } from '@angular-helpers/openlayers/layers';
import {
  OlZoomControlComponent,
  OlAttributionControlComponent,
  OlScaleLineControlComponent,
  OlFullscreenControlComponent,
  OlRotateControlComponent,
  OlLayerSwitcherComponent,
  OlBasemapSwitcherComponent,
  OlGeolocationControlComponent,
  ROTATE_CONTROL_MAP_SERVICE,
} from '@angular-helpers/openlayers/controls';
import {
  OlInteractionService,
  InteractionStateService,
  SelectInteractionService,
  loadMeasurementInteractionService,
  type MeasurementInteractionService,
} from '@angular-helpers/openlayers/interactions';
import {
  OlPopupComponent,
  OlPopupService,
  OlTooltipDirective,
} from '@angular-helpers/openlayers/overlays';
import type { LayerSwitcherItem } from '@angular-helpers/openlayers/controls';
import type { Feature } from '@angular-helpers/openlayers/core';

import { DemoCityCardComponent } from './components/demo-city-card.component';
import { FeatureInspectorComponent } from './components/feature-inspector.component';
import { MapTelemetryComponent } from './components/map-telemetry.component';

import { OPENLAYERS_DEMO_BASEMAPS } from './openlayers-demo.constants';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoFieldComponent } from '../shared/demo-field.component';
import { WidgetErrorFallbackComponent } from '../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { DemoCardComponent } from '../shared/demo-card.component';
import { OPENLAYERS_SNIPPETS } from './openlayers.snippets';

export type MapToolMode = 'none' | 'select' | 'draw' | 'modify' | 'measure';

interface WebGLVariableUpdatable {
  updateVariables(vars: Record<string, string | number | boolean | number[]>): void;
}

@Component({
  encapsulation: ViewEncapsulation.None,
  selector: 'app-openlayers-demo',
  imports: [
    DecimalPipe,
    OlMapComponent,
    OlVectorLayerComponent,
    OlClusterComponent,
    OlZoomControlComponent,
    OlAttributionControlComponent,
    OlScaleLineControlComponent,
    OlFullscreenControlComponent,
    OlRotateControlComponent,
    OlLayerSwitcherComponent,
    OlBasemapSwitcherComponent,
    OlGeolocationControlComponent,
    OlHeatmapLayerComponent,
    OlWebGLVectorLayerComponent,
    OlPopupComponent,
    OlTooltipDirective,
    FeatureInspectorComponent,
    MapTelemetryComponent,
    DemoHeroComponent,
    DemoFieldComponent,
    WidgetErrorFallbackComponent,
    DemoCardComponent,
  ],
  styleUrl: './openlayers-demo.component.css',
  providers: [
    OlMapService,
    OlLayerService,
    OlInteractionService,
    InteractionStateService,
    SelectInteractionService,
    OlPopupService,
    { provide: ROTATE_CONTROL_MAP_SERVICE, useExisting: OlMapService },
    OlTimeService,
  ],
  templateUrl: './openlayers-demo.component.html',
})
export class OpenLayersDemoComponent {
  protected readonly mapDemo = OPENLAYERS_SNIPPETS.interactiveMap;
  private layerService = inject(OlLayerService);
  private mapService = inject(OlMapService);
  private popupService = inject(OlPopupService);
  private injector = inject(Injector);
  private destroyRef = inject(DestroyRef);
  private measurementService: MeasurementInteractionService | null = null;
  private measurementServicePromise: Promise<MeasurementInteractionService> | null = null;
  private measureRequestId = 0;
  readonly interactionService = inject(OlInteractionService);
  private stateService = inject(InteractionStateService);
  private fpsRafId: number | null = null;
  private fpsLastSampleTime = 0;
  private fpsFrameCount = 0;

  protected readonly isBrowser = signal(false);
  protected basemaps = OPENLAYERS_DEMO_BASEMAPS;

  center = signal<[number, number]>([2.17, 41.38]);
  zoom = signal<number>(12);

  // WebGL Performance Demo state
  webglActive = signal<boolean>(true);
  heatmapActive = signal<boolean>(false);
  webglPointCount = signal<number>(5000);
  webglFeatures = signal<Feature[]>([]);
  lastGenerationTimeMs = signal<number | null>(null);
  benchmarkFps = signal<number | null>(null);
  canvasCautionActive = computed(
    () =>
      !this.webglActive() &&
      (this.webglPointCount() > 10000 || this.webglFeatures().length > 10000),
  );
  timeAnimationActive = signal<boolean>(false);
  timeSvc = inject(OlTimeService);
  webglLayer = viewChild<WebGLVariableUpdatable>('webglLayer');
  webglPointRadius = signal<number>(5);

  lastClick = signal<MapClickEvent | null>(null);
  activeBasemap = signal<string>('osm');

  // Unified map tool mode state
  activeTool = signal<MapToolMode>('none');
  selectActive = computed(() => this.activeTool() === 'select');
  drawActive = computed(() => this.activeTool() === 'draw');
  modifyActive = computed(() => this.activeTool() === 'modify');
  measureActive = computed(() => this.activeTool() === 'measure');
  drawType = signal<'Polygon' | 'LineString' | 'Point' | 'Circle' | 'Ellipse' | 'Donut'>('Polygon');
  measureType = signal<'Polygon' | 'LineString'>('LineString');

  activeToolHint = computed<string | null>(() => {
    const mode = this.activeTool();
    if (mode === 'draw') {
      switch (this.drawType()) {
        case 'Point':
          return 'Click on the map to place a point';
        case 'Circle':
        case 'Ellipse':
        case 'Donut':
          return 'Click center, drag to size, click to finish';
        case 'LineString':
        case 'Polygon':
        default:
          return 'Click to add points, double-click to finish';
      }
    }
    if (mode === 'measure') {
      return this.measureType() === 'Polygon'
        ? 'Click corners to measure area, double-click to finish'
        : 'Click points to measure distance, double-click to finish';
    }
    return null;
  });

  // Count of drawn features (OL Draw manages the actual source directly)
  drawnCount = signal<number>(0);

  // Layer visibility states (derived from service for 2-way sync)
  layerVisibility = computed(() => {
    const visibility: Record<string, boolean> = {};
    this.layerService.layers().forEach((l) => {
      visibility[l.id] = l.visible;
    });
    // Add defaults for layers that might not be registered yet
    return {
      cities: true,
      heatmap: this.heatmapActive(),
      'drawn-features': true,
      ...visibility,
    };
  });

  // Currently active/selected layer for visual feedback (defaults to cities for Quick Navigation)
  activeLayerId = signal<string | null>('cities');

  // Selected city derived from the Select interaction's first selected feature.
  selectedCity = computed(() => {
    const selected = this.interactionService.selectedFeatures();
    if (selected.length === 0) return null;
    const first = selected[0];
    return this.cityFeatures().find((c) => c.id === first.id) ?? null;
  });

  // Map coordinate (in EPSG:3857) where the popup anchors. `null` hides it.
  selectedCityCoord = computed<[number, number] | null>(() => {
    const city = this.selectedCity();
    if (!city) return null;
    return fromLonLat(city.geometry.coordinates as [number, number]) as [number, number];
  });

  // Strongly-typed view of the selected city's properties for the template.
  selectedCityInfo = computed<{ name: string; population: number } | null>(() => {
    const city = this.selectedCity();
    if (!city) return null;
    return {
      name: String(city.properties?.['name'] ?? city.id),
      population: Number(city.properties?.['population'] ?? 0),
    };
  });

  constructor() {
    afterNextRender(() => {
      this.isBrowser.set(true);

      // Initialize default basemap on browser mount
      this.createBasemapLayer('osm');
    });

    this.destroyRef.onDestroy(() => {
      this.stopFpsLoop();
      this.measureRequestId++;
      this.measurementService?.stopMeasuring();
    });

    // Track selection changes for tactical logging
    effect(() => {
      if (!this.isBrowser()) return;
      const selected = this.interactionService.selectedFeatures();
      if (selected.length > 0) {
        const first = selected[0];
        const props = first.properties;
        if (props?.['tacticalType']) {
          // oxlint-disable-next-line no-console
          console.log(
            `[Tactical Selection] Type: ${props['tacticalType']}, Name: ${props['name'] || 'N/A'}, Faction: ${props['direction']}`,
          );
        }
      }
    });

    // Time effect for WebGL animation
    effect(() => {
      if (!this.isBrowser()) return;
      const layer = this.webglLayer();
      if (layer) {
        layer.updateVariables({
          time: this.timeSvc.currentTime(),
          baseRadius: this.webglPointRadius(),
        });
      }
    });

    // Start/Stop animation
    effect(() => {
      if (!this.isBrowser()) return;
      if (this.timeAnimationActive() && this.webglActive()) {
        this.timeSvc.play();
      } else {
        this.timeSvc.pause();
      }
    });

    // Track drawn features count and apply default properties/styling on drawEnd
    this.interactionService.drawEnd$.subscribe((event) => {
      if (event.interactionId === 'demo-draw') {
        this.drawnCount.update((c) => c + 1);

        const feature = event.feature;
        feature.properties = {
          ...feature.properties,
          name: `Sketch #${this.drawnCount()}`,
          strokeColor: '#3b82f6',
          strokeWidth: 2,
          fillColor: '#3b82f6',
          fillOpacity: 0.2,
        };

        feature.style = {
          fill: { color: 'rgba(59, 130, 246, 0.2)' },
          stroke: { color: '#3b82f6', width: 2 },
        };

        // Update the underlying OpenLayers feature name and style once added to the source
        setTimeout(() => {
          const layer = this.layerService.getLayer('drawn-features') as any;
          if (layer) {
            const source = layer.getSource();
            if (source) {
              const olFeature = source.getFeatureById(feature.id);
              if (olFeature) {
                olFeature.set('name', feature.properties?.['name']);
                olFeature.set('__angular_helpers_style__', feature.style);
                olFeature.changed();
              }
            }
          }
        });
      }
    });
  }

  // Layer switcher items derived from service state
  layerSwitcherItems = computed<LayerSwitcherItem[]>(() => {
    return this.layerService.layers().map((layer) => ({
      id: layer.id,
      name: layer.id.charAt(0).toUpperCase() + layer.id.slice(1),
      type: layer.type,
      visible: layer.visible,
      opacity: layer.opacity,
    }));
  });

  // Sample city features for the vector layer
  cityFeatures = signal<Feature[]>([
    {
      id: 'barcelona-1',
      geometry: { type: 'Point', coordinates: [2.17, 41.38] },
      properties: { name: 'Barcelona Centro', population: 1600000 },
    },
    {
      id: 'barcelona-2',
      geometry: { type: 'Point', coordinates: [2.17, 41.38] },
      properties: { name: 'Barcelona Norte', population: 500000 },
    },
    {
      id: 'madrid',
      geometry: { type: 'Point', coordinates: [-3.7, 40.42] },
      properties: { name: 'Madrid', population: 3200000 },
    },
    {
      id: 'valencia',
      geometry: { type: 'Point', coordinates: [-0.38, 39.47] },
      properties: { name: 'Valencia', population: 790000 },
    },
    {
      id: 'seville',
      geometry: { type: 'Point', coordinates: [-5.98, 37.39] },
      properties: { name: 'Seville', population: 690000 },
    },
  ]);

  onViewChange(viewState: { center: [number, number]; zoom: number; rotation?: number }): void {
    this.center.set(viewState.center);
    this.zoom.set(viewState.zoom);
  }

  onMapClick(event: MapClickEvent): void {
    this.lastClick.set(event);

    // If the user clicked on an empty area, clear the selection explicitly
    // This is necessary to clear manual selections (like spider legs) which are not
    // tracked by the internal OpenLayers SelectInteraction collection.
    const map = this.mapService.getMap();
    if (map) {
      let hit = false;
      try {
        map.forEachFeatureAtPixel(event.pixel, () => {
          hit = true;
          return true;
        });
      } catch {
        // Suppress errors from layers with disabled hit detection (e.g., WebGL layers)
      }
      if (!hit) {
        this.interactionService.clearSelection();
      }
    }
  }

  onSpiderfyClick(feature: Feature): void {
    // Select the feature to show its popup and tooltip
    this.stateService.setSelectedFeatures([feature]);
  }

  onBasemapChange(basemapId: string): void {
    this.activeBasemap.set(basemapId);
    this.createBasemapLayer(basemapId);
  }

  private createBasemapLayer(basemapId: string): void {
    // Remove existing basemap layer
    this.layerService.removeLayer('basemap');

    const basemap = this.basemaps.find((b) => b.id === basemapId);
    if (!basemap) return;

    // Add new basemap layer using TileLayerConfig
    const layerConfig: TileLayerConfig = {
      id: 'basemap',
      type: 'tile',
      source: {
        type: basemap.type,
        url: basemap.url,
        params: basemap.params,
        attributions: basemap.attributions,
      },
      zIndex: 0,
      visible: true,
      opacity: 1,
    };
    this.layerService.addLayer(layerConfig);
  }

  onLayerVisibilityChange(event: { id: string; visible: boolean }): void {
    this.layerService.setVisibility(event.id, event.visible);
  }

  onLayerOpacityChange(event: { id: string; opacity: number }): void {
    this.layerService.setOpacity(event.id, event.opacity);
  }

  jumpTo(coords: [number, number], zoom: number): void {
    this.center.set(coords);
    this.zoom.set(zoom);
  }

  private loadMeasurementService(): Promise<MeasurementInteractionService> {
    if (this.measurementService) {
      return Promise.resolve(this.measurementService);
    }
    if (!this.measurementServicePromise) {
      this.measurementServicePromise = loadMeasurementInteractionService()
        .then((MeasurementService) => {
          const instance =
            this.injector.get(MeasurementService, null) ??
            runInInjectionContext(this.injector, () => new MeasurementService());
          this.measurementService = instance;
          return instance;
        })
        .catch((err) => {
          this.measurementServicePromise = null;
          throw err;
        });
    }
    return this.measurementServicePromise;
  }

  setActiveTool(mode: MapToolMode): void {
    const previous = this.activeTool();
    if (previous === mode) return;

    if (previous === 'measure') {
      this.measureRequestId++;
      this.measurementService?.stopMeasuring();
    }

    if (mode !== 'draw' && (previous === 'draw' || this.interactionService.isActive('demo-draw'))) {
      this.interactionService.disableInteraction('demo-draw');
    }

    if (
      mode !== 'modify' &&
      (previous === 'modify' || this.interactionService.isActive('demo-modify'))
    ) {
      this.interactionService.disableInteraction('demo-modify');
    }

    if (
      mode !== 'select' &&
      mode !== 'modify' &&
      (previous === 'select' ||
        previous === 'modify' ||
        this.interactionService.isActive('demo-select'))
    ) {
      this.interactionService.disableInteraction('demo-select');
    }

    this.activeTool.set(mode);

    switch (mode) {
      case 'select':
        this.interactionService.enableSelect('demo-select', {
          layers: ['cities', 'drawn-features'],
          multi: true,
        });
        break;
      case 'draw':
        this.interactionService.enableDraw('demo-draw', {
          type: this.drawType(),
          source: 'drawn-features',
        });
        break;
      case 'modify':
        if (!this.interactionService.isActive('demo-select')) {
          this.interactionService.enableSelect('demo-select', {
            layers: ['cities', 'drawn-features'],
            multi: true,
          });
        }
        this.interactionService.enableModify('demo-modify', {
          source: 'drawn-features',
          exclusive: false,
        });
        break;
      case 'measure': {
        const requestId = ++this.measureRequestId;
        if (this.measurementService) {
          this.measurementService.startMeasuring(this.measureType());
        } else {
          void this.loadMeasurementService()
            .then((service) => {
              if (requestId !== this.measureRequestId || !this.measureActive()) {
                return;
              }
              service.startMeasuring(this.measureType());
            })
            .catch(() => {
              if (requestId === this.measureRequestId) {
                this.activeTool.set('none');
              }
            });
        }
        break;
      }
      case 'none':
        break;
    }
  }

  cancelActiveTool(): void {
    this.setActiveTool('none');
  }

  toggleMeasure(): void {
    this.setActiveTool(this.measureActive() ? 'none' : 'measure');
  }

  onMeasureTypeClick(type: 'Polygon' | 'LineString'): void {
    this.measureType.set(type);
    if (this.measureActive() && this.measurementService) {
      this.measurementService.startMeasuring(type);
    }
  }

  fitToCities(): void {
    // Calculate extent from actual city features
    const features = this.cityFeatures();
    if (features.length === 0) return;

    // Get all coordinates
    const coords = features.map((f) => f.geometry.coordinates as [number, number]);
    const lons = coords.map((c) => c[0]);
    const lats = coords.map((c) => c[1]);

    // Calculate bounding box in EPSG:4326
    const extent4326: [number, number, number, number] = [
      Math.min(...lons), // minLon
      Math.min(...lats), // minLat
      Math.max(...lons), // maxLon
      Math.max(...lats), // maxLat
    ];

    // Transform to map projection (EPSG:3857)
    const extent3857 = transformExtent(extent4326, 'EPSG:4326', 'EPSG:3857') as [
      number,
      number,
      number,
      number,
    ];

    // fitExtent now handles the deferral internally
    this.mapService.fitExtent(extent3857, { padding: [60, 60, 60, 60], maxZoom: 8, duration: 600 });
  }

  // Interaction control methods
  toggleSelect(): void {
    this.setActiveTool(this.selectActive() ? 'none' : 'select');
  }

  toggleDraw(): void {
    this.setActiveTool(this.drawActive() ? 'none' : 'draw');
  }

  toggleModify(): void {
    this.setActiveTool(this.modifyActive() ? 'none' : 'modify');
  }

  onDrawTypeClick(type: string): void {
    this.setDrawType(type as 'Polygon' | 'LineString' | 'Point' | 'Circle' | 'Ellipse' | 'Donut');
  }

  onPointRadiusChange(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    this.webglPointRadius.set(val);
    const layer = this.webglLayer();
    if (layer) {
      layer.updateVariables({
        time: this.timeSvc.currentTime(),
        baseRadius: val,
      });
    }
  }

  setDrawType(type: 'Polygon' | 'LineString' | 'Point' | 'Circle' | 'Ellipse' | 'Donut'): void {
    this.drawType.set(type);
    // If draw is active, restart with new type
    if (this.drawActive()) {
      this.interactionService.disableInteraction('demo-draw');
      this.interactionService.enableDraw('demo-draw', {
        type,
        source: 'drawn-features',
      });
    }
  }

  updateSelectedFeatureStyle(
    featureId: string | number,
    updates: {
      name?: string;
      strokeColor?: string;
      strokeWidth?: number;
      fillColor?: string;
      fillOpacity?: number;
    },
  ): void {
    const layer = this.layerService.getLayer('drawn-features') as any;
    if (!layer) return;
    const source = layer.getSource();
    if (!source) return;

    const olFeature = source.getFeatureById(featureId);
    if (!olFeature) return;

    // Get current abstract style or initialize default
    const currentProps = olFeature.getProperties();

    const newName = updates.name !== undefined ? updates.name : currentProps['name'];
    const strokeColor =
      updates.strokeColor !== undefined
        ? updates.strokeColor
        : currentProps['strokeColor'] || '#3b82f6';
    const strokeWidth =
      updates.strokeWidth !== undefined
        ? updates.strokeWidth
        : currentProps['strokeWidth'] !== undefined
          ? currentProps['strokeWidth']
          : 2;
    const fillColor =
      updates.fillColor !== undefined ? updates.fillColor : currentProps['fillColor'] || '#3b82f6';
    const fillOpacity =
      updates.fillOpacity !== undefined
        ? updates.fillOpacity
        : currentProps['fillOpacity'] !== undefined
          ? currentProps['fillOpacity']
          : 0.2;

    // Parse Hex or RGB/RGBA to a clean RGBA for the OpenLayers fill color
    let finalFillColor = fillColor;
    if (fillColor.startsWith('rgb')) {
      const match = fillColor.match(/\d+/g);
      if (match && match.length >= 3) {
        finalFillColor = `rgba(${match[0]}, ${match[1]}, ${match[2]}, ${fillOpacity})`;
      }
    } else {
      let hex = fillColor.replace('#', '');
      if (hex.length === 3) {
        hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
      }
      const r = parseInt(hex.substring(0, 2), 16);
      const g = parseInt(hex.substring(2, 4), 16);
      const b = parseInt(hex.substring(4, 6), 16);
      if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
        finalFillColor = `rgba(${r}, ${g}, ${b}, ${fillOpacity})`;
      } else {
        finalFillColor = `rgba(59, 130, 246, ${fillOpacity})`;
      }
    }

    if (updates.name !== undefined) {
      olFeature.set('name', updates.name);
    }
    olFeature.set('strokeColor', strokeColor);
    olFeature.set('strokeWidth', strokeWidth);
    olFeature.set('fillColor', fillColor);
    olFeature.set('fillOpacity', fillOpacity);

    const updatedStyle = {
      fill: { color: finalFillColor },
      stroke: { color: strokeColor, width: strokeWidth },
    };

    olFeature.set('__angular_helpers_style__', updatedStyle);
    olFeature.changed(); // Trigger style redraw

    // Update selection state reactively in stateService so Inspector updates
    const selected = [...this.interactionService.selectedFeatures()];
    const index = selected.findIndex((f) => f.id === featureId);
    if (index !== -1) {
      selected[index] = {
        ...selected[index],
        properties: {
          ...selected[index].properties,
          name: newName,
          strokeColor,
          strokeWidth,
          fillColor,
          fillOpacity,
        },
        style: updatedStyle,
      };
      this.stateService.setSelectedFeatures(selected);
    }
  }

  clearDrawnFeatures(): void {
    this.layerService.clearFeatures('drawn-features');
    this.drawnCount.set(0);
  }

  clearSelection(): void {
    this.interactionService.clearSelection();
  }

  // ---------------------------------------------------------------------------
  // Military symbology demo
  // ---------------------------------------------------------------------------

  /** Toggle layer visibility by ID. */
  toggleLayerVisibility(id: string): void {
    if (id === 'heatmap' && !this.heatmapActive()) {
      this.heatmapActive.set(true);
      return;
    }
    this.layerService.toggleVisibility(id);
  }

  /** Generate random points for WebGL performance demonstration */
  generateWebGLPoints(): void {
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const count = this.webglPointCount();
    const features: Feature[] = [];
    const [lon, lat] = this.center();

    for (let i = 0; i < count; i++) {
      features.push({
        id: `webgl-${i}`,
        geometry: {
          type: 'Point',
          coordinates: [lon + (Math.random() - 0.5) * 2, lat + (Math.random() - 0.5) * 2],
        },
        properties: {
          index: i,
          type: Math.random() > 0.5 ? 'alert' : 'normal',
        },
      });
    }
    this.webglFeatures.set(features);

    const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.lastGenerationTimeMs.set(Math.max(1, Math.round(end - start)));
    this.startFpsLoop();
  }

  /** Clear generated benchmark points and stop the FPS loop */
  clearWebGLPoints(): void {
    this.webglFeatures.set([]);
    this.lastGenerationTimeMs.set(null);
    this.benchmarkFps.set(null);
    this.stopFpsLoop();
  }

  private startFpsLoop(): void {
    if (
      this.fpsRafId !== null ||
      this.webglFeatures().length === 0 ||
      typeof requestAnimationFrame !== 'function'
    ) {
      return;
    }

    this.fpsFrameCount = 0;
    this.fpsLastSampleTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const tick = (now: number) => {
      if (this.webglFeatures().length === 0) {
        this.stopFpsLoop();
        return;
      }

      this.fpsFrameCount += 1;
      const elapsed = now - this.fpsLastSampleTime;
      if (elapsed >= 500) {
        this.benchmarkFps.set(Math.round((this.fpsFrameCount * 1000) / elapsed));
        this.fpsFrameCount = 0;
        this.fpsLastSampleTime = now;
      }

      this.fpsRafId = requestAnimationFrame(tick);
    };

    this.fpsRafId = requestAnimationFrame(tick);
  }

  private stopFpsLoop(): void {
    if (this.fpsRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.fpsRafId);
    }
    this.fpsRafId = null;
    this.fpsFrameCount = 0;
  }

  /** Set the active layer (visual feedback in UI). */
  setActiveLayer(layerId: string): void {
    this.activeLayerId.set(layerId);
  }

  /**
   * Programmatic popup demo — opens a dynamically instantiated
   * `DemoCityCardComponent` at a random city via `OlPopupService.openComponent()`,
   * then centers the view on that location.
   */
  openRandomCityComponentPopup(): void {
    const cities = this.cityFeatures();
    if (cities.length === 0) return;
    const city = cities[Math.floor(Math.random() * cities.length)];
    const lonLat = city.geometry.coordinates as [number, number];
    const position = fromLonLat(lonLat) as [number, number];
    const id = 'random-city';

    let handle: { close: () => void } | null = null;
    handle = this.popupService.openComponent({
      id,
      position,
      component: DemoCityCardComponent,
      autoPan: true,
      offset: [0, -12],
      bindings: [
        inputBinding('name', () => String(city.properties?.['name'] ?? city.id)),
        inputBinding('population', () => Number(city.properties?.['population'] ?? 0)),
        outputBinding<void>('closed', () => handle?.close()),
      ],
    });

    // Center the view on the popup location (use projected coordinates)
    this.mapService.animateView({ center: position, zoom: 12 });
  }
}
