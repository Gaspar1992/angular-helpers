import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, WINDOW } from '@angular-helpers/core';
import type { FileOpenOptions, FileSaveOptions } from '../services/file-system-access.service';

interface WindowWithFileSystem extends Window {
  showOpenFilePicker?: (options?: FileOpenOptions) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (options?: FileSaveOptions) => Promise<FileSystemFileHandle>;
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: string;
  }) => Promise<FileSystemDirectoryHandle>;
}

export interface FileSystemAccessRef {
  /** True when the File System Access API (`showOpenFilePicker`) is available. */
  readonly isSupported: Signal<boolean>;
  /** Most recently opened files, or an empty array. */
  readonly files: Signal<File[]>;
  /** True while a file/directory picker or save operation is in flight. */
  readonly busy: Signal<boolean>;
  /** Last error message from a failed operation (AbortError cancellations do not set error). */
  readonly error: Signal<string | null>;
  openFile(options?: FileOpenOptions): Promise<File[]>;
  saveFile(content: string | Blob, options?: FileSaveOptions): Promise<boolean>;
  openDirectory(options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: string;
  }): Promise<FileSystemDirectoryHandle | null>;
  readFileAsText(file: File): Promise<string>;
  readFileAsArrayBuffer(file: File): Promise<ArrayBuffer>;
}

/**
 * Signal-first injection primitive for the File System Access API.
 * SSR-safe: reports `isSupported() === false` on the server.
 */
export function injectFileSystemAccess(options?: InjectorOptions): FileSystemAccessRef {
  return assertInjector(injectFileSystemAccess, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const win = inject(WINDOW) as WindowWithFileSystem | null;
    const destroyRef = inject(DestroyRef);
    const isBrowser = isPlatformBrowser(platformId);

    const supported = isBrowser && Boolean(win && typeof win.showOpenFilePicker === 'function');

    const isSupported = signal<boolean>(supported);
    const files = signal<File[]>([]);
    const busy = signal<boolean>(false);
    const error = signal<string | null>(null);
    let disposed = false;

    destroyRef.onDestroy(() => {
      disposed = true;
    });

    const openFile = async (pickerOptions: FileOpenOptions = {}): Promise<File[]> => {
      if (!supported || !win?.showOpenFilePicker || disposed) {
        if (!disposed) error.set('File System Access API not supported in this browser');
        return [];
      }
      busy.set(true);
      error.set(null);
      try {
        const handles = await win.showOpenFilePicker(pickerOptions);
        const resolved = await Promise.all(handles.map((h) => h.getFile()));
        if (!disposed) {
          files.set(resolved);
        }
        return resolved;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return [];
        }
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'Error opening file');
        }
        return [];
      } finally {
        if (!disposed) busy.set(false);
      }
    };

    const saveFile = async (
      content: string | Blob,
      saveOptions: FileSaveOptions = {},
    ): Promise<boolean> => {
      if (!supported || !win?.showSaveFilePicker || disposed) {
        if (!disposed) error.set('showSaveFilePicker not supported in this browser');
        return false;
      }
      busy.set(true);
      error.set(null);
      try {
        const handle = await win.showSaveFilePicker(saveOptions);
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
        return true;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return false;
        }
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'Error saving file');
        }
        return false;
      } finally {
        if (!disposed) busy.set(false);
      }
    };

    const openDirectory = async (
      dirOptions: {
        id?: string;
        mode?: 'read' | 'readwrite';
        startIn?: string;
      } = {},
    ): Promise<FileSystemDirectoryHandle | null> => {
      if (!supported || !win?.showDirectoryPicker || disposed) {
        if (!disposed) error.set('showDirectoryPicker not supported in this browser');
        return null;
      }
      busy.set(true);
      error.set(null);
      try {
        return await win.showDirectoryPicker(dirOptions);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return null;
        }
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'Error opening directory');
        }
        return null;
      } finally {
        if (!disposed) busy.set(false);
      }
    };

    const readFileAsText = (file: File): Promise<string> => file.text();
    const readFileAsArrayBuffer = (file: File): Promise<ArrayBuffer> => file.arrayBuffer();

    return {
      isSupported: isSupported.asReadonly(),
      files: files.asReadonly(),
      busy: busy.asReadonly(),
      error: error.asReadonly(),
      openFile,
      saveFile,
      openDirectory,
      readFileAsText,
      readFileAsArrayBuffer,
    };
  });
}
