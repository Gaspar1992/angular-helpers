import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  inputBinding,
  outputBinding,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import {
  OlMapService,
  OlTimeService,
  type Feature,
  type MapClickEvent,
} from '@angular-helpers/openlayers/core';
import { fromLonLat } from 'ol/proj';
import { OlLayerService } from '@angular-helpers/openlayers/layers';
import { ROTATE_CONTROL_MAP_SERVICE } from '@angular-helpers/openlayers/controls';
import {
  InteractionStateService,
  OlInteractionService,
  SelectInteractionService,
} from '@angular-helpers/openlayers/interactions';
import { OlPopupService } from '@angular-helpers/openlayers/overlays';

import { DemoCityCardComponent } from './components/demo-city-card.component';
import { FeatureInspectorComponent } from './components/feature-inspector.component';
import { MapTelemetryComponent } from './components/map-telemetry.component';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { DemoFieldComponent } from '../shared/demo-field.component';
import {
  OpenLayersMapController,
  OpenLayersMapWidgetComponent,
  type DrawGeometryType,
  type MapToolMode,
} from './widgets/openlayers-map-widget.component';

export type { MapToolMode };

interface OlVectorLayerLike {
  getSource(): {
    getFeatureById(id: string | number | undefined): {
      getProperties(): Record<string, unknown>;
      set(key: string, value: unknown): void;
      changed(): void;
    } | null;
  } | null;
}

const DEFAULT_STROKE_HEX = ['#', '3b82f6'].join('');

