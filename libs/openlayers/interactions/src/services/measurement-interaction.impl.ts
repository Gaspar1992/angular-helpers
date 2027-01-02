import { DestroyRef, inject } from '@angular/core';
import type OLMap from 'ol/Map';
import Draw, { type DrawEvent } from 'ol/interaction/Draw';
import VectorSource from 'ol/source/Vector';
import VectorLayer from 'ol/layer/Vector';
import Overlay from 'ol/Overlay';
import { LineString, Polygon, type Geometry } from 'ol/geom';
import { getArea, getLength } from 'ol/sphere';
import { unByKey } from 'ol/Observable';
import { Fill, Stroke, Style, Circle as CircleStyle } from 'ol/style';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import type { EventsKey } from 'ol/events';
import type Feature from 'ol/Feature';
import type BaseEvent from 'ol/events/Event';
import type { AccessibleInteractionConfig } from '../models/interaction.types';
import {
  OlAccessibleInteractionBridge,
  type AccessibleDrawSketchContext,
} from './accessible-interaction-bridge.service';

let measurementInstanceCounter = 0;

export class MeasurementInteractionImpl {
  private mapService = inject(OlMapService);
  private zoneHelper = inject(OlZoneHelper);
  private accessibleBridge = inject(OlAccessibleInteractionBridge, { optional: true });
  private destroyRef = inject(DestroyRef, { optional: true });

  private readonly bridgeModeId = `ol-measurement-${++measurementInstanceCounter}`;

  private draw?: Draw;
  private source = new VectorSource();
  private vectorLayer?: VectorLayer<VectorSource>;
  private map?: OLMap;

  private sketch: Feature<Geometry> | null = null;
  private measureTooltipElement: HTMLElement | null = null;
  private measureTooltip: Overlay | null = null;
  private listener: EventsKey | null = null;
  private detachBridge: (() => void) | null = null;
  private fallbackLiveRegion: HTMLElement | null = null;
  private lastFallbackMessage: string | null = null;
  private fallbackZwspToggle = false;
  private activeAccessibility?: AccessibleInteractionConfig;
  private isMeasuring = false;

  constructor() {
    this.destroyRef?.onDestroy(() => {
      this.stopMeasuring();
      this.removeFallbackLiveRegion();
    });
  }

