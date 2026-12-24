// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('browser-web-apis 22.12.0 ng-update migration', () => {
  const migrationsPath = path.resolve(
    process.cwd(),
    'dist/browser-web-apis/schematics/migrations.json',
  );

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/browser-web-apis run build:schematics', {
      stdio: 'inherit',
    });
  });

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
});
