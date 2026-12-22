import type { DemoCardConfig } from '../shared/demo-card.component';

const PKG = '@angular-helpers/worker-http';

export const WORKER_HTTP_SNIPPETS = {
  transport: {
    id: 'worker-http-transport',
    title: 'WorkerTransport',
    icon: '⚡',
    description: 'Typed RPC bridge with request/response correlation and worker pool.',
    packageName: PKG,
    docsRoute: '/docs/worker-http',
    sourcePath: 'libs/worker-http/transport/src/index.ts',
    tsCode: `import { Component, type OnDestroy, signal } from '@angular/core';
import { createWorkerTransport } from '@angular-helpers/worker-http/transport';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent implements OnDestroy {
  private readonly transport = createWorkerTransport({
    workerUrl: new URL('./echo.worker', import.meta.url),
    maxInstances: 4,
  });
  readonly result = signal<unknown>(null);

  sendEcho() {
    this.transport.execute({ message: 'Hello from main thread' }).subscribe((res) => {
      this.result.set(res);
    });
  }

  ngOnDestroy() {
    this.transport.terminate();
  }
}`,
    htmlCode: `<button (click)="sendEcho()">Send Echo</button>
<pre>{{ result() | json }}</pre>`,
  },
  backend: {
    id: 'worker-http-backend',
    title: 'HttpBackend',
    icon: '🔀',
    description:
      'WorkerHttpBackend routes real HTTP requests off the main thread via provideWorkerHttpClient() with retry and cache interceptors.',
    packageName: PKG,
    docsRoute: '/docs/worker-http',
    sourcePath: 'libs/worker-http/backend/src/index.ts',
    tsCode: `import { ApplicationConfig } from '@angular/core';
import { provideWorkerHttpClient } from '@angular-helpers/worker-http/backend';

export const appConfig: ApplicationConfig = {
  providers: [
    provideWorkerHttpClient({
      routes: [
        { pattern: /^https:\\/\\/jsonplaceholder\\.typicode\\.com/, worker: 'api' },
      ],
      workers: {
        api: { url: '/workers/http-api.worker.js', maxInstances: 2 },
      },
    }),
  ],
};`,
    htmlCode: `<!-- Standard Angular HttpClient automatically routes matching URLs through the WorkerHttpBackend -->
<button (click)="loadTodo()">GET /todos/1</button>`,
  },
  cancellation: {
    id: 'worker-http-cancellation',
    title: 'Cancellation',
    icon: '🛑',
    description:
      'Per-request AbortSignal and timeout flow to the worker. Observable rejects with typed errors.',
    packageName: PKG,
    docsRoute: '/docs/worker-http',
    sourcePath: 'libs/worker-http/transport/src/index.ts',
    tsCode: `import { Component, signal } from '@angular/core';
import {
  createWorkerTransport,
  WorkerHttpAbortError,
  WorkerHttpTimeoutError,
} from '@angular-helpers/worker-http/transport';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly status = signal('idle');
  private readonly transport = createWorkerTransport({ workerUrl: '/workers/echo.worker.js' });

  runWithTimeout() {
    this.transport.execute({ delay: 5000 }, { timeout: 500 }).subscribe({
      error: (err) => {
        if (err instanceof WorkerHttpTimeoutError) this.status.set('Timed out');
        if (err instanceof WorkerHttpAbortError) this.status.set('Aborted');
      },
    });
  }
}`,
    htmlCode: `<button (click)="runWithTimeout()">Run with 500ms Timeout</button>
<p>Status: {{ status() }}</p>`,
  },
  hash: {
    id: 'worker-http-hash',
    title: 'Content Hashing',
    icon: '#️⃣',
    description: 'Generate SHA-256 hashes of request bodies for integrity checks and caching.',
    packageName: PKG,
    docsRoute: '/docs/worker-http',
    sourcePath: 'libs/worker-http/crypto/src/index.ts',
    tsCode: `import { Component, signal } from '@angular/core';
import { createContentHasher } from '@angular-helpers/worker-http/crypto';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly hasher = createContentHasher('SHA-256');
  readonly hash = signal('');

  async compute() {
    this.hash.set(await this.hasher.hashHex('Response body content'));
  }
}`,
    htmlCode: `<button (click)="compute()">Hash Content</button>
<code>{{ hash() }}</code>`,
  },
  hmac: {
    id: 'worker-http-hmac',
    title: 'HMAC Signing',
    icon: '✍️',
    description: 'Sign and verify request payloads using HMAC via native Web Crypto API.',
    packageName: PKG,
    docsRoute: '/docs/worker-http',
    sourcePath: 'libs/worker-http/crypto/src/index.ts',
    tsCode: `import { Component, signal } from '@angular/core';
import { createHmacSigner } from '@angular-helpers/worker-http/crypto';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly signature = signal('');

  async sign() {
    const keyMaterial = new TextEncoder().encode('demo-secret-key-for-hmac-256');
    const signer = await createHmacSigner({ keyMaterial, algorithm: 'SHA-256' });
    this.signature.set(await signer.signHex('GET:/api/users'));
  }
}`,
    htmlCode: `<button (click)="sign()">Sign Payload</button>
<code>{{ signature() }}</code>`,
  },
  aes: {
    id: 'worker-http-aes',
    title: 'AES Encryption',
    icon: '🔐',
    description: 'Encrypt and decrypt sensitive payloads using AES-GCM.',
    packageName: PKG,
    docsRoute: '/docs/worker-http',
    sourcePath: 'libs/worker-http/crypto/src/index.ts',
    tsCode: `import { Component, signal } from '@angular/core';
import { createAesEncryptor } from '@angular-helpers/worker-http/crypto';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly decrypted = signal('');

  async roundTrip() {
    const keyMaterial = new TextEncoder().encode('32-byte-secret-key-for-aes-256!!');
    const aes = await createAesEncryptor({ keyMaterial, algorithm: 'AES-GCM' });
    const encrypted = await aes.encrypt('Sensitive payload');
    const plain = await aes.decrypt(encrypted);
    this.decrypted.set(new TextDecoder().decode(plain));
  }
}`,
    htmlCode: `<button (click)="roundTrip()">Encrypt &amp; Decrypt</button>
<p>{{ decrypted() }}</p>`,
  },
  serializerComparison: {
    id: 'worker-http-serializer',
    title: 'Serializer Comparison',
    icon: '🧬',
    description:
      'Compare structuredClone, seroval, TOON, and createAutoSerializer() byte size and encoding time on real payloads.',
    packageName: PKG,
    docsRoute: '/docs/worker-http',
    sourcePath: 'libs/worker-http/serializer/src/index.ts',
    tsCode: `import { Component, signal } from '@angular/core';
import { createAutoSerializer } from '@angular-helpers/worker-http/serializer';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly format = signal('');

  async serialize(data: unknown) {
    const auto = await createAutoSerializer();
    const payload = auto.serialize(data);
    this.format.set(payload.format);
  }
}`,
    htmlCode: `<button (click)="serialize([{ id: 1, name: 'Ada' }])">Auto-Serialize</button>
<p>Picked format: {{ format() }}</p>`,
  },
  streamsPolyfill: {
    id: 'worker-http-streams-polyfill',
    title: 'Streams Polyfill',
    icon: '🌊',
    description:
      'Detects Safari 16-17 transferable streams limitation and provides ponyfill when needed.',
    packageName: PKG,
    docsRoute: '/docs/worker-http',
    sourcePath: 'libs/worker-http/streams-polyfill/src/index.ts',
    tsCode: `import { Component, signal } from '@angular/core';
import { needsPolyfill } from '@angular-helpers/worker-http/streams-polyfill';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly required = signal(needsPolyfill());
}`,
    htmlCode: `<p>Transferable Streams polyfill needed: {{ required() ? 'YES' : 'NO' }}</p>`,
  },
  workerVsHttpClient: {
    id: 'worker-http-vs-httpclient',
    title: 'Worker vs HttpClient',
    icon: '🆚',
    description:
      'Compare main-thread HttpClient against WorkerHttpClient under CPU load and measure dropped frames.',
    packageName: PKG,
    docsRoute: '/docs/worker-http',
    sourcePath: 'libs/worker-http/backend/src/index.ts',
    tsCode: `import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly http = inject(HttpClient);
  readonly count = signal(0);

  async fetchItems() {
    const items = await firstValueFrom(this.http.get<unknown[]>('https://jsonplaceholder.typicode.com/comments'));
    this.count.set(items.length);
  }
}`,
    htmlCode: `<button (click)="fetchItems()">Fetch 500 Comments</button>
<p>Loaded: {{ count() }} items</p>`,
  },
} satisfies Record<string, DemoCardConfig>;
