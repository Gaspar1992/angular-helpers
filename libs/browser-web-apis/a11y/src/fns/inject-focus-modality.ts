import {
  computed,
  DestroyRef,
  DOCUMENT,
  inject,
  NgZone,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

/**
 * Input modality responsible for the current focus state.
 */
export type FocusModality = 'keyboard' | 'mouse' | 'touch' | 'programmatic' | null;

/**
 * Configuration options for `injectFocusModality`.
 */
export interface FocusModalityOptions extends InjectorOptions {
  /**
   * Register shared document-level modality listeners outside `NgZone` when available,
   * re-entering `NgZone` only when the modality changes. Defaults to `true`.
   */
  runOutsideAngular?: boolean;
}

/**
 * Reactive handle returned by `injectFocusModality`.
 */
export interface FocusModalityRef {
  /**
   * Readonly signal reflecting the active input modality
   * (`'keyboard'`, `'mouse'`, `'touch'`, `'programmatic'`, or `null`).
   */
  readonly modality: Signal<FocusModality>;
  /**
   * Readonly signal that is `true` when focus indicators should be visible
   * (currently `modality() === 'keyboard'`).
   */
  readonly isFocusVisible: Signal<boolean>;
}

interface SharedModalityEntry {
  readonly modality: Signal<FocusModality>;
  readonly isFocusVisible: Signal<boolean>;
  readonly zones: Map<NgZone, number>;
  refCount: number;
  attach: () => void;
  detach: () => void;
}

const TOUCH_MOUSE_COMPAT_WINDOW_MS = 650;

const documentModalityCache = new WeakMap<Document, Map<string, SharedModalityEntry>>();

function isModifierOnlyKey(key: string): boolean {
  return key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta';
}

function createSharedModalityEntry(doc: Document, runOutsideAngular: boolean): SharedModalityEntry {
  const modalityState = signal<FocusModality>(null);
  const zones = new Map<NgZone, number>();

  let pendingInputModality: 'keyboard' | 'mouse' | 'touch' | null = null;
  let lastTouchTimestamp = 0;

  const getActiveZone = (): NgZone | null => zones.keys().next().value ?? null;

  const runOutside = (fn: () => void): void => {
    const zone = getActiveZone();
    if (runOutsideAngular && zone) {
      zone.runOutsideAngular(fn);
    } else {
      fn();
    }
  };

  const setModality = (next: FocusModality): void => {
    if (modalityState() === next) {
      return;
    }

    if (runOutsideAngular && zones.size > 0) {
      let updated = false;
      for (const zone of zones.keys()) {
        zone.run(() => {
          if (!updated) {
            updated = true;
            modalityState.set(next);
          }
        });
      }
    } else {
      modalityState.set(next);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.metaKey || event.altKey || event.ctrlKey) {
      return;
    }
    if (isModifierOnlyKey(event.key)) {
      return;
    }
    pendingInputModality = 'keyboard';
    setModality('keyboard');
  };

  const onPointerDown = (event: PointerEvent): void => {
    const next: 'mouse' | 'touch' = event.pointerType === 'touch' ? 'touch' : 'mouse';
    if (next === 'touch') {
      lastTouchTimestamp = Date.now();
    }
    pendingInputModality = next;
    setModality(next);
  };

  const onMouseDown = (): void => {
    if (Date.now() - lastTouchTimestamp < TOUCH_MOUSE_COMPAT_WINDOW_MS) {
      return;
    }
    pendingInputModality = 'mouse';
    setModality('mouse');
  };

  const onTouchStart = (): void => {
    lastTouchTimestamp = Date.now();
    pendingInputModality = 'touch';
    setModality('touch');
  };

  const onFocusIn = (): void => {
    const next: FocusModality = pendingInputModality ?? 'programmatic';
    pendingInputModality = null;
    setModality(next);
  };

  const onFocusOut = (event: FocusEvent): void => {
    if (event.relatedTarget !== null) {
      return;
    }
    pendingInputModality = null;
    setModality(null);
  };

  const readonlyModality = modalityState.asReadonly();
  const isFocusVisible = computed(() => readonlyModality() === 'keyboard');

  const listenerOptions: AddEventListenerOptions = { capture: true, passive: true };

  return {
    modality: readonlyModality,
    isFocusVisible,
    zones,
    refCount: 0,
    attach: () => {
      runOutside(() => {
        doc.addEventListener('keydown', onKeyDown, listenerOptions);
        doc.addEventListener('pointerdown', onPointerDown, listenerOptions);
        doc.addEventListener('mousedown', onMouseDown, listenerOptions);
        doc.addEventListener('touchstart', onTouchStart, listenerOptions);
        doc.addEventListener('focusin', onFocusIn, listenerOptions);
        doc.addEventListener('focusout', onFocusOut, listenerOptions);
      });
    },
    detach: () => {
      doc.removeEventListener('keydown', onKeyDown, true);
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('mousedown', onMouseDown, true);
      doc.removeEventListener('touchstart', onTouchStart, true);
      doc.removeEventListener('focusin', onFocusIn, true);
      doc.removeEventListener('focusout', onFocusOut, true);
      pendingInputModality = null;
    },
  };
}

function acquireSharedModality(
  doc: Document,
  runOutsideAngular: boolean,
  ngZone: NgZone | null,
): { entry: SharedModalityEntry; release: () => void } {
  const cacheKey = runOutsideAngular ? 'out' : 'in';

  let docEntries = documentModalityCache.get(doc);
  if (!docEntries) {
    docEntries = new Map();
    documentModalityCache.set(doc, docEntries);
  }

  let entry = docEntries.get(cacheKey);
  const isNew = !entry;
  if (!entry) {
    entry = createSharedModalityEntry(doc, runOutsideAngular);
    docEntries.set(cacheKey, entry);
  }

  entry.refCount += 1;
  if (ngZone) {
    entry.zones.set(ngZone, (entry.zones.get(ngZone) ?? 0) + 1);
  }

  if (isNew) {
    entry.attach();
  }

  const activeEntry = entry;
  let released = false;

  const release = (): void => {
    if (released) {
      return;
    }
    released = true;

    activeEntry.refCount -= 1;
    if (ngZone) {
      const remaining = (activeEntry.zones.get(ngZone) ?? 1) - 1;
      if (remaining <= 0) {
        activeEntry.zones.delete(ngZone);
      } else {
        activeEntry.zones.set(ngZone, remaining);
      }
    }

    if (activeEntry.refCount <= 0) {
      activeEntry.detach();
      const entries = documentModalityCache.get(doc);
      if (entries?.get(cacheKey) === activeEntry) {
        entries.delete(cacheKey);
        if (entries.size === 0) {
          documentModalityCache.delete(doc);
        }
      }
    }
  };

  return { entry: activeEntry, release };
}

/**
 * Tracks the active focus input modality (`'keyboard'`, `'mouse'`, `'touch'`,
 * `'programmatic'`, or `null`) and derived `isFocusVisible` state via shared
 * per-`Document` listeners cached in a `WeakMap`.
 *
 * Satisfies WCAG 2.2 criterion 2.4.7 (Focus Visible) and 2.4.11 (Focus Not Obscured).
 * SSR-safe: returns static `null` / `false` signals on the server without attaching listeners.
 */
export function injectFocusModality(options?: FocusModalityOptions): FocusModalityRef {
  return assertInjector(injectFocusModality, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);

    if (!isPlatformBrowser(platformId)) {
      return {
        modality: signal<FocusModality>(null).asReadonly(),
        isFocusVisible: signal<boolean>(false).asReadonly(),
      };
    }

    const doc = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);
    const ngZone = inject(NgZone, { optional: true });
    const runOutsideAngular = options?.runOutsideAngular !== false;

    const { entry, release } = acquireSharedModality(doc, runOutsideAngular, ngZone);
    destroyRef.onDestroy(release);

    return {
      modality: entry.modality,
      isFocusVisible: entry.isFocusVisible,
    };
  });
}
