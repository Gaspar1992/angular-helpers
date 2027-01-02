import {
  computed,
  Directive,
  inject,
  InjectionToken,
  input,
  linkedSignal,
  signal,
  type OutputRef,
  type Signal,
} from '@angular/core';
import { outputFromObservable } from '@angular/core/rxjs-interop';
import { Observable, Subject } from 'rxjs';
import type {
  Coordinate,
  Feature,
  Geometry,
  OlFeatureAnchor,
  OlFeatureDragEvent,
  OlFeatureEvent,
  Style,
} from '@angular-helpers/openlayers/core';

export type DeclarativePointerEventType = 'click' | 'dblclick' | 'pointerenter' | 'pointerleave';
export type DeclarativeDragEventType = 'dragstart' | 'drag' | 'dragend';
export type DeclarativeFeatureEventType = DeclarativePointerEventType | DeclarativeDragEventType;

export interface OlVectorFeatureProvider {
  readonly feature: Signal<Feature | null>;
  readonly draggable: Signal<boolean>;
  readonly accessibleLabel: Signal<string>;
  readonly observedEvents: Signal<ReadonlySet<DeclarativeFeatureEventType>>;
  hasObserver(type: DeclarativeFeatureEventType): boolean;
  hasActiveAnchor(): boolean;
  dispatchFeatureEvent(type: DeclarativePointerEventType, event: OlFeatureEvent): void;
  dispatchDragEvent(type: DeclarativeDragEventType, event: OlFeatureDragEvent): void;
  setDragAnchorCoordinate(coordinate: Coordinate | null): void;
  commitDraggedGeometry(geometry: Geometry, anchorCoordinate: Coordinate): void;
}

export const OL_VECTOR_FEATURE = new InjectionToken<OlVectorFeatureProvider>('OL_VECTOR_FEATURE');

export const OL_VECTOR_LAYER_PROJECTION = new InjectionToken<Signal<string>>(
  'OL_VECTOR_LAYER_PROJECTION',
);

let nextDeclarativeFeatureId = 0;

function createDeclarativeFeatureId(prefix: string): string {
  nextDeclarativeFeatureId += 1;
  return `ol-${prefix}-${nextDeclarativeFeatureId}`;
}

/**
 * Safely reads a required signal input during early parent contentChildren evaluation
 * (e.g. when a child is mounted inside `@for` or `@if` before its template bindings run).
 * Calling the input still registers the signal dependency before Angular throws NG0950.
 */
export function tryReadRequiredInput<T>(inputSignal: () => T): T | undefined {
  try {
    return inputSignal();
  } catch {
    return undefined;
  }
}

function areCoordinatesEqual(a: Coordinate | undefined, b: Coordinate | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a[0] === b[0] && a[1] === b[1];
}

export interface SingleCoordinateDragState {
  readonly current: Signal<Coordinate | undefined>;
  readonly baseAnchorCoordinate: Signal<Coordinate | null>;
  readonly applyDraggedGeometry: (geometry: Geometry, anchorCoordinate: Coordinate) => void;
}

export function createSingleCoordinateDragState(
  sourceInput: () => Coordinate,
  geometryType: 'Point' | 'Circle',
): SingleCoordinateDragState {
  const source = computed<Coordinate | undefined>(() => tryReadRequiredInput(sourceInput), {
    equal: areCoordinatesEqual,
  });

  const current = linkedSignal<Coordinate | undefined>(() => source());

  const baseAnchorCoordinate: Signal<Coordinate | null> = computed(() => current() ?? null);

  const applyDraggedGeometry = (geometry: Geometry, anchorCoordinate: Coordinate): void => {
    const coords =
      geometry.type === geometryType && Array.isArray(geometry.coordinates)
        ? (geometry.coordinates as Coordinate)
        : anchorCoordinate;
    current.set([coords[0], coords[1]]);
  };

  return {
    current: current.asReadonly(),
    baseAnchorCoordinate,
    applyDraggedGeometry,
  };
}

export function areCoordinateListsEqual(
  a: Coordinate[] | undefined,
  b: Coordinate[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!areCoordinatesEqual(a[i], b[i])) return false;
  }
  return true;
}

export function arePolygonRingsEqual(
  a: Coordinate[][] | undefined,
  b: Coordinate[][] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!areCoordinateListsEqual(a[i], b[i])) return false;
  }
  return true;
}