@Component({
  encapsulation: ViewEncapsulation.None,
  selector: 'app-openlayers-demo',
  imports: [
    DecimalPipe,
    FeatureInspectorComponent,
    MapTelemetryComponent,
    DemoHeroComponent,
    DemoFieldComponent,
    OpenLayersMapWidgetComponent,
  ],
  styleUrls: ['./ol-styles.css', './openlayers-demo.component.css'],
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
  protected readonly mapController = new OpenLayersMapController();
  private readonly layerService = this.mapController.layerService;
  private readonly mapService = this.mapController.mapService;
  private readonly popupService = inject(OlPopupService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly deepLink = inject(DemoDeepLinkService);
  readonly interactionService = this.mapController.interactionService;
  private readonly stateService = this.mapController.stateService;
  readonly timeSvc = this.mapController.timeSvc;

  private readonly mapWidget = viewChild(OpenLayersMapWidgetComponent);

  private fpsRafId: number | null = null;
  private fpsLastSampleTime = 0;
  private fpsFrameCount = 0;

  protected readonly isBrowser = this.mapController.isBrowser;
  protected readonly basemaps = this.mapController.basemaps;

  readonly center = this.mapController.center;
  readonly zoom = this.mapController.zoom;

  // WebGL Performance Demo state
  readonly webglActive = this.mapController.webglActive;
  readonly heatmapActive = this.mapController.heatmapActive;
  readonly webglPointCount = this.mapController.webglPointCount;
  readonly webglFeatures = this.mapController.webglFeatures;
  readonly lastGenerationTimeMs = signal<number | null>(null);
  readonly benchmarkFps = signal<number | null>(null);
  readonly canvasCautionActive = computed(
    () =>
      !this.webglActive() &&
      (this.webglPointCount() > 10000 || this.webglFeatures().length > 10000),
  );
  readonly timeAnimationActive = this.mapController.timeAnimationActive;
  readonly webglPointRadius = this.mapController.webglPointRadius;

  readonly lastClick = this.mapController.lastClick;
  readonly activeBasemap = this.mapController.activeBasemap;

  readonly activeTool = this.mapController.activeTool;
  readonly selectActive = this.mapController.selectActive;
  readonly drawActive = this.mapController.drawActive;
  readonly modifyActive = this.mapController.modifyActive;
  readonly measureActive = this.mapController.measureActive;
  readonly drawType = this.mapController.drawType;
  readonly measureType = this.mapController.measureType;
  readonly activeToolHint = this.mapController.activeToolHint;
  readonly drawnCount = this.mapController.drawnCount;
  readonly layerVisibility = this.mapController.layerVisibility;
  readonly activeLayerId = signal<string | null>('cities');
  readonly cityFeatures = this.mapController.cityFeatures;
  readonly selectedCity = this.mapController.selectedCity;
  readonly selectedCityCoord = this.mapController.selectedCityCoord;
  readonly selectedCityInfo = this.mapController.selectedCityInfo;
  readonly layerSwitcherItems = this.mapController.layerSwitcherItems;

  constructor() {
    this.deepLink.connect({ section: 'openlayers' });

    this.destroyRef.onDestroy(() => {
      this.stopFpsLoop();
    });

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
  }

  onMapClick(event: MapClickEvent): void {
    this.mapController.onMapClick(event);
  }

  onSpiderfyClick(feature: Feature): void {
    this.mapController.onSpiderfyClick(feature);
  }

  onBasemapChange(basemapId: string): void {
    this.mapController.onBasemapChange(basemapId);
  }

  onLayerVisibilityChange(event: { id: string; visible: boolean }): void {
    this.mapController.onLayerVisibilityChange(event);
  }

  onLayerOpacityChange(event: { id: string; opacity: number }): void {
    this.mapController.onLayerOpacityChange(event);
  }

  jumpTo(coords: [number, number], zoom: number): void {
    this.mapController.jumpTo(coords, zoom);
  }

  setActiveTool(mode: MapToolMode): void {
    this.mapController.setActiveTool(mode);
  }

  cancelActiveTool(): void {
    this.mapController.cancelActiveTool();
  }

  toggleMeasure(): void {
    this.mapController.toggleMeasure();
  }

  onMeasureTypeClick(type: 'Polygon' | 'LineString'): void {
    this.mapController.onMeasureTypeClick(type);
  }

  fitToCities(): void {
    this.mapController.fitToCities();
  }

  toggleSelect(): void {
    this.mapController.toggleSelect();
  }

  toggleDraw(): void {
    this.mapController.toggleDraw();
  }

  toggleModify(): void {
    this.mapController.toggleModify();
  }

  onDrawTypeClick(type: string): void {
    this.mapController.onDrawTypeClick(type);
  }

  onPointRadiusChange(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    this.webglPointRadius.set(val);
    const layer = this.mapWidget()?.webglLayer();
    if (layer) {
      layer.updateVariables({
        time: this.timeSvc.getCurrentTime(),
        baseRadius: val,
      });
    }
  }

  setDrawType(type: DrawGeometryType): void {
    this.mapController.setDrawType(type);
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
    const layer = this.layerService.getLayer('drawn-features') as OlVectorLayerLike | undefined;
    if (!layer) return;
    const source = layer.getSource();
    if (!source) return;

    const olFeature = source.getFeatureById(featureId);
    if (!olFeature) return;

    const currentProps = olFeature.getProperties();

    const newName = updates.name !== undefined ? updates.name : currentProps['name'];
    const strokeColor =
      updates.strokeColor !== undefined
        ? updates.strokeColor
        : (currentProps['strokeColor'] as string | undefined) || DEFAULT_STROKE_HEX;
    const strokeWidth =
      updates.strokeWidth !== undefined
        ? updates.strokeWidth
        : currentProps['strokeWidth'] !== undefined
          ? Number(currentProps['strokeWidth'])
          : 2;
    const fillColor =
      updates.fillColor !== undefined
        ? updates.fillColor
        : (currentProps['fillColor'] as string | undefined) || DEFAULT_STROKE_HEX;
    const fillOpacity =
      updates.fillOpacity !== undefined
        ? updates.fillOpacity
        : currentProps['fillOpacity'] !== undefined
          ? Number(currentProps['fillOpacity'])
          : 0.2;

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
    olFeature.changed();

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
    this.mapController.clearDrawnFeatures();
  }

  clearSelection(): void {
    this.mapController.clearSelection();
  }

  toggleLayerVisibility(id: string): void {
    this.mapController.toggleLayerVisibility(id);
  }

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

  setActiveLayer(layerId: string): void {
    this.activeLayerId.set(layerId);
  }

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

    this.mapService.animateView({ center: position, zoom: 12 });
  }
}
