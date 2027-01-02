import type { ServiceDoc } from '../../models/doc-meta.model';

export const BROWSER_WEB_APIS_WORKER_COMPUTE_SERVICES: ServiceDoc[] = [
  {
    id: 'web-worker',
    name: 'WebWorkerService',
    symbolKind: 'service',
    description:
      'Manages Web Worker lifecycle — creation, typed message passing, status tracking, and cleanup — with an Observable-based API.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/realtime',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    related: ['core/worker-pool', 'core/is-transferable', 'worker-http/backend'],
    notes: [
      'Worker scripts must be served from the same origin.',
      'Workers are auto-terminated on component destroy via DestroyRef.',
    ],
    category: 'worker-compute',
    methods: [
      {
        name: 'createWorker',
        signature: 'createWorker(name: string, scriptUrl: string): Observable<WorkerStatus>',
        description: `Create a worker. Idempotent: calling twice with the same name returns the
existing entry without recreating the worker.

Returns an \`Observable<WorkerStatus>\` for backward compatibility. Prefer
 for new code.`,
        returns: 'Observable<WorkerStatus>',
      },
      {
        name: 'createWorkerSignal',
        signature: 'createWorkerSignal(name: string, scriptUrl: string): Signal<WorkerStatus>',
        description: `Create a worker (signal-first). Returns the status signal; status is also
accessible later via .`,
        returns: 'Signal<WorkerStatus>',
      },
      {
        name: 'terminateWorker',
        signature: 'terminateWorker(name: string): void',
        description:
          'Terminates a single managed Web Worker by name and cleans up its streams and status.',
        returns: 'void',
      },
      {
        name: 'terminateAllWorkers',
        signature: 'terminateAllWorkers(): void',
        description: 'Terminates all managed Web Workers and clears internal registries.',
        returns: 'void',
      },
      {
        name: 'postMessage',
        signature: 'postMessage(workerName: string, task: WorkerTask): void',
        description: 'Send a fire-and-forget message. Use  when you need a reply.',
        returns: 'void',
      },
      {
        name: 'request',
        signature:
          'request(workerName: string, type: string, data: TReq, opts?: WorkerRequestOptions): Promise<TRes>',
        description: `Send a message and await a correlated response. The worker MUST send back a
message containing \`correlationId\` matching the request id.

\`\`\`ts
const result = await ws.request<{ ok: boolean }>('worker', 'compute', { n: 1 });
\`\`\``,
        returns: 'Promise<TRes>',
      },
      {
        name: 'getMessages',
        signature: 'getMessages(workerName: string): Observable<WorkerMessage<T>>',
        description: 'Returns an Observable of all messages emitted by the named Web Worker.',
        returns: 'Observable<WorkerMessage<T>>',
      },
      {
        name: 'getMessagesByType',
        signature:
          'getMessagesByType(workerName: string, type: string): Observable<WorkerMessage<T>>',
        description:
          'Returns an Observable of messages from the named Web Worker filtered by message type.',
        returns: 'Observable<WorkerMessage<T>>',
      },
      {
        name: 'getStatus',
        signature: 'getStatus(workerName: string): Observable<WorkerStatus>',
        description:
          'Returns an Observable emitting lifecycle status transitions for the named Web Worker.',
        returns: 'Observable<WorkerStatus>',
      },
      {
        name: 'getStatusSignal',
        signature: 'getStatusSignal(workerName: string): Signal<WorkerStatus>',
        description:
          "Returns a reactive Angular Signal<WorkerStatus> tracking the named Web Worker's status.",
        returns: 'Signal<WorkerStatus>',
      },
      {
        name: 'getCurrentStatus',
        signature: 'getCurrentStatus(workerName: string): WorkerStatus | undefined',
        description:
          'Synchronously returns the current WorkerStatus of the named Web Worker, or undefined if not found.',
        returns: 'WorkerStatus | undefined',
      },
      {
        name: 'getAllStatuses',
        signature: 'getAllStatuses(): Map<string, WorkerStatus>',
        description: 'Returns a Map of all managed worker names to their current WorkerStatus.',
        returns: 'Map<string, WorkerStatus>',
      },
      {
        name: 'isWorkerRunning',
        signature: 'isWorkerRunning(workerName: string): boolean',
        description: 'Returns true if the named Web Worker exists and is currently running.',
        returns: 'boolean',
      },
      {
        name: 'getNativeWorker',
        signature: 'getNativeWorker(name: string): Worker | undefined',
        description:
          'Returns the underlying native Worker instance for the given name, or undefined if not found.',
        returns: 'Worker | undefined',
      },
      {
        name: 'getAllWorkers',
        signature: 'getAllWorkers(): Map<string, Worker>',
        description: 'Returns a Map of all active worker names to their native Worker instances.',
        returns: 'Map<string, Worker>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { WebWorkerService } from '@angular-helpers/browser-web-apis/realtime';

@Component({
  selector: 'app-web-worker-demo',
  providers: [WebWorkerService],
  template: \`<section><h2>WebWorkerService</h2></section>\`,
})
export class ProcessingComponent {
  private workerService = inject(WebWorkerService);

  process(data: unknown[]) {
    this.workerService.createWorker('processor', '/assets/workers/processor.js')
      .subscribe(status => console.log('Worker status:', status));

    this.workerService.getMessages<unknown[]>('processor')
      .subscribe(msg => console.log('Result:', msg.data));

    this.workerService.postMessage('processor', {
      id: crypto.randomUUID(),
      type: 'process',
      data,
    });
  }
}`,
  },
  {
    id: 'web-locks',
    name: 'WebLocksService',
    symbolKind: 'service',
    apiName: 'Web Locks',
    description:
      'Coordinates exclusive or shared access to a named resource across tabs and workers using the Web Locks API. Useful for preventing concurrent operations on shared resources.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/system',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Locks are automatically released when the callback completes or rejects.',
      'Use query() for diagnostics only — do not gate critical logic on it.',
    ],
    category: 'worker-compute',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description:
          'Returns true when the Web Locks API (navigator.locks) is available in the current environment.',
        returns: 'boolean',
      },
      {
        name: 'acquire',
        signature:
          'acquire(name: string, callback: () => Promise<T> | T, options: LockOptionsLike): Promise<T>',
        description: `Acquire a lock and run the callback while holding it. The lock is released
automatically when the callback resolves or rejects.`,
        returns: 'Promise<T>',
      },
      {
        name: 'query',
        signature: 'query(): Promise<LockManagerSnapshot>',
        description: `Query the current lock state. Useful for diagnostics and tests; do not gate
critical-section logic on this — it's a snapshot, not a reservation.`,
        returns: 'Promise<LockManagerSnapshot>',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { WebLocksService } from '@angular-helpers/browser-web-apis/system';

@Component({
  selector: 'app-web-locks-demo',
  providers: [WebLocksService],
  template: \`<section><h2>WebLocksService</h2></section>\`,
})
export class SyncComponent {
  private locks = inject(WebLocksService);

  async syncUserData() {
    // Only one tab can execute this at a time
    await this.locks.acquire('user-cache', async () => {
      await this.performSync();
    });
  }

  private async performSync(): Promise<void> {
    // Sync user state safely across tabs
  }
}`,
    fnVersion: {
      name: 'injectWebLocks',
      importPath: '@angular-helpers/browser-web-apis/system',
      returnType: 'WebLocksRef',
      description: `Signal-first, SSR-safe wrapper for the Web Locks API (\`navigator.locks\`). Tracks \`isSupported\`, \`activeLocks\`, and \`error\` signals while coordinating exclusive or shared locks across tabs and workers.`,
      fields: [
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: `True when \`navigator.locks\` is available in the current environment.`,
        },
        {
          name: 'activeLocks',
          type: 'Signal<string[]>',
          description: 'Names of locks currently held through this ref.',
        },
        {
          name: 'error',
          type: 'Signal<string | null>',
          description: 'Last error message from a failed lock operation, or null.',
        },
        {
          name: 'acquire',
          type: '<T>(name: string, callback: () => Promise<T> | T, options?: WebLockOptions) => Promise<T>',
          description: 'Acquires a named lock, runs the callback, and releases automatically.',
        },
        {
          name: 'query',
          type: '() => Promise<WebLockManagerSnapshot>',
          description: 'Returns a diagnostic snapshot of held and pending locks.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectWebLocks } from '@angular-helpers/browser-web-apis/system';

@Component({
  selector: 'app-lock-sync',
  template: \`
    <button (click)="sync()" [disabled]="!locks.isSupported()">Sync</button>
    <p>Active locks: {{ locks.activeLocks().length }}</p>
  \`,
})
export class LockSyncComponent {
  protected readonly locks = injectWebLocks();

  async sync(): Promise<void> {
    await this.locks.acquire('user-sync', async () => {
      await Promise.resolve();
    });
  }
}`,
    },
  },
];
