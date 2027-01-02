import { AngularVersion } from '../../models/angular-version.model';
import type { LibraryNav } from '../docs-nav.data';

export const OPENLAYERS_NAV: LibraryNav = {
  id: 'openlayers',
  label: 'OpenLayers',
  overviewRoute: '/docs/openlayers',
  sections: [
    {
      title: 'Core',
      items: [
        { label: 'Map', route: '/docs/openlayers/map' },
        { label: 'Geometry Service', route: '/docs/openlayers/geometry' },
        { label: 'Time Service', route: '/docs/openlayers/time-service' },
        {
          label: 'onMapReady',
          route: '/docs/openlayers/on-map-ready',
          since: AngularVersion.v22,
        },
        {
          label: 'withProjections',
          route: '/docs/openlayers/with-projections',
          since: AngularVersion.v22,
        },
      ],
    },
    {
      title: 'Layers',
      items: [
        { label: 'Tile Layer', route: '/docs/openlayers/tile-layer' },
        { label: 'Vector Layer', route: '/docs/openlayers/vector-layer' },
        { label: 'Marker', route: '/docs/openlayers/marker', since: AngularVersion.v22 },
        { label: 'Polyline', route: '/docs/openlayers/polyline', since: AngularVersion.v22 },
        { label: 'Polygon', route: '/docs/openlayers/polygon', since: AngularVersion.v22 },
        { label: 'Circle', route: '/docs/openlayers/circle', since: AngularVersion.v22 },
        { label: 'WebGL Tile Layer', route: '/docs/openlayers/webgl-tile-layer' },
        { label: 'WebGL Vector Layer', route: '/docs/openlayers/webgl-vector-layer' },
        { label: 'Heatmap Layer', route: '/docs/openlayers/heatmap-layer' },
        { label: 'Cluster', route: '/docs/openlayers/cluster' },
      ],
    },
    {
      title: 'Overlays',
      items: [
        { label: 'Popup', route: '/docs/openlayers/popup' },
        { label: 'Tooltip', route: '/docs/openlayers/tooltip' },
      ],
    },
    {
      title: 'Controls',
      items: [
        { label: 'Zoom', route: '/docs/openlayers/zoom-control' },
        { label: 'Attribution', route: '/docs/openlayers/attribution-control' },
        { label: 'Scale Line', route: '/docs/openlayers/scale-line-control' },
        { label: 'Fullscreen', route: '/docs/openlayers/fullscreen-control' },
        { label: 'Layer Switcher', route: '/docs/openlayers/layer-switcher' },
        { label: 'Basemap Switcher', route: '/docs/openlayers/basemap-switcher' },
        { label: 'Timeline Control', route: '/docs/openlayers/timeline-control' },
      ],
    },
    {
      title: 'Interactions',
      items: [
        {
          label: 'Select Interaction',
          route: '/docs/openlayers/select-interaction',
          since: AngularVersion.v22,
        },
      ],
    },
  ],
};
