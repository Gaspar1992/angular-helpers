import type { ServiceDoc } from '../../models/doc-meta.model';

export const BROWSER_WEB_APIS_STORAGE_IO_SERVICES: ServiceDoc[] = [
  {
    id: 'battery',
    name: 'BatteryService',
    symbolKind: 'service',
    description:
      'Provides access to the Battery Status API, allowing you to monitor device battery level, charging state, and receive reactive updates via Observables.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/sensors',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    related: ['inject-battery-resource', 'browser-capability'],
    notes: [
      'Call initialize() before any other method.',
      'Battery API is not available in Safari.',
    ],
    category: 'storage-io',
    methods: [
      {
        name: 'initialize',
        signature: 'initialize(): Promise<BatteryInfo>',
        description:
          'Initializes the Battery Status API manager and resolves with the initial BatteryInfo snapshot.',
        returns: 'Promise<BatteryInfo>',
      },
      {
        name: 'getBatteryInfo',
        signature: 'getBatteryInfo(): BatteryInfo',
        description:
          'Returns the latest cached BatteryInfo snapshot (charging state, level, and charge/discharge times).',
        returns: 'BatteryInfo',
      },
      {
        name: 'watchBatteryInfo',
        signature: 'watchBatteryInfo(): Observable<BatteryInfo>',
        description:
          'Returns an Observable that emits updated BatteryInfo whenever battery status or level changes.',
        returns: 'Observable<BatteryInfo>',
      },
      {
        name: 'getNativeBatteryManager',
        signature: 'getNativeBatteryManager(): BatteryManager',
        description: 'Returns the underlying native BatteryManager instance after initialization.',
        returns: 'BatteryManager',
      },
      {
        name: 'isCharging',
        signature: 'isCharging(): boolean',
        description: 'Returns whether the device battery is currently charging.',
        returns: 'boolean',
      },
      {
        name: 'getLevel',
        signature: 'getLevel(): number',
        description: 'Returns the current battery charge level as a number between 0 and 1.',
        returns: 'number',
      },
      {
        name: 'getChargingTime',
        signature: 'getChargingTime(): number',
        description:
          'Returns the remaining time in seconds until the battery is fully charged, or Infinity if not charging.',
        returns: 'number',
      },
      {
        name: 'getDischargingTime',
        signature: 'getDischargingTime(): number',
        description:
          'Returns the remaining time in seconds until the battery is completely discharged, or Infinity if charging.',
        returns: 'number',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { BatteryService, type BatteryInfo } from '@angular-helpers/browser-web-apis/sensors';

@Component({
  selector: 'app-battery-demo',
  providers: [BatteryService],
  template: \`<section><h2>BatteryService</h2></section>\`,
})
export class BatteryComponent {
  private battery = inject(BatteryService);
  info = signal<BatteryInfo | null>(null);

  async ngOnInit() {
    const info = await this.battery.initialize();
    this.info.set(info);

    this.battery.watchBatteryInfo().subscribe(updated => {
      this.info.set(updated);
    });
  }
}`,
    fnVersion: {
      name: 'injectBattery',
      importPath: '@angular-helpers/browser-web-apis/sensors',
      returnType: 'BatteryRef',
      description:
        'Provides reactive battery status via signals. Automatically initializes and watches battery changes with cleanup on destroy.',
      fields: [
        {
          name: 'info',
          type: 'Signal<BatteryInfo | null>',
          description: 'Current battery info (level, charging state, times).',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error from battery API.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when Battery API is available.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectBattery } from '@angular-helpers/browser-web-apis/sensors';

@Component({
  selector: 'app-battery-fn-demo',
  template: \`<p>{{ battery.info()?.level }}% {{ battery.info()?.charging ? '⚡' : '' }}</p>\`,
})
export class BatteryComponent {
  protected battery = injectBattery();

}`,
    },
  },
  {
    id: 'inject-battery-resource',
    name: 'injectBatteryResource',
    symbolKind: 'function',
    description:
      'Provides a reactive Angular Resource (rxResource) for monitoring device battery level, charging state, and times.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/sensors',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: ['Battery API is not available in Safari.'],
    category: 'storage-io',
    methods: [],
    fnVersion: {
      name: 'injectBatteryResource',
      importPath: '@angular-helpers/browser-web-apis/sensors',
      returnType: 'BatteryResourceRef',
      description:
        'Provides a reactive Angular Resource (rxResource) for monitoring device battery.',
      fields: [
        {
          name: 'resource',
          type: 'ResourceRef<BatteryInfo | null>',
          description: 'The reactive Angular ResourceRef.',
        },
        {
          name: 'info',
          type: 'Signal<BatteryInfo | null | undefined>',
          description: 'Current battery info shortcut.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when Battery API is available.',
        },
        {
          name: 'refresh',
          type: '() => void',
          description: 'Triggers a manual reload of the resource.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectBatteryResource } from '@angular-helpers/browser-web-apis/sensors';

@Component({
  selector: 'app-battery-resource-fn-demo',
  template: \`
    <p>Level: {{ battery.value()?.level ?? 'loading' }}</p>
    <button (click)="battery.refresh()">Refresh</button>
  \`,
})
export class BatteryResourceFnDemoComponent {
  protected readonly battery = injectBatteryResource();
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectBatteryResource } from '@angular-helpers/browser-web-apis/sensors';

@Component({
  selector: 'app-battery-resource',
  template: \`
    @if (battery.resource.isLoading()) {
      <span>Checking battery...</span>
    } @else if (battery.resource.hasValue()) {
      <span>Level: {{ battery.resource.value()?.level! * 100 }}%</span>
      <span>Charging: {{ battery.resource.value()?.charging ? 'Yes' : 'No' }}</span>
    }
  \`
})
export class BatteryResourceComponent {
  battery = injectBatteryResource();
}`,
  },
  {
    id: 'clipboard',
    name: 'ClipboardService',
    symbolKind: 'service',
    description:
      'Provides a type-safe wrapper around the Clipboard API for reading from and writing to the system clipboard, with automatic permission verification.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/clipboard',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    related: ['security/sensitive-clipboard', 'permissions'],
    notes: [
      'Requires clipboard-read / clipboard-write permissions.',
      'Must be called from a user gesture context.',
    ],
    category: 'storage-io',
    methods: [
      {
        name: 'writeText',
        signature: 'writeText(text: string, options?: ClipboardWriteOptions): Promise<void>',
        description: 'Writes the provided text string to the system clipboard.',
        returns: 'Promise<void>',
      },
      {
        name: 'readText',
        signature: 'readText(): Promise<string>',
        description:
          'Reads and resolves with the current plain-text content from the system clipboard.',
        returns: 'Promise<string>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { ClipboardService } from '@angular-helpers/browser-web-apis/clipboard';

@Component({
  selector: 'app-clipboard-demo',
  providers: [ClipboardService],
  template: \`<section><h2>ClipboardService</h2></section>\`,
})
export class ClipboardComponent {
  private clipboard = inject(ClipboardService);

  async copy(text: string) {
    await this.clipboard.writeText(text);
  }

  async paste() {
    const text = await this.clipboard.readText();
    console.log('Pasted:', text);
  }
}`,
    fnVersion: {
      name: 'injectClipboard',
      importPath: '@angular-helpers/browser-web-apis/clipboard',
      returnType: 'ClipboardRef',
      description: `Provides reactive clipboard access via signals. Accepts optional \`ClipboardOptions\` (\`copiedDuring\` ms reset timer defaulting to \`1500\`, \`legacy\` execCommand fallback defaulting to \`false\`, \`read\` copy/cut document listener defaulting to \`false\`, and \`injector\`). Tracks \`text\`, \`copied\`, \`error\`, \`busy\`, and \`isSupported\` without manual subscription management.`,
      fields: [
        {
          name: 'text',
          type: 'Signal<string | null>',
          description: 'Last text successfully read from or written to the clipboard, or null.',
        },
        {
          name: 'copied',
          type: 'Signal<boolean>',
          description:
            'True right after writeText() succeeds, automatically resetting to false after copiedDuring ms (default 1500).',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error message from read/write attempt, or null.',
        },
        {
          name: 'busy',
          type: 'Signal<boolean>',
          description: 'True when a read/write operation is in progress.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description:
            'True when Clipboard API (or legacy fallback in a browser) is available in the current environment.',
        },
        {
          name: 'writeText',
          type: '(value: string) => Promise<boolean>',
          description: 'Copies text to the clipboard and triggers the copied feedback timer.',
        },
        {
          name: 'readText',
          type: '() => Promise<string | null>',
          description: 'Reads plain text from the clipboard and updates the text signal.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectClipboard, type ClipboardOptions } from '@angular-helpers/browser-web-apis/clipboard';

@Component({
  selector: 'app-copy-snippet',
  template: \`
    <button (click)="copyValue('npm i @angular-helpers/browser-web-apis')">
      @if (cb.copied()) {
        Copied!
      } @else if (cb.busy()) {
        Copying...
      } @else {
        Copy
      }
    </button>
  \`,
})
export class CopySnippetComponent {
  private readonly options: ClipboardOptions = {
    copiedDuring: 2000,
    legacy: true,
    read: true,
  };

  protected readonly cb = injectClipboard(this.options);

  async copyValue(value: string) {
    await this.cb.writeText(value);
  }
}`,
    },
  },
  {
    id: 'copy-button-directive',
    name: 'CopyButtonDirective',
    symbolKind: 'directive',
    apiName: '[copyButton]',
    description: `Standalone directive (\`[copyButton]\`, \`exportAs: "copyButton"\`) that copies text on click, toggles a reactive \`copied()\` signal and \`[data-copied="true"]\` host attribute for \`copiedDuring\` ms, supports optional legacy fallback, and announces copy results to screen readers via \`LiveAnnouncerService\`.`,
    scope: 'component',
    importPath: '@angular-helpers/browser-web-apis/clipboard',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓ (legacy fallback supported)',
    category: 'storage-io',
    notes: [
      'Imported from @angular-helpers/browser-web-apis or @angular-helpers/browser-web-apis/clipboard.',
      'Selector: [copyButton], exportAs: "copyButton". Sets host attribute [attr.data-copied]="true" while copied() is true.',
      'Announces copySuccessMessage or copyErrorMessage via LiveAnnouncerService for accessible feedback.',
      'SSR safe: click handler is a no-op outside browser environments and cleans up reset timers via DestroyRef.',
    ],
    inputs: [
      {
        name: 'copyText',
        type: 'string',
        defaultValue: "''",
        description: 'Plain text string written to the clipboard when the host element is clicked.',
      },
      {
        name: 'copySuccessMessage',
        type: 'string',
        defaultValue: "'Copied to clipboard'",
        description: 'Message announced via LiveAnnouncerService when copying succeeds.',
      },
      {
        name: 'copyErrorMessage',
        type: 'string',
        defaultValue: "'Failed to copy to clipboard'",
        description: 'Message announced via LiveAnnouncerService when copying fails.',
      },
      {
        name: 'copiedDuring',
        type: 'number',
        defaultValue: '1500',
        description: 'Duration in milliseconds before copied() resets to false.',
      },
      {
        name: 'legacy',
        type: 'boolean',
        defaultValue: 'false',
        description:
          'Enable document.execCommand("copy") fallback when navigator.clipboard is unavailable.',
      },
    ],
    outputs: [
      {
        name: 'copiedChange',
        type: 'boolean',
        description:
          'Emits true immediately after copying succeeds and false when the copiedDuring timer expires.',
      },
    ],
    methods: [
      {
        name: 'copied',
        signature: 'readonly copied: Signal<boolean>',
        description: 'Readonly signal indicating whether the copy action recently succeeded.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'onClick',
        signature: 'onClick(): Promise<void>',
        description:
          'Host click handler that copies copyText(), updates copied(), emits copiedChange, and announces status.',
        returns: 'Promise<void>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { CopyButtonDirective } from '@angular-helpers/browser-web-apis/clipboard';

@Component({
  selector: 'app-install-badge',
  imports: [CopyButtonDirective],
  template: \`
    <button
      type="button"
      copyButton
      #copyBtn="copyButton"
      [copyText]="installCommand"
      [copiedDuring]="2000"
      [legacy]="true"
      copySuccessMessage="Install command copied"
      (copiedChange)="onCopiedChange($event)"
    >
      {{ copyBtn.copied() ? 'Copied!' : 'Copy command' }}
    </button>
  \`,
})
export class InstallBadgeComponent {
  readonly installCommand = 'pnpm add @angular-helpers/browser-web-apis';

  onCopiedChange(copied: boolean): void {
    console.log('Copied state:', copied);
  }
}`,
  },
  {
    id: 'web-storage',
    name: 'WebStorageService',
    symbolKind: 'service',
    description: `Type-safe wrapper for localStorage and sessionStorage with unified \`local\` and \`session\` namespaces, JSON serialization, optional key prefixing, and reactive change detection via Observables.`,
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/storage',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      `Use \`storage.local\` and \`storage.session\` namespaces for all read, write, watch, and clear operations.`,
      'SecurityError-safe in Safari private mode and sandboxed iframes.',
      'Values are auto-serialized with JSON.stringify.',
    ],
    category: 'storage-io',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description: 'Returns true if either local or session storage is usable.',
        returns: 'boolean',
      },
      {
        name: 'getStorageEvents',
        signature: 'getStorageEvents(): Observable<StorageEvent>',
        description: 'Stream of every storage mutation observed in this tab or other tabs.',
        returns: 'Observable<StorageEvent>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { WebStorageService } from '@angular-helpers/browser-web-apis/storage';

@Component({
  selector: 'app-web-storage-demo',
  providers: [WebStorageService],
  template: \`<section><h2>WebStorageService</h2></section>\`,
})
export class PreferencesComponent {
  private storage = inject(WebStorageService);

  saveTheme(theme: string) {
    this.storage.local.set('theme', theme, { prefix: 'app' });
  }

  loadTheme(): string {
    return this.storage.local.get<string>('theme', 'light', { prefix: 'app' }) ?? 'light';
  }

  saveDraft(draft: string) {
    this.storage.session.set('draft', draft, { prefix: 'app' });
  }
}`,
    fnVersion: {
      name: 'injectWebStorage',
      importPath: '@angular-helpers/browser-web-apis/storage',
      returnType: 'WebStorageRef',
      description: `Signal-first, SSR-safe wrapper around \`localStorage\` or \`sessionStorage\`. Tracks \`isSupported\` and \`lastEvent\` signals, listens to cross-tab \`storage\` events with automatic \`DestroyRef\` cleanup, and degrades gracefully on \`SecurityError\`.`,
      fields: [
        {
          name: 'area',
          type: 'StorageArea',
          description: `Target storage area (\`'localStorage'\` or \`'sessionStorage'\`).`,
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when the target Web Storage area is available and writable.',
        },
        {
          name: 'lastEvent',
          type: 'Signal<StorageEvent | null>',
          description: 'Most recent mutation observed in this tab or via cross-tab storage events.',
        },
        {
          name: 'set',
          type: '<T>(key: string, value: T, opts?: StorageOptions) => boolean',
          description: 'Serializes and stores a value under the key.',
        },
        {
          name: 'get',
          type: '<T>(key: string, defaultValue?: T | null, opts?: StorageOptions) => T | null',
          description: 'Reads and deserializes a stored value.',
        },
        {
          name: 'remove',
          type: '(key: string, opts?: StorageOptions) => boolean',
          description: 'Removes a key from storage.',
        },
        {
          name: 'clear',
          type: '(opts?: StorageOptions) => boolean',
          description: 'Clears all keys (or keys matching the configured prefix).',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectWebStorage } from '@angular-helpers/browser-web-apis/storage';

@Component({
  selector: 'app-theme-storage',
  template: \`
    <button (click)="saveTheme('dark')">Dark</button>
    <p>Supported: {{ storage.isSupported() }}</p>
  \`,
})
export class ThemeStorageComponent {
  protected readonly storage = injectWebStorage({ prefix: 'app:' });

  saveTheme(theme: string): void {
    this.storage.set('theme', theme);
  }
}`,
    },
  },
  {
    id: 'file-system-access',
    name: 'FileSystemAccessService',
    symbolKind: 'service',
    description:
      'Provides access to the File System Access API for opening and saving files via the native OS picker. Supports single/multiple file selection, save dialogs, and directory access.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/storage',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✗ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Only available in Chromium-based browsers.',
      'Requires a secure context (HTTPS).',
      'Returns empty array / null when the user cancels (AbortError).',
    ],
    category: 'storage-io',
    methods: [
      {
        name: 'openFile',
        signature: 'openFile(options: FileOpenOptions): Promise<File[]>',
        description:
          'Opens a native file picker dialog and resolves with the selected File[] list.',
        returns: 'Promise<File[]>',
      },
      {
        name: 'saveFile',
        signature: 'saveFile(content: string | Blob, options: FileSaveOptions): Promise<void>',
        description:
          'Opens a native save-file picker dialog and writes the given string or Blob content to disk.',
        returns: 'Promise<void>',
      },
      {
        name: 'openDirectory',
        signature: `openDirectory(options: {
      id?: string;
      mode?: 'read' | 'readwrite';
      startIn?: string;
    }): Promise<FileSystemDirectoryHandle | null>`,
        description:
          'Opens a native directory picker dialog and resolves with a FileSystemDirectoryHandle, or null if cancelled.',
        returns: 'Promise<FileSystemDirectoryHandle | null>',
      },
      {
        name: 'readFileAsText',
        signature: 'readFileAsText(file: File): Promise<string>',
        description: 'Reads the contents of a File object and resolves with its UTF-8 text string.',
        returns: 'Promise<string>',
      },
      {
        name: 'readFileAsArrayBuffer',
        signature: 'readFileAsArrayBuffer(file: File): Promise<ArrayBuffer>',
        description: 'Reads the contents of a File object and resolves with its raw ArrayBuffer.',
        returns: 'Promise<ArrayBuffer>',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { FileSystemAccessService } from '@angular-helpers/browser-web-apis/storage';

@Component({
  selector: 'app-file-system-access-demo',
  providers: [FileSystemAccessService],
  template: \`<section><h2>FileSystemAccessService</h2></section>\`,
})
export class FileEditorComponent {
  private fs = inject(FileSystemAccessService);
  content = signal('');

  async openFile() {
    const files = await this.fs.openFile({
      types: [{ description: 'Text', accept: { 'text/plain': ['.txt'] } }],
    });
    if (files.length) {
      this.content.set(await files[0].text());
    }
  }

  async saveFile() {
    await this.fs.saveFile(this.content(), { suggestedName: 'document.txt' });
  }
}`,
    fnVersion: {
      name: 'injectFileSystemAccess',
      importPath: '@angular-helpers/browser-web-apis/storage',
      returnType: 'FileSystemAccessRef',
      description: `Signal-first, SSR-safe wrapper for the File System Access API (\`showOpenFilePicker\`, \`showSaveFilePicker\`, \`showDirectoryPicker\`). Tracks \`isSupported\`, \`files\`, \`busy\`, and \`error\` signals while ignoring user cancellations (\`AbortError\`).`,
      fields: [
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: `True when \`showOpenFilePicker\` is available in the current browser.`,
        },
        {
          name: 'files',
          type: 'Signal<File[]>',
          description: `Most recently selected files from \`openFile()\`.`,
        },
        {
          name: 'busy',
          type: 'Signal<boolean>',
          description: 'True while a picker or save operation is in progress.',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error message from a failed file system operation, or null.',
        },
        {
          name: 'openFile',
          type: '(options?: FileOpenOptions) => Promise<File[]>',
          description: `Opens the native file picker and updates the \`files\` signal.`,
        },
        {
          name: 'saveFile',
          type: '(content: string | Blob, options?: FileSaveOptions) => Promise<boolean>',
          description: 'Opens the native save-file dialog and writes content to disk.',
        },
        {
          name: 'openDirectory',
          type: '(options?: { id?: string; mode?: "read" | "readwrite"; startIn?: string }) => Promise<FileSystemDirectoryHandle | null>',
          description: 'Opens the native directory picker.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectFileSystemAccess } from '@angular-helpers/browser-web-apis/storage';

@Component({
  selector: 'app-file-picker',
  template: \`
    <button (click)="pick()" [disabled]="!fs.isSupported() || fs.busy()">Open File</button>
    <p>Opened: {{ fs.files().length }}</p>
  \`,
})
export class FilePickerComponent {
  protected readonly fs = injectFileSystemAccess();

  async pick(): Promise<void> {
    await this.fs.openFile({ multiple: true });
  }
}`,
    },
  },
  {
    id: 'storage-manager',
    name: 'StorageManagerService',
    symbolKind: 'service',
    apiName: 'Storage Manager',
    description:
      'Provides access to the Storage Manager API for checking storage quotas and requesting persistent storage that is protected from automatic eviction.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/storage',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Storage quota estimates are best-effort and may vary between browsers.',
      'Persistent storage requires user permission in some browsers.',
    ],
    category: 'storage-io',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description: 'Returns true when the Storage Manager API (navigator.storage) is available.',
        returns: 'boolean',
      },
      {
        name: 'estimate',
        signature: 'estimate(): Promise<StorageQuotaEstimate>',
        description:
          "Resolves with the origin's storage usage and quota estimate (StorageQuotaEstimate).",
        returns: 'Promise<StorageQuotaEstimate>',
      },
      {
        name: 'persist',
        signature: 'persist(): Promise<boolean>',
        description:
          'Requests persistent storage for the origin so data is not evicted under storage pressure.',
        returns: 'Promise<boolean>',
      },
      {
        name: 'persisted',
        signature: 'persisted(): Promise<boolean>',
        description: 'Checks whether the origin has already been granted persistent storage.',
        returns: 'Promise<boolean>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { StorageManagerService } from '@angular-helpers/browser-web-apis/storage';

@Component({
  selector: 'app-storage-manager-demo',
  providers: [StorageManagerService],
  template: \`<section><h2>StorageManagerService</h2></section>\`,
})
export class StorageComponent {
  private storage = inject(StorageManagerService);

  async checkStorage() {
    const estimate = await this.storage.estimate();
    console.log('Using', estimate.usage, 'of', estimate.quota, 'bytes');
  }

  async requestPersistence() {
    const persisted = await this.storage.persist();
    if (persisted) console.log('Storage is now persistent');
  }
}`,
    fnVersion: {
      name: 'injectStorageManager',
      importPath: '@angular-helpers/browser-web-apis/storage',
      returnType: 'StorageManagerRef',
      description: `Signal-first, SSR-safe wrapper for the StorageManager API (\`navigator.storage\`). Tracks \`isSupported\`, \`estimate\`, \`isPersisted\`, \`busy\`, and \`error\` signals.`,
      fields: [
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: `True when \`navigator.storage.estimate\` is available.`,
        },
        {
          name: 'estimate',
          type: 'Signal<StorageQuotaEstimate | null>',
          description: 'Most recent usage/quota estimate, or null before refresh.',
        },
        {
          name: 'isPersisted',
          type: 'Signal<boolean | null>',
          description: 'Current persistence status, or null before checking.',
        },
        {
          name: 'busy',
          type: 'Signal<boolean>',
          description: 'True while an estimate or persistence request is in flight.',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error message from a failed operation, or null.',
        },
        {
          name: 'refresh',
          type: '() => Promise<StorageQuotaEstimate | null>',
          description: `Fetches a fresh quota estimate and updates \`estimate()\`.`,
        },
        {
          name: 'persist',
          type: '() => Promise<boolean>',
          description: 'Requests persistent storage for the origin.',
        },
        {
          name: 'checkPersisted',
          type: '() => Promise<boolean>',
          description: 'Checks whether storage is already persistent.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectStorageManager } from '@angular-helpers/browser-web-apis/storage';

@Component({
  selector: 'app-storage-quota',
  template: \`
    <button (click)="sm.refresh()" [disabled]="!sm.isSupported() || sm.busy()">Check Quota</button>
    @if (sm.estimate(); as est) {
      <p>Used: {{ est.usage }} / {{ est.quota }} bytes</p>
    }
  \`,
})
export class StorageQuotaComponent {
  protected readonly sm = injectStorageManager();
}`,
    },
  },
  {
    id: 'compression',
    name: 'CompressionService',
    symbolKind: 'service',
    apiName: 'Compression Streams',
    description:
      'Wraps the Compression Streams API for gzip/deflate compression and decompression of Uint8Array data. Useful for reducing transfer sizes or storing compressed data locally.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/system',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Safari does not support Compression Streams API as of 2024.',
      'Always use try/catch when compressing/decompressing.',
    ],
    category: 'storage-io',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when CompressionStream and DecompressionStream are available in the browser.',
        returns: 'boolean',
      },
      {
        name: 'compress',
        signature:
          'compress(data: Uint8Array | ArrayBuffer, format: CompressionFormat): Promise<Uint8Array>',
        description: `Compress a \`Uint8Array\`/\`ArrayBuffer\` using the given format.`,
        returns: 'Promise<Uint8Array>',
      },
      {
        name: 'decompress',
        signature:
          'decompress(data: Uint8Array | ArrayBuffer, format: CompressionFormat): Promise<Uint8Array>',
        description: `Decompress a \`Uint8Array\`/\`ArrayBuffer\` using the given format.`,
        returns: 'Promise<Uint8Array>',
      },
      {
        name: 'compressString',
        signature: 'compressString(value: string, format: CompressionFormat): Promise<Uint8Array>',
        description: 'Convenience: compress a UTF-8 string and return the compressed bytes.',
        returns: 'Promise<Uint8Array>',
      },
      {
        name: 'decompressString',
        signature:
          'decompressString(data: Uint8Array | ArrayBuffer, format: CompressionFormat): Promise<string>',
        description: 'Convenience: decompress bytes into a UTF-8 string.',
        returns: 'Promise<string>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { CompressionService } from '@angular-helpers/browser-web-apis/system';

@Component({
  selector: 'app-compression-demo',
  providers: [CompressionService],
  template: \`<section><h2>CompressionService</h2></section>\`,
})
export class CompressionComponent {
  private compression = inject(CompressionService);

  async compressJson(data: unknown): Promise<Uint8Array> {
    const json = JSON.stringify(data);
    return await this.compression.compressString(json, 'gzip');
  }

  async decompressToJson(compressed: Uint8Array): Promise<unknown> {
    const json = await this.compression.decompressString(compressed, 'gzip');
    return JSON.parse(json);
  }
}`,
    fnVersion: {
      name: 'injectCompression',
      importPath: '@angular-helpers/browser-web-apis/system',
      returnType: 'CompressionRef',
      description: `Signal-first, SSR-safe wrapper for the Compression Streams API (\`CompressionStream\` / \`DecompressionStream\`). Tracks \`isSupported\`, \`busy\`, and \`error\` signals with byte and string helpers.`,
      fields: [
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: `True when \`CompressionStream\` and \`DecompressionStream\` are available.`,
        },
        {
          name: 'busy',
          type: 'Signal<boolean>',
          description: 'True while a compress or decompress stream is running.',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error message from a failed stream operation, or null.',
        },
        {
          name: 'compress',
          type: '(data: Uint8Array | ArrayBuffer, format?: CompressionFormat) => Promise<Uint8Array>',
          description: 'Compresses raw bytes using gzip, deflate, or deflate-raw.',
        },
        {
          name: 'decompress',
          type: '(data: Uint8Array | ArrayBuffer, format?: CompressionFormat) => Promise<Uint8Array>',
          description: 'Decompresses raw bytes.',
        },
        {
          name: 'compressString',
          type: '(value: string, format?: CompressionFormat) => Promise<Uint8Array>',
          description: 'Compresses a UTF-8 string into bytes.',
        },
        {
          name: 'decompressString',
          type: '(data: Uint8Array | ArrayBuffer, format?: CompressionFormat) => Promise<string>',
          description: 'Decompresses bytes back into a UTF-8 string.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectCompression } from '@angular-helpers/browser-web-apis/system';

@Component({
  selector: 'app-compressor',
  template: \`
    <button (click)="run()" [disabled]="!cmp.isSupported() || cmp.busy()">Compress</button>
  \`,
})
export class CompressorComponent {
  protected readonly cmp = injectCompression();

  async run(): Promise<void> {
    const bytes = await this.cmp.compressString('hello angular', 'gzip');
    await this.cmp.decompressString(bytes, 'gzip');
  }
}`,
    },
  },
];