  startMeasuring(
    type: 'LineString' | 'Polygon',
    accessibility?: AccessibleInteractionConfig,
  ): void {
    if (this.isMeasuring) this.stopMeasuring();

    this.map = this.mapService.getMap() ?? undefined;
    if (!this.map) return;

    this.activeAccessibility = accessibility;

    this.zoneHelper.runOutsideAngular(() => {
      this.vectorLayer = new VectorLayer({
        source: this.source,
        style: new Style({
          fill: new Fill({ color: 'rgba(255, 255, 255, 0.2)' }),
          stroke: new Stroke({ color: '#ffcc33', width: 2 }),
          image: new CircleStyle({ radius: 7, fill: new Fill({ color: '#ffcc33' }) }),
        }),
        zIndex: 9999,
      });
      this.map!.addLayer(this.vectorLayer);

      this.draw = new Draw({
        source: this.source,
        type,
        style: new Style({
          fill: new Fill({ color: 'rgba(255, 255, 255, 0.2)' }),
          stroke: new Stroke({ color: 'rgba(0, 0, 0, 0.5)', lineDash: [10, 10], width: 2 }),
          image: new CircleStyle({
            radius: 5,
            stroke: new Stroke({ color: 'rgba(0, 0, 0, 0.7)' }),
            fill: new Fill({ color: 'rgba(255, 255, 255, 0.2)' }),
          }),
        }),
      });

      this.map!.addInteraction(this.draw);
      this.createMeasureTooltip();

      this.draw.on('drawstart', (evt: DrawEvent & { coordinate?: [number, number] }) => {
        this.sketch = evt.feature;
        let tooltipCoord = evt.coordinate;

        const geometry = this.sketch?.getGeometry();
        if (geometry) {
          this.listener = geometry.on('change', (e: BaseEvent) => {
            const geom = e.target;
            let output: string;
            if (geom instanceof Polygon) {
              output = this.formatArea(geom);
              tooltipCoord = geom.getInteriorPoint().getCoordinates() as [number, number];
            } else if (geom instanceof LineString) {
              output = this.formatLength(geom);
              tooltipCoord = geom.getLastCoordinate() as [number, number];
            } else {
              output = '';
            }
            this.updateMeasureTooltip(output, tooltipCoord);
          });
        }
      });

      this.draw.on('drawend', (evt: DrawEvent) => {
        const completedGeometry = evt.feature?.getGeometry() ?? this.sketch?.getGeometry() ?? null;
        this.finalizeMeasureTooltip();
        this.sketch = null;
        if (this.listener) {
          unByKey(this.listener);
          this.listener = null;
        }
        if (completedGeometry) {
          this.announceCompletion(completedGeometry);
        }
      });

      if (this.accessibleBridge) {
        const bridgeAccessibility: AccessibleInteractionConfig = {
          ...accessibility,
          messages: {
            drawModeActive: () => this.getStartMessage(type),
            ...accessibility?.messages,
          },
        };
        this.detachBridge = this.accessibleBridge.attachDraw(
          this.bridgeModeId,
          this.map!,
          this.source,
          { type, accessibility: bridgeAccessibility },
          {
            onSketchChange: (geometry, context) => {
              this.handleAccessibleSketchChange(type, geometry, context);
            },
            onDrawEnd: (_feature, geometry) => {
              this.handleAccessibleDrawEnd(geometry);
            },
            onDrawCancel: () => {
              this.handleAccessibleDrawCancel(type);
            },
          },
        );
      } else if (accessibility?.enabled !== false) {
        this.announce(this.getStartMessage(type));
      }

      this.isMeasuring = true;
    });
  }

  stopMeasuring(): void {
    if (!this.isMeasuring) return;
    this.zoneHelper.runOutsideAngular(() => {
      this.detachBridge?.();
      this.detachBridge = null;
      if (this.listener) {
        unByKey(this.listener);
        this.listener = null;
      }
      if (this.draw && this.map) this.map.removeInteraction(this.draw);
      if (this.vectorLayer && this.map) this.map.removeLayer(this.vectorLayer);
      this.source.clear();
      const overlays = this.map
        ?.getOverlays()
        .getArray()
        .filter((o) => o.getElement()?.classList.contains('ol-tooltip'));
      overlays?.forEach((o) => this.map?.removeOverlay(o));
      this.removeFallbackLiveRegion();
      this.isMeasuring = false;
      this.sketch = null;
      this.measureTooltipElement = null;
      this.measureTooltip = null;
      this.activeAccessibility = undefined;
    });
  }

  isActive(): boolean {
    return this.isMeasuring;
  }

  private createMeasureTooltip() {
    if (!this.map) return;
    if (this.measureTooltipElement) {
      this.measureTooltipElement.parentNode?.removeChild(this.measureTooltipElement);
    }
    const doc = typeof document !== 'undefined' ? document : undefined;
    if (!doc) return;
    this.measureTooltipElement = doc.createElement('div');
    this.measureTooltipElement.className = 'ol-tooltip ol-tooltip-measure';
    this.measureTooltipElement.style.backgroundColor = 'rgba(0,0,0,0.7)';
    this.measureTooltipElement.style.color = 'white';
    this.measureTooltipElement.style.padding = '4px 8px';
    this.measureTooltipElement.style.borderRadius = '4px';
    this.measureTooltipElement.style.fontSize = '12px';
    this.measureTooltipElement.style.whiteSpace = 'nowrap';
    this.measureTooltipElement.style.pointerEvents = 'none';

    this.measureTooltip = new Overlay({
      element: this.measureTooltipElement,
      offset: [0, -15],
      positioning: 'bottom-center',
      stopEvent: false,
    });
    this.map.addOverlay(this.measureTooltip);
  }

