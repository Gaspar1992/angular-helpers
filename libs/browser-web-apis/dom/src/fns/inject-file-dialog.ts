import { DestroyRef, DOCUMENT, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

/**
 * Per-call options that can override defaults when calling `FileDialogRef.open()`.
 */
export interface FileDialogOpenOptions {
  /**
   * Allow selecting multiple files. Defaults to `true`.
   */
  multiple?: boolean;
  /**
   * Accepted file types (e.g. `'image/*'`, `'.pdf,.docx'`). Defaults to `'*'`.
   */
  accept?: string;
  /**
   * Media capture mode for mobile devices (e.g. `'user'`, `'environment'`).
   */
  capture?: string;
  /**
   * Reset the input value and `files` signal before opening the dialog. Defaults to `false`.
   */
  reset?: boolean;
  /**
   * Allow selecting directories via `webkitdirectory`. Defaults to `false`.
   */
  directory?: boolean;
}

/**
 * Configuration options for `injectFileDialog`.
 */
export interface FileDialogOptions extends FileDialogOpenOptions, InjectorOptions {
  /**
   * Initial files to populate the `files` signal before any user selection.
   */
  initialFiles?: FileList | File[];
  /**
   * Optional caller-supplied `<input type="file">` element. When omitted, a detached
   * `<input type="file">` is created via `DOCUMENT` and released on destroy.
   */
  input?: HTMLInputElement;
}

/**
 * Reactive file selection state and controls returned by `injectFileDialog`.
 */
export interface FileDialogRef {
  /** Currently selected files, or `null` when cleared or before selection. */
  readonly files: Signal<FileList | null>;
  /** Opens the native file picker dialog, optionally overriding options for this call. */
  readonly open: (localOptions?: FileDialogOpenOptions) => void;
  /** Clears the selected files and resets the underlying input element's value. */
  readonly reset: () => void;
  /**
   * Registers a callback invoked whenever selected files change (including `reset()`).
   * Returns an unsubscribe function.
   */
  readonly onChange: (listener: (files: FileList | null) => void) => () => void;
  /**
   * Registers a callback invoked when the user dismisses the native file picker (`cancel` event).
   * Returns an unsubscribe function.
   */
  readonly onCancel: (listener: () => void) => () => void;
  /** Removes listeners, clears callbacks, and releases the detached `<input>` reference. */
  readonly stop: () => void;
}

function toFileList(files: FileList | File[] | undefined): FileList | null {
  if (!files) {
    return null;
  }
  if (!Array.isArray(files)) {
    return files;
  }
  if (typeof DataTransfer !== 'undefined') {
    const dt = new DataTransfer();
    for (const file of files) {
      dt.items.add(file);
    }
    return dt.files;
  }
  // Fallback FileList-compatible object for environments without DataTransfer (e.g. jsdom/SSR).
  const list: Record<number | string | symbol, unknown> = {
    length: files.length,
    item(index: number): File | null {
      return files[index] ?? null;
    },
    [Symbol.iterator]: function* () {
      for (const file of files) {
        yield file;
      }
    },
  };
  for (let i = 0; i < files.length; i++) {
    list[i] = files[i];
  }
  return list as unknown as FileList;
}

/**
 * Cross-browser native file picker primitive wrapping a detached `<input type="file">`
 * created via `DOCUMENT` (or an optional caller-supplied `HTMLInputElement`).
 *
 * Works across Chromium, Firefox, Safari, and mobile browsers without relying on the
 * Chromium-only File System Access API. Exposes reactive `files`, `open(localOptions?)`,
 * `reset()`, `onChange`, `onCancel`, and `stop()`, and cleans up automatically on destroy.
 *
 * SSR-safe: returns safe defaults and no-op controls on the server without touching the DOM.
 */
export function injectFileDialog(options?: FileDialogOptions): FileDialogRef {
  return assertInjector(injectFileDialog, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const filesSig = signal<FileList | null>(toFileList(options?.initialFiles));

    if (!isPlatformBrowser(platformId)) {
      return {
        files: filesSig.asReadonly(),
        open: () => {},
        reset: () => {},
        onChange: () => () => {},
        onCancel: () => () => {},
        stop: () => {},
      };
    }

    const doc = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);

    const defaultOptions: Required<Omit<FileDialogOpenOptions, 'capture'>> &
      Pick<FileDialogOpenOptions, 'capture'> = {
      multiple: options?.multiple ?? true,
      accept: options?.accept ?? '*',
      capture: options?.capture,
      reset: options?.reset ?? false,
      directory: options?.directory ?? false,
    };

    const changeListeners = new Set<(files: FileList | null) => void>();
    const cancelListeners = new Set<() => void>();

    let input: HTMLInputElement | null = options?.input ?? null;
    if (!input) {
      input = doc.createElement('input');
      input.type = 'file';
    }

    let stopped = false;

    const notifyChange = (nextFiles: FileList | null): void => {
      for (const listener of changeListeners) {
        listener(nextFiles);
      }
    };

    const handleChange = (event: Event): void => {
      const target = event.target as HTMLInputElement | null;
      const nextFiles = target?.files ?? null;
      filesSig.set(nextFiles);
      notifyChange(nextFiles);
    };

    const handleCancel = (): void => {
      for (const listener of cancelListeners) {
        listener();
      }
    };

    input.addEventListener('change', handleChange);
    input.addEventListener('cancel', handleCancel);

    const reset = (): void => {
      if (stopped) {
        return;
      }
      const hadFiles = filesSig() !== null || Boolean(input?.value);
      filesSig.set(null);
      if (input) {
        input.value = '';
      }
      if (hadFiles) {
        notifyChange(null);
      }
    };

    const open = (localOptions?: FileDialogOpenOptions): void => {
      if (stopped || !input) {
        return;
      }
      const merged = {
        ...defaultOptions,
        ...localOptions,
      };

      input.type = 'file';
      input.accept = merged.accept;
      input.multiple = merged.multiple;
      input.webkitdirectory = merged.directory;

      if (merged.capture !== undefined) {
        input.setAttribute('capture', merged.capture);
      } else {
        input.removeAttribute('capture');
      }

      if (merged.reset) {
        reset();
      }

      input.click();
    };

    const onChange = (listener: (files: FileList | null) => void): (() => void) => {
      if (stopped) {
        return () => {};
      }
      changeListeners.add(listener);
      return () => {
        changeListeners.delete(listener);
      };
    };

    const onCancel = (listener: () => void): (() => void) => {
      if (stopped) {
        return () => {};
      }
      cancelListeners.add(listener);
      return () => {
        cancelListeners.delete(listener);
      };
    };

    const stop = (): void => {
      if (stopped) {
        return;
      }
      stopped = true;
      if (input) {
        input.removeEventListener('change', handleChange);
        input.removeEventListener('cancel', handleCancel);
        input = null;
      }
      changeListeners.clear();
      cancelListeners.clear();
    };

    destroyRef.onDestroy(stop);

    return {
      files: filesSig.asReadonly(),
      open,
      reset,
      onChange,
      onCancel,
      stop,
    };
  });
}