export function computeCoordinateListCenter(coords: Coordinate[]): Coordinate | null {
  if (coords.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < coords.length; i++) {
    const [x, y] = coords[i];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

export function computeGeometryAnchorCoordinate(geometry: Geometry): Coordinate | null {
  if (geometry.type === 'Point' || geometry.type === 'Circle') {
    const coords = geometry.coordinates as Coordinate;
    return Array.isArray(coords) && typeof coords[0] === 'number' ? [coords[0], coords[1]] : null;
  }
  if (geometry.type === 'LineString') {
    return computeCoordinateListCenter(geometry.coordinates as Coordinate[]);
  }
  if (geometry.type === 'Polygon') {
    const rings = geometry.coordinates as Coordinate[][];
    return rings.length > 0 ? computeCoordinateListCenter(rings[0]) : null;
  }
  return null;
}

@Directive()
export abstract class OlInteractiveFeatureBase implements OlVectorFeatureProvider, OlFeatureAnchor {
  private readonly layerProjection = inject(OL_VECTOR_LAYER_PROJECTION, { optional: true });

  private readonly pointerSubjects: Record<DeclarativePointerEventType, Subject<OlFeatureEvent>> = {
    click: new Subject<OlFeatureEvent>(),
    dblclick: new Subject<OlFeatureEvent>(),
    pointerenter: new Subject<OlFeatureEvent>(),
    pointerleave: new Subject<OlFeatureEvent>(),
  };

  private readonly dragSubjects: Record<DeclarativeDragEventType, Subject<OlFeatureDragEvent>> = {
    dragstart: new Subject<OlFeatureDragEvent>(),
    drag: new Subject<OlFeatureDragEvent>(),
    dragend: new Subject<OlFeatureDragEvent>(),
  };

  private readonly observerCounts: Record<DeclarativeFeatureEventType, number> = {
    click: 0,
    dblclick: 0,
    pointerenter: 0,
    pointerleave: 0,
    dragstart: 0,
    drag: 0,
    dragend: 0,
  };

  private activeAnchorCount = 0;

  private readonly observedEventsSignal = signal<ReadonlySet<DeclarativeFeatureEventType>>(
    new Set(),
  );

  private readonly dragAnchorCoordinateSignal = signal<Coordinate | null>(null);

  private defaultIdValue: string | null = null;

  protected abstract readonly defaultIdPrefix: string;

  readonly id = input<string | undefined>(undefined);
  readonly style = input<Style | undefined>(undefined);
  readonly properties = input<Record<string, unknown> | undefined>(undefined);

  /** Enables dragging this declarative feature via the parent vector layer's `Translate` interaction and accessible move modes. */
  readonly draggable = input<boolean>(false);

  /** Optional accessible label announced when focusing or moving this feature via keyboard or assistive technology. */
  readonly ariaLabel = input<string | undefined>(undefined);

  /** Lazy stream of click events on this feature (also used by nested `<ol-popup>` anchors). */
  readonly featureClick$: Observable<OlFeatureEvent> = this.createLazyPointerStream('click');

  /** Emits when the user clicks this declarative feature. */
  readonly featureClick: OutputRef<OlFeatureEvent> = outputFromObservable(this.featureClick$);

  /** Emits when the user double-clicks this declarative feature. */
  readonly featureDblClick: OutputRef<OlFeatureEvent> = outputFromObservable(
    this.createLazyPointerStream('dblclick'),
  );

  /** Emits once when the pointer enters this declarative feature. */
  readonly pointerEnter: OutputRef<OlFeatureEvent> = outputFromObservable(
    this.createLazyPointerStream('pointerenter'),
  );

  /** Emits once when the pointer leaves this declarative feature. */
  readonly pointerLeave: OutputRef<OlFeatureEvent> = outputFromObservable(
    this.createLazyPointerStream('pointerleave'),
  );

  /** Emits when dragging starts on this declarative feature. */
  readonly dragStart: OutputRef<OlFeatureDragEvent> = outputFromObservable(
    this.createLazyDragStream('dragstart'),
  );

  /** Emits continuously while dragging this declarative feature. */
  readonly drag: OutputRef<OlFeatureDragEvent> = outputFromObservable(
    this.createLazyDragStream('drag'),
  );

  /** Emits when dragging ends on this declarative feature. */
  readonly dragEnd: OutputRef<OlFeatureDragEvent> = outputFromObservable(
    this.createLazyDragStream('dragend'),
  );

  readonly observedEvents: Signal<ReadonlySet<DeclarativeFeatureEventType>> =
    this.observedEventsSignal.asReadonly();

  readonly accessibleLabel: Signal<string> = computed(() => {
    const explicit = this.ariaLabel();
    if (typeof explicit === 'string' && explicit.trim().length > 0) {
      return explicit.trim();
    }
    const labelFallback = this.getAccessibleLabelFallback();
    if (typeof labelFallback === 'string' && labelFallback.trim().length > 0) {
      return labelFallback.trim();
    }
    const feat = this.feature();
    const props = feat?.properties;
    const propLabel = props?.['name'] ?? props?.['title'] ?? props?.['label'];
    if (typeof propLabel === 'string' && propLabel.trim().length > 0) {
      return propLabel.trim();
    }
    if (feat?.id && feat.id.trim().length > 0) {
      return feat.id.trim();
    }
    return 'Feature';
  });

  readonly coordinateProjection: Signal<string> = computed(
    () => this.layerProjection?.() ?? 'EPSG:4326',
  );

  abstract readonly feature: Signal<Feature | null>;

  protected abstract readonly baseAnchorCoordinate: Signal<Coordinate | null>;

  readonly anchorCoordinate: Signal<Coordinate | null> = computed(
    () => this.dragAnchorCoordinateSignal() ?? this.baseAnchorCoordinate(),
  );

  readonly setAnchorActive = (active: boolean): void => {
    this.activeAnchorCount = Math.max(0, this.activeAnchorCount + (active ? 1 : -1));
  };

  hasObserver(type: DeclarativeFeatureEventType): boolean {
    return this.observerCounts[type] > 0;
  }

  hasActiveAnchor(): boolean {
    return this.activeAnchorCount > 0;
  }

  dispatchFeatureEvent(type: DeclarativePointerEventType, event: OlFeatureEvent): void {
    this.pointerSubjects[type].next(event);
  }

  dispatchDragEvent(type: DeclarativeDragEventType, event: OlFeatureDragEvent): void {
    this.dragSubjects[type].next(event);
  }

  setDragAnchorCoordinate(coordinate: Coordinate | null): void {
    this.dragAnchorCoordinateSignal.set(coordinate);
  }

  commitDraggedGeometry(geometry: Geometry, anchorCoordinate: Coordinate): void {
    this.applyDraggedGeometry(geometry, anchorCoordinate);
    this.dragAnchorCoordinateSignal.set(null);
  }

  protected abstract applyDraggedGeometry(geometry: Geometry, anchorCoordinate: Coordinate): void;

  protected getAccessibleLabelFallback(): string | undefined {
    return undefined;
  }

  protected assembleFeature(geometry: Geometry, style: Style | undefined = this.style()): Feature {
    const explicitId = this.id();
    const id = explicitId && explicitId.length > 0 ? explicitId : this.getDefaultId();
    const props = this.properties();

    return {
      id,
      geometry,
      ...(props !== undefined ? { properties: props } : {}),
      ...(style !== undefined ? { style } : {}),
    };
  }

  private getDefaultId(): string {
    return (this.defaultIdValue ??= createDeclarativeFeatureId(this.defaultIdPrefix));
  }

  private createLazyPointerStream(type: DeclarativePointerEventType): Observable<OlFeatureEvent> {
    return this.createLazyStream(type, this.pointerSubjects[type]);
  }

  private createLazyDragStream(type: DeclarativeDragEventType): Observable<OlFeatureDragEvent> {
    return this.createLazyStream(type, this.dragSubjects[type]);
  }

  private createLazyStream<T>(
    type: DeclarativeFeatureEventType,
    subject: Subject<T>,
  ): Observable<T> {
    return new Observable<T>((subscriber) => {
      this.observerCounts[type] += 1;
      if (this.observerCounts[type] === 1) {
        this.observedEventsSignal.update((prev) => {
          const next = new Set(prev);
          next.add(type);
          return next;
        });
      }

      const sub = subject.subscribe(subscriber);

      return () => {
        sub.unsubscribe();
        this.observerCounts[type] = Math.max(0, this.observerCounts[type] - 1);
        if (this.observerCounts[type] === 0) {
          this.observedEventsSignal.update((prev) => {
            if (!prev.has(type)) return prev;
            const next = new Set(prev);
            next.delete(type);
            return next;
          });
        }
      };
    });
  }
}