  private updateMeasureTooltip(output: string, coord?: [number, number]): void {
    if (this.measureTooltipElement) {
      this.measureTooltipElement.innerHTML = output;
      this.measureTooltip?.setPosition(coord);
    }
  }

  private clearActiveTooltip(): void {
    if (this.measureTooltipElement) {
      this.measureTooltipElement.innerHTML = '';
    }
    this.measureTooltip?.setPosition(undefined);
  }

  private finalizeMeasureTooltip(): void {
    if (this.measureTooltipElement) {
      this.measureTooltipElement.className = 'ol-tooltip ol-tooltip-static';
      this.measureTooltip?.setOffset([0, -7]);
      this.measureTooltipElement = null;
      this.createMeasureTooltip();
    }
  }

  private handleAccessibleSketchChange(
    type: 'LineString' | 'Polygon',
    geometry: Geometry | null,
    context: AccessibleDrawSketchContext,
  ): void {
    if (geometry instanceof Polygon) {
      this.updateMeasureTooltip(
        this.formatArea(geometry),
        geometry.getInteriorPoint().getCoordinates() as [number, number],
      );
    } else if (geometry instanceof LineString && type === 'LineString') {
      this.updateMeasureTooltip(
        this.formatLength(geometry),
        geometry.getLastCoordinate() as [number, number],
      );
    } else {
      this.clearActiveTooltip();
    }

    if (context.reason === 'move') {
      return;
    }

    if (context.reason === 'vertex' && !this.activeAccessibility?.messages?.vertexPlaced) {
      if (type === 'LineString' && geometry instanceof LineString) {
        this.announce(
          `Placed vertex ${context.vertexCount}. Current distance: ${this.formatLengthText(geometry)}.`,
        );
      } else if (type === 'Polygon' && geometry instanceof Polygon) {
        this.announce(
          `Placed vertex ${context.vertexCount}. Current area: ${this.formatAreaText(geometry)}.`,
        );
      } else {
        this.announce(`Placed vertex ${context.vertexCount} for area measurement.`);
      }
      return;
    }

    if (context.reason === 'undo' && !this.activeAccessibility?.messages?.vertexUndone) {
      const vertexLabel = context.vertexCount === 1 ? 'vertex' : 'vertices';
      if (context.vertexCount === 0) {
        this.announce('Undid last vertex. 0 vertices remaining.');
      } else if (type === 'LineString' && geometry instanceof LineString) {
        this.announce(
          `Undid last vertex. ${context.vertexCount} ${vertexLabel} remaining. Current distance: ${this.formatLengthText(geometry)}.`,
        );
      } else if (type === 'Polygon' && geometry instanceof Polygon) {
        this.announce(
          `Undid last vertex. ${context.vertexCount} ${vertexLabel} remaining. Current area: ${this.formatAreaText(geometry)}.`,
        );
      } else {
        this.announce(`Undid last vertex. ${context.vertexCount} ${vertexLabel} remaining.`);
      }
    }
  }

  private handleAccessibleDrawEnd(geometry: Geometry): void {
    if (geometry instanceof Polygon) {
      this.updateMeasureTooltip(
        this.formatArea(geometry),
        geometry.getInteriorPoint().getCoordinates() as [number, number],
      );
    } else if (geometry instanceof LineString) {
      this.updateMeasureTooltip(
        this.formatLength(geometry),
        geometry.getLastCoordinate() as [number, number],
      );
    }
    this.finalizeMeasureTooltip();
    if (!this.activeAccessibility?.messages?.drawFinished) {
      this.announceCompletion(geometry);
    }
  }

  private handleAccessibleDrawCancel(type: 'LineString' | 'Polygon'): void {
    this.clearActiveTooltip();
    if (!this.activeAccessibility?.messages?.drawCancelled) {
      const label = type === 'Polygon' ? 'Area' : 'Distance';
      this.announce(`${label} measurement cancelled.`);
    }
  }

  private getStartMessage(type: 'LineString' | 'Polygon'): string {
    const label = type === 'Polygon' ? 'Area' : 'Distance';
    return `${label} measurement active. Use arrow keys to move crosshair, Shift with arrows for larger steps, Enter or Space to place a vertex, Backspace to undo, F to finish, and Escape to cancel.`;
  }

