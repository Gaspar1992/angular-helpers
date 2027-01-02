import type { ServiceDoc } from '../models/doc-meta.model';
import {
  WORKER_HTTP_TESTING_ENTRIES,
  WORKER_HTTP_TESTING_INTERFACES,
} from './worker-http/testing.data';

export const WORKER_HTTP_ENTRIES: ServiceDoc[] = [
  {
    id: 'transport',
    name: 'createWorkerTransport',
    symbolKind: 'function',
    description:
      'Typed RPC bridge between main thread and Web Worker. Wraps postMessage with request/response correlation, Observable API, and automatic cancellation on unsubscribe.',
    scope: 'root',
    importPath: '@angular-helpers/worker-http/transport',
    requiresSecureContext: false,
    browserSupport: 'All browsers with Web Workers support',
    ssrSupport: 'browser-only',
    related: ['backend', 'serializer', 'interceptors'],
    notes: [
      'Round-robin pool for parallel request handling',
      'Request cancellation via AbortController in the worker',
      'Automatic Transferable detection for zero-copy ArrayBuffer transfer',
      'Lazy worker instantiation',
    ],
    methods: [
      {
        name: 'createWorkerTransport',
        signature: 'createWorkerTransport(config: WorkerTransportConfig): WorkerTransport',
        description:
          'Creates a typed RPC transport that communicates with a Web Worker. Returns an Observable-based API for executing requests.',
        returns: 'WorkerTransport',
      },
      {
        name: 'execute',
        signature: 'execute(request: TRequest): Observable<TResponse>',
        description:
          'Sends a request to the worker and returns an Observable. Unsubscribing sends a cancel message.',
        returns: 'Observable<TResponse>',
      },
      {
        name: 'terminate',
        signature: 'terminate(): void',
        description: 'Cleans up all worker instances and releases resources.',
        returns: 'void',
      },
    ],
    example: `import { createWorkerTransport } from '@angular-helpers/worker-http/transport';

const transport = createWorkerTransport({
  workerUrl: new URL('./workers/api.worker', import.meta.url),
  maxInstances: 2,
});

// Execute request - returns Observable
const response$ = transport.execute({ method: 'GET', url: '/api/users' });

response$.subscribe({
  next: (result) => console.log('Response:', result),
  error: (err) => console.error('Error:', err),
});

// Clean up when done
transport.terminate();`,
  },
  {
    id: 'interceptors',
    name: 'createWorkerPipeline',
    symbolKind: 'function',
    description:
      'Creates a request pipeline inside the worker using pure-function interceptors. No Angular DI, no DOM access — just (req, next) => Promise<response>.',
    scope: 'root',
    importPath: '@angular-helpers/worker-http/interceptors',
    requiresSecureContext: false,
    browserSupport: 'All browsers with Web Workers support',
    ssrSupport: 'browser-only',
    related: ['backend', 'transport', 'crypto'],
    notes: [
      'Interceptors run left-to-right in the order provided',
      'Each interceptor can modify the request before passing to next()',
      'Pure functions — no external dependencies or side effects',
    ],
    methods: [
      {
        name: 'createWorkerPipeline',
        signature:
          'createWorkerPipeline(interceptors: WorkerInterceptorFn[]): WorkerRequestHandler',
        description:
          'Creates a request handler that runs the interceptor chain before calling fetch().',
        returns: 'WorkerRequestHandler',
      },
      {
        name: 'retryInterceptor',
        signature: 'retryInterceptor(config?: RetryConfig): WorkerInterceptorFn',
        description:
          'Retries failed requests with exponential backoff. Respects Retry-After header.',
        returns: 'WorkerInterceptorFn',
      },
      {
        name: 'cacheInterceptor',
        signature: 'cacheInterceptor(config?: CacheConfig): WorkerInterceptorFn',
        description:
          'In-worker response cache with configurable TTL and max entries. Per-factory state.',
        returns: 'WorkerInterceptorFn',
      },
      {
        name: 'hmacSigningInterceptor',
        signature: 'hmacSigningInterceptor(config: HmacSigningConfig): WorkerInterceptorFn',
        description:
          'Signs outgoing requests with HMAC-SHA256/384/512. CryptoKey imported once and reused.',
        returns: 'WorkerInterceptorFn',
      },
      {
        name: 'loggingInterceptor',
        signature: 'loggingInterceptor(config?: LoggingConfig): WorkerInterceptorFn',
        description:
          'Logs request/response. Logger exceptions are swallowed — never interrupts pipeline.',
        returns: 'WorkerInterceptorFn',
      },
      {
        name: 'rateLimitInterceptor',
        signature: 'rateLimitInterceptor(config?: RateLimitConfig): WorkerInterceptorFn',
        description:
          'Client-side sliding-window rate limiter. Throws { status: 429 } when exceeded.',
        returns: 'WorkerInterceptorFn',
      },
      {
        name: 'contentIntegrityInterceptor',
        signature: 'contentIntegrityInterceptor(config?: IntegrityConfig): WorkerInterceptorFn',
        description: 'Verifies SHA-256 hash of response body against server-provided header.',
        returns: 'WorkerInterceptorFn',
      },
      {
        name: 'composeInterceptors',
        signature: 'composeInterceptors(...fns: WorkerInterceptorFn[]): WorkerInterceptorFn',
        description: 'Composes multiple interceptors into a single interceptor function.',
        returns: 'WorkerInterceptorFn',
      },
      {
        name: 'offlineCacheInterceptor',
        signature: 'offlineCacheInterceptor(config?: OfflineCacheConfig): WorkerInterceptorFn',
        description:
          'Offline Cache interceptor using native Cache API in the Web Worker. Supports "network-first" and "cache-first" (stale-while-revalidate) strategies. Caches only GET requests and supports cache bypass headers.',
        returns: 'WorkerInterceptorFn',
      },
      {
        name: 'offlineSyncQueueInterceptor',
        signature: 'offlineSyncQueueInterceptor(config?: OfflineSyncConfig): WorkerInterceptorFn',
        description:
          'Chronological (FIFO) mutation sync queue. Intercepts POST, PUT, PATCH, and DELETE requests when offline, stores them in IndexedDB, and returns a synthetic 202 Accepted. Replays them on reconnection.',
        returns: 'WorkerInterceptorFn',
      },
    ],
    example: `// workers/offline.worker.ts
import { createWorkerPipeline } from '@angular-helpers/worker-http/interceptors';
import {
  loggingInterceptor,
  offlineCacheInterceptor,
  offlineSyncQueueInterceptor,
} from '@angular-helpers/worker-http/interceptors';

createWorkerPipeline([
  loggingInterceptor(),
  // Cache GET requests using network-first strategy
  offlineCacheInterceptor({
    strategy: 'network-first',
    ttl: 86400000, // 24 hours
  }),
  // Queue mutations when offline, and auto-drain chronologically when online
  offlineSyncQueueInterceptor({
    dbName: 'ah_offline_sync',
  }),
]);`,
  },
  {
    id: 'serializer',
    name: 'Serializers',
    symbolKind: 'utility',
    description:
      'Pluggable serialization for the postMessage boundary. Structured clone (zero overhead), seroval (full type fidelity), or auto-detect (smart selection).',
    scope: 'root',
    importPath: '@angular-helpers/worker-http/serializer',
    requiresSecureContext: false,
    browserSupport: 'All browsers with Web Workers support',
    ssrSupport: 'browser-only',
    related: ['transport', 'core/is-transferable'],
    notes: [
      'structuredCloneSerializer is the default — zero overhead',
      'createSerovalSerializer supports Date, Map, Set, BigInt, circular refs',
      'createAutoSerializer detects complex types at depth-1 and picks best strategy',
      'Large payloads (>100 KiB) use ArrayBuffer transfer for zero-copy',
    ],
    methods: [
      {
        name: 'structuredCloneSerializer',
        signature: 'structuredCloneSerializer: Serializer',
        description:
          'Zero-overhead serializer using native structured clone. Default when none configured.',
        returns: 'Serializer',
      },
      {
        name: 'createSerovalSerializer',
        signature: 'createSerovalSerializer(): Promise<Serializer>',
        description:
          'Async factory that returns a seroval-based serializer. Full type fidelity support.',
        returns: 'Promise<Serializer>',
      },
      {
        name: 'createAutoSerializer',
        signature: 'createAutoSerializer(config?: AutoSerializerConfig): Promise<Serializer>',
        description:
          'Smart auto-detection: seroval for complex types, structured clone for simple. Async factory, sync serializer.',
        returns: 'Promise<Serializer>',
      },
      {
        name: 'serialize',
        signature: 'serialize<T>(data: T): SerializedPayload',
        description: 'Serializes data for postMessage transfer.',
        returns: 'SerializedPayload',
      },
      {
        name: 'deserialize',
        signature: 'deserialize<T>(payload: SerializedPayload): T',
        description: 'Deserializes payload back to original data.',
        returns: 'T',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import {
  createAutoSerializer,
  createSerovalSerializer,
} from '@angular-helpers/worker-http/serializer';

@Component({
  selector: 'app-worker-serializer-demo',
  template: \`
    <button (click)="roundTrip()">Run Serialization Demo</button>
    <p>{{ summary() }}</p>
  \`,
})
export class WorkerSerializerDemoComponent {
  protected readonly summary = signal('Click to test Seroval & Auto serializers');

  async roundTrip(): Promise<void> {
    const seroval = await createSerovalSerializer();
    const payload = seroval.serialize({ createdAt: new Date(), tags: new Set(['a', 'b']) });
    const restored = seroval.deserialize(payload) as { createdAt: Date; tags: Set<string> };
    const auto = await createAutoSerializer({ transferThreshold: 102400 });
    this.summary.set(
      \`Date preserved: \${restored.createdAt instanceof Date}, tags: \${restored.tags.size}, auto ready: \${Boolean(auto)}\`,
    );
  }
}`,
  },
  {
    id: 'backend',
    name: 'provideWorkerHttpClient',
    symbolKind: 'function',
    description:
      'Angular HttpBackend replacement that routes HttpClient requests to Web Workers off the main thread. Drop-in integration with Angular DI — use WorkerHttpClient just like HttpClient.',
    scope: 'root',
    importPath: '@angular-helpers/worker-http/backend',
    requiresSecureContext: false,
    browserSupport: 'All browsers with Web Workers support. Falls back to FetchBackend in SSR.',
    ssrSupport: 'ssr-safe',
    related: ['worker-http-resource', 'transport', 'interceptors'],
    notes: [
      'provideWorkerHttpClient() replaces provideHttpClient() — do not use both',
      'WorkerHttpClient wraps HttpClient with an optional { worker } routing field',
      'WORKER_TARGET HttpContextToken enables per-request worker routing',
      'SSR-safe: falls back to FetchBackend when typeof Worker === "undefined"',
      'withWorkerSerialization() applies to request body only; worker-side deserialization is developer responsibility',
    ],
    methods: [
      {
        name: 'provideWorkerHttpClient',
        signature:
          'provideWorkerHttpClient(...features: WorkerHttpFeature[]): EnvironmentProviders',
        description:
          'Root provider that replaces provideHttpClient(). Registers WorkerHttpBackend, WorkerHttpClient, and all feature providers.',
        returns: 'EnvironmentProviders',
      },
      {
        name: 'withWorkerConfigs',
        signature: 'withWorkerConfigs(configs: WorkerConfig[]): WorkerHttpFeature',
        description:
          'Registers named worker definitions. Each WorkerConfig has id, workerUrl, and optional maxInstances for pooling.',
        returns: 'WorkerHttpFeature<"WorkerConfigs">',
      },
      {
        name: 'withWorkerRoutes',
        signature: 'withWorkerRoutes(routes: WorkerRoute[]): WorkerHttpFeature',
        description:
          'URL-pattern to worker routing rules. Higher priority = evaluated first. Patterns can be RegExp or string prefix.',
        returns: 'WorkerHttpFeature<"WorkerRoutes">',
      },
      {
        name: 'withWorkerFallback',
        signature: "withWorkerFallback(strategy: 'main-thread' | 'error'): WorkerHttpFeature",
        description:
          "Configures behavior when workers are unavailable (SSR, unsupported browsers). 'main-thread' uses FetchBackend; 'error' throws.",
        returns: 'WorkerHttpFeature<"WorkerFallback">',
      },
      {
        name: 'withWorkerSerialization',
        signature: 'withWorkerSerialization(serializer: WorkerSerializer): WorkerHttpFeature',
        description:
          'Plugs in a custom serializer for request body crossing the worker boundary. Use with createSerovalSerializer() for complex types (Date, Map, Set).',
        returns: 'WorkerHttpFeature<"WorkerSerialization">',
      },
      {
        name: 'WorkerHttpClient.get / post / put / delete / patch',
        signature: 'get<T>(url, options?: WorkerRequestOptions): Observable<T>',
        description:
          'HttpClient-compatible methods with an optional { worker: string } field for per-request worker routing.',
        returns: 'Observable<T>',
      },
      {
        name: 'WorkerHttpClient.prefetch',
        signature: 'prefetch(url: string, options?: WorkerPrefetchOptions): Promise<void>',
        description:
          'Warms the worker or fallback cache ahead of navigation or pagination while silently swallowing network, timeout, and abort errors. SSR-safe.',
        returns: 'Promise<void>',
      },
    ],
    example: `// app.config.ts
import { inject, type ApplicationConfig } from '@angular/core';
import {
  provideWorkerHttpClient,
  withWorkerConfigs,
  withWorkerRoutes,
  withWorkerFallback,
  withWorkerSerialization,
  WorkerHttpClient,
} from '@angular-helpers/worker-http/backend';
import { structuredCloneSerializer } from '@angular-helpers/worker-http/serializer';

interface User {
  id: string;
  name: string;
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideWorkerHttpClient(
      withWorkerConfigs([
        {
          id: 'api',
          workerUrl: new URL('./workers/api.worker', import.meta.url),
          maxInstances: 2,
        },
        {
          id: 'secure',
          workerUrl: new URL('./workers/secure.worker', import.meta.url),
        },
      ]),
      withWorkerRoutes([
        { pattern: /\\/api\\/secure\\//, worker: 'secure', priority: 10 },
        { pattern: /\\/api\\//, worker: 'api', priority: 5 },
      ]),
      withWorkerFallback('main-thread'), // SSR-safe
      withWorkerSerialization(structuredCloneSerializer), // optional
    ),
  ],
};

// data.service.ts — use WorkerHttpClient like HttpClient
export class DataService {
  private http = inject(WorkerHttpClient);

  getUsers() {
    return this.http.get<User[]>('/api/users'); // auto-routed to 'api' worker
  }

  getSecureData() {
    // explicit worker override via HttpContextToken
    return this.http.get('/api/secure/payments', { worker: 'secure' });
  }
}`,
    guides: [
      {
        title: 'Thread-Isolated Request Pipelines & HMAC-SHA256 Signing',
        description: `This guide details how to construct a custom request pipeline inside the HTTP Web Worker to offload heavy network operations, response caching, and complex cryptographic signatures (HMAC-SHA256) off the main thread.

This design secures key material in background threads (preventing XSS access) and ensures the UI thread stays completely interactive at 60 FPS during heavy calculations.`,
        code: `// 1. In-Worker Pipeline: workers/api.worker.ts
import { createWorkerPipeline } from '@angular-helpers/worker-http/interceptors';
import { 
  loggingInterceptor, 
  cacheInterceptor, 
  hmacSigningInterceptor 
} from '@angular-helpers/worker-http/interceptors';

// Raw HMAC key material is only loaded inside the worker's sandboxed environment.
// This prevents cross-site scripting (XSS) in the main thread from reading secret keys.
const rawKey = new TextEncoder().encode('production-api-secret-key-that-must-remain-confidential');

createWorkerPipeline([
  loggingInterceptor({ level: 'info' }),
  
  // 1. In-Worker micro-caching (prevents duplicate rapid requests)
  cacheInterceptor({
    ttl: 30000, // Cache GETs for 30s
    maxEntries: 50
  }),
  
  // 2. Automatic Cryptographic Request Signing
  hmacSigningInterceptor({
    keyMaterial: rawKey,
    algorithm: 'SHA-256',
    headerName: 'X-API-Signature',
    payloadBuilder: (req) => \`\${req.method}:\${req.url}:\${req.body || ''}\`
  })
]);

// 2. Main App Configuration: app.config.ts
import { ApplicationConfig } from '@angular/core';
import { 
  provideWorkerHttpClient, 
  withWorkerConfigs, 
  withWorkerRoutes, 
  withWorkerFallback 
} from '@angular-helpers/worker-http/backend';

export const appConfig: ApplicationConfig = {
  providers: [
    provideWorkerHttpClient(
      // Configure pool of background worker instances
      withWorkerConfigs([
        {
          id: 'api-worker',
          workerUrl: new URL('./workers/api.worker', import.meta.url),
          maxInstances: 2 // Round-robin load-balanced instances
        }
      ]),
      // Declarative pattern matching routing
      withWorkerRoutes([
        { pattern: /\\/api\\//, worker: 'api-worker' }
      ]),
      withWorkerFallback('main-thread') // Graceful SSR fallback
    )
  ]
};`,
      },
    ],
  },
  {
    id: 'crypto',
    name: 'WebCrypto Utilities',
    symbolKind: 'utility',
    description:
      'Standalone WebCrypto primitives for HMAC signing, AES-GCM encryption, and content hashing. Useful in workers and main thread; workers provide memory isolation for key material.',
    scope: 'root',
    importPath: '@angular-helpers/worker-http/crypto',
    requiresSecureContext: true,
    browserSupport: 'All modern browsers with Web Crypto API',
    ssrSupport: 'browser-only',
    related: ['interceptors', 'security/web-crypto'],
    notes: [
      'Requires secure context (HTTPS or localhost)',
      'HMAC keys are imported once and reused for performance',
      'All operations are async and return Promises',
    ],
    methods: [
      {
        name: 'createHmacSigner',
        signature: 'createHmacSigner(config: HmacConfig): Promise<HmacSigner>',
        description:
          'Creates an HMAC signer/verifier with the specified key material and algorithm.',
        returns: 'Promise<HmacSigner>',
      },
      {
        name: 'sign',
        signature: 'sign(data: string | ArrayBuffer): Promise<ArrayBuffer>',
        description: 'Creates an HMAC signature of the data.',
        returns: 'Promise<ArrayBuffer>',
      },
      {
        name: 'verify',
        signature: 'verify(data: string | ArrayBuffer, signature: ArrayBuffer): Promise<boolean>',
        description: 'Verifies an HMAC signature against the data.',
        returns: 'Promise<boolean>',
      },
      {
        name: 'createAesEncryptor',
        signature: 'createAesEncryptor(config: AesConfig): Promise<AesEncryptor>',
        description: 'Creates an AES-GCM encryptor/decryptor.',
        returns: 'Promise<AesEncryptor>',
      },
      {
        name: 'encrypt',
        signature: 'encrypt(plaintext: string): Promise<EncryptedPayload>',
        description: 'Encrypts plaintext using AES-GCM. Returns ciphertext and IV.',
        returns: 'Promise<{ ciphertext: ArrayBuffer; iv: Uint8Array }>',
      },
      {
        name: 'decrypt',
        signature: 'decrypt(payload: EncryptedPayload): Promise<ArrayBuffer>',
        description: 'Decrypts AES-GCM ciphertext using the provided IV.',
        returns: 'Promise<ArrayBuffer>',
      },
      {
        name: 'createContentHasher',
        signature: 'createContentHasher(algorithm?: HashAlgorithm): ContentHasher',
        description: 'Creates a content hasher for the specified algorithm.',
        returns: 'ContentHasher',
      },
      {
        name: 'hash',
        signature: 'hash(data: string | ArrayBuffer): Promise<ArrayBuffer>',
        description: 'Hashes the data using the configured algorithm.',
        returns: 'Promise<ArrayBuffer>',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import {
  createAesEncryptor,
  createContentHasher,
  createHmacSigner,
} from '@angular-helpers/worker-http/crypto';

@Component({
  selector: 'app-worker-crypto-demo',
  template: \`
    <button (click)="runCrypto()">Sign, Encrypt & Hash</button>
    <p>{{ status() }}</p>
  \`,
})
export class WorkerCryptoDemoComponent {
  protected readonly status = signal('Ready');

  async runCrypto(): Promise<void> {
    const signer = await createHmacSigner({
      keyMaterial: new TextEncoder().encode('my-secret-key'),
      algorithm: 'SHA-256',
    });
    const signature = await signer.sign('GET:/api/users:');
    const valid = await signer.verify('GET:/api/users:', signature);

    const encryptor = await createAesEncryptor({
      keyMaterial: new TextEncoder().encode('32-byte-secret-key-for-aes-256!!'),
      algorithm: 'AES-GCM',
    });
    const encrypted = await encryptor.encrypt('sensitive data');
    const decrypted = await encryptor.decrypt(encrypted);

    const hasher = createContentHasher('SHA-256');
    const hash = await hasher.hash('data to hash');
    this.status.set(
      \`HMAC valid: \${valid}, decrypted bytes: \${decrypted.byteLength}, hash bytes: \${hash.byteLength}\`,
    );
  }
}`,
  },
  {
    id: 'streams-polyfill',
    name: 'Streams Polyfill',
    symbolKind: 'utility',
    description:
      'Safari Transferable Streams Ponyfill. Provides ReadableStream, TransformStream, and WritableStream implementations that support structuredClone transfer to/from Web Workers on Safari 16-17.',
    scope: 'root',
    importPath: '@angular-helpers/worker-http/streams-polyfill',
    requiresSecureContext: false,
    browserSupport: 'Safari 16-17 (other browsers use native streams)',
    ssrSupport: 'browser-only',
    related: ['transport', 'realtime'],
    notes: [
      'Ponyfill (not polyfill) — does not modify global scope',
      'Lazy-loaded — only downloads when Safari 16-17 is detected',
      'Used automatically by transport when safariPolyfill: true is configured',
      'Native implementations re-exported when available',
    ],
    methods: [
      {
        name: 'needsPolyfill',
        signature: 'needsPolyfill(userAgent?: string): boolean',
        description:
          'Detects if the current browser needs the streams ponyfill. Safari 16-17 fails to transfer ReadableStream/TransformStream via structuredClone.',
        returns: 'boolean',
      },
      {
        name: 'ponyfillStreams',
        signature: 'ponyfillStreams(): Promise<StreamPonyfillExports>',
        description:
          'Lazily loads the web-streams-polyfill ponyfill. Returns ponyfilled streams or native if not needed.',
        returns: 'Promise<{ ReadableStream, TransformStream, WritableStream }>',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { needsPolyfill, ponyfillStreams } from '@angular-helpers/worker-http/streams-polyfill';

@Component({
  selector: 'app-streams-polyfill-demo',
  template: \`
    <p>Polyfill needed: {{ polyfillRequired }}</p>
    <button (click)="checkStreams()">Test Streams</button>
    <p>{{ result() }}</p>
  \`,
})
export class StreamsPolyfillDemoComponent {
  protected readonly polyfillRequired = needsPolyfill();
  protected readonly result = signal('Idle');

  async checkStreams(): Promise<void> {
    if (this.polyfillRequired) {
      const streams = await ponyfillStreams();
      const rs = new streams.ReadableStream({
        start(controller) {
          controller.close();
        },
      });
      this.result.set(\`Loaded ponyfill ReadableStream (\${Boolean(rs)})\`);
    } else {
      this.result.set('Native transferable streams supported');
    }
  }
}`,
  },
  {
    id: 'esbuild-plugin',
    name: 'esbuild Plugin',
    symbolKind: 'utility',
    description:
      'Build-time esbuild plugin for bundling worker interceptors. Auto-discovers and injects interceptor imports into worker files during compilation.',
    scope: 'root',
    importPath: '@angular-helpers/worker-http/esbuild-plugin',
    requiresSecureContext: false,
    browserSupport: 'N/A (build-time only)',
    notes: [
      'Only needed for custom esbuild setups (not Angular CLI default)',
      'Auto-discovers interceptors from src directory when autoDiscover: true',
      'Injects interceptor imports into worker files at build time',
      'Works with any esbuild-based setup (Vite, custom webpack, etc.)',
    ],
    methods: [
      {
        name: 'default',
        signature: 'default: typeof workerHttpPlugin',
        description:
          'Default export alias for workerHttpPlugin to support Angular CLI custom plugin resolution.',
        returns: 'esbuild Plugin factory',
      },
      {
        name: 'workerHttpPlugin',
        signature: 'workerHttpPlugin(options?: WorkerHttpPluginOptions): Plugin',
        description:
          'Creates an esbuild plugin that bundles interceptors into worker files. Intercepts .worker.{ts,js,mjs} files.',
        returns: 'esbuild Plugin',
      },
    ],
    example: `import { workerHttpPlugin } from '@angular-helpers/worker-http/esbuild-plugin';

// esbuild.config.ts
export default {
  plugins: [
    workerHttpPlugin({
      // Explicit interceptor paths (can be combined with autoDiscover)
      interceptors: ['./src/interceptors/auth.ts', './src/interceptors/logging.ts'],

      // Auto-discover additional interceptors from src directory and merge with explicit list
      autoDiscover: true,
    }),
  ],
};`,
  },
  {
    id: 'realtime',
    name: 'Realtime Clients',
    symbolKind: 'utility',
    description:
      'Off-main-thread WebSockets and Server-Sent Events (SSE) clients running inside Web Workers. Offloads high-frequency stream parsing and data filtering from the main thread, communicating status and message streams via Angular Signals and RxJS.',
    scope: 'root',
    importPath: '@angular-helpers/worker-http/realtime',
    requiresSecureContext: false,
    browserSupport: 'All browsers with Web Workers support',
    ssrSupport: 'browser-only',
    related: ['backend', 'browser-web-apis/web-socket', 'browser-web-apis/server-sent-events'],
    notes: [
      'WorkerWebSocketClient and WorkerSseClient run off-main-thread',
      'Supports automated heartbeats and exponential backoff reconnection with jitter',
      'Correlation ID auto-matching for Promise-based request() calls',
      'Works with standard Workers or MessagePorts (for SharedWorker configurations)',
    ],
    methods: [
      {
        name: 'attachRealtimeWorker',
        signature: 'attachRealtimeWorker(globalScope?: any): void',
        description:
          'Worker-side message handler that attaches listeners to manage WebSocket and SSE connections. Call this inside your web worker file.',
        returns: 'void',
      },
      {
        name: 'WorkerWebSocketClient',
        signature:
          'constructor(worker: Worker | MessagePort, config: WebSocketClientConfig, destroyRef?: DestroyRef)',
        description:
          'Client for managing WebSocket connections off-main-thread. Exposes status() signal and messages$ stream.',
        returns: 'WorkerWebSocketClient',
      },
      {
        name: 'WorkerSseClient',
        signature:
          'constructor(worker: Worker | MessagePort, config: SseClientConfig, destroyRef?: DestroyRef)',
        description:
          'Client for managing Server-Sent Events (EventSource) connections off-main-thread. Exposes status() signal and events$ stream.',
        returns: 'WorkerSseClient',
      },
      {
        name: 'injectWorkerSse',
        signature:
          'injectWorkerSse(worker: RealtimeWorkerSource, config: SseClientConfig, options?: InjectorOptions): WorkerSseRef',
        description:
          'SSR-safe Angular DI helper that opens a worker-backed SSE stream from a worker URL, factory, or existing Worker/MessagePort and closes automatically on DestroyRef teardown.',
        returns: 'WorkerSseRef',
      },
      {
        name: 'injectWorkerWebSocket',
        signature:
          'injectWorkerWebSocket(worker: RealtimeWorkerSource, config: WebSocketClientConfig, options?: InjectorOptions): WorkerWebSocketRef',
        description:
          'SSR-safe Angular DI helper that opens a worker-backed WebSocket connection from a worker URL, factory, or existing Worker/MessagePort and closes automatically on DestroyRef teardown.',
        returns: 'WorkerWebSocketRef',
      },
      {
        name: 'send',
        signature: 'send(message: WebSocketMessage): void',
        description:
          'Sends a JSON-serialized WebSocket message from the main thread via the worker.',
        returns: 'void',
      },
      {
        name: 'sendRaw',
        signature: 'sendRaw(data: string): void',
        description: 'Sends a raw text WebSocket message from the main thread via the worker.',
        returns: 'void',
      },
      {
        name: 'request',
        signature: 'request(type: string, data: any, opts?: WebSocketRequestOptions): Promise<any>',
        description:
          'Sends a request message and waits for a response message with matching correlationId. Rejects on timeout.',
        returns: 'Promise<any>',
      },
    ],
    example: `import { WorkerWebSocketClient, WorkerSseClient } from '@angular-helpers/worker-http/realtime';

const worker = new Worker(new URL('./realtime.worker', import.meta.url), { type: 'module' });

// 1. WebSocket Client
const wsClient = new WorkerWebSocketClient(worker, {
  url: 'wss://api.example.com/stream',
  reconnectInterval: 1000,
  maxReconnectAttempts: 5,
  heartbeatInterval: 15000,
  heartbeatMessage: 'ping',
});

// Observe connection status signal
const status = wsClient.status;
console.log('Status:', status().state);

// Subscribe to messages
wsClient.messages$.subscribe(msg => console.log('Message:', msg.data));

// Correlate request/response
const response = await wsClient.request('get_balance', { accountId: '123' });
console.log('Balance:', response);

// 2. SSE Client
const sseClient = new WorkerSseClient(worker, {
  url: 'https://api.example.com/events',
  events: ['ticker-update'],
});

sseClient.events$.subscribe(e => console.log('Event:', e.event, e.data));`,
  },
  {
    id: 'worker-http-resource',
    name: 'workerHttpResource',
    symbolKind: 'function',
    description:
      'Creates an Angular `httpResource` pre-configured for `@angular-helpers/worker-http`. Automatically merges `WORKER_TARGET` and `WORKER_HTTP_TIMEOUT` into a fresh `HttpContext` without mutating caller-supplied contexts.',
    scope: 'provided',
    importPath: '@angular-helpers/worker-http/backend',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers with Web Workers support + SSR fallback',
    ssrSupport: 'ssr-safe',
    related: [
      'backend',
      'worker-http-infinite-resource',
      'worker-http-mutation',
      'storage/storage-resource',
    ],
    notes: [
      'Imported from @angular-helpers/worker-http/backend and requires provideWorkerHttpClient() in application providers.',
      'Accepts either a static URL string or a reactive factory returning a URL string, WorkerHttpResourceRequest, or undefined (keeping the resource idle).',
      'Supports typed response sub-constructors matching Angular httpResource: workerHttpResource.text(), workerHttpResource.blob(), and workerHttpResource.arrayBuffer().',
      'Per-request WorkerHttpResourceRequest fields (worker, timeout, workerContext) override resource-level options and transport-level requestTimeout; setting timeout: 0 or a non-finite value disables the timeout for that request.',
      'Preserves full Angular httpResource reactivity, defaultValue typing, and never mutates caller-supplied HttpContext instances.',
      'Supports placeholderData (static value or callback) and the keepPreviousData helper to prevent empty-state flicker during pagination or filter changes, exposing isPlaceholderData().',
    ],
    methods: [
      {
        name: 'workerHttpResource',
        signature:
          'workerHttpResource<TResult = unknown>(request: WorkerHttpResourceRequestInput, options?: WorkerHttpResourceOptions<TResult>): WorkerHttpResourceRef<TResult | undefined>',
        description:
          'Creates a reactive WorkerHttpResourceRef routed through the configured Web Worker HTTP backend that parses JSON responses with isPlaceholderData() support.',
        returns: 'WorkerHttpResourceRef<TResult | undefined>',
      },
      {
        name: 'workerHttpResource.text',
        signature:
          'workerHttpResource.text<TResult = string>(request: WorkerHttpResourceRequestInput, options?: WorkerHttpResourceOptions<TResult, string>): WorkerHttpResourceRef<TResult | undefined>',
        description:
          'Creates a workerHttpResource that parses the response body as plain text (string), supporting defaultValue and parse transforms.',
        returns: 'WorkerHttpResourceRef<TResult | undefined>',
      },
      {
        name: 'workerHttpResource.blob',
        signature:
          'workerHttpResource.blob<TResult = Blob>(request: WorkerHttpResourceRequestInput, options?: WorkerHttpResourceOptions<TResult, Blob>): WorkerHttpResourceRef<TResult | undefined>',
        description:
          'Creates a workerHttpResource that parses binary responses as a Blob (for downloads, images, or PDFs).',
        returns: 'WorkerHttpResourceRef<TResult | undefined>',
      },
      {
        name: 'workerHttpResource.arrayBuffer',
        signature:
          'workerHttpResource.arrayBuffer<TResult = ArrayBuffer>(request: WorkerHttpResourceRequestInput, options?: WorkerHttpResourceOptions<TResult, ArrayBuffer>): WorkerHttpResourceRef<TResult | undefined>',
        description:
          'Creates a workerHttpResource that parses binary responses as a zero-copy transferable ArrayBuffer.',
        returns: 'WorkerHttpResourceRef<TResult | undefined>',
      },
      {
        name: 'keepPreviousData',
        signature: 'keepPreviousData<T>(previousData: T | undefined): T | undefined',
        description:
          'Identity helper for placeholderData that retains the previously resolved value while the next request loads or reloads.',
        returns: 'T | undefined',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { workerHttpResource } from '@angular-helpers/worker-http/backend';

interface User {
  id: number;
  name: string;
}

@Component({
  selector: 'app-user-directory',
  template: \`
    @if (users.isLoading()) {
      <p>Loading users in Web Worker...</p>
    } @else {
      @for (user of users.value(); track user.id) {
        <button (click)="selectedId.set(user.id)">{{ user.name }}</button>
      }
    }
    @if (selectedUser.value(); as detail) {
      <p>Selected: {{ detail.name }}</p>
    }
    <pre>{{ releaseNotes.value() }}</pre>
  \`,
})
export class UserDirectoryComponent {
  readonly selectedId = signal<number | null>(null);

  // Static URL with defaultValue and explicit worker/timeout routing
  readonly users = workerHttpResource<User[]>('/api/users', {
    worker: 'http',
    timeout: 5000,
    defaultValue: [],
  });

  // Reactive factory — per-request timeout overrides resource/transport defaults (0 disables timeout)
  readonly selectedUser = workerHttpResource<User>(() => {
    const id = this.selectedId();
    return id
      ? {
          url: \`/api/users/\${id}\`,
          worker: 'http',
          timeout: 3000,
          workerContext: { cacheTags: ['users'] },
        }
      : undefined;
  });

  // Non-JSON typed sub-constructors: .text(), .blob(), and .arrayBuffer()
  readonly releaseNotes = workerHttpResource.text('/assets/release-notes.md', {
    worker: 'http',
    defaultValue: '',
  });

  readonly exportArchive = workerHttpResource.blob('/api/reports/latest.zip', {
    worker: 'http',
    timeout: 0,
  });

  readonly binaryTile = workerHttpResource.arrayBuffer('/api/tiles/0/0/0.pbf', {
    worker: 'http',
  });
}`,
  },
  {
    id: 'worker-http-infinite-resource',
    name: 'workerHttpInfiniteResource',
    symbolKind: 'function',
    description:
      'Creates a standalone, signal-driven infinite pagination resource wired to `WorkerHttpClient`, `WorkerHttpBackend.cacheInvalidations$`, and `WORKER_HTTP_RESOURCE_DEFAULTS_TOKEN`. Supports cursor/offset pagination, optional bidirectional `getPreviousPageParam`, `maxPages` sliding-window retention, automatic `AbortController` cancellation, and atomic sequential revalidation.',
    scope: 'provided',
    importPath: '@angular-helpers/worker-http/backend',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers with Web Workers support + SSR fallback',
    ssrSupport: 'ssr-safe',
    related: [
      'backend',
      'worker-http-resource',
      'worker-http-mutation',
      'provide-worker-http-testing',
    ],
    notes: [
      'Imported from @angular-helpers/worker-http/backend; requires provideWorkerHttpClient() (or provideWorkerHttpTesting() in tests).',
      'Pass a WorkerHttpInfiniteResourceRequestFactory<TPageParam> that reads reactive signals and returns a URL string, WorkerHttpResourceRequest, or undefined to stay idle.',
      'Configure WorkerHttpInfiniteResourceOptions with initialPageParam and getNextPageParam (plus optional getPreviousPageParam, maxPages, parse, worker, timeout, signal, context, workerContext, and refetch triggers).',
      'Returns WorkerHttpInfiniteResourceRef<TPage, TPageParam> with status: Signal<WorkerHttpInfiniteResourceStatus> ("idle" | "loading" | "reloading" | "resolved" | "error") and automatic cancellation on filter changes, reset(), or DestroyRef cleanup.',
    ],
    methods: [
      {
        name: 'workerHttpInfiniteResource',
        signature:
          'workerHttpInfiniteResource<TPage, TPageParam>(requestFactory: WorkerHttpInfiniteResourceRequestFactory<TPageParam>, options: WorkerHttpInfiniteResourceOptions<TPage, TPageParam>): WorkerHttpInfiniteResourceRef<TPage, TPageParam>',
        description:
          'Creates a reactive infinite pagination resource handle with pages, pageParams, status, error, loading flags, and fetch/revalidate actions.',
        returns: 'WorkerHttpInfiniteResourceRef<TPage, TPageParam>',
      },
      {
        name: 'pages',
        signature: 'readonly pages: Signal<readonly TPage[]>',
        description: 'Ordered list of currently retained pages.',
        returns: 'Signal<readonly TPage[]>',
      },
      {
        name: 'pageParams',
        signature: 'readonly pageParams: Signal<readonly TPageParam[]>',
        description: 'Ordered list of page parameters corresponding 1:1 with pages().',
        returns: 'Signal<readonly TPageParam[]>',
      },
      {
        name: 'status',
        signature: 'readonly status: Signal<WorkerHttpInfiniteResourceStatus>',
        description:
          'Current lifecycle status ("idle" | "loading" | "reloading" | "resolved" | "error").',
        returns: 'Signal<WorkerHttpInfiniteResourceStatus>',
      },
      {
        name: 'error',
        signature: 'readonly error: Signal<unknown>',
        description: 'Latest error thrown while fetching or revalidating a page, if any.',
        returns: 'Signal<unknown>',
      },
      {
        name: 'isLoading',
        signature: 'readonly isLoading: Signal<boolean>',
        description: 'Whether the initial load or a full sequential revalidation is in progress.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'isFetchingNextPage',
        signature: 'readonly isFetchingNextPage: Signal<boolean>',
        description: 'Whether fetchNextPage() is currently in flight.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'isFetchingPreviousPage',
        signature: 'readonly isFetchingPreviousPage: Signal<boolean>',
        description: 'Whether fetchPreviousPage() is currently in flight.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'hasNextPage',
        signature: 'readonly hasNextPage: Signal<boolean>',
        description: 'Whether getNextPageParam yields another page parameter.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'hasPreviousPage',
        signature: 'readonly hasPreviousPage: Signal<boolean>',
        description: 'Whether getPreviousPageParam yields a previous page parameter.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'fetchNextPage',
        signature: 'fetchNextPage(): Promise<void>',
        description: 'Fetches and appends the next page when hasNextPage() is true.',
        returns: 'Promise<void>',
      },
      {
        name: 'fetchPreviousPage',
        signature: 'fetchPreviousPage(): Promise<void>',
        description: 'Fetches and prepends the previous page when hasPreviousPage() is true.',
        returns: 'Promise<void>',
      },
      {
        name: 'reload',
        signature: 'reload(): Promise<void>',
        description:
          'Sequentially revalidates all currently loaded pages (or fetches the initial page if none are loaded) and updates pages() atomically.',
        returns: 'Promise<void>',
      },
      {
        name: 'reset',
        signature: 'reset(): void',
        description:
          'Cancels all in-flight page fetches and resets the resource back to "idle" with empty pages() and pageParams().',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { workerHttpInfiniteResource } from '@angular-helpers/worker-http/backend';

interface FeedPage {
  items: Array<{ id: string; title: string }>;
  nextCursor: string | null;
}

@Component({
  selector: 'app-activity-feed',
  template: \`
    @for (page of feed.pages(); track $index) {
      @for (item of page.items; track item.id) {
        <article>{{ item.title }}</article>
      }
    }
    @if (feed.hasNextPage()) {
      <button [disabled]="feed.isFetchingNextPage()" (click)="feed.fetchNextPage()">
        Load more
      </button>
    }
  \`,
})
export class ActivityFeedComponent {
  readonly query = signal('angular');

  readonly feed = workerHttpInfiniteResource<FeedPage, string | null>(
    (cursor) => {
      const q = this.query();
      if (!q) {
        return undefined;
      }
      const params: Record<string, string> = cursor ? { q, cursor } : { q };
      return {
        url: '/api/feed',
        params,
        worker: 'http',
        timeout: 8000,
        workerContext: { cacheTags: ['feed'] },
      };
    },
    {
      initialPageParam: null,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
      maxPages: 10,
    },
  );
}`,
  },
  {
    id: 'worker-http-mutation',
    name: 'workerHttpMutation',
    symbolKind: 'function',
    description:
      'Creates a declarative HTTP mutation primitive over `WorkerHttpClient` and `@angular-helpers/core` `mutationSignal` with reactive state, optimistic rollback hooks, `AbortSignal` cancellation, declarative cache invalidation, and offline-queued HTTP 202 detection.',
    scope: 'provided',
    importPath: '@angular-helpers/worker-http/backend',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers with Web Workers support + SSR fallback',
    ssrSupport: 'ssr-safe',
    related: ['backend', 'worker-http-resource'],
    notes: [
      'Imported from @angular-helpers/worker-http/backend and composes @angular-helpers/core mutationSignal with WorkerHttpClient.',
      'Forwards worker routing, timeout, workerContext, and AbortSignal into outgoing requests without mutating caller-supplied HttpContext instances.',
      'Automatically invokes WorkerHttpClient.invalidateCache() on success so subscribed workerHttpResource queries reload via cacheInvalidations$.',
      'Detects synthetic HTTP 202 offline-queued responses (queued: true, queueId) from offlineSyncQueueInterceptor via isQueued without entering an error state.',
    ],
    methods: [
      {
        name: 'workerHttpMutation',
        signature:
          'workerHttpMutation<TInput, TResult = unknown, TError = HttpErrorResponse, TContext = unknown>(requestFactory: WorkerHttpMutationRequestFactory<TInput>, options?: WorkerHttpMutationOptions<TResult, TError, TInput, TContext>): WorkerHttpMutation<TInput, TResult, TError>',
        description:
          'Creates a reactive HTTP mutation handle with mutate, mutateAsync, reset, status, isPending, value, error, and isQueued signals.',
        returns: 'WorkerHttpMutation<TInput, TResult, TError>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { workerHttpMutation, workerHttpResource } from '@angular-helpers/worker-http/backend';

interface User {
  id: number;
  name: string;
}

@Component({
  selector: 'app-user-creator',
  template: \`
    <button [disabled]="createUser.isPending()" (click)="addUser('Ada')">
      Add User
    </button>
    @if (createUser.isQueued()) {
      <p>Saved offline — will sync when reconnected.</p>
    }
  \`,
})
export class UserCreatorComponent {
  readonly users = workerHttpResource<User[]>('/api/users', {
    workerContext: { cacheTags: ['users'] },
    defaultValue: [],
  });

  readonly createUser = workerHttpMutation<{ name: string }, User>(
    (payload) => ({
      method: 'POST',
      url: '/api/users',
      body: payload,
      worker: 'http',
    }),
    {
      invalidateCache: { tags: ['users'] },
    },
  );

  async addUser(name: string): Promise<void> {
    await this.createUser.mutateAsync({ name });
  }
}`,
  },
  ...WORKER_HTTP_TESTING_ENTRIES,
];

export const WORKER_HTTP_INTERFACES = [
  {
    name: 'WorkerTransportConfig',
    description: 'Configuration for the worker transport.',
    fields: [
      {
        name: 'workerUrl',
        type: 'URL | string',
        description: 'URL to the worker script (pre-transpiled)',
      },
      {
        name: 'maxInstances?',
        type: 'number',
        description: 'Number of workers in the round-robin pool (default: 1)',
      },
      {
        name: 'serializer?',
        type: 'Serializer',
        description: 'Custom serializer (default: structuredCloneSerializer)',
      },
    ],
  },
  {
    name: 'WorkerInterceptorFn',
    description: 'Interceptor function signature.',
    fields: [
      {
        name: 'req',
        type: 'WorkerRequest',
        description: 'The request object',
      },
      {
        name: 'next',
        type: '(req: WorkerRequest) => Promise<WorkerResponse>',
        description: 'Function to call the next interceptor or fetch',
      },
    ],
  },
  {
    name: 'RetryConfig',
    description: 'Configuration for retry interceptor.',
    fields: [
      { name: 'maxRetries?', type: 'number', description: 'Max retry attempts (default: 3)' },
      {
        name: 'initialDelay?',
        type: 'number',
        description: 'Initial retry delay in ms (default: 1000)',
      },
      {
        name: 'backoffMultiplier?',
        type: 'number',
        description: 'Backoff multiplier (default: 2)',
      },
      {
        name: 'retryStatusCodes?',
        type: 'number[]',
        description: 'Status codes to retry (default: [408, 429, 500, 502, 503, 504])',
      },
      {
        name: 'retryOnNetworkError?',
        type: 'boolean',
        description: 'Retry on network errors (default: true)',
      },
    ],
  },
  {
    name: 'CacheConfig',
    description: 'Configuration for cache interceptor.',
    fields: [
      { name: 'ttl?', type: 'number', description: 'Cache TTL in ms (default: 60000)' },
      { name: 'maxEntries?', type: 'number', description: 'Max cache entries (default: 100)' },
      { name: 'methods?', type: 'string[]', description: "Methods to cache (default: ['GET'])" },
      {
        name: 'deduplicate?',
        type: 'boolean',
        description:
          'Deduplicate concurrent in-flight requests with the same canonical key (default: true)',
      },
    ],
  },
  {
    name: 'HmacSigningConfig',
    description: 'Configuration for HMAC signing interceptor.',
    fields: [
      {
        name: 'keyMaterial',
        type: 'ArrayBuffer | Uint8Array',
        description: 'Raw key bytes for HMAC import',
      },
      {
        name: 'algorithm?',
        type: "'SHA-256' | 'SHA-384' | 'SHA-512'",
        description: "Hash algorithm (default: 'SHA-256')",
      },
      {
        name: 'headerName?',
        type: 'string',
        description: "Header name for signature (default: 'X-HMAC-Signature')",
      },
      {
        name: 'payloadBuilder?',
        type: '(req: WorkerRequest) => string',
        description: 'Function to build the string to sign',
      },
    ],
  },
  {
    name: 'AutoSerializerConfig',
    description: 'Configuration for auto serializer.',
    fields: [
      {
        name: 'transferThreshold?',
        type: 'number',
        description: 'Size threshold for ArrayBuffer transfer in bytes (default: 102400)',
      },
    ],
  },
  {
    name: 'WorkerConfig',
    description: 'Single worker definition registered via withWorkerConfigs().',
    fields: [
      { name: 'id', type: 'string', description: 'Unique identifier used for routing' },
      {
        name: 'workerUrl',
        type: 'URL',
        description: 'URL of the worker script (passed to new Worker(url))',
      },
      {
        name: 'maxInstances?',
        type: 'number',
        description: 'Max worker instances in the pool (default: 1)',
      },
    ],
  },
  {
    name: 'WorkerRoute',
    description: 'URL-pattern to worker routing rule registered via withWorkerRoutes().',
    fields: [
      {
        name: 'pattern',
        type: 'RegExp | string',
        description: 'URL pattern to match (RegExp test or string prefix)',
      },
      { name: 'worker', type: 'string', description: 'Must match a WorkerConfig.id' },
      {
        name: 'priority?',
        type: 'number',
        description: 'Higher priority = evaluated first (default: 0)',
      },
    ],
  },
  {
    name: 'WorkerRequestOptions',
    description: 'HttpClient request options extended with optional per-request worker routing.',
    fields: [
      {
        name: 'worker?',
        type: 'string',
        description: 'Explicit worker id to use for this request. Overrides URL routing.',
      },
    ],
  },
  {
    name: 'OfflineCacheConfig',
    description: 'Configuration options for offlineCacheInterceptor.',
    fields: [
      {
        name: 'strategy?',
        type: "'network-first' | 'cache-first'",
        description:
          'Caching strategy: "network-first" (default) or "cache-first" (stale-while-revalidate).',
      },
      {
        name: 'cacheName?',
        type: 'string',
        description: 'Name of the Cache API storage bucket (default: "ah-http-offline-cache").',
      },
      {
        name: 'ttl?',
        type: 'number',
        description:
          'Time-to-live for cached responses in milliseconds (default: 86400000 ms = 24h).',
      },
      {
        name: 'bypassHeader?',
        type: 'string',
        description:
          'Custom header key to bypass the cache entirely (default: "X-Bypass-Offline-Cache").',
      },
      {
        name: 'logger?',
        type: 'WorkerHttpLogger',
        description:
          'Optional logger for cache write errors (defaults to silent NOOP_WORKER_HTTP_LOGGER).',
      },
      {
        name: 'deduplicate?',
        type: 'boolean',
        description:
          'Deduplicate concurrent in-flight requests and background revalidations (default: true).',
      },
    ],
  },
  {
    name: 'OfflineSyncConfig',
    description: 'Configuration options for offlineSyncQueueInterceptor.',
    fields: [
      {
        name: 'dbName?',
        type: 'string',
        description:
          'Name of the IndexedDB database to persist offline mutations (default: "ah_offline_sync").',
      },
      {
        name: 'bypassHeader?',
        type: 'string',
        description:
          'Custom header key to bypass mutation enqueuing (default: "X-Bypass-Offline-Sync").',
      },
      {
        name: 'store?',
        type: 'OfflineQueueStore',
        description:
          'Custom persistence store adapter (defaults to IndexedDBQueueStore; InMemoryQueueStore is available for SSR/tests).',
      },
      {
        name: 'logger?',
        type: 'WorkerHttpLogger',
        description:
          'Optional logger for queue events and errors (defaults to silent NOOP_WORKER_HTTP_LOGGER).',
      },
      {
        name: 'messages?',
        type: 'OfflineSyncMessages',
        description:
          'Optional custom messages for 202 queued responses (queued) and enqueue failures (enqueueFailed).',
      },
    ],
  },
  {
    name: 'WorkerHttpResourceRequest',
    description:
      'Request configuration accepted by workerHttpResource and workerHttpInfiniteResource factories. Extends Angular HttpResourceRequest with typed worker routing, per-request timeout overrides, and workerContext metadata.',
    fields: [
      {
        name: 'worker?',
        type: 'string | null',
        description:
          'Target worker ID. Overrides URL-pattern routing and resource-level worker option.',
      },
      {
        name: 'timeout?',
        type: 'number',
        description:
          'Per-request timeout in milliseconds. Overrides transport requestTimeout and resource-level timeout; 0 or non-finite disables the timeout for this request.',
      },
      {
        name: 'workerContext?',
        type: 'Record<string, unknown>',
        description:
          'Structured-clone-safe metadata entries forwarded into SerializableRequest.context for worker and fallback interceptors (merged into WORKER_HTTP_CONTEXT).',
      },
    ],
  },
  {
    name: 'WorkerHttpInfiniteResourceOptions',
    description:
      'Configuration options for workerHttpInfiniteResource (extends WorkerHttpResourceRefetchOptions).',
    fields: [
      {
        name: 'initialPageParam',
        type: 'TPageParam',
        description: 'Page parameter used to fetch the initial page.',
      },
      {
        name: 'getNextPageParam',
        type: '(lastPage: TPage, allPages: readonly TPage[], lastPageParam: TPageParam, allPageParams: readonly TPageParam[]) => TPageParam | null | undefined',
        description:
          'Computes the next page parameter from the most recently loaded page; return null or undefined when no more pages exist.',
      },
      {
        name: 'getPreviousPageParam?',
        type: '(firstPage: TPage, allPages: readonly TPage[], firstPageParam: TPageParam, allPageParams: readonly TPageParam[]) => TPageParam | null | undefined',
        description:
          'Optional function to compute a previous page parameter for bidirectional pagination.',
      },
      {
        name: 'maxPages?',
        type: 'number',
        description:
          'Maximum number of pages retained in memory (sliding window trimming oldest pages from the opposite end).',
      },
      {
        name: 'parse?',
        type: '(raw: unknown) => TPage',
        description: 'Optional parser/transformer applied to each raw response body.',
      },
      {
        name: 'worker?',
        type: 'string | null',
        description: 'Target worker ID overriding URL-pattern routing.',
      },
      {
        name: 'timeout?',
        type: 'number',
        description:
          'Per-request timeout in milliseconds overriding transport requestTimeout (0 or non-finite disables timeout).',
      },
      {
        name: 'signal?',
        type: 'AbortSignal',
        description: 'External AbortSignal linked to every in-flight page fetch.',
      },
      {
        name: 'context?',
        type: 'HttpContext',
        description: 'Optional HttpContext whose tokens are copied into every outgoing request.',
      },
      {
        name: 'workerContext?',
        type: 'Record<string, unknown>',
        description: 'Structured-clone-safe metadata forwarded into WORKER_HTTP_CONTEXT.',
      },
      {
        name: 'injector?',
        type: 'Injector',
        description:
          'Explicit Injector to use when calling workerHttpInfiniteResource outside an Angular injection context.',
      },
    ],
  },
  ...WORKER_HTTP_TESTING_INTERFACES,
];
