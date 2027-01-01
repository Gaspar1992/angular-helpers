// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import * as path from 'node:path';

describe('browser-web-apis 22.12.0 ng-update migration', () => {
  const migrationsPath = path.resolve(
    process.cwd(),
    'dist/browser-web-apis/schematics/migrations.json',
  );

  it('rewrites root barrel imports to their domain secondary entry points', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/browser-web-apis', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/feature.component.ts',
      `import {
  ClipboardService,
  injectResizeObserver,
  injectClickOutside,
  permissionGuard,
  GeolocationService,
  CameraService,
  WebSocketService,
  WebBluetoothService,
  PermissionsService,
  provideBrowserWebApis,
} from '@angular-helpers/browser-web-apis';

export const routes = [{ path: 'cam', canActivate: [permissionGuard('camera')] }];
export {
  ClipboardService,
  injectResizeObserver,
  injectClickOutside,
  GeolocationService,
  CameraService,
  WebSocketService,
  WebBluetoothService,
  PermissionsService,
  provideBrowserWebApis,
};
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-12-0', {}, tree);
    const updated = resultTree.readContent('src/app/feature.component.ts');

    expect(updated).toContain(
      "import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';",
    );
    expect(updated).toContain(
      "import { ClipboardService } from '@angular-helpers/browser-web-apis/clipboard';",
    );
    expect(updated).toContain(
      "import { injectResizeObserver } from '@angular-helpers/browser-web-apis/observers';",
    );
    expect(updated).toContain(
      "import { injectClickOutside } from '@angular-helpers/browser-web-apis/dom';",
    );
    expect(updated).toContain(
      "import { permissionGuard } from '@angular-helpers/browser-web-apis/router';",
    );
    expect(updated).toContain(
      "import { GeolocationService } from '@angular-helpers/browser-web-apis/sensors';",
    );
    expect(updated).toContain(
      "import { CameraService } from '@angular-helpers/browser-web-apis/media';",
    );
    expect(updated).toContain(
      "import { WebSocketService } from '@angular-helpers/browser-web-apis/realtime';",
    );
    expect(updated).toContain(
      "import { WebBluetoothService } from '@angular-helpers/browser-web-apis/hardware';",
    );
    expect(updated).toContain(
      "import { PermissionsService } from '@angular-helpers/browser-web-apis/common';",
    );
  });

  it('preserves type modifiers, aliases, and merges into existing secondary entry point imports idempotently', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/browser-web-apis', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/app.ts',
      `import { ResizeObserverService } from '@angular-helpers/browser-web-apis/observers';
import { injectResizeObserver as useResize, type ResizeRef } from '@angular-helpers/browser-web-apis';

export type Ref = ResizeRef;
export { ResizeObserverService, useResize };
`,
    );

    const firstRun = await runner.runSchematic('migration-v22-12-0', {}, tree);
    const firstContent = firstRun.readContent('src/app/app.ts');

    expect(firstContent).toContain(
      "import { ResizeObserverService, injectResizeObserver as useResize, type ResizeRef } from '@angular-helpers/browser-web-apis/observers';",
    );
    expect(firstContent).not.toContain("from '@angular-helpers/browser-web-apis';");

    const secondRun = await runner.runSchematic('migration-v22-12-0', {}, firstRun);
    expect(secondRun.readContent('src/app/app.ts')).toBe(firstContent);
  });

  it('routes all 12 storage, 25 system, and 5 clipboard symbols to their canonical entry points', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/browser-web-apis', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/split.ts',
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
} from '@angular-helpers/browser-web-apis';
`,
    );

    const afterV2212 = await runner.runSchematic('migration-v22-12-0', {}, tree);
    const content = afterV2212.readContent('src/app/split.ts');

    expect(content).not.toContain("from '@angular-helpers/browser-web-apis';");
    expect(content).toContain(
      "import { ClipboardService, CopyButtonDirective, injectClipboard, type ClipboardRef, provideClipboard } from '@angular-helpers/browser-web-apis/clipboard';",
    );
    expect(content).toContain(
      "import { FileSystemAccessService, type FileOpenOptions, type FileSaveOptions, StorageManagerService, type StorageQuotaEstimate, WebStorageService, type StorageOptions, type StorageEvent, type StorageNamespace, provideFileSystemAccess, provideStorageManager, provideWebStorage } from '@angular-helpers/browser-web-apis/storage';",
    );
    expect(content).toContain(
      "import { WebShareService, NotificationService, FullscreenService, VibrationService, type VibrationPattern, type VibrationPreset, WebLocksService, CompressionService, type CompressionFormat, VibrateFeedbackDirective, type VibrateFeedbackType, FullscreenFocusDirective, injectWebShare, type WebShareRef, type WebShareResult, injectNotifications, type NotificationsRef, injectFullscreen, type FullscreenRef, provideWebShare, provideNotifications, provideFullscreen, provideVibration, provideWebLocks, provideCompression } from '@angular-helpers/browser-web-apis/system';",
    );

    // Running migration-v22-12-0 again or chaining migration-v22-13-0 is a no-op
    const rerunV2212 = await runner.runSchematic('migration-v22-12-0', {}, afterV2212);
    expect(rerunV2212.readContent('src/app/split.ts')).toBe(content);

    const afterV2213 = await runner.runSchematic('migration-v22-13-0', {}, afterV2212);
    expect(afterV2213.readContent('src/app/split.ts')).toBe(content);
  });
});
