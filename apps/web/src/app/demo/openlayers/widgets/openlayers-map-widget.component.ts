import {
  ChangeDetectionStrategy,
  afterNextRender,
  Component,
  computed,
  DOCUMENT,
  DestroyRef,
  effect,
  inject,
  Injector,
  input,
  runInInjectionContext,
  signal,
  untracked,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import {
  OlMapComponent,
  OlMapService,
  OlTimeService,
  type Feature,
  type MapClickEvent,
} from '@angular-helpers/openlayers/core';
import {
  OlClusterComponent,
  OlHeatmapLayerComponent,
  OlLayerService,
  OlVectorLayerComponent,
  type TileLayerConfig,
} from '@angular-helpers/openlayers/layers';
import { OlWebGLVectorLayerComponent } from '@angular-helpers/openlayers/webgl';
import {
  OlAttributionControlComponent,
  OlBasemapSwitcherComponent,
  OlFullscreenControlComponent,
  OlGeolocationControlComponent,
  OlLayerSwitcherComponent,
  OlRotateControlComponent,
  OlScaleLineControlComponent,
  OlZoomControlComponent,
  type LayerSwitcherItem,
} from '@angular-helpers/openlayers/controls';
import {
  InteractionStateService,
  loadMeasurementInteractionService,
  OlInteractionService,
  type MeasurementInteractionService,
} from '@angular-helpers/openlayers/interactions';
import { OlPopupComponent, OlTooltipDirective } from '@angular-helpers/openlayers/overlays';
import { injectGeolocation } from '@angular-helpers/browser-web-apis/sensors';
import { OPENLAYERS_DEMO_BASEMAPS } from '../openlayers-demo.constants';
import { OPENLAYERS_SNIPPETS } from '../openlayers.snippets';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { WidgetErrorFallbackComponent } from '../../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { FocusHandoffDirective } from '../../../shared/directives/focus-handoff.directive';
import { PAGE_RELOAD_FN, reloadDocument } from '../../../shared/utils/page-reload';

export type MapToolMode = 'none' | 'select' | 'draw' | 'modify' | 'measure';
export type DrawGeometryType = 'Polygon' | 'LineString' | 'Point' | 'Circle' | 'Ellipse' | 'Donut';

type PrimaryMapToolMode = Exclude<MapToolMode, 'none'>;

interface DrawShapeButtonConfig {
  readonly type: DrawGeometryType;
  readonly title: string;
  readonly ariaLabel: string;
  readonly strokeWidth: number;
}

interface PrimaryToolButtonConfig {
  readonly mode: PrimaryMapToolMode;
  readonly label: string;
  readonly ariaLabel: string;
  readonly getTitle: (ctrl: OpenLayersMapController) => string;
  readonly isActive: (ctrl: OpenLayersMapController) => boolean;
  readonly toggle: (ctrl: OpenLayersMapController) => void;
  readonly iconPaths: readonly string[];
}

const DRAW_SHAPE_BUTTONS: readonly DrawShapeButtonConfig[] = [
  { type: 'Polygon', title: 'Polygon', ariaLabel: 'Draw polygon', strokeWidth: 2.5 },
  { type: 'LineString', title: 'Line', ariaLabel: 'Draw line', strokeWidth: 2.5 },
  { type: 'Point', title: 'Point', ariaLabel: 'Draw point', strokeWidth: 3 },
  { type: 'Circle', title: 'Circle', ariaLabel: 'Draw circle', strokeWidth: 2.5 },
  { type: 'Ellipse', title: 'Ellipse', ariaLabel: 'Draw ellipse', strokeWidth: 2.5 },
  { type: 'Donut', title: 'Donut', ariaLabel: 'Draw donut', strokeWidth: 2.5 },
];

const PRIMARY_TOOL_BUTTONS: readonly PrimaryToolButtonConfig[] = [
  {
    mode: 'select',
    label: 'Select',
    ariaLabel: 'Select tool',
    getTitle: () => 'Select Features',
    isActive: (ctrl) => ctrl.selectActive(),
    toggle: (ctrl) => ctrl.toggleSelect(),
    iconPaths: ['M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z'],
  },
  {
    mode: 'draw',
    label: 'Draw',
    ariaLabel: 'Draw tool',
    getTitle: (ctrl) => `Draw ${ctrl.drawType()}`,
    isActive: (ctrl) => ctrl.drawActive(),
    toggle: (ctrl) => ctrl.toggleDraw(),
    iconPaths: ['M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z'],
  },
  {
    mode: 'modify',
    label: 'Modify',
    ariaLabel: 'Modify tool',
    getTitle: () => 'Modify Features',
    isActive: (ctrl) => ctrl.modifyActive(),
    toggle: (ctrl) => ctrl.toggleModify(),
    iconPaths: [
      'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7',
      'M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z',
    ],
  },
  {
    mode: 'measure',
    label: 'Measure',
    ariaLabel: 'Measure tool',
    getTitle: () => 'Measure Distance/Area',
    isActive: (ctrl) => ctrl.measureActive(),
    toggle: (ctrl) => ctrl.toggleMeasure(),
    iconPaths: ['M3 3v18h18', 'M18 17V9', 'M13 17V5', 'M8 17v-3'],
  },
];

interface WebGLVariableUpdatable {
  updateVariables(vars: Record<string, string | number | boolean | number[]>): void;
}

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
const WEBGL_ALERT_HEX = ['#', 'ff5252'].join('');
const WEBGL_WHITE_HEX = ['#', 'ffffff'].join('');

export const OPENLAYERS_WEBGL_FLAT_STYLE: Record<string, unknown> = {
  'circle-radius': ['+', ['var', 'baseRadius'], ['*', 3, ['sin', ['/', ['var', 'time'], 200]]]],
  'circle-fill-color': [
    'case',
    ['==', ['get', 'type'], 'alert'],
    WEBGL_ALERT_HEX,
    DEFAULT_STROKE_HEX,
  ],
  'circle-stroke-color': WEBGL_WHITE_HEX,
  'circle-stroke-width': 1,
};

export class OpenLayersMapController {
  readonly layerService = inject(OlLayerService);
  readonly mapService = inject(OlMapService);
  readonly interactionService = inject(OlInteractionService);
  readonly stateService = inject(InteractionStateService);
  readonly timeSvc = inject(OlTimeService);
  readonly geolocation = injectGeolocation();
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  private measurementService: MeasurementInteractionService | null = null;
  private measurementServicePromise: Promise<MeasurementInteractionService> | null = null;
  private measureRequestId = 0;

  readonly isBrowser = signal(false);
  readonly basemaps = OPENLAYERS_DEMO_BASEMAPS;

  readonly center = signal<[number, number]>([2.17, 41.38]);
  readonly zoom = signal<number>(12);
  readonly locating = signal<boolean>(false);
  readonly locationError = signal<string | null>(null);

  readonly userLocationFeatures = computed<Feature[]>(() => {
    const pos = this.geolocation.position();
    if (!pos) return [];
    return [
      {
        id: 'user-location',
        geometry: {
          type: 'Point',
          coordinates: [pos.coords.longitude, pos.coords.latitude],
        },
        properties: {
          name: 'Your Location',
          accuracy: Math.round(pos.coords.accuracy),
        },
      },
    ];
  });

  readonly webglActive = signal<boolean>(true);
  readonly heatmapActive = signal<boolean>(false);
  readonly webglPointCount = signal<number>(5000);
  readonly webglFeatures = signal<Feature[]>([]);
  readonly timeAnimationActive = signal<boolean>(false);
  readonly webglPointRadius = signal<number>(5);

  readonly lastClick = signal<MapClickEvent | null>(null);
  readonly activeBasemap = signal<string>('osm');

  readonly activeTool = signal<MapToolMode>('none');
  readonly selectActive = computed(() => this.activeTool() === 'select');
  readonly drawActive = computed(() => this.activeTool() === 'draw');
  readonly modifyActive = computed(() => this.activeTool() === 'modify');
  readonly measureActive = computed(() => this.activeTool() === 'measure');
  readonly drawType = signal<DrawGeometryType>('Polygon');
  readonly measureType = signal<'Polygon' | 'LineString'>('LineString');

  readonly activeToolHint = computed<string | null>(() => {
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

  readonly drawnCount = signal<number>(0);

  readonly layerVisibility = computed(() => {
    const visibility: Record<string, boolean> = {};
    this.layerService.layers().forEach((l) => {
      visibility[l.id] = l.visible;
    });
    return {
      cities: true,
      heatmap: this.heatmapActive(),
      'drawn-features': true,
      ...visibility,
    };
  });

  readonly cityFeatures = signal<Feature[]>([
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

  readonly selectedCity = computed(() => {
    const selected = this.interactionService.selectedFeatures();
    if (selected.length === 0) return null;
    const first = selected[0];
    return this.cityFeatures().find((c) => c.id === first.id) ?? null;
  });

  readonly selectedCityCoord = computed<[number, number] | null>(() => {
    const city = this.selectedCity();
    if (!city) return null;
    return city.geometry.coordinates as [number, number];
  });

  readonly selectedCityInfo = computed<{ name: string; population: number } | null>(() => {
    const city = this.selectedCity();
    if (!city) return null;
    return {
      name: String(city.properties?.['name'] ?? city.id),
      population: Number(city.properties?.['population'] ?? 0),
    };
  });

  readonly layerSwitcherItems = computed<LayerSwitcherItem[]>(() =>
    this.layerService.layers().map((layer) => ({
      id: layer.id,
      name: layer.id.charAt(0).toUpperCase() + layer.id.slice(1),
      type: layer.type,
      visible: layer.visible,
      opacity: layer.opacity,
    })),
  );

  constructor() {
    afterNextRender(() => {
      this.isBrowser.set(true);
      this.createBasemapLayer('osm');
    });

    this.destroyRef.onDestroy(() => {
      this.measureRequestId++;
      this.measurementService?.stopMeasuring();
      this.timeSvc.pause();
    });

    effect(() => {
      if (!this.isBrowser()) return;
      if (this.timeAnimationActive() && this.webglActive()) {
        this.timeSvc.play();
      } else {
        this.timeSvc.pause();
      }
    });

    const sub = this.interactionService.drawEnd$.subscribe((event) => {
      if (event.interactionId === 'demo-draw') {
        this.drawnCount.update((c) => c + 1);

        const feature = event.feature;
        feature.properties = {
          ...feature.properties,
          name: `Sketch #${this.drawnCount()}`,
          strokeColor: DEFAULT_STROKE_HEX,
          strokeWidth: 2,
          fillColor: DEFAULT_STROKE_HEX,
          fillOpacity: 0.2,
        };

        feature.style = {
          fill: { color: 'rgba(59, 130, 246, 0.2)' },
          stroke: { color: DEFAULT_STROKE_HEX, width: 2 },
        };

        setTimeout(() => {
          const layer = this.layerService.getLayer('drawn-features') as
            | OlVectorLayerLike
            | undefined;
          const source = layer?.getSource();
          const olFeature = source?.getFeatureById(feature.id);
          if (olFeature) {
            olFeature.set('name', feature.properties?.['name']);
            olFeature.set('__angular_helpers_style__', feature.style);
            olFeature.changed();
          }
        });
      }
    });

    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  onMapClick(event: MapClickEvent): void {
    this.lastClick.set(event);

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
    this.stateService.setSelectedFeatures([feature]);
  }

  onBasemapChange(basemapId: string): void {
    this.activeBasemap.set(basemapId);
    this.createBasemapLayer(basemapId);
  }

  createBasemapLayer(basemapId: string): void {
    this.layerService.removeLayer('basemap');

    const basemap = this.basemaps.find((b) => b.id === basemapId);
    if (!basemap) return;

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

  async locateMe(): Promise<void> {
    if (!this.geolocation.isSupported()) {
      this.locationError.set('Geolocation is not supported in this browser.');
      return;
    }

    this.locating.set(true);
    this.locationError.set(null);

    try {
      const pos = await this.geolocation.getCurrent({
        enableHighAccuracy: true,
        timeout: 10000,
      });
      this.jumpTo([pos.coords.longitude, pos.coords.latitude], 14);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === 'object' &&
              err !== null &&
              'message' in err &&
              typeof (err as { message?: unknown }).message === 'string' &&
              (err as { message: string }).message.length > 0
            ? (err as { message: string }).message
            : 'Unable to retrieve your location.';
      this.locationError.set(message);
    } finally {
      this.locating.set(false);
    }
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
    const features = this.cityFeatures();
    if (features.length === 0) return;

    const coords = features.map((f) => f.geometry.coordinates as [number, number]);
    const lons = coords.map((c) => c[0]);
    const lats = coords.map((c) => c[1]);

    const extent4326: [number, number, number, number] = [
      Math.min(...lons),
      Math.min(...lats),
      Math.max(...lons),
      Math.max(...lats),
    ];

    this.mapService.fitExtent(extent4326, { padding: [60, 60, 60, 60], maxZoom: 8, duration: 600 });
  }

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
    this.setDrawType(type as DrawGeometryType);
  }

  setDrawType(type: DrawGeometryType): void {
    this.drawType.set(type);
    if (this.drawActive()) {
      this.interactionService.disableInteraction('demo-draw');
      this.interactionService.enableDraw('demo-draw', {
        type,
        source: 'drawn-features',
      });
    }
  }

  clearDrawnFeatures(): void {
    this.layerService.clearFeatures('drawn-features');
    this.drawnCount.set(0);
  }

  clearSelection(): void {
    this.interactionService.clearSelection();
  }

  toggleLayerVisibility(id: string): void {
    if (id === 'heatmap' && !this.heatmapActive()) {
      this.heatmapActive.set(true);
      return;
    }
    this.layerService.toggleVisibility(id);
  }
}

@Component({
  encapsulation: ViewEncapsulation.None,
  selector: 'app-openlayers-map-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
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
    WidgetErrorFallbackComponent,
    DemoCardComponent,
    FocusHandoffDirective,
  ],
  styleUrls: ['../ol-styles.css', '../openlayers-demo.component.css'],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="mapDemo" cardClass="svc-card !p-4 sm:!p-6">
      <ng-container demo-badges>
        <span class="badge badge-primary font-black">Signals</span>
        <span class="badge badge-accent font-black">WebGL</span>
      </ng-container>
      <div
        class="map-stage-container relative w-full h-[460px] sm:h-[560px] lg:h-[650px] rounded-2xl overflow-hidden shadow-2xl border border-base-content/5 bg-base-200"
      >
        @boundary {
          @if (ctrl().isBrowser()) {
            <ol-map
              [(center)]="ctrl().center"
              [(zoom)]="ctrl().zoom"
              [useRootService]="true"
              (mapClick)="ctrl().onMapClick($event)"
              class="w-full h-full"
            >
              <ol-zoom-control [delta]="1"></ol-zoom-control>
              <ol-rotate-control [autoHide]="true"></ol-rotate-control>
              <ol-attribution-control [collapsible]="true"></ol-attribution-control>
              <ol-scale-line-control unit="metric"></ol-scale-line-control>
              <ol-fullscreen-control></ol-fullscreen-control>
              <ol-geolocation-control position="top-left"></ol-geolocation-control>

              <ol-layer-switcher
                position="top-right"
                [layers]="ctrl().layerSwitcherItems()"
                [collapsible]="true"
                [showOpacity]="true"
                (visibilityChange)="ctrl().onLayerVisibilityChange($event)"
                (opacityChange)="ctrl().onLayerOpacityChange($event)"
              >
              </ol-layer-switcher>

              <ol-basemap-switcher
                position="top-center"
                [basemaps]="ctrl().basemaps"
                [activeBasemap]="ctrl().activeBasemap()"
                (basemapChange)="ctrl().onBasemapChange($event)"
              >
              </ol-basemap-switcher>

              <ol-vector-layer
                id="cities"
                [features]="ctrl().cityFeatures()"
                [zIndex]="10"
                [visible]="ctrl().layerVisibility()['cities']"
                [olTooltip]="'name'"
                [olTooltipLayer]="'cities'"
              >
                <ol-cluster
                  [distance]="40"
                  [spiderfyOnSelect]="true"
                  (spiderfyClick)="ctrl().onSpiderfyClick($event)"
                ></ol-cluster>
              </ol-vector-layer>

              @if (ctrl().userLocationFeatures().length > 0) {
                <ol-vector-layer
                  id="user-location"
                  [features]="ctrl().userLocationFeatures()"
                  [zIndex]="20"
                  [olTooltip]="'name'"
                  [olTooltipLayer]="'user-location'"
                >
                </ol-vector-layer>
              }

              @if (ctrl().heatmapActive()) {
                <ol-heatmap-layer
                  id="heatmap"
                  [features]="ctrl().cityFeatures()"
                  [zIndex]="9"
                  [visible]="ctrl().layerVisibility()['heatmap']"
                  [blur]="40000"
                  [radius]="20000"
                  radiusUnit="meters"
                  weight="population"
                >
                </ol-heatmap-layer>
              }

              <ol-popup
                [position]="ctrl().selectedCityCoord()"
                [closeButton]="true"
                [autoPan]="true"
                (closed)="ctrl().clearSelection()"
              >
                @if (ctrl().selectedCityInfo(); as info) {
                  <div class="surface-elevated rounded-2xl p-5 min-w-[220px]">
                    <div class="font-black text-lg text-base-content mb-1">
                      {{ info.name }}
                    </div>
                    <div class="divider my-2 opacity-10"></div>
                    <div class="flex justify-between items-center text-sm">
                      <span class="text-text-muted font-bold uppercase text-[10px]"
                        >Population</span
                      >
                      <span class="font-mono font-bold text-primary">{{
                        info.population.toLocaleString()
                      }}</span>
                    </div>
                  </div>
                }
              </ol-popup>

              <ol-vector-layer
                id="drawn-features"
                [zIndex]="11"
                [visible]="ctrl().layerVisibility()['drawn-features']"
              >
              </ol-vector-layer>

              @if (ctrl().webglActive()) {
                @for (attempt of [webglRetryAttempt()]; track attempt) {
                  @defer (when ctrl().webglActive()) {
                    <ol-webgl-vector-layer
                      #webglLayer
                      id="webgl-perf"
                      [features]="ctrl().webglFeatures()"
                      [zIndex]="15"
                      [flatStyle]="webglFlatStyle"
                      [variables]="webglVariables()"
                    >
                    </ol-webgl-vector-layer>
                  } @loading (after 150ms; minimum 250ms) {
                    <div
                      class="absolute top-16 left-1/2 -translate-x-1/2 z-20 rounded-xl border border-base-content/15 bg-base-100/95 px-3.5 py-2 text-xs font-medium text-base-content shadow-lg backdrop-blur-md"
                      role="status"
                      aria-live="polite"
                      data-testid="webgl-layer-loading"
                    >
                      Loading WebGL layer…
                    </div>
                  } @error {
                    <ol-vector-layer
                      id="webgl-perf-canvas"
                      [features]="ctrl().webglFeatures()"
                      [zIndex]="15"
                    >
                    </ol-vector-layer>
                    <div
                      class="absolute top-16 left-1/2 -translate-x-1/2 z-20 w-[min(92%,440px)] rounded-xl border border-error/30 bg-base-100/95 p-3.5 text-base-content shadow-xl backdrop-blur-md"
                      role="alert"
                      data-testid="webgl-layer-error-banner"
                    >
                      <div class="flex flex-col gap-2">
                        <p class="m-0 text-xs font-semibold leading-snug">
                          WebGL layer could not be loaded — rendering with the standard canvas layer
                          instead.
                        </p>
                        <div class="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            class="btn btn-xs btn-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            data-testid="webgl-error-retry"
                            (click)="retryWebgl()"
                          >
                            Retry WebGL
                          </button>
                          <button
                            type="button"
                            class="btn btn-xs btn-outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            data-testid="webgl-error-reload"
                            (click)="reloadPage()"
                          >
                            Reload Page
                          </button>
                          <button
                            type="button"
                            class="btn btn-xs btn-ghost focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            data-testid="webgl-error-keep-canvas"
                            (click)="keepCanvasMode()"
                          >
                            Keep Canvas Mode
                          </button>
                        </div>
                      </div>
                    </div>
                  }
                }
              } @else {
                <ol-vector-layer
                  id="webgl-perf-canvas"
                  [features]="ctrl().webglFeatures()"
                  [zIndex]="15"
                >
                </ol-vector-layer>
              }
            </ol-map>
          } @else {
            <div
              class="w-full h-full flex items-center justify-center text-sm text-base-content/60 font-medium"
            >
              Loading interactive OpenLayers map…
            </div>
          }

          <div class="ol-demo-dock absolute bottom-4 left-1/2 -translate-x-1/2">
            @if (ctrl().drawActive()) {
              <div
                class="ol-demo-toolbar ol-demo-toolbar--secondary animate-sub-menu"
                role="region"
                aria-label="Drawing options"
              >
                <div class="ol-demo-toolbar__group" role="group" aria-label="Drawing shapes">
                  @for (shape of drawShapeButtons; track shape.type) {
                    <button
                      type="button"
                      class="ol-demo-toolbar__btn ol-demo-toolbar__btn--icon"
                      [class.ol-demo-toolbar__btn--active-secondary]="
                        ctrl().drawType() === shape.type
                      "
                      [attr.aria-pressed]="ctrl().drawType() === shape.type"
                      (click)="ctrl().onDrawTypeClick(shape.type)"
                      [title]="shape.title"
                      [attr.aria-label]="shape.ariaLabel"
                    >
                      <svg
                        aria-hidden="true"
                        xmlns="http://www.w3.org/2000/svg"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        [attr.stroke-width]="shape.strokeWidth"
                      >
                        @switch (shape.type) {
                          @case ('Polygon') {
                            <path d="M12 2l10 6v10l-10 6-10-6V8z" />
                          }
                          @case ('LineString') {
                            <path d="M5 19L19 5" />
                          }
                          @case ('Point') {
                            <circle cx="12" cy="12" r="4" />
                          }
                          @case ('Circle') {
                            <circle cx="12" cy="12" r="10" />
                          }
                          @case ('Ellipse') {
                            <ellipse cx="12" cy="12" rx="9" ry="5" />
                          }
                          @case ('Donut') {
                            <circle cx="12" cy="12" r="9" />
                            <circle cx="12" cy="12" r="4" />
                          }
                        }
                      </svg>
                    </button>
                  }
                </div>
                <div class="ol-demo-toolbar__divider" aria-hidden="true"></div>
                <span class="ol-demo-toolbar__hint">{{ ctrl().activeToolHint() }}</span>
                <button
                  type="button"
                  class="ol-demo-toolbar__cancel"
                  [appFocusHandoff]="cancelDrawFocusTargets"
                  (click)="ctrl().cancelActiveTool()"
                  aria-label="Cancel drawing"
                >
                  Cancel
                </button>
              </div>
            }

            @if (ctrl().measureActive()) {
              <div
                class="ol-demo-toolbar ol-demo-toolbar--secondary animate-sub-menu"
                role="region"
                aria-label="Measurement options"
              >
                <div class="ol-demo-toolbar__group" role="group" aria-label="Measurement mode">
                  <button
                    type="button"
                    class="ol-demo-toolbar__btn font-bold px-3"
                    [class.ol-demo-toolbar__btn--active-secondary]="
                      ctrl().measureType() === 'Polygon'
                    "
                    [attr.aria-pressed]="ctrl().measureType() === 'Polygon'"
                    (click)="ctrl().onMeasureTypeClick('Polygon')"
                    title="Area"
                  >
                    <svg
                      aria-hidden="true"
                      xmlns="http://www.w3.org/2000/svg"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.5"
                    >
                      <path d="M12 2l10 6v10l-10 6-10-6V8z" />
                    </svg>
                    <span class="text-xs uppercase">Area</span>
                  </button>
                  <button
                    type="button"
                    class="ol-demo-toolbar__btn font-bold px-3"
                    [class.ol-demo-toolbar__btn--active-secondary]="
                      ctrl().measureType() === 'LineString'
                    "
                    [attr.aria-pressed]="ctrl().measureType() === 'LineString'"
                    (click)="ctrl().onMeasureTypeClick('LineString')"
                    title="Distance"
                  >
                    <svg
                      aria-hidden="true"
                      xmlns="http://www.w3.org/2000/svg"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.5"
                    >
                      <path d="M5 19L19 5" />
                    </svg>
                    <span class="text-xs uppercase">Dist</span>
                  </button>
                </div>
                <div class="ol-demo-toolbar__divider" aria-hidden="true"></div>
                <span class="ol-demo-toolbar__hint">{{ ctrl().activeToolHint() }}</span>
                <button
                  type="button"
                  class="ol-demo-toolbar__cancel"
                  [appFocusHandoff]="cancelMeasureFocusTargets"
                  (click)="ctrl().cancelActiveTool()"
                  aria-label="Cancel measurement"
                >
                  Cancel
                </button>
              </div>
            }

            <div
              class="ol-demo-toolbar ol-demo-toolbar--primary"
              role="toolbar"
              aria-label="Map tools"
            >
              @for (tool of primaryToolButtons; track tool.mode) {
                <button
                  type="button"
                  class="ol-demo-toolbar__btn"
                  [class.ol-demo-toolbar__btn--active]="tool.isActive(ctrl())"
                  [attr.aria-pressed]="tool.isActive(ctrl())"
                  (click)="tool.toggle(ctrl())"
                  [title]="tool.getTitle(ctrl())"
                  [attr.aria-label]="tool.ariaLabel"
                >
                  <svg
                    aria-hidden="true"
                    xmlns="http://www.w3.org/2000/svg"
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    @for (path of tool.iconPaths; track path) {
                      <path [attr.d]="path" />
                    }
                  </svg>
                  <span class="ol-demo-toolbar__label">{{ tool.label }}</span>
                </button>
              }

              @if (
                (ctrl().selectActive() || ctrl().modifyActive()) &&
                ctrl().interactionService.hasSelection()
              ) {
                <button
                  type="button"
                  class="ol-demo-toolbar__btn text-error hover:bg-error/10"
                  [appFocusHandoff]="primaryToolbarFocusTargets"
                  (click)="ctrl().clearSelection()"
                  aria-label="Clear selection"
                >
                  <svg
                    aria-hidden="true"
                    xmlns="http://www.w3.org/2000/svg"
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M18 6L6 18M6 6l12 12" />
                  </svg>
                  <span class="ol-demo-toolbar__label">Clear</span>
                </button>
              }
            </div>
          </div>

          @if (ctrl().interactionService.selectionCount() > 0 || ctrl().drawnCount() > 0) {
            <div class="absolute top-4 left-14 z-[50] flex flex-col gap-2">
              @if (ctrl().interactionService.selectionCount() > 0) {
                <div
                  role="status"
                  class="badge badge-primary shadow-xl font-bold px-4 py-4 rounded-xl border-none backdrop-blur-md bg-primary/90 text-primary-content"
                >
                  <svg
                    aria-hidden="true"
                    xmlns="http://www.w3.org/2000/svg"
                    class="w-4 h-4 mr-2"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <polyline points="9 11 12 14 22 4"></polyline>
                    <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
                  </svg>
                  {{ ctrl().interactionService.selectionCount() }} selected
                </div>
              }
              @if (ctrl().drawnCount() > 0) {
                <div
                  class="flex items-center gap-1 badge badge-secondary shadow-xl font-bold px-4 py-4 rounded-xl border-none backdrop-blur-md bg-secondary/90 text-secondary-content"
                >
                  <svg
                    aria-hidden="true"
                    xmlns="http://www.w3.org/2000/svg"
                    class="w-4 h-4 mr-2"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M12 20h9"></path>
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                  </svg>
                  <span role="status">{{ ctrl().drawnCount() }} drawn</span>
                  <button
                    type="button"
                    class="ml-2 btn btn-xs btn-circle btn-ghost min-h-0 h-6 w-6 bg-secondary-content/10 hover:bg-secondary-content/20 border-none text-secondary-content transition-all flex items-center justify-center p-0"
                    [appFocusHandoff]="primaryToolbarFocusTargets"
                    (click)="ctrl().clearDrawnFeatures()"
                    title="Clear drawings"
                    aria-label="Clear drawings"
                  >
                    <svg
                      aria-hidden="true"
                      xmlns="http://www.w3.org/2000/svg"
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
                </div>
              }
            </div>
          }
        } @error (let err) {
          <div class="w-full h-full flex items-center justify-center p-6">
            <div class="w-full max-w-lg">
              <app-widget-error-fallback
                [error]="err"
                widgetName="OpenLayers Map"
                fallbackTitle="Interactive map unavailable"
                (retry)="$reset()"
              />
            </div>
          </div>
        }
      </div>
    </app-demo-card>
  `,
})
export class OpenLayersMapWidgetComponent {
  protected readonly mapDemo = OPENLAYERS_SNIPPETS.interactiveMap;
  protected readonly webglFlatStyle = OPENLAYERS_WEBGL_FLAT_STYLE;
  protected readonly drawShapeButtons = DRAW_SHAPE_BUTTONS;
  protected readonly primaryToolButtons = PRIMARY_TOOL_BUTTONS;
  protected readonly cancelDrawFocusTargets: readonly string[] = [
    '.ol-demo-toolbar--primary button[aria-label="Draw tool"]',
    '.ol-demo-toolbar--primary button',
  ];
  protected readonly cancelMeasureFocusTargets: readonly string[] = [
    '.ol-demo-toolbar--primary button[aria-label="Measure tool"]',
    '.ol-demo-toolbar--primary button',
  ];
  protected readonly primaryToolbarFocusTargets: readonly string[] = [
    '.ol-demo-toolbar--primary button[aria-pressed="true"]',
    '.ol-demo-toolbar--primary button',
  ];

  readonly controller = input<OpenLayersMapController | undefined>(undefined);
  readonly webglLayer = viewChild<WebGLVariableUpdatable>('webglLayer');

  private readonly document = inject(DOCUMENT);
  private readonly pageReload = inject(PAGE_RELOAD_FN, { optional: true });
  private readonly fallbackController = new OpenLayersMapController();
  protected readonly webglRetryAttempt = signal(0);
  protected readonly webglVariables = computed(() => ({
    baseRadius: this.ctrl().webglPointRadius(),
  }));

  constructor() {
    effect((onCleanup) => {
      const c = this.ctrl();
      if (!c.isBrowser()) return;
      const layer = this.webglLayer();
      if (!layer) return;

      const pushVariables = (time: number) => {
        layer.updateVariables({
          time,
          baseRadius: untracked(() => c.webglPointRadius()),
        });
      };

      pushVariables(c.timeSvc.getCurrentTime());
      const unsubscribe = c.timeSvc.onFrame(pushVariables);
      onCleanup(unsubscribe);
    });
  }

  protected ctrl(): OpenLayersMapController {
    return this.controller() ?? this.fallbackController;
  }

  protected retryWebgl(): void {
    this.webglRetryAttempt.update((n) => n + 1);
  }

  protected keepCanvasMode(): void {
    this.ctrl().webglActive.set(false);
  }

  protected reloadPage(): void {
    reloadDocument(this.document, this.pageReload);
  }
}
