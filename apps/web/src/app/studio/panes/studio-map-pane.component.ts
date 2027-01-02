import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  PLATFORM_ID,
  ViewEncapsulation,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import {
  OlScaleLineControlComponent,
  OlZoomControlComponent,
} from '@angular-helpers/openlayers/controls';
import {
  OlMapComponent,
  OlMapService,
  type Feature,
  type MapClickEvent,
} from '@angular-helpers/openlayers/core';
import {
  OlLayerService,
  OlVectorLayerComponent,
  type TileLayerConfig,
} from '@angular-helpers/openlayers/layers';
import { OPENLAYERS_DEMO_BASEMAPS } from '../../demo/openlayers/openlayers-demo.constants';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import type { StudioMapPinCategory } from '../studio.models';
import { StudioWorkspaceService } from '../studio-workspace.service';

type PinFilter = 'all' | StudioMapPinCategory;

const STUDIO_BASEMAP_ID = 'studio-basemap';

@Component({
  selector: 'app-studio-map-pane',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  styleUrls: ['../../demo/openlayers/ol-styles.css'],
  imports: [
    OlMapComponent,
    OlVectorLayerComponent,
    OlZoomControlComponent,
    OlScaleLineControlComponent,
    ScrollableRegionDirective,
  ],
  template: `
    <div class="flex h-full flex-col bg-base-100 text-base-content">
      <div
        class="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 bg-base-200 px-3 py-2"
      >
        <div>
          <h2 class="text-sm font-semibold m-0">Field Map</h2>
          <p class="text-xs text-base-content/75 m-0">
            Click anywhere on the map to prefill coordinates for a new pin.
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="flex items-center gap-1" role="group" aria-label="Basemap style">
            @for (bm of basemaps; track bm.id) {
              <button
                type="button"
                class="btn btn-xs"
                [class.btn-secondary]="activeBasemap() === bm.id"
                [class.btn-ghost]="activeBasemap() !== bm.id"
                [attr.aria-pressed]="activeBasemap() === bm.id"
                (click)="setBasemap(bm.id)"
              >
                {{ bm.name }}
              </button>
            }
          </div>
          <div class="flex flex-wrap items-center gap-1" role="group" aria-label="Filter map pins">
            @for (option of filters; track option.id) {
              <button
                type="button"
                class="btn btn-xs"
                [class.btn-primary]="filter() === option.id"
                [class.btn-ghost]="filter() !== option.id"
                [attr.aria-pressed]="filter() === option.id"
                (click)="filter.set(option.id)"
              >
                {{ option.label }}
              </button>
            }
          </div>
        </div>
      </div>

      <div class="relative h-72 shrink-0 overflow-hidden border-b border-base-300 bg-base-200">
        @if (isBrowser) {
          <ol-map
            [(center)]="workspace.mapCenter"
            [(zoom)]="workspace.mapZoom"
            [useRootService]="true"
            (mapClick)="onMapClick($event)"
            class="block h-full w-full"
          >
            <ol-zoom-control [delta]="1"></ol-zoom-control>
            <ol-scale-line-control unit="metric"></ol-scale-line-control>
            <ol-vector-layer
              id="studio-pins"
              [features]="pinFeatures()"
              [zIndex]="10"
            ></ol-vector-layer>
          </ol-map>
        } @else {
          <div class="flex h-full items-center justify-center text-xs text-base-content/75">
            Interactive OpenLayers map loads in the browser.
          </div>
        }
      </div>

      <form
        class="flex flex-wrap items-center gap-2 border-b border-base-300 bg-base-200 px-3 py-2"
        (submit)="submitNewPin($event)"
      >
        <label class="sr-only" for="studio-pin-title">Pin title</label>
        <input
          id="studio-pin-title"
          type="text"
          class="input input-xs input-bordered min-w-32 flex-1 bg-base-100"
          placeholder="New pin label…"
          [value]="draftTitle()"
          (input)="draftTitle.set($any($event.target).value)"
        />
        <label class="sr-only" for="studio-pin-category">Pin category</label>
        <select
          id="studio-pin-category"
          class="select select-xs select-bordered bg-base-100"
          [value]="draftCategory()"
          (change)="setDraftCategory($any($event.target).value)"
        >
          <option value="site">Site</option>
          <option value="incident">Incident</option>
          <option value="note">Note</option>
        </select>
        <span class="font-mono text-[11px] text-base-content/75">
          {{ draftLon().toFixed(2) }}, {{ draftLat().toFixed(2) }}
        </span>
        <button type="submit" class="btn btn-xs btn-primary" [disabled]="!draftTitle().trim()">
          Add Pin
        </button>
      </form>

      <div appScrollableRegion class="min-h-0 flex-1 overflow-y-auto p-2">
        @if (filteredPins().length === 0) {
          <p class="py-4 text-center text-xs text-base-content/75 m-0">
            No pins match this filter.
          </p>
        } @else {
          <ul class="m-0 list-none space-y-1 p-0">
            @for (pin of filteredPins(); track pin.id) {
              <li
                class="flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
                [class.border-primary]="workspace.selectedPinId() === pin.id"
                [class.bg-base-200]="workspace.selectedPinId() !== pin.id"
                [class.bg-primary/10]="workspace.selectedPinId() === pin.id"
                [class.border-base-300]="workspace.selectedPinId() !== pin.id"
              >
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      class="justify-start font-semibold text-left hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                      (click)="workspace.focusMapPin(pin.id)"
                    >
                      {{ pin.title }}
                    </button>
                    <span
                      class="badge badge-xs uppercase"
                      [class.badge-primary]="pin.category === 'site'"
                      [class.badge-error]="pin.category === 'incident'"
                      [class.badge-ghost]="pin.category === 'note'"
                    >
                      {{ pin.category }}
                    </span>
                    <span class="font-mono text-[11px] text-base-content/70">
                      ({{ pin.lon.toFixed(2) }}, {{ pin.lat.toFixed(2) }})
                    </span>
                  </div>
                  @if (pin.notes) {
                    <p class="m-0 mt-0.5 text-base-content/80">{{ pin.notes }}</p>
                  }
                </div>
                <div class="flex shrink-0 items-center gap-1">
                  @if (pin.docId) {
                    <button
                      type="button"
                      class="btn btn-xs btn-ghost focus-visible:outline-2 focus-visible:outline-primary"
                      aria-label="Open linked document in split pane"
                      (click)="workspace.openItem('doc', pin.docId!, { split: true })"
                    >
                      Doc
                    </button>
                  }
                  <button
                    type="button"
                    class="btn btn-xs btn-ghost text-base-content/75 hover:text-error focus-visible:outline-2 focus-visible:outline-primary"
                    [attr.aria-label]="'Delete pin ' + pin.title"
                    (click)="workspace.deleteMapPin(pin.id)"
                  >
                    ✕
                  </button>
                </div>
              </li>
            }
          </ul>
        }
      </div>
    </div>
  `,
})
export class StudioMapPaneComponent {
  readonly workspace = inject(StudioWorkspaceService);
  private readonly layerService = inject(OlLayerService);
  private readonly mapService = inject(OlMapService);
  private readonly destroyRef = inject(DestroyRef);

  readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly basemaps = OPENLAYERS_DEMO_BASEMAPS.filter(
    (bm) => bm.id === 'osm' || bm.id === 'satellite',
  );
  readonly activeBasemap = signal<string>('osm');

  readonly filter = signal<PinFilter>('all');
  readonly draftTitle = signal('');
  readonly draftCategory = signal<StudioMapPinCategory>('note');
  readonly draftLon = signal(-3.7038);
  readonly draftLat = signal(40.4168);

  readonly filters: readonly { id: PinFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'site', label: 'Site' },
    { id: 'incident', label: 'Incident' },
    { id: 'note', label: 'Note' },
  ];

  readonly filteredPins = computed(() => {
    const active = this.filter();
    const pins = this.workspace.pins();
    if (active === 'all') return pins;
    return pins.filter((pin) => pin.category === active);
  });

  readonly pinFeatures = computed<Feature[]>(() =>
    this.filteredPins().map((pin) => ({
      id: pin.id,
      geometry: { type: 'Point', coordinates: [pin.lon, pin.lat] },
      properties: { name: pin.title, category: pin.category },
    })),
  );

  constructor() {
    afterNextRender(() => {
      if (!this.isBrowser) return;
      this.setBasemap(this.activeBasemap());
      this.scheduleResize();
    });

    effect(() => {
      // Re-measure OpenLayers viewport whenever split-pane layout or sizes change
      const layoutKey = `${this.workspace.panes().length}:${this.workspace.splitDirection()}:${this.workspace.sidebarOpen()}:${this.workspace.sidebarWidth()}:${this.workspace.paneSizes().join(',')}`;
      if (layoutKey && this.isBrowser) {
        this.scheduleResize();
      }
    });

    this.destroyRef.onDestroy(() => {
      if (this.isBrowser) {
        this.layerService.removeLayer(STUDIO_BASEMAP_ID);
      }
    });
  }

  setBasemap(basemapId: string): void {
    this.activeBasemap.set(basemapId);
    const basemap = this.basemaps.find((bm) => bm.id === basemapId);
    if (!basemap) return;

    this.layerService.removeLayer(STUDIO_BASEMAP_ID);
    const layerConfig: TileLayerConfig = {
      id: STUDIO_BASEMAP_ID,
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

  private scheduleResize(): void {
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(() => {
        this.mapService.getMap()?.updateSize();
      });
    } else {
      this.mapService.getMap()?.updateSize();
    }
  }

  onMapClick(event: MapClickEvent): void {
    const [lon, lat] = event.coordinate;
    if (typeof lon === 'number' && typeof lat === 'number') {
      this.draftLon.set(lon);
      this.draftLat.set(lat);
    }
  }

  setDraftCategory(value: string): void {
    if (value === 'site' || value === 'incident' || value === 'note') {
      this.draftCategory.set(value);
    }
  }

  submitNewPin(event: Event): void {
    event.preventDefault();
    const title = this.draftTitle().trim();
    if (!title) return;
    this.workspace.addMapPin({
      title,
      category: this.draftCategory(),
      lon: this.draftLon(),
      lat: this.draftLat(),
    });
    this.draftTitle.set('');
  }
}
