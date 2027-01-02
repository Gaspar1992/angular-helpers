import type { OutputDoc, ServiceDoc } from '../models/doc-meta.model';

const DECLARATIVE_FEATURE_OUTPUTS: OutputDoc[] = [
  {
    name: 'featureClick',
    type: 'OlFeatureEvent',
    description: 'Emitted when the declarative feature is clicked on the map',
  },
  {
    name: 'featureDblClick',
    type: 'OlFeatureEvent',
    description: 'Emitted when the declarative feature is double-clicked on the map',
  },
  {
    name: 'pointerEnter',
    type: 'OlFeatureEvent',
    description: 'Emitted when the pointer enters the declarative feature',
  },
  {
    name: 'pointerLeave',
    type: 'OlFeatureEvent',
    description: 'Emitted when the pointer leaves the declarative feature',
  },
  {
    name: 'dragStart',
    type: 'OlFeatureDragEvent',
    description: 'Emitted when dragging starts on a draggable feature',
  },
  {
    name: 'drag',
    type: 'OlFeatureDragEvent',
    description: 'Emitted while a draggable feature is being dragged',
  },
  {
    name: 'dragEnd',
    type: 'OlFeatureDragEvent',
    description: 'Emitted when dragging finishes on a draggable feature',
  },
];

export const OPENLAYERS_SERVICES: ServiceDoc[] = [
  {
    id: 'map',
    name: 'OlMapComponent',
    symbolKind: 'component',
    description:
      'Root component for OpenLayers maps. Manages the map instance, view state, and provides dependency injection context for all child components.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Must wrap all other OpenLayers components',
      'Automatically cleans up map instance on destroy',
      'Requires OpenLayers CSS: import "ol/ol.css" in your global styles',
    ],
    category: 'ol-core',
    inputs: [
      {
        name: 'center',
        type: 'Coordinate',
        defaultValue: '[0, 0]',
        description: 'Initial map center as [longitude, latitude]',
      },
      {
        name: 'zoom',
        type: 'number',
        defaultValue: '0',
        description: 'Initial zoom level',
      },
      {
        name: 'rotation',
        type: 'number',
        defaultValue: '0',
        description: 'Map rotation in radians (clockwise)',
      },
      {
        name: 'projection',
        type: 'string',
        defaultValue: 'EPSG:3857',
        description: 'Projection code for the map view',
      },
      {
        name: 'coordinateProjection',
        type: 'string',
        defaultValue: 'EPSG:4326',
        description: 'Coordinate projection used for inputs, outputs, and bounds',
      },
      {
        name: 'minZoom',
        type: 'number | undefined',
        defaultValue: 'undefined',
        description: 'Minimum allowed zoom level for the map view',
      },
      {
        name: 'maxZoom',
        type: 'number | undefined',
        defaultValue: 'undefined',
        description: 'Maximum allowed zoom level for the map view',
      },
      {
        name: 'extent',
        type: 'Extent | undefined',
        defaultValue: 'undefined',
        description: 'Constraining extent for panning the map view',
      },
      {
        name: 'bounds',
        type: 'Extent | undefined',
        defaultValue: 'undefined',
        description:
          'Reactive viewport bounding box [minX, minY, maxX, maxY] in coordinateProjection',
      },
      {
        name: 'boundsOptions',
        type: 'FitOptions | undefined',
        defaultValue: 'undefined',
        description: 'FitOptions (padding, maxZoom, duration) applied when fitting reactive bounds',
      },
      {
        name: 'enableRotation',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Whether map view rotation is enabled',
      },
      {
        name: 'useRootService',
        type: "boolean | 'auto'",
        defaultValue: "'auto'",
        description: 'Controls whether the map synchronizes with an ancestor OlMapService instance',
      },
      {
        name: 'ariaLabel',
        type: 'string',
        defaultValue: "'Interactive map'",
        description: 'Accessible label for the map region when ariaLabelledBy is not provided',
      },
      {
        name: 'ariaLabelledBy',
        type: 'string | null',
        defaultValue: 'null',
        description: 'Optional element id that labels the map region',
      },
      {
        name: 'interactions',
        type: 'boolean | MapInteractionOptions | undefined',
        defaultValue: 'undefined',
        description:
          'Controls default OpenLayers navigation interactions (true/omitted for defaults, false to disable all, or granular options)',
      },
      {
        name: 'keyboardHint',
        type: 'string',
        defaultValue:
          "'Use arrow or bracket keys to navigate active map interactions, Enter or Space to activate, and Escape to cancel.'",
        description: 'Screen-reader keyboard navigation instructions associated with the map',
      },
    ],
    outputs: [
      {
        name: 'mapReady',
        type: 'OLMap',
        description: 'Emitted once the OpenLayers Map instance has initialized',
      },
      {
        name: 'viewChange',
        type: 'ViewState',
        description: 'Emitted when the view changes (center, zoom, or rotation)',
      },
      {
        name: 'moveEnd',
        type: 'ViewState',
        description: 'Emitted when map movement completes',
      },
      {
        name: 'boundsChange',
        type: 'Extent',
        description:
          'Emitted with the visible viewport extent in coordinateProjection after movement',
      },
      {
        name: 'mapClick',
        type: 'MapClickEvent',
        description: 'Emitted when the map is clicked',
      },
      {
        name: 'mapDblClick',
        type: 'MapClickEvent',
        description: 'Emitted when the map is double-clicked',
      },
      {
        name: 'pointerMove',
        type: 'MapPointerEvent',
        description: 'Emitted when the pointer moves across the map viewport',
      },
      {
        name: 'contextMenu',
        type: 'MapPointerEvent',
        description: 'Emitted on right-click / contextmenu events over the map viewport',
      },
    ],
    methods: [
      {
        name: 'fitBounds',
        signature: 'fitBounds(bounds: Extent, options?: FitOptions): void',
        description: 'Fits the map view to the given bounding box in coordinateProjection.',
        returns: 'void',
      },
      {
        name: 'getBounds',
        signature: 'getBounds(): Extent | null',
        description:
          'Returns the currently visible viewport extent in coordinateProjection, or null if unavailable.',
        returns: 'Extent | null',
      },
    ],
    example: `import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlTileLayerComponent } from '@angular-helpers/openlayers/layers';
import { OlZoomControlComponent } from '@angular-helpers/openlayers/controls';

@Component({
  selector: 'app-map-demo',
  imports: [OlMapComponent, OlTileLayerComponent, OlZoomControlComponent],
  template: \`
    <ol-map>
      <ol-tile-layer id="osm" source="osm" />
      <ol-zoom-control />
    </ol-map>
  \`
})
export class MapComponent {}`,
    guides: [
      {
        title: 'Interactive GIS Dashboards & Vector Layers',
        description:
          'This guide details how to orchestrate the modular OpenLayers components in an Angular application to construct a comprehensive GIS dashboard. We bind reactive coordinate points, handle dynamic map click events to open highly interactive overlay popups, and leverage standard controls in a standalone structure.',
        files: [
          {
            name: 'gis-dashboard.component.ts',
            language: 'ts',
            content: `import { Component, signal, computed } from '@angular/core';
import {
  OlMapComponent,
  type Coordinate,
  type Feature,
} from '@angular-helpers/openlayers/core';
import {
  OlTileLayerComponent,
  OlVectorLayerComponent
} from '@angular-helpers/openlayers/layers';
import {
  OlZoomControlComponent,
  OlScaleLineControlComponent
} from '@angular-helpers/openlayers/controls';
import { OlPopupComponent } from '@angular-helpers/openlayers/overlays';

interface SensorLocation {
  id: string;
  name: string;
  coords: Coordinate; // [lon, lat]
  status: 'active' | 'warning' | 'error';
}

@Component({
  selector: 'app-gis-dashboard',
  imports: [
    OlMapComponent,
    OlTileLayerComponent,
    OlVectorLayerComponent,
    OlZoomControlComponent,
    OlScaleLineControlComponent,
    OlPopupComponent
  ],
  templateUrl: './gis-dashboard.component.html'
})
export class GisDashboardComponent {
  // 1. Reactive data model backing sensor coordinates
  protected readonly sensors = signal<SensorLocation[]>([
    { id: 's1', name: 'Barceloneta Sensor Alpha', coords: [2.1895, 41.3784], status: 'active' },
    { id: 's2', name: 'Gracia Climate station', coords: [2.1558, 41.4026], status: 'warning' },
    { id: 's3', name: 'Montjuïc Flow Monitor', coords: [2.1485, 41.3639], status: 'active' }
  ]);

  // 2. Computed signal mapping the data model into OpenLayers features dynamically
  protected readonly mapFeatures = computed<Feature[]>(() => {
    return this.sensors().map(sensor => ({
      id: sensor.id,
      geometry: { type: 'Point', coordinates: sensor.coords },
      properties: { name: sensor.name },
    }));
  });

  protected readonly selectedCoords = signal<Coordinate | null>(null);
  protected readonly activeSensor = signal<SensorLocation | null>(null);

  onMapClick(event: any) {
    const featureId = event.feature?.getId();
    if (featureId) {
      const match = this.sensors().find(s => s.id === featureId);
      if (match) {
        this.activeSensor.set(match);
        this.selectedCoords.set(match.coords);
      }
    } else {
      this.clearSelection();
    }
  }

  clearSelection() {
    this.selectedCoords.set(null);
    this.activeSensor.set(null);
  }
}`,
          },
          {
            name: 'gis-dashboard.component.html',
            language: 'html',
            content: `<div class="relative w-full h-150 rounded-3xl overflow-hidden shadow-lg border border-border">
  <!-- 1. Root Map Component: sets view, center, zoom, and projection -->
  <ol-map [center]="[2.1734, 41.3851]" [zoom]="12" (mapClick)="onMapClick($event)">
    <!-- 2. Base Satellite/Tile Layer -->
    <ol-tile-layer id="osm" source="osm" />

    <!-- 3. Reactive Vector Layer: renders dynamic feature points -->
    <ol-vector-layer id="sensors" [features]="mapFeatures()" />

    <!-- 4. Interactive Overlay Popup: displays detail card on feature click -->
    <ol-popup [position]="selectedCoords()" [autoPan]="true" [closeButton]="true" (closed)="clearSelection()">
      @if (activeSensor(); as sensor) {
        <div class="p-4 bg-base-100 rounded-2xl shadow-xl flex flex-col gap-2 min-w-50">
          <h4 class="font-black text-base">{{ sensor.name }}</h4>
          <p class="text-xs text-base-content/60">Status:
            <span class="badge badge-sm"
                  [class.badge-success]="sensor.status === 'active'"
                  [class.badge-warning]="sensor.status === 'warning'">
              {{ sensor.status }}
            </span>
          </p>
          <p class="text-[10px] font-mono">Lon: {{ sensor.coords[0] }} <br> Lat: {{ sensor.coords[1] }}</p>
        </div>
      }
    </ol-popup>

    <!-- 5. Map Controls -->
    <ol-zoom-control />
    <ol-scale-line-control unit="metric" />
  </ol-map>
</div>`,
          },
        ],
      },
    ],
  },
  {
    id: 'tile-layer',
    name: 'OlTileLayerComponent',
    symbolKind: 'component',
    description:
      'Component for tile-based map layers. Supports various tile sources like OSM, XYZ, WMTS, and WMS.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: ['Default source is OpenStreetMap', 'Supports custom XYZ and WMS sources via inputs.'],
    category: 'ol-layers',
    inputs: [
      {
        name: 'id',
        type: 'string',
        description: 'Unique identifier for the layer (required)',
      },
      {
        name: 'source',
        type: "'osm' | 'xyz' | 'wms'",
        description: 'Tile source type (required)',
      },
      {
        name: 'url',
        type: 'string',
        description: 'URL template for XYZ or WMS sources',
      },
      {
        name: 'attributions',
        type: 'string | string[]',
        description: 'Attribution text for the layer source',
      },
      {
        name: 'params',
        type: 'Record<string, unknown>',
        description: 'Additional parameters for WMS sources',
      },
      {
        name: 'zIndex',
        type: 'number',
        defaultValue: '0',
        description: 'Layer stacking order',
      },
      {
        name: 'opacity',
        type: 'number',
        defaultValue: '1',
        description: 'Layer opacity (0-1)',
      },
      {
        name: 'visible',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Whether the layer is visible',
      },
    ],
    outputs: [],
    methods: [],
    example: `import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlTileLayerComponent } from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-tile-layer-demo',
  imports: [OlMapComponent, OlTileLayerComponent],
  template: \`
    <ol-map>
      <!-- OSM default -->
      <ol-tile-layer id="osm" source="osm" />

      <!-- Custom XYZ source -->
      <ol-tile-layer
        id="custom-xyz"
        source="xyz"
        url="https://example.com/tiles/{z}/{x}/{y}.png"
        [attributions]="'© Custom Tiles'" />
    </ol-map>
  \`
})
export class MapComponent {}`,
  },
  {
    id: 'vector-layer',
    name: 'OlVectorLayerComponent',
    symbolKind: 'component',
    description:
      'Component for vector layers with reactive feature management. Supports GeoJSON, drawing, and selection.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/layers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Features can be bound via signal inputs',
      'Supports reactive styling with style functions.',
      'Supports declarative child feature components: OlMarkerComponent (<ol-marker>), OlPolylineComponent (<ol-polyline>), OlPolygonComponent (<ol-polygon>), and OlCircleComponent (<ol-circle>).',
    ],
    category: 'ol-layers',
    inputs: [
      {
        name: 'id',
        type: 'string',
        description: 'Unique identifier for the layer (required)',
      },
      {
        name: 'features',
        type: 'Feature[]',
        defaultValue: '[]',
        description: 'Array of features to display',
      },
      {
        name: 'zIndex',
        type: 'number',
        defaultValue: '0',
        description: 'Layer stacking order',
      },
      {
        name: 'opacity',
        type: 'number',
        defaultValue: '1',
        description: 'Layer opacity (0-1)',
      },
      {
        name: 'visible',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Whether the layer is visible',
      },
      {
        name: 'style',
        type: 'Style | (feature: Feature) => Style',
        description: 'Style or style function for features',
      },
      {
        name: 'accessibility',
        type: 'boolean | VectorLayerAccessibilityConfig',
        defaultValue: 'true',
        description:
          'Keyboard navigation, activation, and single-pointer relocation config for declarative features. Set false to opt out.',
      },
    ],
    outputs: [],
    methods: [],
    example: `import { Component, signal } from '@angular/core';
import { OlMapComponent, type Feature, type Style } from '@angular-helpers/openlayers/core';
import { OlTileLayerComponent, OlVectorLayerComponent } from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-vector-layer-demo',
  imports: [OlMapComponent, OlTileLayerComponent, OlVectorLayerComponent],
  template: \`
    <ol-map>
      <ol-tile-layer id="osm" source="osm" />
      <ol-vector-layer id="points" [features]="features()" [style]="pointStyle" />
    </ol-map>
  \`
})
export class MapComponent {
  features = signal<Feature[]>([
    { id: 'origin', geometry: { type: 'Point', coordinates: [0, 0] } }
  ]);

  pointStyle: Style = {
    image: {
      radius: 6,
      fill: { color: 'red' }
    }
  };
}`,
  },
  {
    id: 'marker',
    name: 'OlMarkerComponent',
    symbolKind: 'component',
    apiName: '<ol-marker>',
    description: `Declarative Point feature component (\`<ol-marker>\`) projected inside \`<ol-vector-layer>\`. Supports reactive coordinates, icon shorthand or full \`Style["icon"]\`, text labels, custom styling, and arbitrary feature properties.`,
    scope: 'component',
    importPath: '@angular-helpers/openlayers/layers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    notes: [
      'Place inside <ol-vector-layer> to register a reactive Point feature via OL_VECTOR_FEATURE.',
      'Accepts string URLs or full Style["icon"] objects for icon, and string or Style["text"] objects for label.',
      'Generates a unique feature id automatically when the id input is omitted.',
    ],
    category: 'ol-layers',
    inputs: [
      {
        name: 'position',
        type: 'Coordinate',
        description: 'Point coordinate [lon, lat] or map projection coordinate (required).',
      },
      {
        name: 'id',
        type: 'string | undefined',
        defaultValue: 'auto-generated',
        description: 'Optional explicit feature identifier.',
      },
      {
        name: 'icon',
        type: "string | Style['icon'] | undefined",
        defaultValue: 'undefined',
        description: 'Icon image URL string or full OpenLayers icon style configuration.',
      },
      {
        name: 'label',
        type: "string | Style['text'] | undefined",
        defaultValue: 'undefined',
        description: 'Label text string or full OpenLayers text style configuration.',
      },
      {
        name: 'style',
        type: 'Style | undefined',
        defaultValue: 'undefined',
        description: 'Base OpenLayers feature style merged with icon and label overrides.',
      },
      {
        name: 'properties',
        type: 'Record<string, unknown> | undefined',
        defaultValue: 'undefined',
        description: 'Custom metadata properties attached to the underlying feature.',
      },
      {
        name: 'draggable',
        type: 'boolean',
        defaultValue: 'false',
        description:
          "Enables dragging this declarative feature via the parent vector layer's Translate interaction and accessible move modes.",
      },
      {
        name: 'ariaLabel',
        type: 'string | undefined',
        defaultValue: 'undefined',
        description:
          'Optional accessible label announced when focusing or moving this feature via keyboard or assistive technology.',
      },
    ],
    outputs: DECLARATIVE_FEATURE_OUTPUTS,
    methods: [],
    example: `import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import {
  OlTileLayerComponent,
  OlVectorLayerComponent,
  OlMarkerComponent,
} from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-marker-map',
  imports: [OlMapComponent, OlTileLayerComponent, OlVectorLayerComponent, OlMarkerComponent],
  template: \`
    <ol-map [center]="[-3.7038, 40.4168]" [zoom]="12">
      <ol-tile-layer id="osm" source="osm" />
      <ol-vector-layer id="markers">
        <ol-marker
          id="madrid-hq"
          [position]="[-3.7038, 40.4168]"
          icon="/assets/pin.svg"
          label="Madrid HQ"
          [properties]="{ category: 'office' }"
        />
      </ol-vector-layer>
    </ol-map>
  \`,
})
export class MarkerMapComponent {}`,
  },
  {
    id: 'polyline',
    name: 'OlPolylineComponent',
    symbolKind: 'component',
    apiName: '<ol-polyline>',
    description: `Declarative LineString feature component (\`<ol-polyline>\`) projected inside \`<ol-vector-layer>\` for rendering routes, paths, and tracks from reactive coordinate arrays.`,
    scope: 'component',
    importPath: '@angular-helpers/openlayers/layers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    notes: [
      'Place inside <ol-vector-layer> to register a reactive LineString feature via OL_VECTOR_FEATURE.',
      'Updates the vector source automatically whenever coordinates, style, or properties signals change.',
    ],
    category: 'ol-layers',
    inputs: [
      {
        name: 'coordinates',
        type: 'Coordinate[]',
        description: 'Ordered list of coordinates defining the LineString vertices (required).',
      },
      {
        name: 'id',
        type: 'string | undefined',
        defaultValue: 'auto-generated',
        description: 'Optional explicit feature identifier.',
      },
      {
        name: 'style',
        type: 'Style | undefined',
        defaultValue: 'undefined',
        description: 'Stroke and label styling applied to the polyline feature.',
      },
      {
        name: 'properties',
        type: 'Record<string, unknown> | undefined',
        defaultValue: 'undefined',
        description: 'Custom metadata properties attached to the feature.',
      },
      {
        name: 'draggable',
        type: 'boolean',
        defaultValue: 'false',
        description:
          "Enables dragging this declarative feature via the parent vector layer's Translate interaction and accessible move modes.",
      },
      {
        name: 'ariaLabel',
        type: 'string | undefined',
        defaultValue: 'undefined',
        description:
          'Optional accessible label announced when focusing or moving this feature via keyboard or assistive technology.',
      },
    ],
    outputs: DECLARATIVE_FEATURE_OUTPUTS,
    methods: [],
    example: `import { Component } from '@angular/core';
import { OlMapComponent, type Coordinate, type Style } from '@angular-helpers/openlayers/core';
import {
  OlTileLayerComponent,
  OlVectorLayerComponent,
  OlPolylineComponent,
} from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-route-map',
  imports: [OlMapComponent, OlTileLayerComponent, OlVectorLayerComponent, OlPolylineComponent],
  template: \`
    <ol-map [center]="[-3.7038, 40.4168]" [zoom]="11">
      <ol-tile-layer id="osm" source="osm" />
      <ol-vector-layer id="routes">
        <ol-polyline
          id="commute-route"
          [coordinates]="routeCoords"
          [style]="routeStyle"
          [properties]="{ name: 'Main Route' }"
        />
      </ol-vector-layer>
    </ol-map>
  \`,
})
export class RouteMapComponent {
  readonly routeCoords: Coordinate[] = [
    [-3.72, 40.41],
    [-3.7038, 40.4168],
    [-3.68, 40.425],
  ];
  readonly routeStyle: Style = { stroke: { color: '#2563eb', width: 3 } };
}`,
  },
  {
    id: 'polygon',
    name: 'OlPolygonComponent',
    symbolKind: 'component',
    apiName: '<ol-polygon>',
    description: `Declarative Polygon feature component (\`<ol-polygon>\`) projected inside \`<ol-vector-layer>\` for rendering zones, boundaries, and multi-ring polygons with holes.`,
    scope: 'component',
    importPath: '@angular-helpers/openlayers/layers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    notes: [
      'Place inside <ol-vector-layer> to register a reactive Polygon feature via OL_VECTOR_FEATURE.',
      'Accepts either a single outer ring (Coordinate[]) or an array of linear rings (Coordinate[][]) for polygons with interior holes.',
    ],
    category: 'ol-layers',
    inputs: [
      {
        name: 'coordinates',
        type: 'Coordinate[][] | Coordinate[]',
        description:
          'Single outer ring (Coordinate[]) or array of linear rings (Coordinate[][]) defining the Polygon (required).',
      },
      {
        name: 'id',
        type: 'string | undefined',
        defaultValue: 'auto-generated',
        description: 'Optional explicit feature identifier.',
      },
      {
        name: 'style',
        type: 'Style | undefined',
        defaultValue: 'undefined',
        description: 'Fill and stroke styling applied to the polygon feature.',
      },
      {
        name: 'properties',
        type: 'Record<string, unknown> | undefined',
        defaultValue: 'undefined',
        description: 'Custom metadata properties attached to the feature.',
      },
      {
        name: 'draggable',
        type: 'boolean',
        defaultValue: 'false',
        description:
          "Enables dragging this declarative feature via the parent vector layer's Translate interaction and accessible move modes.",
      },
      {
        name: 'ariaLabel',
        type: 'string | undefined',
        defaultValue: 'undefined',
        description:
          'Optional accessible label announced when focusing or moving this feature via keyboard or assistive technology.',
      },
    ],
    outputs: DECLARATIVE_FEATURE_OUTPUTS,
    methods: [],
    example: `import { Component } from '@angular/core';
import { OlMapComponent, type Coordinate, type Style } from '@angular-helpers/openlayers/core';
import {
  OlTileLayerComponent,
  OlVectorLayerComponent,
  OlPolygonComponent,
} from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-zone-map',
  imports: [OlMapComponent, OlTileLayerComponent, OlVectorLayerComponent, OlPolygonComponent],
  template: \`
    <ol-map [center]="[-3.7038, 40.4168]" [zoom]="12">
      <ol-tile-layer id="osm" source="osm" />
      <ol-vector-layer id="zones">
        <ol-polygon
          id="delivery-zone"
          [coordinates]="zoneRing"
          [style]="zoneStyle"
          [properties]="{ zone: 'central' }"
        />
      </ol-vector-layer>
    </ol-map>
  \`,
})
export class ZoneMapComponent {
  readonly zoneRing: Coordinate[] = [
    [-3.72, 40.4],
    [-3.68, 40.4],
    [-3.68, 40.43],
    [-3.72, 40.43],
    [-3.72, 40.4],
  ];
  readonly zoneStyle: Style = {
    fill: { color: 'rgba(16, 185, 129, 0.2)' },
    stroke: { color: '#10b981', width: 2 },
  };
}`,
  },
  {
    id: 'circle',
    name: 'OlCircleComponent',
    symbolKind: 'component',
    apiName: '<ol-circle>',
    description: `Declarative Circle feature component (\`<ol-circle>\`) projected inside \`<ol-vector-layer>\` for rendering circular geofences, coverage areas, and radius indicators.`,
    scope: 'component',
    importPath: '@angular-helpers/openlayers/layers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    notes: [
      'Place inside <ol-vector-layer> to register a reactive Circle feature via OL_VECTOR_FEATURE.',
      'Radius defaults to 1000 map units and updates reactively when bound to a signal.',
    ],
    category: 'ol-layers',
    inputs: [
      {
        name: 'center',
        type: 'Coordinate',
        description: 'Center coordinate of the circle (required).',
      },
      {
        name: 'radius',
        type: 'number',
        defaultValue: '1000',
        description: 'Circle radius in map projection units.',
      },
      {
        name: 'id',
        type: 'string | undefined',
        defaultValue: 'auto-generated',
        description: 'Optional explicit feature identifier.',
      },
      {
        name: 'style',
        type: 'Style | undefined',
        defaultValue: 'undefined',
        description: 'Fill and stroke styling applied to the circle feature.',
      },
      {
        name: 'properties',
        type: 'Record<string, unknown> | undefined',
        defaultValue: 'undefined',
        description: 'Custom metadata properties attached to the feature.',
      },
      {
        name: 'draggable',
        type: 'boolean',
        defaultValue: 'false',
        description:
          "Enables dragging this declarative feature via the parent vector layer's Translate interaction and accessible move modes.",
      },
      {
        name: 'ariaLabel',
        type: 'string | undefined',
        defaultValue: 'undefined',
        description:
          'Optional accessible label announced when focusing or moving this feature via keyboard or assistive technology.',
      },
    ],
    outputs: DECLARATIVE_FEATURE_OUTPUTS,
    methods: [],
    example: `import { Component } from '@angular/core';
import { OlMapComponent, type Style } from '@angular-helpers/openlayers/core';
import {
  OlTileLayerComponent,
  OlVectorLayerComponent,
  OlCircleComponent,
} from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-geofence-map',
  imports: [OlMapComponent, OlTileLayerComponent, OlVectorLayerComponent, OlCircleComponent],
  template: \`
    <ol-map [center]="[-3.7038, 40.4168]" [zoom]="12">
      <ol-tile-layer id="osm" source="osm" />
      <ol-vector-layer id="geofences">
        <ol-circle
          id="coverage-radius"
          [center]="[-3.7038, 40.4168]"
          [radius]="1500"
          [style]="circleStyle"
          [properties]="{ label: '1.5 km radius' }"
        />
      </ol-vector-layer>
    </ol-map>
  \`,
})
export class GeofenceMapComponent {
  readonly circleStyle: Style = {
    fill: { color: 'rgba(59, 130, 246, 0.15)' },
    stroke: { color: '#3b82f6', width: 2 },
  };
}`,
  },
  {
    id: 'zoom-control',
    name: 'OlZoomControlComponent',
    symbolKind: 'component',
    description: 'Zoom in/out control component with customizable styling and delta values.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/controls',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: ['Can be positioned via CSS or class inputs.'],
    category: 'ol-controls',
    inputs: [
      {
        name: 'delta',
        type: 'number',
        defaultValue: '1',
        description: 'Zoom delta (amount to zoom in/out per click)',
      },
      {
        name: 'duration',
        type: 'number',
        defaultValue: '250',
        description: 'Animation duration in milliseconds',
      },
    ],
    outputs: [],
    methods: [],
    example: `import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlTileLayerComponent } from '@angular-helpers/openlayers/layers';
import { OlZoomControlComponent } from '@angular-helpers/openlayers/controls';

@Component({
  selector: 'app-zoom-control-demo',
  imports: [OlMapComponent, OlTileLayerComponent, OlZoomControlComponent],
  template: \`
    <ol-map>
      <ol-tile-layer id="osm" source="osm" />
      <ol-zoom-control [delta]="1" />
    </ol-map>
  \`
})
export class MapComponent {}`,
  },
  {
    id: 'attribution-control',
    name: 'OlAttributionControlComponent',
    symbolKind: 'component',
    description:
      'Attribution control that displays layer source attributions. Collapsible by default.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/controls',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: ['Automatically collects attributions from all visible layers.'],
    category: 'ol-controls',
    inputs: [
      {
        name: 'collapsible',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Whether the attribution can be collapsed',
      },
      {
        name: 'collapsed',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Whether the attribution starts collapsed',
      },
    ],
    outputs: [],
    methods: [],
    example: `import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlTileLayerComponent } from '@angular-helpers/openlayers/layers';
import { OlAttributionControlComponent } from '@angular-helpers/openlayers/controls';

@Component({
  selector: 'app-attribution-control-demo',
  imports: [OlMapComponent, OlTileLayerComponent, OlAttributionControlComponent],
  template: \`
    <ol-map>
      <ol-tile-layer id="osm" source="osm" />
      <ol-attribution-control [collapsed]="false" />
    </ol-map>
  \`
})
export class MapComponent {}`,
  },
  {
    id: 'scale-line-control',
    name: 'OlScaleLineControlComponent',
    symbolKind: 'component',
    description:
      'Scale line control that displays the current map scale. Supports metric, imperial, nautical, and US units.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/controls',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: ['Automatically updates as the view changes', 'Can display as a bar or text.'],
    category: 'ol-controls',
    inputs: [
      {
        name: 'units',
        type: "'metric' | 'imperial' | 'nautical' | 'us'",
        defaultValue: 'metric',
        description: 'Unit system for the scale',
      },
      {
        name: 'bar',
        type: 'boolean',
        defaultValue: 'false',
        description: 'Whether to show as a scale bar instead of text',
      },
      {
        name: 'steps',
        type: 'number',
        defaultValue: '4',
        description: 'Number of steps for the scale bar',
      },
    ],
    outputs: [],
    methods: [],
    example: `import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlTileLayerComponent } from '@angular-helpers/openlayers/layers';
import { OlScaleLineControlComponent } from '@angular-helpers/openlayers/controls';

@Component({
  selector: 'app-scale-line-control-demo',
  imports: [OlMapComponent, OlTileLayerComponent, OlScaleLineControlComponent],
  template: \`
    <ol-map>
      <ol-tile-layer id="osm" source="osm" />
      <ol-scale-line-control unit="metric" />
    </ol-map>
  \`
})
export class MapComponent {}`,
  },
  {
    id: 'fullscreen-control',
    name: 'OlFullscreenControlComponent',
    symbolKind: 'component',
    description:
      'Fullscreen control that toggles the map to fullscreen mode. Supports custom labels and tooltips.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/controls',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Can target a specific element or the entire map',
      'Customizable labels for active/inactive states.',
    ],
    category: 'ol-controls',
    inputs: [
      {
        name: 'source',
        type: 'HTMLElement',
        description: 'Element to make fullscreen (defaults to map element)',
      },
      {
        name: 'label',
        type: 'string',
        defaultValue: '⤢',
        description: 'Label for the fullscreen button',
      },
      {
        name: 'labelActive',
        type: 'string',
        defaultValue: '⤡',
        description: 'Label when in fullscreen mode',
      },
      {
        name: 'tipLabel',
        type: 'string',
        defaultValue: 'Toggle full-screen',
        description: 'Tooltip text for the button',
      },
    ],
    outputs: [],
    methods: [],
    example: `import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlTileLayerComponent } from '@angular-helpers/openlayers/layers';
import { OlFullscreenControlComponent } from '@angular-helpers/openlayers/controls';

@Component({
  selector: 'app-fullscreen-control-demo',
  imports: [OlMapComponent, OlTileLayerComponent, OlFullscreenControlComponent],
  template: \`
    <ol-map>
      <ol-tile-layer id="osm" source="osm" />
      <ol-fullscreen-control label="[+]" labelActive="[-]" />
    </ol-map>
  \`
})
export class MapComponent {}`,
  },
  {
    id: 'heatmap-layer',
    name: 'OlHeatmapLayerComponent',
    symbolKind: 'component',
    description:
      'Component for GPU-accelerated heatmap rendering of vector points. Features zoom-aware radius and blur scaling.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/layers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Supports reactive inputs for live property updates',
      'Can define radius and blur in physical "meters" or screenspace "pixels"',
      'Resolution-aware scaling automatically scales meters-based parameters with zoom',
    ],
    category: 'ol-layers',
    inputs: [
      {
        name: 'id',
        type: 'string',
        description: 'Unique identifier for the layer (required)',
      },
      {
        name: 'features',
        type: 'Feature[]',
        defaultValue: '[]',
        description: 'Array of features to display',
      },
      {
        name: 'zIndex',
        type: 'number',
        defaultValue: '0',
        description: 'Layer stacking order',
      },
      {
        name: 'opacity',
        type: 'number',
        defaultValue: '1',
        description: 'Layer opacity (0-1)',
      },
      {
        name: 'visible',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Whether the layer is visible',
      },
      {
        name: 'blur',
        type: 'number',
        defaultValue: '15',
        description: 'Blur size',
      },
      {
        name: 'radius',
        type: 'number',
        defaultValue: '8',
        description: 'Radius size',
      },
      {
        name: 'radiusUnit',
        type: "'pixels' | 'meters'",
        defaultValue: 'pixels',
        description: 'Unit system for radius and blur calculation',
      },
      {
        name: 'weight',
        type: 'string | ((f: Feature) => number)',
        description: 'Feature weight property or evaluator function',
      },
    ],
    outputs: [],
    methods: [],
    example: `import { Component, signal } from '@angular/core';
import { OlMapComponent, type Feature } from '@angular-helpers/openlayers/core';
import { OlHeatmapLayerComponent } from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-heatmap-layer-demo',
  imports: [OlMapComponent, OlHeatmapLayerComponent],
  template: \`
    <ol-map [center]="[2.17, 41.38]" [zoom]="12">
      <ol-heatmap-layer
        id="earthquakes"
        [features]="earthquakes()"
        [radius]="1000"
        radiusUnit="meters"
        [blur]="1500" />
    </ol-map>
  \`
})
export class MapComponent {
  earthquakes = signal<Feature[]>([]);
}`,
  },
  {
    id: 'cluster',
    name: 'OlClusterComponent',
    symbolKind: 'component',
    description:
      'Sub-component for clustering vector features under a vector layer. Aggregates nearby points into styled cluster markers.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/layers',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Must be projected inside <ol-vector-layer>',
      'Automatically collects points and calculates cluster sizes',
      'Can display feature count text inside the cluster markers',
    ],
    category: 'ol-layers',
    inputs: [
      {
        name: 'distance',
        type: 'number',
        defaultValue: '40',
        description: 'Distance in pixels within which features will be clustered',
      },
      {
        name: 'minDistance',
        type: 'number',
        defaultValue: '20',
        description: 'Minimum distance in pixels between clusters',
      },
      {
        name: 'showCount',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Whether to show the clustered feature count',
      },
      {
        name: 'featureStyle',
        type: 'Style',
        description: 'Custom style for the cluster markers',
      },
      {
        name: 'spiderfyOnSelect',
        type: 'boolean',
        defaultValue: 'false',
        description:
          'Whether to spiderfy the cluster on click (expanding overlapping features radially)',
      },
    ],
    outputs: [
      {
        name: 'spiderfyClick',
        type: 'Feature',
        description: 'Emitted when an individual feature within a spiderfied cluster is clicked',
      },
    ],
    methods: [],
    example: `import { Component, signal } from '@angular/core';
import { OlMapComponent, type Feature } from '@angular-helpers/openlayers/core';
import { OlVectorLayerComponent, OlClusterComponent } from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-cluster-demo',
  imports: [OlMapComponent, OlVectorLayerComponent, OlClusterComponent],
  template: \`
    <ol-map>
      <ol-vector-layer id="locations" [features]="locations()">
        <ol-cluster
          [distance]="55"
          [minDistance]="20"
          [showCount]="true"
          [spiderfyOnSelect]="true"
          (spiderfyClick)="onFeatureClick($event)" />
      </ol-vector-layer>
    </ol-map>
  \`
})
export class MapComponent {
  locations = signal<Feature[]>([]);

  onFeatureClick(feature: Feature) {
    console.log('Clicked clustered feature:', feature.id);
  }
}`,
  },
  {
    id: 'layer-switcher',
    name: 'OlLayerSwitcherComponent',
    symbolKind: 'component',
    description:
      'Interactive overlay control allowing users to dynamically toggle the visibility and adjust the opacity of active layers.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/controls',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Can be positioned at any corner of the viewport',
      'Supports layer type-badges (vector, tile, image)',
      'Optional opacity slider for each active layer',
    ],
    category: 'ol-controls',
    inputs: [
      {
        name: 'position',
        type: "'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'",
        defaultValue: 'top-right',
        description: 'Placement on the map layout',
      },
      {
        name: 'layers',
        type: 'LayerSwitcherItem[]',
        defaultValue: '[]',
        description: 'List of manageable layers',
      },
      {
        name: 'collapsible',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Whether the control panel can collapse',
      },
      {
        name: 'showOpacity',
        type: 'boolean',
        defaultValue: 'false',
        description: 'Whether to display layer opacity range inputs',
      },
      {
        name: 'startCollapsed',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Whether switcher starts collapsed',
      },
    ],
    outputs: [
      {
        name: 'visibilityChange',
        type: '{ id: string; visible: boolean }',
        description: 'Emitted when a layer visibility is toggled',
      },
      {
        name: 'opacityChange',
        type: '{ id: string; opacity: number }',
        description: 'Emitted when a layer opacity is adjusted',
      },
    ],
    methods: [],
    example: `import { Component, signal } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlLayerSwitcherComponent, type LayerSwitcherItem } from '@angular-helpers/openlayers/controls';

@Component({
  selector: 'app-layer-switcher-demo',
  imports: [OlMapComponent, OlLayerSwitcherComponent],
  template: \`
    <ol-map>
      <ol-layer-switcher
        position="top-right"
        [layers]="layersList()"
        [showOpacity]="true"
        (visibilityChange)="onVisibility($event)" />
    </ol-map>
  \`
})
export class MapComponent {
  layersList = signal<LayerSwitcherItem[]>([
    { id: 'osm', name: 'OpenStreetMap', type: 'tile', visible: true, opacity: 1 }
  ]);

  onVisibility(event: { id: string; visible: boolean }) {
    console.log('Layer visibility changed:', event);
  }
}`,
  },
  {
    id: 'basemap-switcher',
    name: 'OlBasemapSwitcherComponent',
    symbolKind: 'component',
    description:
      'Interactive basemap switcher control allowing users to switch between different base tile providers dynamically.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/controls',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Swaps out the visible base layer dynamically without recreating the map component',
      'Supports custom icons, names, and tile configurations',
      'Positioning options support centering (top-center, bottom-center) for responsive mobile/desktop UX',
    ],
    category: 'ol-controls',
    inputs: [
      {
        name: 'basemaps',
        type: 'BasemapConfig[]',
        defaultValue: "[{ id: 'osm', name: 'OpenStreetMap', type: 'osm' }]",
        description: 'Available basemap configurations',
      },
      {
        name: 'activeBasemap',
        type: 'string',
        defaultValue: 'osm',
        description: 'Active basemap configuration ID',
      },
      {
        name: 'position',
        type: "'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'",
        defaultValue: 'bottom-left',
        description: 'Placement on the map layout',
      },
    ],
    outputs: [
      {
        name: 'basemapChange',
        type: 'string',
        description: 'Emitted with the new active basemap ID when chosen',
      },
    ],
    methods: [],
    example: `import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlBasemapSwitcherComponent, type BasemapConfig } from '@angular-helpers/openlayers/controls';

@Component({
  selector: 'app-basemap-switcher-demo',
  imports: [OlMapComponent, OlBasemapSwitcherComponent],
  template: \`
    <ol-map>
      <ol-basemap-switcher
        position="bottom-left"
        [basemaps]="baseLayers"
        [activeBasemap]="activeBase"
        (basemapChange)="onBaseChange($event)" />
    </ol-map>
  \`
})
export class MapComponent {
  baseLayers: BasemapConfig[] = [{ id: 'osm', name: 'OpenStreetMap', type: 'osm' }];
  activeBase = 'osm';

  onBaseChange(basemapId: string) {
    this.activeBase = basemapId;
  }
}`,
  },
  {
    id: 'webgl-tile-layer',
    name: 'OlWebGLTileLayerComponent',
    symbolKind: 'component',
    description:
      'GPU-accelerated tile layer supporting standard XYZ, OSM, and MVT sources with dynamic style expressions for real-time color manipulation.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/layers',
    requiresSecureContext: false,
    browserSupport: 'All WebGL-compatible browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Executes all raster rendering operations directly on the GPU.',
      'Supports the dynamic application of WebGL tile styles (raster expressions) for color manipulation (brightness, contrast, saturation, gamma).',
      'Provides high performance rendering for heavy tile configurations.',
    ],
    category: 'ol-layers',
    inputs: [
      {
        name: 'id',
        type: 'string',
        description: 'Unique identifier for the layer (required)',
      },
      {
        name: 'source',
        type: "'osm' | 'xyz' | 'mvt'",
        description: 'Tile source type (required)',
      },
      {
        name: 'url',
        type: 'string',
        description: 'URL template for custom tile sources',
      },
      {
        name: 'attributions',
        type: 'string | string[]',
        description: 'Attribution texts for this layer',
      },
      {
        name: 'tileStyle',
        type: 'WebGLTileStyle | FlatStyleLike',
        description: 'Raster style expressions or MVT flat styles',
      },
      {
        name: 'zIndex',
        type: 'number',
        defaultValue: '0',
        description: 'Layer stack order',
      },
      {
        name: 'opacity',
        type: 'number',
        defaultValue: '1',
        description: 'Layer opacity (0-1)',
      },
      {
        name: 'visible',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Layer visibility',
      },
      {
        name: 'preload',
        type: 'number',
        defaultValue: '0',
        description: 'Preload low-res tiles zoom level',
      },
      {
        name: 'variables',
        type: 'Record<string, string | number | boolean | number[]>',
        description: "Style variables for dynamic expressions (e.g. ['var', 'brightness'])",
      },
    ],
    outputs: [],
    methods: [
      {
        name: 'updateVariables',
        signature:
          'updateVariables(vars: Record<string, string | number | boolean | number[]>): void',
        description:
          'Imperatively update style variables without triggering Angular change detection, ideal for 60FPS animations.',
        returns: 'void',
      },
    ],
    example: `import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlWebGLTileLayerComponent } from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-webgl-tile-layer-demo',
  imports: [OlMapComponent, OlWebGLTileLayerComponent],
  template: \`
    <ol-map>
      <ol-webgl-tile-layer
        id="satellite"
        source="xyz"
        url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
        [tileStyle]="{ brightness: 0.1, contrast: 0.2 }" />
    </ol-map>
  \`
})
export class MapComponent {}`,
  },
  {
    id: 'webgl-vector-layer',
    name: 'OlWebGLVectorLayerComponent',
    symbolKind: 'component',
    description:
      'GPU-accelerated vector layer engineered to display massive datasets (10,000+ features) smoothly using WebGL 2.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/webgl',
    requiresSecureContext: false,
    browserSupport: 'All WebGL-compatible browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Engineered specifically to render huge coordinate datasets without lagging the browser thread.',
      'Must use FlatStyleLike configurations for styling (instead of standard ol/style/Style objects).',
      'Memory is fully released on destroy by executing rigorous WebGL buffer cleanup.',
    ],
    category: 'ol-layers',
    inputs: [
      {
        name: 'id',
        type: 'string',
        description: 'Unique identifier for the layer (required)',
      },
      {
        name: 'features',
        type: 'Feature[]',
        defaultValue: '[]',
        description: 'Array of coordinates/shapes to render',
      },
      {
        name: 'flatStyle',
        type: 'FlatStyleLike',
        description: 'WebGL flat style declaration (required)',
      },
      {
        name: 'zIndex',
        type: 'number',
        defaultValue: '0',
        description: 'Layer stack order',
      },
      {
        name: 'opacity',
        type: 'number',
        defaultValue: '1',
        description: 'Layer opacity (0-1)',
      },
      {
        name: 'visible',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Layer visibility',
      },
      {
        name: 'disableHitDetection',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Disable mouse hit testing for peak performance',
      },
      {
        name: 'variables',
        type: 'Record<string, unknown>',
        description: 'Style variables for real-time dynamic rendering updates',
      },
    ],
    outputs: [],
    methods: [],
    example: `import { Component, signal } from '@angular/core';
import { OlMapComponent, type Feature } from '@angular-helpers/openlayers/core';
import { OlWebGLVectorLayerComponent } from '@angular-helpers/openlayers/webgl';
import type { FlatStyleLike } from 'ol/style/flat';

@Component({
  selector: 'app-dense-points-map',
  imports: [OlMapComponent, OlWebGLVectorLayerComponent],
  template: \`
    <ol-map>
      <ol-webgl-vector-layer
        id="large-data"
        [features]="densePoints()"
        [flatStyle]="pointStyle"
        [disableHitDetection]="true" />
    </ol-map>
  \`,
})
export class MapComponent {
  readonly densePoints = signal<Feature[]>([]);
  readonly pointStyle: FlatStyleLike = {
    'circle-radius': 6,
    'circle-fill-color': '#10b981',
    'stroke-color': '#334155',
    'stroke-width': 1,
  };
}`,
  },
  {
    id: 'popup',
    name: 'OlPopupComponent',
    symbolKind: 'component',
    description:
      'Declarative popup overlay component displaying custom Angular templates projected over specific coordinates on the map.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/overlays',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Appends directly into the <a href="https://openlayers.org/" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">OpenLayers</a> Overlay viewport while remaining completely connected to Angular\'s component tree.',
      'Supports auto-pan, customizable offsets, and programmatic closure with leak-free component destruction.',
    ],
    category: 'ol-overlays',
    inputs: [
      {
        name: 'position',
        type: 'Coordinate | null',
        defaultValue: 'null',
        description: 'Map coordinate to anchor popup. Set null to hide.',
      },
      {
        name: 'offset',
        type: '[number, number]',
        defaultValue: '[0, 0]',
        description: 'Pixel offset relative to coordinate',
      },
      {
        name: 'positioning',
        type: 'OverlayPositioning',
        defaultValue: "'bottom-center'",
        description: 'Anchor point of popup box',
      },
      {
        name: 'autoPan',
        type: 'boolean',
        defaultValue: 'false',
        description: 'Auto-pan map view to keep popup visible',
      },
      {
        name: 'closeButton',
        type: 'boolean',
        defaultValue: 'false',
        description: 'Render default top-right close cross icon',
      },
    ],
    outputs: [
      {
        name: 'closed',
        type: 'void',
        description:
          'Emitted when popup transitions from visible to hidden or close button clicked',
      },
    ],
    methods: [],
    example: `import { Component, signal } from '@angular/core';
import { OlMapComponent, type Coordinate } from '@angular-helpers/openlayers/core';
import { OlPopupComponent } from '@angular-helpers/openlayers/overlays';

@Component({
  selector: 'app-popup-demo',
  imports: [OlMapComponent, OlPopupComponent],
  template: \`
    <ol-map>
      <ol-popup
        [position]="selectedCoord()"
        [closeButton]="true"
        [autoPan]="true"
        (closed)="onPopupClosed()">
        <h3>Feature Details</h3>
        <p>Dynamic data is reactively rendered inside the map container.</p>
      </ol-popup>
    </ol-map>
  \`
})
export class MapComponent {
  selectedCoord = signal<Coordinate | null>([2.17, 41.38]);

  onPopupClosed() {
    this.selectedCoord.set(null);
  }
}`,
  },
  {
    id: 'tooltip',
    name: 'OlTooltipDirective',
    symbolKind: 'directive',
    description:
      'Declarative hover directive displaying floating text tooltips when the cursor points to vector layer features.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/overlays',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Runs internally outside Angular zone (runOutsideAngular) to avoid performance impacts on mouse pointer moves.',
      'Customizable styles can override the .ol-tooltip class hook in your global styling rules.',
    ],
    category: 'ol-overlays',
    inputs: [
      {
        name: 'olTooltip',
        type: 'string',
        description: 'Feature property key to read and render in the tooltip (required)',
      },
      {
        name: 'olTooltipLayer',
        type: 'string | null',
        defaultValue: 'null',
        description: 'Limit tooltip detection to a single layer by id',
      },
    ],
    outputs: [],
    methods: [],
    example: `import { Component, signal } from '@angular/core';
import { OlMapComponent, type Feature } from '@angular-helpers/openlayers/core';
import { OlVectorLayerComponent } from '@angular-helpers/openlayers/layers';
import { OlTooltipDirective } from '@angular-helpers/openlayers/overlays';

@Component({
  selector: 'app-tooltip-demo',
  imports: [OlMapComponent, OlVectorLayerComponent, OlTooltipDirective],
  template: \`
    <ol-map>
      <ol-vector-layer
        id="pois"
        [features]="poisList()"
        olTooltip="name"
        olTooltipLayer="pois" />
    </ol-map>
  \`
})
export class MapComponent {
  poisList = signal<Feature[]>([]);
}`,
  },
  {
    id: 'geometry',
    name: 'OlGeometryService',
    symbolKind: 'service',
    description:
      'Service providing geodesic precision mathematical helpers to build approximated polygons (ellipses, circular sectors, donuts) using true geodesic calculations.',
    scope: 'provided',
    importPath: '@angular-helpers/openlayers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Approximates standard shapes in metric spaces while preventing map projection scale distortions.',
      "Computes ring vertices using Vincenty's formulae geodesic math via ol/sphere.",
      'Highly optimized to compute coordinates outside the standard Angular zone when required.',
    ],
    category: 'ol-core',
    inputs: [],
    outputs: [],
    methods: [
      {
        name: 'createEllipse',
        signature: '(config: EllipseConfig): Feature',
        description: 'Generates an ellipsoid polygon shape with geodesic math',
        returns: 'Feature',
      },
      {
        name: 'createSector',
        signature: '(config: SectorConfig): Feature',
        description:
          'Generates a pie sector polygon with geodesic math (includes radial edge densification for radii > 100km to avoid projection distortions)',
        returns: 'Feature',
      },
      {
        name: 'createDonut',
        signature: '(config: DonutConfig): Feature',
        description: 'Generates a donut polygon shape with geodesic math',
        returns: 'Feature',
      },
      {
        name: 'offsetMetersToLonLat',
        signature: '(center: Coordinate, dx: number, dy: number): Coordinate',
        description:
          'Projects a meter offset from a coordinate into lon/lat using true geodesic math',
        returns: 'Coordinate',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import {
  OlGeometryService,
  OlMapComponent,
  type Feature,
} from '@angular-helpers/openlayers/core';
import { OlVectorLayerComponent } from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-geometry-demo',
  imports: [OlMapComponent, OlVectorLayerComponent],
  template: \`
    <ol-map>
      <ol-vector-layer id="shapes" [features]="shapes()" />
    </ol-map>
  \`
})
export class MapComponent {
  private geomSvc = inject(OlGeometryService);
  shapes = signal<Feature[]>([]);

  constructor() {
    const ellipse = this.geomSvc.createEllipse({
      center: [2.17, 41.38],
      semiMajor: 6000,
      semiMinor: 3000,
      rotation: Math.PI / 6
    });
    this.shapes.set([ellipse]);
  }
}`,
  },
  {
    id: 'time-service',
    name: 'OlTimeService',
    symbolKind: 'service',
    description:
      'Service providing a high-performance, off-zone animation timing loop (60FPS) using requestAnimationFrame. Essential for running smooth WebGL map animations without triggering global change detection.',
    scope: 'provided',
    importPath: '@angular-helpers/openlayers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Executes timing loop completely outside the Angular Zone.',
      'Exposes read-only reactive signals for current time, speed, and play state.',
      'Bypasses global Change Detection to maintain smooth 60FPS UI performance.',
    ],
    category: 'ol-core',
    inputs: [],
    outputs: [],
    methods: [
      {
        name: 'play',
        signature: '(): void',
        description: 'Starts the animation loop ticks.',
        returns: 'void',
      },
      {
        name: 'pause',
        signature: '(): void',
        description: 'Pauses the animation loop ticks.',
        returns: 'void',
      },
      {
        name: 'stop',
        signature: '(resetTime?: number): void',
        description:
          'Stops the animation loop and resets the time signal to the specified epoch timestamp (defaults to Date.now()).',
        returns: 'void',
      },
      {
        name: 'setTime',
        signature: '(time: number): void',
        description: 'Sets the current timeline epoch timestamp manually.',
        returns: 'void',
      },
      {
        name: 'setSpeed',
        signature: '(speed: number): void',
        description: 'Sets the animation play speed multiplier.',
        returns: 'void',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { OlMapComponent, OlTimeService } from '@angular-helpers/openlayers/core';
import { OlTileLayerComponent } from '@angular-helpers/openlayers/layers';

@Component({
  selector: 'app-time-service-demo',
  imports: [OlMapComponent, OlTileLayerComponent],
  template: \`
    <ol-map>
      <ol-tile-layer id="osm" source="osm" />
    </ol-map>
  \`
})
export class MapComponent {
  private timeService = inject(OlTimeService);

  startAnimation() {
    this.timeService.setTime(1700000000000);
    this.timeService.setSpeed(60); // 60x real time
    this.timeService.play();
  }
}`,
  },
  {
    id: 'timeline-control',
    name: 'OlTimelineComponent',
    symbolKind: 'component',
    description:
      'A visual playback and scrubbing control for time-series maps. Sleek glassmorphic theme designed specifically to orchestrate animations reactively through <code>OlTimeService</code>.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/controls',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Zero reliance on CommonModule or FormsModule for maximum performance.',
      'Direct range tracking with native elements bypasses heavy forms change detection cycles.',
      'Can be aligned at any corner or center of the viewport.',
    ],
    category: 'ol-controls',
    inputs: [
      {
        name: 'startTime',
        type: 'number',
        description: 'Start bounds of time-series in Epoch milliseconds (required)',
      },
      {
        name: 'endTime',
        type: 'number',
        description: 'End bounds of time-series in Epoch milliseconds (required)',
      },
      {
        name: 'step',
        type: 'number | undefined',
        defaultValue: 'computed',
        description:
          'Optional slider step increment in Epoch milliseconds. Defaults to a whole-second step (~1% of range, minimum 1000 ms for ranges >= 1 s).',
      },
      {
        name: 'playSpeed',
        type: 'number',
        defaultValue: '1',
        description: 'Initial playback speed multiplier',
      },
      {
        name: 'loop',
        type: 'boolean',
        defaultValue: 'false',
        description: 'Whether to loop animation back to startTime when reaching endTime',
      },
      {
        name: 'position',
        type: 'TimelinePosition',
        defaultValue: "'bottom-center'",
        description: 'Alignment of the timeline control box on the map layout',
      },
      {
        name: 'formatLabel',
        type: '(time: number) => string',
        defaultValue: '(t) => new Date(t).toLocaleString()',
        description: 'Custom formatter callback for the displayed time label',
      },
    ],
    outputs: [
      {
        name: 'timeChange',
        type: 'number',
        description: 'Emitted with the current epoch timestamp as the time advances or scrubs',
      },
      {
        name: 'playStateChange',
        type: 'boolean',
        description: 'Emitted with active state when play/pause is toggled',
      },
    ],
    methods: [],
    example: `import { Component } from '@angular/core';
import { OlMapComponent } from '@angular-helpers/openlayers/core';
import { OlTileLayerComponent } from '@angular-helpers/openlayers/layers';
import { OlTimelineComponent } from '@angular-helpers/openlayers/controls';

@Component({
  selector: 'app-timeline-control-demo',
  imports: [OlMapComponent, OlTileLayerComponent, OlTimelineComponent],
  template: \`
    <ol-map [center]="[2.17, 41.38]" [zoom]="12">
      <ol-tile-layer id="osm" source="osm" />

      <ol-timeline
        [startTime]="1700000000000"
        [endTime]="1700086400000"
        [playSpeed]="60"
        [loop]="true"
        position="bottom-center"
        (timeChange)="onTimeChange($event)" />
    </ol-map>
  \`
})
export class MapComponent {
  onTimeChange(currentTime: number) {
    console.log('Current animation time:', currentTime);
  }
}`,
  },
  {
    id: 'select-interaction',
    name: 'OlSelectInteractionComponent',
    symbolKind: 'component',
    description:
      'Declarative component to configure and manage OpenLayers Select Interactions. Supports mouse selection, custom query layers, and optimized hover event emission via signals.',
    scope: 'component',
    importPath: '@angular-helpers/openlayers/interactions',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Must be placed inside an <ol-map> component context.',
      'Optimizes hover (pointerMove) emission by checking feature ID changes outside the Angular zone, preventing change detection flooding.',
    ],
    category: 'ol-controls',
    inputs: [
      {
        name: 'id',
        type: 'string',
        description: 'Unique identifier for the select interaction.',
      },
      {
        name: 'layers',
        type: 'string[]',
        description: 'Optional list of layer IDs that the selection interaction will target.',
      },
      {
        name: 'multi',
        type: 'boolean',
        defaultValue: 'false',
        description: 'Whether multiple features can be selected concurrently.',
      },
      {
        name: 'hitTolerance',
        type: 'number',
        defaultValue: '0',
        description: 'Hit-detection tolerance in pixels.',
      },
      {
        name: 'condition',
        type: "'click' | 'pointerMove'",
        defaultValue: "'click'",
        description: 'The condition that triggers feature selection.',
      },
      {
        name: 'active',
        type: 'boolean',
        defaultValue: 'true',
        description: 'Whether the interaction is currently active on the map.',
      },
    ],
    outputs: [
      {
        name: 'selectEvent',
        type: 'SelectEvent',
        description: 'Emitted when a feature is selected (typically on click).',
      },
      {
        name: 'hoverEvent',
        type: 'SelectHoverEvent',
        description:
          'Emitted when a feature is hovered (when condition is pointerMove). Emits inside the Angular zone only on feature ID transitions.',
      },
    ],
    methods: [
      {
        name: 'createSelectInteraction',
        signature:
          'createSelectInteraction(id: string, config: SelectConfig, map: OLMap, bridgeOverride?: OlAccessibleInteractionBridge): void',
        description: 'Creates and configures a Select interaction.',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { OlMapComponent, type Coordinate, type Feature } from '@angular-helpers/openlayers/core';
import { OlTileLayerComponent, OlVectorLayerComponent } from '@angular-helpers/openlayers/layers';
import { OlSelectInteractionComponent } from '@angular-helpers/openlayers/interactions';
import { OlPopupComponent } from '@angular-helpers/openlayers/overlays';

@Component({
  selector: 'app-select-interaction-demo',
  imports: [
    OlMapComponent,
    OlTileLayerComponent,
    OlVectorLayerComponent,
    OlSelectInteractionComponent,
    OlPopupComponent
  ],
  template: \`
    <ol-map [center]="[0, 0]" [zoom]="4">
      <ol-tile-layer id="osm" source="osm" />

      <ol-vector-layer id="stations" [features]="features()" />

      <!-- Click-to-select interaction -->
      <ol-select-interaction
        id="station-selector"
        [layers]="['stations']"
        (selectEvent)="onFeatureSelected($event)" />

      <!-- Hover-based tooltip interaction -->
      <ol-select-interaction
        id="station-hover"
        [layers]="['stations']"
        condition="pointerMove"
        (hoverEvent)="onFeatureHovered($event)" />

      @if (hoveredStationCoords(); as coords) {
        <ol-popup [position]="coords" [autoPan]="false">
          <div class="p-2 text-xs">
            <strong>Station:</strong> {{ hoveredStationName() }}
          </div>
        </ol-popup>
      }
    </ol-map>
  \`
})
export class MapComponent {
  features = signal<Feature[]>([]);
  hoveredStationCoords = signal<Coordinate | null>(null);
  hoveredStationName = signal<string>('');

  onFeatureSelected(event: any) {
    console.log('Selected:', event.features);
  }

  onFeatureHovered(event: any) {
    if (event.feature) {
      this.hoveredStationCoords.set(event.coordinate);
      this.hoveredStationName.set(event.feature.get('name'));
    } else {
      this.hoveredStationCoords.set(null);
    }
  }
}`,
  },
  {
    id: 'on-map-ready',
    name: 'onMapReady',
    symbolKind: 'function',
    description:
      'Tree-shakeable lifecycle helper from `@angular-helpers/openlayers/core` that runs a callback once after the next render when the OpenLayers `Map` instance becomes available, and guarantees cleanup via `DestroyRef`.',
    scope: 'injection-context',
    importPath: '@angular-helpers/openlayers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (no-op on server)',
    category: 'ol-core',
    ssrSupport: 'ssr-noop',
    related: ['map', 'geometry'],
    notes: [
      'Must be called inside an Angular injection context (e.g., component or directive constructor).',
      'Uses afterNextRender() so OpenLayers map access is deferred until browser hydration and safely skipped on the server.',
      'If the calling component or directive is destroyed before the map finishes initializing, pending OlMapService.onReady subscriptions are cancelled and onReady is never invoked.',
      'Pass an optional onDestroy(map) callback to detach custom OpenLayers layers, controls, or listeners on teardown.',
    ],
    methods: [
      {
        name: 'onMapReady',
        signature:
          'onMapReady(mapService: MapReadyService | null | undefined, onReady: (map: OLMap) => void, onDestroy?: (map: OLMap | null) => void): void',
        description:
          'Invokes onReady once the OpenLayers Map instance is ready after the next render, and invokes onDestroy with the attached map (or null) when DestroyRef fires.',
        returns: 'void',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { OlMapService, onMapReady } from '@angular-helpers/openlayers/core';

@Component({
  selector: 'app-custom-map-plugin',
  template: \`<p>Map projection: {{ projection() }}</p>\`,
})
export class CustomMapPluginComponent {
  private readonly mapService = inject(OlMapService, { optional: true });
  protected readonly projection = signal<string>('loading');

  constructor() {
    onMapReady(
      this.mapService,
      (map) => {
        this.projection.set(map.getView().getProjection().getCode());
      },
      () => {
        this.projection.set('detached');
      },
    );
  }
}`,
  },
  {
    id: 'with-projections',
    name: 'withProjections',
    symbolKind: 'function',
    description:
      'Composable OpenLayers feature factory from `@angular-helpers/openlayers/core` that registers custom `proj4` coordinate projections and optional projection extents during Angular environment initialization.',
    scope: 'provided',
    importPath: '@angular-helpers/openlayers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR',
    category: 'ol-core',
    ssrSupport: 'ssr-safe',
    related: ['map', 'geometry', 'on-map-ready'],
    notes: [
      'Pass to provideOpenLayers(withProjections(proj4, definitions)) in your application providers.',
      'Accepts the proj4 instance explicitly to avoid bundling proj4 unless custom projections are used.',
      'Registers each Proj4Definition via proj4.defs(code, def), calls ol/proj/proj4 register(proj4), and applies optional projection extents.',
    ],
    methods: [
      {
        name: 'withProjections',
        signature:
          "withProjections(proj4: unknown, definitions: Proj4Definition[]): OlFeature<'projections'>",
        description:
          'Creates an OlFeature that registers custom proj4 projection definitions and optional extents at environment initialization.',
        returns: "OlFeature<'projections'>",
      },
    ],
    example: `import type { ApplicationConfig } from '@angular/core';
import proj4 from 'proj4';
import { provideOpenLayers, withProjections } from '@angular-helpers/openlayers/core';

export const appConfig: ApplicationConfig = {
  providers: [
    provideOpenLayers(
      withProjections(proj4, [
        {
          code: 'EPSG:25830',
          def: '+proj=utm +zone=30 +ellps=GRS80 +units=m +no_defs',
          extent: [-729785.76, 3715125.82, 940928.05, 9518470.32],
        },
      ]),
    ),
  ],
};`,
  },
];
