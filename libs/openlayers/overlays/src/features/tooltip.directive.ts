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

let nextTooltipId = 0;
const HOVER_GRACE_MS = 150;

/**
 * Shows a floating tooltip whose text is read from a feature property when the
 * pointer hovers over it or when the map viewport receives keyboard focus.
 * The tooltip element is appended to the map viewport and styled minimally;
 * consumers can override via the `.ol-tooltip` CSS hook.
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
  private readonly destroyRef = inject(DestroyRef);

  /** Property key to read from the hovered feature. */
  readonly olTooltip = input.required<string>();

  /** Optional layer id; when set, only features on that layer trigger the tooltip. */
  readonly olTooltipLayer = input<string | null>(null);

  /**
   * Optional formatter or template for clustered feature counts.
   * Defaults to `${count} items`.
   */
  readonly olTooltipClusterLabel = input<((count: number) => string) | string>(
    (count) => `${count} items`,
  );

  private element: HTMLDivElement | null = null;
  private viewport: HTMLElement | null = null;
  private focusTarget: HTMLElement | null = null;
  private listener: ((event: PointerMoveEvent) => void) | null = null;
  private currentMap: OLMap | null = null;
  private isPointerOverTooltip = false;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private rafId: number | null = null;
  private pendingPixel: [number, number] | null = null;
  private isVisible = false;
  private lastText: string | null = null;
  private lastX: number | null = null;
  private lastY: number | null = null;
  private unsubscribeReady: (() => void) | undefined;
  private destroyed = false;

  private readonly onTooltipMouseEnter = (): void => {
    this.isPointerOverTooltip = true;
    this.clearHideTimer();
  };

  private readonly onTooltipMouseLeave = (): void => {
    this.isPointerOverTooltip = false;
    this.scheduleHide();
  };

  private readonly onDocumentKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.isVisible) {
      this.hideTooltip();
    }
  };

  private readonly onViewportFocus = (): void => {
    const map = this.currentMap;
    const viewport = this.viewport;
    if (!map || !viewport) return;

    const size = typeof map.getSize === 'function' ? map.getSize() : undefined;
    const pixel: [number, number] = size
      ? [size[0] / 2, size[1] / 2]
      : [viewport.clientWidth / 2, viewport.clientHeight / 2];

    const value = this.resolveTooltipValue(pixel, map);
    if (value !== null) {
      this.showTooltip(value, pixel, true);
    }
  };

  private readonly onViewportBlur = (): void => {
    this.hideTooltip();
  };

  constructor() {
    this.destroyRef.onDestroy(() => this.dispose());

    const cleanup = this.mapService.onReady((map) => {
      if (this.destroyed) return;
      this.currentMap = map;
      this.zoneHelper.runOutsideAngular(() => {
        if (this.destroyed) return;
        const viewport = map.getViewport();
        if (!viewport) return;
        this.viewport = viewport;

        const targetElement =
          typeof map.getTargetElement === 'function' ? map.getTargetElement() : null;
        const focusTarget = targetElement?.hasAttribute('tabindex') ? targetElement : viewport;
        this.focusTarget = focusTarget;

        if (!focusTarget.hasAttribute('tabindex')) {
          focusTarget.setAttribute('tabindex', '0');
        }

        const tooltip = this.document.createElement('div');
        tooltip.id = `ol-tooltip-${++nextTooltipId}`;
        tooltip.setAttribute('role', 'tooltip');
        tooltip.className = 'ol-tooltip';
        Object.assign(tooltip.style, {
          position: 'absolute',
          left: '0',
          top: '0',
          willChange: 'transform',
          pointerEvents: 'auto',
          padding: '4px 8px',
          background: 'rgba(0, 0, 0, 0.75)',
          color: '#fff',
          fontSize: '12px',
          borderRadius: '4px',
          display: 'none',
          whiteSpace: 'nowrap',
          zIndex: '1000',
        });
        tooltip.addEventListener('mouseenter', this.onTooltipMouseEnter);
        tooltip.addEventListener('mouseleave', this.onTooltipMouseLeave);
        viewport.appendChild(tooltip);
        this.element = tooltip;

        focusTarget.addEventListener('focus', this.onViewportFocus);
        focusTarget.addEventListener('blur', this.onViewportBlur);
        this.document.addEventListener('keydown', this.onDocumentKeydown);

        const handler = (event: PointerMoveEvent): void => {
          this.handlePointerMove(event, map);
        };
        (map as unknown as EventfulMap).on('pointermove', handler);
        this.listener = handler;
      });
    }, this.destroyRef);
    if (typeof cleanup === 'function') {
      if (this.destroyed) {
        cleanup();
      } else {
        this.unsubscribeReady = cleanup;
      }
    }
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
    if (!this.element) return;

    const value = this.resolveTooltipValue(pixel, map);
    if (value === null) {
      if (this.isVisible && !this.isPointerOverTooltip) {
        this.scheduleHide();
      }
      return;
    }

    this.clearHideTimer();
    this.showTooltip(value, pixel, false);
  }

  private resolveTooltipValue(pixel: [number, number], map: OLMap): string | null {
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
      return null;
    }

    let value: unknown = (matched as OLFeature).get(propKey);

    if (value === undefined || value === null) {
      // 1. Check if it's a clustered feature
      const features = (matched as OLFeature).get('features');
      if (Array.isArray(features) && features.length > 0) {
        if (features.length === 1) {
          value = features[0].get(propKey);
        } else {
          value = this.formatClusterLabel(features.length);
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
      return null;
    }

    return String(value);
  }

  private formatClusterLabel(count: number): string {
    const formatter = this.olTooltipClusterLabel();
    if (typeof formatter === 'function') {
      return formatter(count);
    }
    if (formatter.includes('{count}') || formatter.includes('${count}')) {
      return formatter.replace(/\$\{count\}|\{count\}/g, String(count));
    }
    return `${count} ${formatter}`;
  }

  private showTooltip(text: string, pixel: [number, number], linkDescribedBy: boolean): void {
    const tooltip = this.element;
    if (!tooltip) return;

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

    if (linkDescribedBy && this.focusTarget) {
      this.addDescribedByToken(this.focusTarget, tooltip.id);
    }
  }

  private scheduleHide(): void {
    if (this.hideTimer !== null) return;
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null;
      if (!this.isPointerOverTooltip) {
        this.hideTooltip();
      }
    }, HOVER_GRACE_MS);
  }

  private clearHideTimer(): void {
    if (this.hideTimer !== null) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  private hideTooltip(): void {
    this.clearHideTimer();
    this.isPointerOverTooltip = false;
    if (this.isVisible && this.element) {
      this.element.style.display = 'none';
      this.isVisible = false;
    }
    if (this.focusTarget && this.element) {
      this.removeDescribedByToken(this.focusTarget, this.element.id);
    }
  }

  private addDescribedByToken(target: HTMLElement, token: string): void {
    if (!token) return;
    const existing = target.getAttribute('aria-describedby');
    const tokens = existing ? existing.split(/\s+/).filter(Boolean) : [];
    if (!tokens.includes(token)) {
      tokens.push(token);
      target.setAttribute('aria-describedby', tokens.join(' '));
    }
  }

  private removeDescribedByToken(target: HTMLElement, token: string): void {
    if (!token) return;
    const existing = target.getAttribute('aria-describedby');
    if (!existing) return;
    const tokens = existing.split(/\s+/).filter(Boolean);
    if (!tokens.includes(token)) return;
    const remaining = tokens.filter((item) => item !== token);
    if (remaining.length > 0) {
      target.setAttribute('aria-describedby', remaining.join(' '));
    } else {
      target.removeAttribute('aria-describedby');
    }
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
    this.destroyed = true;
    this.unsubscribeReady?.();
    this.unsubscribeReady = undefined;
    this.clearHideTimer();
    this.cancelPendingFrame();
    const map = this.currentMap;
    const listener = this.listener;
    this.zoneHelper.runOutsideAngular(() => {
      if (map && listener) {
        (map as unknown as EventfulMap).un('pointermove', listener);
      }
      if (this.focusTarget) {
        this.focusTarget.removeEventListener('focus', this.onViewportFocus);
        this.focusTarget.removeEventListener('blur', this.onViewportBlur);
        if (this.element) {
          this.removeDescribedByToken(this.focusTarget, this.element.id);
        }
      }
      this.document.removeEventListener('keydown', this.onDocumentKeydown);
      if (this.element) {
        this.element.removeEventListener('mouseenter', this.onTooltipMouseEnter);
        this.element.removeEventListener('mouseleave', this.onTooltipMouseLeave);
      }
    });
    if (this.element?.parentNode) {
      this.element.parentNode.removeChild(this.element);
    }
    this.element = null;
    this.viewport = null;
    this.focusTarget = null;
    this.listener = null;
    this.currentMap = null;
    this.isVisible = false;
    this.lastText = null;
    this.lastX = null;
    this.lastY = null;
  }
}
