// OlPopupService

import {
  ApplicationRef,
  createComponent,
  DestroyRef,
  DOCUMENT,
  EnvironmentInjector,
  Injectable,
  inject,
  type ComponentRef,
} from '@angular/core';
import Overlay from 'ol/Overlay';
import type OLMap from 'ol/Map';
import type { Coordinate as OLCoordinate } from 'ol/coordinate';
import { OlMapService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import type {
  ManagedPopup,
  OverlayConfig,
  PopupComponentOptions,
  PopupHandle,
  PopupOpenOptions,
} from '../models/overlay.types';
import {
  applyDialogAttributes,
  focusPopupElement,
  restoreFocusElement,
} from '../utils/popup-accessibility';

/** Internal queued call awaiting `OlMapService.onReady`. */
interface PendingCall {
  readonly kind: 'open' | 'openComponent';
  readonly options: PopupOpenOptions | PopupComponentOptions<unknown>;
}

/**
 * Manages OpenLayers popup overlays anchored to map coordinates.
 *
 * Three content modes:
 *  - `open()`           — string text or `HTMLElement`
 *  - `openComponent()`  — dynamic Angular component via `createComponent + hostElement`
 *  - The `<ol-popup>` component delegates `open()` internally for declarative usage.
 *
 * All calls are idempotent by `id`. Calls made before the underlying `ol/Map` is ready
 * are queued and replayed in order once `OlMapService.onReady` fires.
 */
@Injectable()
export class OlPopupService {
  private readonly mapService = inject(OlMapService);
  private readonly zoneHelper = inject(OlZoneHelper);
  private readonly envInjector = inject(EnvironmentInjector);
  private readonly appRef = inject(ApplicationRef);
  private readonly document = inject(DOCUMENT, { optional: true });

  private readonly popups = new Map<string, ManagedPopup>();
  private readonly pending: PendingCall[] = [];
  private flushSubscribed = false;
  private escapeListenerAttached = false;

  private readonly escapeHandler = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    const target = this.findEscapeDismissTarget();
    if (!target) return;
    event.stopPropagation();
    this.zoneHelper.runInsideAngular(() => this.close(target.id));
  };

  constructor() {
    inject(DestroyRef).onDestroy(() => this.closeAll());
  }

  /**
   * Open a popup with `string` or `HTMLElement` content.
   *
   * Idempotent by `id`: a second call with the same id updates `position` and
   * `content` of the existing popup instead of creating a duplicate.
   */
  open(options: PopupOpenOptions): PopupHandle {
    const id = options.id ?? generateId('popup');
    const map = this.mapService.getMap();
    if (!map) {
      this.queue({ kind: 'open', options: { ...options, id } });
      return { id, close: () => this.close(id) };
    }
    this.createOrUpdate(id, options, map);
    return { id, close: () => this.close(id) };
  }

  /**
   * Open a popup whose content is a dynamically-instantiated Angular component.
   *
   * Uses `createComponent({ environmentInjector, hostElement, bindings, directives })`
   * (Angular 16.2+) and attaches the host view to `ApplicationRef` so change detection
   * reaches the rendered component.
   *
   * Idempotent by `id`: a previous `ComponentRef` registered under the same id is
   * destroyed before the new one is created.
   */
  openComponent<C>(options: PopupComponentOptions<C>): PopupHandle {
    const id = options.id ?? generateId('popup');
    const map = this.mapService.getMap();
    if (!map) {
      this.queue({
        kind: 'openComponent',
        options: { ...options, id } as PopupComponentOptions<unknown>,
      });
      return { id, close: () => this.close(id) };
    }
    this.createOrUpdateComponent(id, options, map);
    return { id, close: () => this.close(id) };
  }

  /** Close and dispose a single popup by id. No-op when the id is unknown. */
  close(id: string): void {
    this.disposePopup(id, true);
  }

  /** Close every managed popup. */
  closeAll(): void {
    const ids = [...this.popups.keys()].reverse();
    for (const id of ids) {
      this.close(id);
    }
    this.pending.length = 0;
    this.syncEscapeListener();
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private queue(call: PendingCall): void {
    this.pending.push(call);
    if (this.flushSubscribed) return;
    this.flushSubscribed = true;
    this.mapService.onReady((map) => this.flushPending(map));
  }

  private flushPending(map: OLMap): void {
    const pending = this.pending.splice(0);
    this.flushSubscribed = false;
    for (const call of pending) {
      if (call.kind === 'open') {
        this.createOrUpdate(
          (call.options as PopupOpenOptions).id!,
          call.options as PopupOpenOptions,
          map,
        );
      } else {
        this.createOrUpdateComponent(
          (call.options as PopupComponentOptions<unknown>).id!,
          call.options as PopupComponentOptions<unknown>,
          map,
        );
      }
    }
  }

  private createOrUpdate(id: string, options: PopupOpenOptions, map: OLMap): void {
    const doc = this.document;
    if (!doc) return;

    const existing = this.popups.get(id);
    if (existing && !existing.componentRef) {
      // Update position / element of an existing string/HTMLElement popup in place
      // without resetting previousActiveElement or stealing focus.
      this.zoneHelper.runOutsideAngular(() => {
        existing.overlay.setPosition(options.position as OLCoordinate);
        replaceElementContent(existing.element, options.content);
        applyOverlayConfig(existing.overlay, options);
        applyDialogAttributes(existing.element, options);
      });
      existing.closeOnEscape = options.closeOnEscape ?? true;
      existing.restoreFocus = options.restoreFocus ?? true;
      this.syncEscapeListener();
      return;
    }

    let preservedPrevious: HTMLElement | null = null;
    if (existing) {
      // Type changed (was a component popup) — dispose without restoring focus and preserve trigger.
      preservedPrevious = existing.previousActiveElement;
      this.disposePopup(id, false);
    }

    const previousActiveElement = preservedPrevious ?? this.getActiveElement();

    this.zoneHelper.runOutsideAngular(() => {
      const element = buildContentElement(doc, options);
      const overlay = new Overlay({
        element,
        position: options.position as OLCoordinate,
        positioning: options.positioning ?? 'bottom-center',
        offset: options.offset ?? [0, 0],
        autoPan: options.autoPan ?? false,
      });
      map.addOverlay(overlay);

      const dispose = (): void => {
        this.zoneHelper.runOutsideAngular(() => {
          map.removeOverlay(overlay);
        });
      };

      this.popups.set(id, {
        id,
        overlay,
        element,
        closeOnEscape: options.closeOnEscape ?? true,
        restoreFocus: options.restoreFocus ?? true,
        previousActiveElement,
        dispose,
      });
      this.syncEscapeListener();

      if (options.autoFocus ?? true) {
        focusPopupElement(element);
      }
    });
  }

  private createOrUpdateComponent<C>(
    id: string,
    options: PopupComponentOptions<C>,
    map: OLMap,
  ): void {
    const doc = this.document;
    if (!doc) return;

    // Always recreate component popups on a second call — simpler and safer than
    // trying to re-bind inputs on an already-created ref — while preserving the original
    // trigger so closing still returns focus to the initial active element.
    const existing = this.popups.get(id);
    const preservedPrevious = existing?.previousActiveElement ?? null;
    if (existing) {
      this.disposePopup(id, false);
    }

    const previousActiveElement = preservedPrevious ?? this.getActiveElement();

    this.zoneHelper.runOutsideAngular(() => {
      const hostElement = doc.createElement('div');
      if (options.className) hostElement.className = options.className;
      applyDialogAttributes(hostElement, options);

      const ref: ComponentRef<C> = createComponent(options.component, {
        environmentInjector: this.envInjector,
        elementInjector: options.injector,
        hostElement,
        bindings: options.bindings,
        directives: options.directives?.map((d) =>
          typeof d === 'function' ? d : { type: d.type, bindings: d.bindings ?? [] },
        ),
      });
      this.appRef.attachView(ref.hostView);

      const overlay = new Overlay({
        element: hostElement,
        position: options.position as OLCoordinate,
        positioning: options.positioning ?? 'bottom-center',
        offset: options.offset ?? [0, 0],
        autoPan: options.autoPan ?? false,
      });
      map.addOverlay(overlay);

      const dispose = (): void => {
        this.zoneHelper.runOutsideAngular(() => {
          map.removeOverlay(overlay);
          this.appRef.detachView(ref.hostView);
          ref.destroy();
        });
      };

      this.popups.set(id, {
        id,
        overlay,
        element: hostElement,
        componentRef: ref,
        closeOnEscape: options.closeOnEscape ?? true,
        restoreFocus: options.restoreFocus ?? true,
        previousActiveElement,
        dispose,
      });
      this.syncEscapeListener();

      ref.changeDetectorRef.detectChanges();
      if (options.autoFocus ?? true) {
        focusPopupElement(hostElement);
      }
    });
  }

  private disposePopup(id: string, shouldRestoreFocus: boolean): void {
    const managed = this.popups.get(id);
    if (!managed) return;
    this.popups.delete(id);

    const previous = managed.previousActiveElement;
    managed.previousActiveElement = null;

    managed.dispose();
    this.syncEscapeListener();

    if (shouldRestoreFocus && managed.restoreFocus) {
      restoreFocusElement(previous, managed.element, this.document);
    }
  }

  private getActiveElement(): HTMLElement | null {
    const active = this.document?.activeElement;
    return active instanceof HTMLElement ? active : null;
  }

  private findEscapeDismissTarget(): ManagedPopup | undefined {
    const dismissible: ManagedPopup[] = [];
    for (const managed of this.popups.values()) {
      if (managed.closeOnEscape) {
        dismissible.push(managed);
      }
    }
    if (dismissible.length === 0) return undefined;

    const active = this.document?.activeElement ?? null;
    if (active) {
      for (let i = dismissible.length - 1; i >= 0; i--) {
        if (dismissible[i].element.contains(active)) {
          return dismissible[i];
        }
      }
    }

    return dismissible[dismissible.length - 1];
  }

  private syncEscapeListener(): void {
    const doc = this.document;
    if (!doc) return;

    let hasDismissible = false;
    for (const managed of this.popups.values()) {
      if (managed.closeOnEscape) {
        hasDismissible = true;
        break;
      }
    }

    if (hasDismissible && !this.escapeListenerAttached) {
      doc.addEventListener('keydown', this.escapeHandler);
      this.escapeListenerAttached = true;
    } else if (!hasDismissible && this.escapeListenerAttached) {
      doc.removeEventListener('keydown', this.escapeHandler);
      this.escapeListenerAttached = false;
    }
  }
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

function generateId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function buildContentElement(doc: Document, options: PopupOpenOptions): HTMLElement {
  const wrapper = doc.createElement('div');
  if (options.className) wrapper.className = options.className;
  applyDialogAttributes(wrapper, options);
  replaceElementContent(wrapper, options.content);
  return wrapper;
}

function replaceElementContent(element: HTMLElement, content: string | HTMLElement): void {
  while (element.firstChild) element.removeChild(element.firstChild);
  if (typeof content === 'string') {
    element.textContent = content;
  } else {
    element.appendChild(content);
  }
}

function applyOverlayConfig(overlay: Overlay, config: OverlayConfig): void {
  if (config.positioning) overlay.setPositioning(config.positioning);
  if (config.offset) overlay.setOffset(config.offset);
}
