// OlTooltipDirective — feature hover tooltip on a vector layer.

import { DestroyRef, Directive, DOCUMENT, inject, input } from '@angular/core';
import type { Feature as OLFeature } from 'ol';
import type BaseLayer from 'ol/layer/Base';
import type OLMap from 'ol/Map';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';

/** Subset of `ol/MapBrowserEvent` we actually use. */
interface PointerMoveEvent {
  readonly pixel: [number, number];
  readonly dragging?: boolean;
}

/** Untyped passthrough for OL's `on/un` overloads which TS struggles to resolve. */
type EventfulMap = OLMap & {
  on(name: string, listener: (event: PointerMoveEvent) => void): void;
  un(name: string, listener: (event: PointerMoveEvent) => void): void;
};

/**
 * Shows a floating tooltip whose text is read from a feature property when the
 * pointer hovers over it. The tooltip element is appended to the map viewport
 * and styled minimally; consumers can override via the `.ol-tooltip` CSS hook.
 *
 * @example
 * ```html
 * <ol-vector-layer
 *   id="cities"
 *   [features]="cities()"
 *   [olTooltip]="'name'"
 * />
 * ```
 *
 * Apply `[olTooltipLayer]` to limit detection to a single layer (matches the
 * value of the layer's `id` property). Without it the tooltip reacts to any
 * feature found at the cursor.
 */
@Directive({
  selector: '[olTooltip]',
})
export class OlTooltipDirective {
  private readonly mapService = inject(OlMapService);
  private readonly zoneHelper = inject(OlZoneHelper);
  private readonly document = inject(DOCUMENT);

  /** Property key to read from the hovered feature. */
  readonly olTooltip = input.required<string>();

  /** Optional layer id; when set, only features on that layer trigger the tooltip. */
  readonly olTooltipLayer = input<string | null>(null);

  private element: HTMLDivElement | null = null;
  private listener: ((event: PointerMoveEvent) => void) | null = null;
  private currentMap: OLMap | null = null;
  private rafId: number | null = null;
  private pendingPixel: [number, number] | null = null;
  private isVisible = false;
  private lastText: string | null = null;
  private lastX: number | null = null;
  private lastY: number | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.dispose());

    this.mapService.onReady((map) => {
      this.currentMap = map;
      this.zoneHelper.runOutsideAngular(() => {
        const viewport = map.getViewport();
        if (!viewport) return;
        const tooltip = this.document.createElement('div');
        tooltip.setAttribute('role', 'tooltip');
        tooltip.className = 'ol-tooltip';
        Object.assign(tooltip.style, {
          position: 'absolute',
          left: '0',
          top: '0',
          willChange: 'transform',
          pointerEvents: 'none',
          padding: '4px 8px',
          background: 'rgba(0, 0, 0, 0.75)',
          color: '#fff',
          fontSize: '12px',
          borderRadius: '4px',
          display: 'none',
          whiteSpace: 'nowrap',
          zIndex: '1000',
        });
        viewport.appendChild(tooltip);
        this.element = tooltip;

        const handler = (event: PointerMoveEvent): void => {
          this.handlePointerMove(event, map);
        };
        (map as unknown as EventfulMap).on('pointermove', handler);
        this.listener = handler;
      });
    });
  }

  private handlePointerMove(event: PointerMoveEvent, map: OLMap): void {
    if (event.dragging) {
      this.cancelPendingFrame();
      this.hideTooltip();
      return;
    }

    this.schedulePointerMove(event.pixel, map);
  }

  private schedulePointerMove(pixel: [number, number], map: OLMap): void {
    this.pendingPixel = pixel;
    if (this.rafId !== null) return;

    if (typeof requestAnimationFrame !== 'function') {
      const latestPixel = this.pendingPixel;
      this.pendingPixel = null;
      if (latestPixel) {
        this.zoneHelper.runOutsideAngular(() => this.processPointerMove(latestPixel, map));
      }
      return;
    }

    this.zoneHelper.runOutsideAngular(() => {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        const latestPixel = this.pendingPixel;
        this.pendingPixel = null;
        if (latestPixel) {
          this.processPointerMove(latestPixel, map);
        }
      });
    });
  }

  private processPointerMove(pixel: [number, number], map: OLMap): void {
    const tooltip = this.element;
    if (!tooltip) return;

    const layerId = this.olTooltipLayer();
    const propKey = this.olTooltip();

    let matched: OLFeature | null = null;
    try {
      map.forEachFeatureAtPixel(
        pixel,
        (feature) => {
          matched = feature as OLFeature;
          return true;
        },
        {
          layerFilter: layerId
            ? (layer: BaseLayer) => layer.get('id') === layerId || !!layer.get('is-spider-layer')
            : undefined,
        },
      );
    } catch {
      // Suppress errors from layers with disabled hit detection (e.g., WebGL layers)
    }

    if (!matched) {
      this.hideTooltip();
      return;
    }

    let value = (matched as OLFeature).get(propKey);

    if (value === undefined || value === null) {
      // 1. Check if it's a clustered feature
      const features = (matched as OLFeature).get('features');
      if (Array.isArray(features) && features.length > 0) {
        if (features.length === 1) {
          value = features[0].get(propKey);
        } else {
          value = `${features.length} elementos`;
        }
      } else {
        // 2. Check if it's a spider feature
        const spiderFeature = (matched as OLFeature).get('spider-feature');
        if (spiderFeature) {
          value = spiderFeature.get(propKey);
        }
      }
    }

    if (value === undefined || value === null) {
      this.hideTooltip();
      return;
    }

    const text = String(value);
    if (text !== this.lastText) {
      tooltip.textContent = text;
      this.lastText = text;
    }

    if (!this.isVisible) {
      tooltip.style.display = 'block';
      this.isVisible = true;
    }

    const [x, y] = pixel;
    if (x !== this.lastX || y !== this.lastY) {
      tooltip.style.transform = `translate3d(${x + 12}px, ${y + 12}px, 0)`;
      this.lastX = x;
      this.lastY = y;
    }
  }

  private hideTooltip(): void {
    if (!this.isVisible || !this.element) return;
    this.element.style.display = 'none';
    this.isVisible = false;
  }

  private cancelPendingFrame(): void {
    if (this.rafId !== null) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.rafId);
      }
      this.rafId = null;
    }
    this.pendingPixel = null;
  }

  private dispose(): void {
    this.cancelPendingFrame();
    const map = this.currentMap;
    const listener = this.listener;
    if (map && listener) {
      this.zoneHelper.runOutsideAngular(() =>
        (map as unknown as EventfulMap).un('pointermove', listener),
      );
    }
    if (this.element?.parentNode) {
      this.element.parentNode.removeChild(this.element);
    }
    this.element = null;
    this.listener = null;
    this.currentMap = null;
    this.isVisible = false;
    this.lastText = null;
    this.lastX = null;
    this.lastY = null;
  }
}
