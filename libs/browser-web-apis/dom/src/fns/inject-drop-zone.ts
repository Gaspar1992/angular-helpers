import {
  DestroyRef,
  inject,
  Injector,
  NgZone,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

import type { ElementInput } from '@angular-helpers/browser-web-apis/common';
import { injectEventListener } from './inject-event-listener';

/**
 * Allowed MIME types for `injectDropZone`: either a list of MIME type strings
 * (exact types like `'image/png'`, prefixes like `'image/'`, or wildcards like `'image/*'`)
 * or a predicate receiving the dragged MIME types.
 */
export type DropZoneDataTypes = readonly string[] | ((types: readonly string[]) => boolean);

/**
 * Configuration options for `injectDropZone`.
 */
export interface DropZoneOptions extends InjectorOptions {
  /**
   * Allowed data types (MIME strings or predicate). When omitted or empty, all types are accepted.
   */
  dataTypes?: DropZoneDataTypes;
  /**
   * Custom validity check receiving the `DataTransferItemList` when available.
   * Overrides the built-in `dataTypes` and `multiple` checks when provided.
   */
  checkValidity?: (items: DataTransferItemList) => boolean;
  /**
   * Whether multiple files can be dropped at once. Defaults to `true`.
   */
  multiple?: boolean;
  /**
   * Whether to call `event.preventDefault()` even for unhandled/invalid drag events.
   * Defaults to `false`.
   */
  preventDefaultForUnhandled?: boolean;
  /**
   * Callback invoked when valid files are dropped onto the target.
   */
  onDrop?: (files: File[] | null, event: DragEvent) => void;
  /**
   * Callback invoked when a valid drag enters the target.
   */
  onEnter?: (files: File[] | null, event: DragEvent) => void;
  /**
   * Callback invoked when a drag leaves the target.
   */
  onLeave?: (files: File[] | null, event: DragEvent) => void;
  /**
   * Callback invoked continuously while a valid drag moves over the target.
   */
  onOver?: (files: File[] | null, event: DragEvent) => void;
}

/**
 * Reactive state and lifecycle control returned by `injectDropZone`.
 */
export interface DropZoneRef {
  /** Most recently dropped files, or `null` if no files have been dropped. */
  readonly files: Signal<File[] | null>;
  /** Whether a valid drag operation is currently hovering over the drop zone. */
  readonly isOverDropZone: Signal<boolean>;
  /** Manually remove all drag-and-drop listeners and reset hover state. */
  readonly stop: () => void;
}

interface NormalizedDataTypes {
  readonly acceptAll: boolean;
  readonly prefixes: readonly string[];
  readonly substrings: readonly string[];
}

const EMPTY_TYPES: readonly string[] = [];

function normalizeDataTypes(dataTypes: readonly string[]): NormalizedDataTypes {
  const prefixes: string[] = [];
  const substrings: string[] = [];

  for (let i = 0; i < dataTypes.length; i++) {
    const allowed = dataTypes[i];
    if (allowed === '*' || allowed === '*/*') {
      return { acceptAll: true, prefixes: EMPTY_TYPES, substrings: EMPTY_TYPES };
    }
    if (allowed.endsWith('/*')) {
      prefixes.push(allowed.slice(0, -1));
    } else {
      substrings.push(allowed);
    }
  }

  return { acceptAll: false, prefixes, substrings };
}

function matchesNormalizedType(type: string, normalized: NormalizedDataTypes): boolean {
  const { prefixes, substrings } = normalized;
  for (let i = 0; i < prefixes.length; i++) {
    if (type.startsWith(prefixes[i])) {
      return true;
    }
  }
  for (let i = 0; i < substrings.length; i++) {
    if (type.includes(substrings[i])) {
      return true;
    }
  }
  return false;
}

function setDropEffect(
  dataTransfer: DataTransfer | null | undefined,
  effect: DataTransfer['dropEffect'],
): void {
  if (!dataTransfer) {
    return;
  }
  try {
    dataTransfer.dropEffect = effect;
  } catch {
    // Some browsers or test environments expose dropEffect as read-only.
  }
}

/**
 * Creates a reactive drag-and-drop zone on a target element (`Element`, `ElementRef`, or
 * reactive `Signal` such as `viewChild()`), composed on `injectEventListener`.
 *
 * Tracks `isOverDropZone` with an enter/leave depth counter so moving across nested child
 * elements does not flicker, validates `dataTypes` and `multiple`, handles Safari
 * `DataTransferItemList` quirks during `dragover`, and cleans up automatically on destroy.
 *
 * SSR-safe: returns default signals and a no-op `stop()` on the server without touching the DOM.
 */
export function injectDropZone(
  target: ElementInput,
  options?: DropZoneOptions | ((files: File[] | null, event: DragEvent) => void),
): DropZoneRef {
  const resolvedOptions: DropZoneOptions =
    typeof options === 'function' ? { onDrop: options } : (options ?? {});

  return assertInjector(injectDropZone, resolvedOptions.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const filesSig = signal<File[] | null>(null);
    const isOverDropZoneSig = signal<boolean>(false);

    if (!isPlatformBrowser(platformId)) {
      return {
        files: filesSig.asReadonly(),
        isOverDropZone: isOverDropZoneSig.asReadonly(),
        stop: () => {},
      };
    }

    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);
    const ngZone = inject(NgZone, { optional: true });

    const {
      dataTypes,
      checkValidity: customCheckValidity,
      multiple = true,
      preventDefaultForUnhandled = false,
      onDrop,
      onEnter,
      onLeave,
      onOver,
    } = resolvedOptions;

    const dataTypesPredicate = typeof dataTypes === 'function' ? dataTypes : null;
    const normalizedDataTypes =
      typeof dataTypes !== 'function' && dataTypes && dataTypes.length > 0
        ? normalizeDataTypes(dataTypes)
        : null;

    let counter = 0;
    let isDataTypeIncluded = true;
    let stopped = false;

    const runInZone = (fn: () => void): void => {
      if (ngZone) {
        ngZone.run(fn);
      } else {
        fn();
      }
    };

    const checkTypedList = (list: ArrayLike<{ readonly type: string }>): boolean => {
      const len = list.length;
      if (dataTypesPredicate) {
        const types: string[] = [];
        for (let i = 0; i < len; i++) {
          types.push(list[i].type);
        }
        return dataTypesPredicate(types) && (multiple || len <= 1);
      }

      if (!multiple && len > 1) {
        return false;
      }

      if (!normalizedDataTypes || normalizedDataTypes.acceptAll) {
        return true;
      }

      for (let i = 0; i < len; i++) {
        if (!matchesNormalizedType(list[i].type, normalizedDataTypes)) {
          return false;
        }
      }
      return true;
    };

    const checkValidity = (event: DragEvent): boolean => {
      const dataTransfer = event.dataTransfer;
      const items = dataTransfer?.items;
      const files = dataTransfer?.files;

      if (items && items.length > 0) {
        if (customCheckValidity) {
          return customCheckValidity(items);
        }
        return checkTypedList(items);
      }

      if (files && files.length > 0) {
        return checkTypedList(files);
      }

      // Safari may expose an empty DataTransferItemList and empty FileList during dragover
      // after dragenter has already validated the dragged payload.
      if (event.type === 'dragover' && counter > 0) {
        return isDataTypeIncluded;
      }

      if (dataTypesPredicate) {
        return dataTypesPredicate(EMPTY_TYPES);
      }
      return normalizedDataTypes === null;
    };

    const getFiles = (event: DragEvent): File[] | null => {
      const fileList = event.dataTransfer?.files;
      if (!fileList || fileList.length === 0) {
        return null;
      }
      if (!multiple) {
        return [fileList[0]];
      }
      const list: File[] = [];
      for (let i = 0; i < fileList.length; i++) {
        list.push(fileList[i]);
      }
      return list;
    };

    const handleDragEnter = (event: DragEvent): void => {
      isDataTypeIncluded = checkValidity(event);
      if (!isDataTypeIncluded) {
        if (preventDefaultForUnhandled) {
          event.preventDefault();
        }
        return;
      }
      event.preventDefault();
      counter += 1;
      const shouldSetOver = !isOverDropZoneSig();
      if (shouldSetOver || onEnter) {
        runInZone(() => {
          if (shouldSetOver) {
            isOverDropZoneSig.set(true);
          }
          onEnter?.(getFiles(event), event);
        });
      }
    };

    const handleDragOver = (event: DragEvent): void => {
      const valid = checkValidity(event);
      isDataTypeIncluded = valid;
      if (!valid) {
        if (preventDefaultForUnhandled) {
          event.preventDefault();
        }
        setDropEffect(event.dataTransfer, 'none');
        return;
      }
      event.preventDefault();
      setDropEffect(event.dataTransfer, 'copy');
      if (onOver) {
        runInZone(() => {
          onOver(getFiles(event), event);
        });
      }
    };

    const handleDragLeave = (event: DragEvent): void => {
      if (!isDataTypeIncluded && counter === 0) {
        if (preventDefaultForUnhandled) {
          event.preventDefault();
        }
        return;
      }
      event.preventDefault();
      counter = Math.max(0, counter - 1);
      const shouldClearOver = counter === 0 && isOverDropZoneSig();
      if (shouldClearOver || onLeave) {
        runInZone(() => {
          if (shouldClearOver) {
            isOverDropZoneSig.set(false);
          }
          onLeave?.(getFiles(event), event);
        });
      }
    };

    const handleDrop = (event: DragEvent): void => {
      counter = 0;
      const shouldClearOver = isOverDropZoneSig();

      const valid = checkValidity(event);
      isDataTypeIncluded = valid;
      if (!valid) {
        if (preventDefaultForUnhandled) {
          event.preventDefault();
        }
        if (shouldClearOver) {
          runInZone(() => {
            isOverDropZoneSig.set(false);
          });
        }
        return;
      }

      event.preventDefault();
      const droppedFiles = getFiles(event);
      runInZone(() => {
        if (shouldClearOver) {
          isOverDropZoneSig.set(false);
        }
        filesSig.set(droppedFiles);
        onDrop?.(droppedFiles, event);
      });
    };

    const cleanups = [
      injectEventListener(target, 'dragenter', handleDragEnter, {
        injector,
        runOutsideAngular: true,
      }),
      injectEventListener(target, 'dragover', handleDragOver, {
        injector,
        runOutsideAngular: true,
      }),
      injectEventListener(target, 'dragleave', handleDragLeave, {
        injector,
        runOutsideAngular: true,
      }),
      injectEventListener(target, 'drop', handleDrop, {
        injector,
        runOutsideAngular: true,
      }),
    ];

    const stop = (): void => {
      if (stopped) {
        return;
      }
      stopped = true;
      for (const cleanup of cleanups) {
        cleanup();
      }
      counter = 0;
      if (isOverDropZoneSig()) {
        isOverDropZoneSig.set(false);
      }
    };

    destroyRef.onDestroy(stop);

    return {
      files: filesSig.asReadonly(),
      isOverDropZone: isOverDropZoneSig.asReadonly(),
      stop,
    };
  });
}
