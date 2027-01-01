import { DestroyRef, inject, Injector, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

import { type ElementInput } from '@angular-helpers/browser-web-apis/common';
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

function matchesDataType(type: string, allowed: string): boolean {
  if (allowed === '*' || allowed === '*/*') {
    return true;
  }
  if (allowed.endsWith('/*')) {
    return type.startsWith(allowed.slice(0, -1));
  }
  return type.includes(allowed);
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

    let counter = 0;
    let isDataTypeIncluded = true;
    let stopped = false;

    const checkDataTypes = (types: readonly string[]): boolean => {
      if (typeof dataTypes === 'function') {
        return dataTypes(types);
      }
      if (!dataTypes || dataTypes.length === 0) {
        return true;
      }
      if (types.length === 0) {
        return false;
      }
      return types.every((type) => dataTypes.some((allowed) => matchesDataType(type, allowed)));
    };

    const checkValidity = (event: DragEvent): boolean => {
      const dataTransfer = event.dataTransfer;
      const items = dataTransfer?.items;
      const files = dataTransfer?.files;

      if (items && items.length > 0) {
        if (customCheckValidity) {
          return customCheckValidity(items);
        }
        const types = Array.from(items).map((item) => item.type);
        const multipleValid = multiple || items.length <= 1;
        return checkDataTypes(types) && multipleValid;
      }

      if (files && files.length > 0) {
        const types = Array.from(files).map((file) => file.type);
        const multipleValid = multiple || files.length <= 1;
        return checkDataTypes(types) && multipleValid;
      }

      // Safari may expose an empty DataTransferItemList and empty FileList during dragover
      // after dragenter has already validated the dragged payload.
      if (event.type === 'dragover' && counter > 0) {
        return isDataTypeIncluded;
      }

      return checkDataTypes([]);
    };

    const getFiles = (event: DragEvent): File[] | null => {
      const list = Array.from(event.dataTransfer?.files ?? []);
      if (list.length === 0) {
        return null;
      }
      return multiple ? list : [list[0]];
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
      isOverDropZoneSig.set(true);
      onEnter?.(getFiles(event), event);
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
      onOver?.(getFiles(event), event);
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
      if (counter === 0) {
        isOverDropZoneSig.set(false);
      }
      onLeave?.(getFiles(event), event);
    };

    const handleDrop = (event: DragEvent): void => {
      counter = 0;
      isOverDropZoneSig.set(false);

      const valid = checkValidity(event);
      isDataTypeIncluded = valid;
      if (!valid) {
        if (preventDefaultForUnhandled) {
          event.preventDefault();
        }
        return;
      }

      event.preventDefault();
      const droppedFiles = getFiles(event);
      filesSig.set(droppedFiles);
      onDrop?.(droppedFiles, event);
    };

    const cleanups = [
      injectEventListener(target, 'dragenter', handleDragEnter, { injector }),
      injectEventListener(target, 'dragover', handleDragOver, { injector }),
      injectEventListener(target, 'dragleave', handleDragLeave, { injector }),
      injectEventListener(target, 'drop', handleDrop, { injector }),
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
      isOverDropZoneSig.set(false);
    };

    destroyRef.onDestroy(stop);

    return {
      files: filesSig.asReadonly(),
      isOverDropZone: isOverDropZoneSig.asReadonly(),
      stop,
    };
  });
}
