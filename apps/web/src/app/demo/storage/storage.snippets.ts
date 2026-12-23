import type { DemoCardConfig } from '../shared/demo-card.component';

const PKG = '@angular-helpers/storage';
const STORAGE_PEER_DEPENDENCIES: Readonly<Record<string, string>> = {
  '@toon-format/toon': '^2.3.1',
};

export const STORAGE_SNIPPETS = {
  crypto: {
    id: 'storage-crypto',
    title: 'Asynchronous AES-GCM Encryption',
    icon: '🛡️',
    description:
      'Symmetric encryption and decryption offloaded to a Web Worker so the main UI thread stays at 60 FPS.',
    packageName: PKG,
    docsRoute: '/docs/storage',
    sourcePath: 'libs/storage/transports/src/worker.transport.ts',
    extraDependencies: STORAGE_PEER_DEPENDENCIES,
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { WorkerStorageTransport } from '@angular-helpers/storage/transports';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly transport = inject(WorkerStorageTransport);
  readonly decrypted = signal('');

  async encryptAndSave(secret: string) {
    await this.transport.setItem('secret_msg', secret, { encrypt: true });
  }

  async loadAndDecrypt() {
    const val = await this.transport.getItem<string>('secret_msg', { encrypt: true });
    this.decrypted.set(val ?? '');
  }
}`,
    htmlCode: `<button (click)="encryptAndSave('Confidential payload')">Encrypt in Worker</button>
<button (click)="loadAndDecrypt()">Decrypt Message</button>
<p>{{ decrypted() }}</p>`,
  },
  sync: {
    id: 'storage-sync',
    title: 'Multi-Tab User Profile Sync',
    icon: '👥',
    description:
      'Persist structured user profiles via WorkerStorageTransport with automatic BroadcastChannel cross-tab synchronization.',
    packageName: PKG,
    docsRoute: '/docs/storage',
    sourcePath: 'libs/storage/transports/src/worker.transport.ts',
    extraDependencies: STORAGE_PEER_DEPENDENCIES,
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { WorkerStorageTransport } from '@angular-helpers/storage/transports';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly transport = inject(WorkerStorageTransport);
  readonly profile = signal({ name: 'Ada', role: 'Architect' });

  async save() {
    await this.transport.setItem('user_profile', this.profile());
  }
}`,
    htmlCode: `<p>{{ profile().name }} — {{ profile().role }}</p>
<button (click)="save()">Save &amp; Sync Across Tabs</button>`,
  },
  toon: {
    id: 'storage-toon',
    title: 'TOON Serialization & Compression',
    icon: '⚡',
    description:
      'Serialize complex nested objects with TOON notation to reduce byte footprint inside LocalStorage and IndexedDB.',
    packageName: PKG,
    docsRoute: '/docs/storage',
    sourcePath: 'libs/storage/src/index.ts',
    extraDependencies: STORAGE_PEER_DEPENDENCIES,
    tsCode: `import { Component, inject } from '@angular/core';
import { WorkerStorageTransport } from '@angular-helpers/storage/transports';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly transport = inject(WorkerStorageTransport);

  async saveCompact(data: unknown) {
    await this.transport.setItem('compact_state', data, { format: 'toon' });
  }
}`,
    htmlCode: `<button (click)="saveCompact({ items: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] })">
  Save with TOON
</button>`,
  },
  benchmark: {
    id: 'storage-benchmark',
    title: 'Native L2 Storage Engine Benchmark',
    icon: '📊',
    description:
      'Benchmark concurrent off-thread IndexedDB, Cache API, and LocalStorage read/write throughput.',
    packageName: PKG,
    docsRoute: '/docs/storage',
    sourcePath: 'libs/storage/src/index.ts',
    extraDependencies: STORAGE_PEER_DEPENDENCIES,
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { WorkerStorageTransport } from '@angular-helpers/storage/transports';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly transport = inject(WorkerStorageTransport);
  readonly elapsedMs = signal<number | null>(null);

  async benchmarkIndexedDb() {
    const start = performance.now();
    await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        this.transport.setItem(\`bench_\${i}\`, { i }, { storageType: 'indexeddb' }),
      ),
    );
    this.elapsedMs.set(Math.round(performance.now() - start));
  }
}`,
    htmlCode: `<button (click)="benchmarkIndexedDb()">Run IndexedDB Benchmark</button>
<p>Elapsed: {{ elapsedMs() ?? '--' }} ms</p>`,
  },
  entities: {
    id: 'storage-entities',
    title: 'Entity Store Management',
    icon: '📦',
    description:
      'Reactive Map-backed EntityStore with granular entitySignal(id) subscriptions and automatic IndexedDB persistence.',
    packageName: PKG,
    docsRoute: '/docs/storage',
    sourcePath: 'libs/storage/src/index.ts',
    extraDependencies: STORAGE_PEER_DEPENDENCIES,
    tsCode: `import { Component } from '@angular/core';
import { injectEntityStore } from '@angular-helpers/storage/entity-store';

interface Task {
  id: string;
  title: string;
  completed: boolean;
}

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly tasks = injectEntityStore<string, Task>({
    idKey: 'id',
    persistKey: 'tasks_list',
    storageOptions: { storageType: 'indexeddb', dbName: 'ah_db', storeName: 'kv' },
  });

  addTask(title: string) {
    this.tasks.upsert({ id: crypto.randomUUID(), title, completed: false });
  }
}`,
    htmlCode: `<button (click)="addTask('Ship tabbed demo viewer')">Add Task</button>
<ul>
  @for (task of tasks.list(); track task.id) {
    <li>{{ task.title }}</li>
  }
</ul>`,
  },
} satisfies Record<string, DemoCardConfig>;