  private announceCompletion(geometry: Geometry): void {
    if (geometry instanceof Polygon) {
      this.announce(`Area measurement complete: ${this.formatAreaText(geometry)}.`);
    } else if (geometry instanceof LineString) {
      this.announce(`Distance measurement complete: ${this.formatLengthText(geometry)}.`);
    }
  }

  private announce(message: string): void {
    if (this.activeAccessibility?.enabled === false) return;
    if (!this.map) return;

    const trimmed = message.trim();
    if (!trimmed) return;

    if (this.accessibleBridge) {
      this.accessibleBridge.announce(this.map, trimmed);
      return;
    }

    const liveRegion = this.resolveFallbackLiveRegion(this.map);
    if (!liveRegion) return;

    if (trimmed === this.lastFallbackMessage) {
      this.fallbackZwspToggle = !this.fallbackZwspToggle;
      liveRegion.textContent = this.fallbackZwspToggle ? `${trimmed}\u200B` : trimmed;
    } else {
      this.fallbackZwspToggle = false;
      this.lastFallbackMessage = trimmed;
      liveRegion.textContent = trimmed;
    }
  }

  private resolveFallbackLiveRegion(map: OLMap): HTMLElement | null {
    const container =
      (typeof map.getTargetElement === 'function' ? map.getTargetElement() : null) ?? null;
    if (!container) return null;

    const existing =
      container.parentElement?.querySelector<HTMLElement>('[data-ol-live-region]') ??
      container.querySelector<HTMLElement>('[data-ol-live-region]');
    if (existing) {
      return existing;
    }

    if (this.fallbackLiveRegion) {
      return this.fallbackLiveRegion;
    }

    if (typeof document === 'undefined') {
      return null;
    }

    const region = document.createElement('div');
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    region.setAttribute('aria-atomic', 'true');
    region.setAttribute('data-ol-live-region', 'measurement');
    region.style.position = 'absolute';
    region.style.width = '1px';
    region.style.height = '1px';
    region.style.overflow = 'hidden';
    region.style.clip = 'rect(0, 0, 0, 0)';
    region.style.whiteSpace = 'nowrap';
    region.style.border = '0';

    const host = container.parentElement ?? container;
    host.appendChild(region);
    this.fallbackLiveRegion = region;
    return region;
  }

  private removeFallbackLiveRegion(): void {
    if (this.fallbackLiveRegion) {
      this.fallbackLiveRegion.remove();
      this.fallbackLiveRegion = null;
    }
    this.lastFallbackMessage = null;
    this.fallbackZwspToggle = false;
  }

  private formatLength(line: LineString): string {
    const length = getLength(line);
    if (length > 100) {
      return Math.round((length / 1000) * 100) / 100 + ' km';
    }
    return Math.round(length * 100) / 100 + ' m';
  }

  private formatArea(polygon: Polygon): string {
    const area = getArea(polygon);
    if (area > 10000) {
      return Math.round((area / 1000000) * 100) / 100 + ' km<sup>2</sup>';
    }
    return Math.round(area * 100) / 100 + ' m<sup>2</sup>';
  }

  private formatLengthText(line: LineString): string {
    const length = getLength(line);
    if (length > 100) {
      const value = Math.round((length / 1000) * 100) / 100;
      return `${value} ${value === 1 ? 'kilometer' : 'kilometers'}`;
    }
    const value = Math.round(length * 100) / 100;
    return `${value} ${value === 1 ? 'meter' : 'meters'}`;
  }

  private formatAreaText(polygon: Polygon): string {
    const area = getArea(polygon);
    if (area > 10000) {
      const value = Math.round((area / 1000000) * 100) / 100;
      return `${value} ${value === 1 ? 'square kilometer' : 'square kilometers'}`;
    }
    const value = Math.round(area * 100) / 100;
    return `${value} ${value === 1 ? 'square meter' : 'square meters'}`;
  }
}
