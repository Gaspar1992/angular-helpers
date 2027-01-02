// OlPopupComponent — declarative popup with content projection.

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import Overlay from 'ol/Overlay';
import type OLMap from 'ol/Map';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import type { Coordinate as OLCoordinate } from 'ol/coordinate';
import type { EventsKey } from 'ol/events';
import { unByKey } from 'ol/Observable';
import { transform } from 'ol/proj';
import {
  OL_FEATURE_ANCHOR,
  OlMapService,
  OlZoneHelper,
  type Coordinate,
} from '@angular-helpers/openlayers/core';
import type { OverlayAutoPan, OverlayPositioning } from '../models/overlay.types';

/**
 * Declarative map popup that projects arbitrary Angular content via `<ng-content>`.
 *
 * The component's host element is used directly as the `ol/Overlay`'s element, so
 * projected children stay inside Angular's component tree and benefit from change
 * detection without any extra plumbing.
 *
 * Can be used standalone with an explicit `[position]` binding, or nested directly
 * inside a declarative vector shape (`<ol-marker>`, `<ol-polygon>`, `<ol-polyline>`,
 * `<ol-circle>`) where it automatically anchors to the parent shape, toggles on click,
 * and follows the shape during drag operations.
 *
 * @example
 * ```html
 * <ol-popup
 *   [position]="selectedCoord()"
 *   [closeButton]="true"
 *   [autoPan]="true"
 *   (closed)="clearSelection()"
 * >
 *   <h3>{{ selected()?.name }}</h3>
 *   <p>{{ selected()?.description }}</p>
 * </ol-popup>
 * ```
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-popup',
  template: `
    @if (closeButton()) {
      <button type="button" class="ol-popup-close" aria-label="Close" (click)="onCloseClick()">
        ×
      </button>
    }
    <ng-content />
  `,
  styles: `
    :host {
      display: block;
      position: relative;
    }
    .ol-popup-close {
      position: absolute;
      top: 4px;
      right: 4px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 24px;
      min-height: 24px;
      padding: 0;
      border: none;
      background: transparent;
      font-size: 16px;
      line-height: 1;
      cursor: pointer;
      color: inherit;
    }
    .ol-popup-close:focus-visible {
      outline: 2px solid #0b57d0;
      outline-offset: 2px;
      box-shadow: 0 0 0 2px #ffffff;
    }
  `,
  host: {
    role: 'dialog',
    tabindex: '-1',
    '[attr.aria-label]': 'ariaLabelledBy() ? null : ariaLabel()',
    '[attr.aria-labelledby]': 'ariaLabelledBy()',
  },
})
export class OlPopupComponent {
  private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly mapService = inject(OlMapService);
  private readonly zoneHelper = inject(OlZoneHelper);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly featureAnchor = inject(OL_FEATURE_ANCHOR, { optional: true });

  /**
   * Map coordinate where the popup is anchored.
   * - Standalone mode: `null` or `undefined` hides the popup.
   * - Nested inside a declarative shape: omit `[position]` to anchor automatically to the parent shape.
   */
  readonly position = input<Coordinate | null | undefined>(undefined);

  /**
   * Projection of the `position` coordinate.
   * Defaults to the parent feature anchor's projection when nested, or `'EPSG:4326'` otherwise.
   */
  readonly coordinateProjection = input<string | undefined>(undefined);

  /**
   * When nested inside a declarative shape with `[position]` omitted, toggles popup visibility
   * when the parent shape is clicked (default: `true`).
   */
  readonly toggleOnClick = input<boolean>(true);

  /** Pixel offset relative to `position`. */
  readonly offset = input<[number, number]>([0, 0]);

  /** Anchor of the popup element relative to `position`. */
  readonly positioning = input<OverlayPositioning>('bottom-center');

  /** Whether the map auto-pans to keep the popup in view, or OpenLayers `PanIntoViewOptions`. */
  readonly autoPan = input<OverlayAutoPan>(false);

  /** Whether clicking on the map outside the popup closes it (default: `false`). */
  readonly closeOnMapClick = input<boolean>(false);

  /** Whether to render the default close button. */
  readonly closeButton = input<boolean>(false);

  /** Accessible label for the popup dialog when `ariaLabelledBy` is not provided. */
  readonly ariaLabel = input<string>('Map popup');

  /** Optional element id that labels the popup dialog. */
  readonly ariaLabelledBy = input<string | null>(null);

  /** Emitted when the popup transitions from visible to hidden (close button, Escape key, map click, or `position` set to null). */
  readonly closed = output<void>();

  private readonly anchoredOpen = signal<boolean>(false);

  private readonly isAnchoredMode = computed<boolean>(
    () => this.featureAnchor !== null && this.position() === undefined,
  );

  private readonly resolvedPosition = computed<Coordinate | null>(() => {
    const explicit = this.position();
    if (explicit !== undefined) {
      return explicit;
    }
    if (!this.featureAnchor || !this.anchoredOpen()) {
      return null;
    }
    return this.featureAnchor.anchorCoordinate();
  });

  private readonly resolvedCoordinateProjection = computed<string>(() => {
    const explicit = this.coordinateProjection();
    if (explicit !== undefined) {
      return explicit;
    }
    if (this.isAnchoredMode()) {
      return this.featureAnchor?.coordinateProjection?.() ?? 'EPSG:4326';
    }
    return 'EPSG:4326';
  });

  private overlay: Overlay | null = null;
  private currentMap: OLMap | null = null;
  private wasVisible = false;
  private lastProjectedPosition: OLCoordinate | null = null;
  private lastAutoPan: OverlayAutoPan = false;
  private mapClickListenerKey: EventsKey | null = null;
  private openingOriginalEvent: Event | null = null;
  private previousActiveElement: HTMLElement | null = null;
  private unsubscribeReady: (() => void) | undefined;
  private destroyed = false;

  private readonly escapeHandler = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.wasVisible) {
      event.stopPropagation();
      this.dismissPopup();
    }
  };

  private readonly mapClickHandler = (event: MapBrowserEvent): void => {
    if (!this.wasVisible) return;
    if (this.openingOriginalEvent !== null) {
      const openingEvent = this.openingOriginalEvent;
      this.openingOriginalEvent = null;
      if (event?.originalEvent === openingEvent) {
        return;
      }
    }
    const target = event?.originalEvent?.target;
    if (target instanceof Node && this.elementRef.nativeElement.contains(target)) {
      return;
    }
    this.dismissPopup();
  };

  constructor() {
    this.destroyRef.onDestroy(() => this.dispose());

    // When nested inside a declarative shape with [position] omitted and toggleOnClick enabled,
    // subscribe lazily to parent feature clicks so the vector layer activates click delegation.
    effect((onCleanup) => {
      if (!this.isAnchoredMode() || !this.toggleOnClick()) return;
      const click$ = this.featureAnchor?.featureClick$;
      if (!click$) return;

      const subscription = click$.subscribe((featureEvent) => {
        if (!this.anchoredOpen()) {
          this.openingOriginalEvent = featureEvent?.originalEvent ?? null;
        }
        this.toggle();
      });

      onCleanup(() => {
        subscription.unsubscribe();
      });
    });

    // Create the overlay lazily when the map becomes ready, then keep it in sync
    // with the inputs. The overlay's element is THIS component's host element so
    // projected content lives inside Angular's view tree.
    const cleanup = this.mapService.onReady((map) => {
      if (this.destroyed) return;
      this.currentMap = map;
      this.zoneHelper.runOutsideAngular(() => {
        this.overlay = new Overlay({
          element: this.elementRef.nativeElement,
          stopEvent: true,
        });
      });
      this.applyState();
    }, this.destroyRef);
    if (typeof cleanup === 'function') {
      if (this.destroyed) {
        cleanup();
      } else {
        this.unsubscribeReady = cleanup;
      }
    }

    effect(() => {
      // Read every signal so the effect re-runs on any change.
      this.resolvedPosition();
      this.resolvedCoordinateProjection();
      this.offset();
      this.positioning();
      this.autoPan();
      this.closeOnMapClick();
      this.applyState();
    });
  }

  /** Opens the popup when anchored to a parent declarative shape. */
  open(): void {
    if (!this.isAnchoredMode()) return;
    this.anchoredOpen.set(true);
    this.applyState();
  }

  /** Closes the popup when anchored to a parent declarative shape. */
  close(): void {
    if (!this.isAnchoredMode()) return;
    this.anchoredOpen.set(false);
    this.applyState();
  }

  /** Toggles the popup when anchored to a parent declarative shape. */
  toggle(): void {
    if (!this.isAnchoredMode()) return;
    this.anchoredOpen.update((open) => !open);
    this.applyState();
  }

  /** @internal */
  onCloseClick(): void {
    this.dismissPopup();
  }

  private dismissPopup(): void {
    if (this.isAnchoredMode()) {
      this.anchoredOpen.set(false);
      this.applyState();
    } else {
      this.zoneHelper.runInsideAngular(() => this.closed.emit());
    }
  }

  private applyState(): void {
    if (this.destroyed) return;
    const overlay = this.overlay;
    const map = this.currentMap;
    if (!overlay || !map) return;

    const position = this.resolvedPosition();
    this.zoneHelper.runOutsideAngular(() => {
      overlay.setOffset(this.offset());
      overlay.setPositioning(this.positioning());
      const wantsAutoPan = this.autoPan();

      const visible = position !== null;
      if (visible && !this.wasVisible) {
        const active = this.document.activeElement;
        this.previousActiveElement = active instanceof HTMLElement ? active : null;
        map.addOverlay(overlay);
        this.document.addEventListener('keydown', this.escapeHandler);
        this.featureAnchor?.setAnchorActive?.(true);
      }

      const projectedPosition = visible ? this.projectPosition(position, map) : undefined;
      overlay.setPosition(projectedPosition);

      if (visible && projectedPosition) {
        const opened = !this.wasVisible;
        const moved =
          this.lastProjectedPosition === null ||
          projectedPosition[0] !== this.lastProjectedPosition[0] ||
          projectedPosition[1] !== this.lastProjectedPosition[1];
        const autoPanChanged = wantsAutoPan !== this.lastAutoPan;
        if (wantsAutoPan && (opened || moved || autoPanChanged)) {
          overlay.panIntoView(typeof wantsAutoPan === 'object' ? wantsAutoPan : undefined);
        }
        this.lastProjectedPosition = [projectedPosition[0], projectedPosition[1]];
      } else {
        this.lastProjectedPosition = null;
      }
      this.lastAutoPan = wantsAutoPan;

      this.syncMapClickListener(map, visible && this.closeOnMapClick());

      if (visible && !this.wasVisible) {
        this.focusPopup();
      }
      if (!visible && this.wasVisible) {
        this.openingOriginalEvent = null;
        this.document.removeEventListener('keydown', this.escapeHandler);
        map.removeOverlay(overlay);
        this.featureAnchor?.setAnchorActive?.(false);
        this.restoreFocus();
        this.zoneHelper.runInsideAngular(() => this.closed.emit());
      }
      this.wasVisible = visible;
    });
  }

  private syncMapClickListener(map: OLMap, shouldListen: boolean): void {
    if (shouldListen) {
      if (!this.mapClickListenerKey && typeof map.on === 'function') {
        this.mapClickListenerKey = map.on('singleclick', this.mapClickHandler);
      }
    } else {
      this.detachMapClickListener();
    }
  }

  private detachMapClickListener(): void {
    if (this.mapClickListenerKey) {
      unByKey(this.mapClickListenerKey);
      this.mapClickListenerKey = null;
    }
  }

  private projectPosition(position: Coordinate, map: OLMap): OLCoordinate {
    const sourceProj = this.resolvedCoordinateProjection();
    const targetProj =
      (typeof map.getView === 'function' ? map.getView()?.getProjection()?.getCode() : undefined) ??
      'EPSG:3857';
    if (sourceProj === targetProj) {
      return position as OLCoordinate;
    }
    return transform(position, sourceProj, targetProj);
  }

  private focusPopup(): void {
    const host = this.elementRef.nativeElement;
    const focusTarget =
      host.querySelector<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ) ?? host;
    focusTarget.focus();
  }

  private restoreFocus(): void {
    const previous = this.previousActiveElement;
    this.previousActiveElement = null;
    if (previous && previous.isConnected) {
      previous.focus();
    }
  }

  private dispose(): void {
    this.destroyed = true;
    this.unsubscribeReady?.();
    this.unsubscribeReady = undefined;
    this.document.removeEventListener('keydown', this.escapeHandler);
    if (this.mapClickListenerKey) {
      this.zoneHelper.runOutsideAngular(() => this.detachMapClickListener());
    }
    this.openingOriginalEvent = null;
    this.lastProjectedPosition = null;
    this.lastAutoPan = false;
    this.previousActiveElement = null;
    if (this.wasVisible) {
      this.featureAnchor?.setAnchorActive?.(false);
    }
    if (!this.overlay || !this.currentMap) return;
    const overlay = this.overlay;
    const map = this.currentMap;
    this.zoneHelper.runOutsideAngular(() => {
      if (this.wasVisible) map.removeOverlay(overlay);
      overlay.dispose();
    });
    this.wasVisible = false;
    this.overlay = null;
    this.currentMap = null;
  }
}
