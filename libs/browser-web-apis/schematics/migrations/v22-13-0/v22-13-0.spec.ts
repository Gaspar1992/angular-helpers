// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import * as path from 'node:path';

describe('browser-web-apis 22.13.0 ng-update migration', () => {
  const migrationsPath = path.resolve(
    process.cwd(),
    'dist/browser-web-apis/schematics/migrations.json',
  );

  it('moves all 12 storage and 25 system imports from /clipboard while keeping the 5 canonical clipboard symbols', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/browser-web-apis', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/feature.component.ts',
      `import {
  ClipboardService,
  CopyButtonDirective,
  injectClipboard,
  type ClipboardRef,
  provideClipboard,
  FileSystemAccessService,
  type FileOpenOptions,
  type FileSaveOptions,
  StorageManagerService,
  type StorageQuotaEstimate,
  WebStorageService,
  type StorageOptions,
  type StorageEvent,
  type StorageNamespace,
  provideFileSystemAccess,
  provideStorageManager,
  provideWebStorage,
  WebShareService,
  NotificationService,
  FullscreenService,
  VibrationService,
  type VibrationPattern,
  type VibrationPreset,
  WebLocksService,
  CompressionService,
  type CompressionFormat,
  VibrateFeedbackDirective,
  type VibrateFeedbackType,
  FullscreenFocusDirective,
  injectWebShare,
  type WebShareRef,
  type WebShareResult,
  injectNotifications,
  type NotificationsRef,
  injectFullscreen,
  type FullscreenRef,
  provideWebShare,
  provideNotifications,
  provideFullscreen,
  provideVibration,
  provideWebLocks,
  provideCompression,
} from '@angular-helpers/browser-web-apis/clipboard';
`,
    );

    const firstRun = await runner.runSchematic('migration-v22-13-0', {}, tree);
    const updated = firstRun.readContent('src/app/feature.component.ts');

    expect(updated).toContain(
      "import { ClipboardService, CopyButtonDirective, injectClipboard, type ClipboardRef, provideClipboard } from '@angular-helpers/browser-web-apis/clipboard';",
    );
    expect(updated).toContain(
      "import { FileSystemAccessService, type FileOpenOptions, type FileSaveOptions, StorageManagerService, type StorageQuotaEstimate, WebStorageService, type StorageOptions, type StorageEvent, type StorageNamespace, provideFileSystemAccess, provideStorageManager, provideWebStorage } from '@angular-helpers/browser-web-apis/storage';",
    );
    expect(updated).toContain(
      "import { WebShareService, NotificationService, FullscreenService, VibrationService, type VibrationPattern, type VibrationPreset, WebLocksService, CompressionService, type CompressionFormat, VibrateFeedbackDirective, type VibrateFeedbackType, FullscreenFocusDirective, injectWebShare, type WebShareRef, type WebShareResult, injectNotifications, type NotificationsRef, injectFullscreen, type FullscreenRef, provideWebShare, provideNotifications, provideFullscreen, provideVibration, provideWebLocks, provideCompression } from '@angular-helpers/browser-web-apis/system';",
    );

    const secondRun = await runner.runSchematic('migration-v22-13-0', {}, firstRun);
    expect(secondRun.readContent('src/app/feature.component.ts')).toBe(updated);
  });

  it('preserves aliases, type modifiers, and merges into existing /storage and /system imports idempotently', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/browser-web-apis', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/app.ts',
      `import { StorageManagerService } from '@angular-helpers/browser-web-apis/storage';
import { FullscreenService } from '@angular-helpers/browser-web-apis/system';
import {
  WebStorageService as Store,
  type StorageOptions,
  injectNotifications as useAlerts,
  type NotificationsRef,
} from '@angular-helpers/browser-web-apis/clipboard';
import type { FileOpenOptions, VibrationPattern, ClipboardRef } from '@angular-helpers/browser-web-apis/clipboard';

export type Opts = StorageOptions;
export type OpenOpts = FileOpenOptions;
export type Pattern = VibrationPattern;
export type ClipRef = ClipboardRef;
export type NotifRef = NotificationsRef;
export { StorageManagerService, FullscreenService, Store, useAlerts };
`,
    );

    const firstRun = await runner.runSchematic('migration-v22-13-0', {}, tree);
    const firstContent = firstRun.readContent('src/app/app.ts');

    expect(firstContent).toContain(
      "import { StorageManagerService, WebStorageService as Store, type StorageOptions, type FileOpenOptions } from '@angular-helpers/browser-web-apis/storage';",
    );
    expect(firstContent).toContain(
      "import { FullscreenService, injectNotifications as useAlerts, type NotificationsRef, type VibrationPattern } from '@angular-helpers/browser-web-apis/system';",
    );
    expect(firstContent).toContain(
      "import type { ClipboardRef } from '@angular-helpers/browser-web-apis/clipboard';",
    );
    expect(
      firstContent.match(/from '@angular-helpers\/browser-web-apis\/clipboard'/g),
    ).toHaveLength(1);

    const secondRun = await runner.runSchematic('migration-v22-13-0', {}, firstRun);
    expect(secondRun.readContent('src/app/app.ts')).toBe(firstContent);
  });

  it('removes /clipboard import completely when all imported symbols relocate and leaves canonical-only files untouched', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/browser-web-apis', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/storage-only.ts',
      `import { WebStorageService, provideWebStorage } from '@angular-helpers/browser-web-apis/clipboard';

export { WebStorageService, provideWebStorage };
`,
    );
    const canonicalOnly = `import { ClipboardService, injectClipboard } from '@angular-helpers/browser-web-apis/clipboard';

export { ClipboardService, injectClipboard };
`;
    tree.create('src/app/clipboard-only.ts', canonicalOnly);

    const firstRun = await runner.runSchematic('migration-v22-13-0', {}, tree);
    const storageOnly = firstRun.readContent('src/app/storage-only.ts');

    expect(storageOnly).toContain(
      "import { WebStorageService, provideWebStorage } from '@angular-helpers/browser-web-apis/storage';",
    );
    expect(storageOnly).not.toContain('@angular-helpers/browser-web-apis/clipboard');
    expect(firstRun.readContent('src/app/clipboard-only.ts')).toBe(canonicalOnly);

    const secondRun = await runner.runSchematic('migration-v22-13-0', {}, firstRun);
    expect(secondRun.readContent('src/app/storage-only.ts')).toBe(storageOnly);
    expect(secondRun.readContent('src/app/clipboard-only.ts')).toBe(canonicalOnly);
  });
});
