// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('browser-web-apis 22.11.0 ng-update migration', () => {
  const migrationsPath = path.resolve(
    process.cwd(),
    'dist/browser-web-apis/schematics/migrations.json',
  );

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/browser-web-apis run build:schematics', {
      stdio: 'inherit',
    });
  });

  it('rewrites all 14 WebStorageService wrapper calls to storage.local and storage.session namespaces', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/browser-web-apis', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/storage-demo.component.ts',
      `import { Component, inject } from '@angular/core';
import { WebStorageService } from '@angular-helpers/browser-web-apis';

@Component({ selector: 'app-demo', template: '' })
export class StorageDemoComponent {
  private readonly storage = inject(WebStorageService);

  runAll(): void {
    this.storage.setLocalStorage('k', { a: 1 });
    this.storage.getLocalStorage<{ a: number }>('k');
    this.storage.removeLocalStorage('k');
    this.storage.clearLocalStorage();
    this.storage.getLocalStorageSize();
    this.storage.watchLocalStorage('k');
    this.storage.getNativeLocalStorage();

    this.storage.setSessionStorage('s', 'val');
    this.storage.getSessionStorage<string>('s');
    this.storage.removeSessionStorage('s');
    this.storage.clearSessionStorage();
    this.storage.getSessionStorageSize();
    this.storage.watchSessionStorage('s');
    this.storage.getNativeSessionStorage();

    this.storage.isSupported();
    this.storage.getStorageEvents();
  }
}
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-11-0', {}, tree);
    const updated = resultTree.readContent('src/app/storage-demo.component.ts');

    expect(updated).toContain("this.storage.local.set('k', { a: 1 });");
    expect(updated).toContain("this.storage.local.get<{ a: number }>('k');");
    expect(updated).toContain("this.storage.local.remove('k');");
    expect(updated).toContain('this.storage.local.clear();');
    expect(updated).toContain('this.storage.local.size();');
    expect(updated).toContain("this.storage.local.watch('k');");
    expect(updated).toContain('this.storage.local.native();');

    expect(updated).toContain("this.storage.session.set('s', 'val');");
    expect(updated).toContain("this.storage.session.get<string>('s');");
    expect(updated).toContain("this.storage.session.remove('s');");
    expect(updated).toContain('this.storage.session.clear();');
    expect(updated).toContain('this.storage.session.size();');
    expect(updated).toContain("this.storage.session.watch('s');");
    expect(updated).toContain('this.storage.session.native();');

    // Unchanged methods
    expect(updated).toContain('this.storage.isSupported();');
    expect(updated).toContain('this.storage.getStorageEvents();');
  });

  it('inserts TODO and leaves ambiguous WebStorageService receivers intact', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/browser-web-apis', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/ambiguous.ts',
      `import { WebStorageService } from '@angular-helpers/browser-web-apis';

export function useUnknown(getStore: () => unknown) {
  const s = getStore() as any;
  s.getLocalStorage('token');
  return WebStorageService;
}
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-11-0', {}, tree);
    const updated = resultTree.readContent('src/app/ambiguous.ts');

    expect(updated).toContain("s.getLocalStorage('token');");
    expect(updated).toContain('TODO(@angular-helpers/browser-web-apis)');
  });

  it('flags removed WebSocketService legacy imports, methods, and heartbeatMessage with TODO guidance', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/browser-web-apis', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/socket.service.ts',
      `import { inject } from '@angular/core';
import {
  WebSocketService,
  type WebSocketConfig,
  type WebSocketStatus,
} from '@angular-helpers/browser-web-apis';

export class ChatService {
  private readonly ws = inject(WebSocketService);
  status: WebSocketStatus | null = null;

  start(): void {
    const cfg: WebSocketConfig = {
      url: 'wss://example.com',
      heartbeatMessage: 'ping',
    };
    this.ws.connect(cfg);
    this.ws.send({ type: 'hi' });
    this.ws.sendRaw('raw');
    this.ws.getStatus();
    this.ws.getMessages();
    this.ws.getMessagesByType('chat');
    this.ws.getNativeWebSocket();
    this.ws.isConnected();
    this.ws.getReadyState();
    this.ws.disconnect();
  }
}
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-11-0', {}, tree);
    const updated = resultTree.readContent('src/app/socket.service.ts');

    // Original calls remain intact (not silently corrupted)
    expect(updated).toContain('this.ws.connect(cfg);');
    expect(updated).toContain('this.ws.disconnect();');
    expect(updated).toContain("heartbeatMessage: 'ping',");

    // TODO guidance inserted for imports, methods, and heartbeatMessage
    expect(updated).toContain('WebSocketStatusV2 / WebSocketClientConfig');
    expect(updated).toContain('WebSocketService.createClient(config: WebSocketClientConfig)');
    expect(updated).toContain('client.close()');
    expect(updated).toContain('client.send()');
    expect(updated).toContain('client.sendRaw()');
    expect(updated).toContain('client.status()');
    expect(updated).toContain('client.messages$');
    expect(updated).toContain('client.messagesByType()');
    expect(updated).toContain('client.getNativeSocket()');
    expect(updated).toContain("client.status() === 'connected'");
    expect(updated).toContain('client.getNativeSocket()?.readyState');
    expect(updated).toContain('heartbeatMessage was removed');
  });

  it('is idempotent when run twice (no duplicate TODOs or double rewrites)', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/browser-web-apis', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/both.ts',
      `import { inject } from '@angular/core';
import { WebStorageService, WebSocketService } from '@angular-helpers/browser-web-apis';

export class BothService {
  private readonly storage = inject(WebStorageService);
  private readonly ws = inject(WebSocketService);

  init(): void {
    this.storage.setLocalStorage('a', 1);
    this.ws.connect({ url: 'wss://example.com' });
  }
}
`,
    );

    const firstRun = await runner.runSchematic('migration-v22-11-0', {}, tree);
    const afterFirst = firstRun.readContent('src/app/both.ts');

    const secondRun = await runner.runSchematic('migration-v22-11-0', {}, firstRun);
    expect(secondRun.readContent('src/app/both.ts')).toBe(afterFirst);
  });
});
