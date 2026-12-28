// OlPopupComponent — declarative popup with content projection.

import {
  Component,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
import Overlay from 'ol/Overlay';
import type OLMap from 'ol/Map';
import type { Coordinate as OLCoordinate } from 'ol/coordinate';
import { transform } from 'ol/proj';
import type { Coordinate } from '@angular-helpers/openlayers/core';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import type { OverlayPositioning } from '../models/overlay.types';

/**
 * Declarative map popup that projects arbitrary Angular content via `<ng-content>`.
 *
 * The component's host element is used directly as the `ol/Overlay`'s element, so
 * projected children stay inside Angular's component tree and benefit from change
 * detection without any extra plumbing.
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

  /** Map coordinate where the popup is anchored. `null` hides the popup. */
  readonly position = input<Coordinate | null>(null);

  /** Projection of the `position` coordinate (default: `'EPSG:4326'`). */
  readonly coordinateProjection = input<string>('EPSG:4326');

  /** Pixel offset relative to `position`. */
  readonly offset = input<[number, number]>([0, 0]);

  /** Anchor of the popup element relative to `position`. */
  readonly positioning = input<OverlayPositioning>('bottom-center');

  /** Whether the map auto-pans to keep the popup in view. */
  readonly autoPan = input<boolean>(false);

  /** Whether to render the default close button. */
  readonly closeButton = input<boolean>(false);

  /** Accessible label for the popup dialog when `ariaLabelledBy` is not provided. */
  readonly ariaLabel = input<string>('Map popup');

  /** Optional element id that labels the popup dialog. */
  readonly ariaLabelledBy = input<string | null>(null);

  /** Emitted when the popup transitions from visible to hidden (close button, Escape key, or `position` set to null). */
  readonly closed = output<void>();

  private overlay: Overlay | null = null;
  private currentMap: OLMap | null = null;
  private wasVisible = false;
  private previousActiveElement: HTMLElement | null = null;

  private readonly escapeHandler = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.wasVisible) {
      event.stopPropagation();
      this.zoneHelper.runInsideAngular(() => this.closed.emit());
    }
  };

  constructor() {
    inject(DestroyRef).onDestroy(() => this.dispose());

    // Create the overlay lazily when the map becomes ready, then keep it in sync
    // with the inputs. The overlay's element is THIS component's host element so
    // projected content lives inside Angular's view tree.
    this.mapService.onReady((map) => {
      this.currentMap = map;
      this.zoneHelper.runOutsideAngular(() => {
        this.overlay = new Overlay({
          element: this.elementRef.nativeElement,
          stopEvent: true,
        });
      });
      this.applyState();
    });

    effect(() => {
      // Read every signal so the effect re-runs on any change.
      this.position();
      this.coordinateProjection();
      this.offset();
      this.positioning();
      this.autoPan();
      this.applyState();
    });
  }

  /** @internal */
  onCloseClick(): void {
    this.zoneHelper.runInsideAngular(() => this.closed.emit());
  }

  private applyState(): void {
    const overlay = this.overlay;
    const map = this.currentMap;
    if (!overlay || !map) return;

    const position = this.position();
    this.zoneHelper.runOutsideAngular(() => {
      overlay.setOffset(this.offset());
      overlay.setPositioning(this.positioning());
      const wantsAutoPan = this.autoPan();
      overlay.set('autoPan', wantsAutoPan);

      const visible = position !== null;
      if (visible && !this.wasVisible) {
        const active = this.document.activeElement;
        this.previousActiveElement = active instanceof HTMLElement ? active : null;
        map.addOverlay(overlay);
        this.document.addEventListener('keydown', this.escapeHandler);
      }
      overlay.setPosition(visible ? this.projectPosition(position, map) : undefined);
      if (visible && !this.wasVisible) {
        this.focusPopup();
      }
      if (!visible && this.wasVisible) {
        this.document.removeEventListener('keydown', this.escapeHandler);
        map.removeOverlay(overlay);
        this.restoreFocus();
        this.zoneHelper.runInsideAngular(() => this.closed.emit());
      }
      this.wasVisible = visible;
    });
  }

  private projectPosition(position: Coordinate, map: OLMap): OLCoordinate {
    const sourceProj = this.coordinateProjection();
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
    this.document.removeEventListener('keydown', this.escapeHandler);
    this.previousActiveElement = null;
    if (!this.overlay || !this.currentMap) return;
    const overlay = this.overlay;
    const map = this.currentMap;
    this.zoneHelper.runOutsideAngular(() => {
      if (this.wasVisible) map.removeOverlay(overlay);
      overlay.dispose();
    });
    this.overlay = null;
    this.currentMap = null;
  }
}
