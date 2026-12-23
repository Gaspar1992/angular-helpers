import type { DemoCardConfig } from '../shared/demo-card.component';

const PKG = '@angular-helpers/openlayers';

export const OPENLAYERS_SNIPPETS = {
  interactiveMap: {
    id: 'openlayers-interactive-map',
    title: 'Interactive Map Stage',
    icon: '🗺️',
    description:
      'Declarative OpenLayers map with signal-bound center/zoom, vector clusters, heatmap, WebGL layer, and drawing tools.',
    packageName: PKG,
    docsRoute: '/docs/openlayers',
    sourcePath: 'libs/openlayers/core/src/index.ts',
    extraDependencies: {
      ol: '^10.11.0',
    },
    tsCode: `import { Component, signal } from '@angular/core';
import { OlMapComponent, OlMapService } from '@angular-helpers/openlayers/core';
import { OlVectorLayerComponent, OlClusterComponent } from '@angular-helpers/openlayers/layers';
import { OlZoomControlComponent, OlScaleLineControlComponent } from '@angular-helpers/openlayers/controls';

@Component({
  selector: 'app-demo',
  imports: [
    OlMapComponent,
    OlVectorLayerComponent,
    OlClusterComponent,
    OlZoomControlComponent,
    OlScaleLineControlComponent,
  ],
  providers: [OlMapService],
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly center = signal<[number, number]>([2.17, 41.38]);
  readonly zoom = signal(12);
}`,
    htmlCode: `<ol-map
  [center]="center()"
  [zoom]="zoom()"
  (viewChange)="center.set($event.center); zoom.set($event.zoom)"
  class="w-full h-[500px] block"
>
  <ol-zoom-control [delta]="1" />
  <ol-scale-line-control unit="metric" />
  <ol-vector-layer id="cities">
    <ol-cluster [distance]="40" [spiderfyOnSelect]="true" />
  </ol-vector-layer>
</ol-map>`,
  },
} satisfies Record<string, DemoCardConfig>;
