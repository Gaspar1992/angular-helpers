import { cacheInterceptor } from './cache-interceptor';
import { contentIntegrityInterceptor } from './content-integrity-interceptor';
import { hmacSigningInterceptor } from './hmac-signing-interceptor';
import { loggingInterceptor } from './logging-interceptor';
import { rateLimitInterceptor } from './rate-limit-interceptor';
import { retryInterceptor } from './retry-interceptor';
import { buildChain, executeFetch } from './worker-fetch-executor';
import type { RequestHandler } from './worker-fetch-executor';
import { attachRequestLoop } from './worker-message-loop';
import { attachPortLoop } from './worker-port-loop';
import {
  createWorkerCacheRegistry,
  runWithCacheRegistry,
  type WorkerCacheRegistry,
} from './worker-cache-registry';
import type { WorkerInterceptorInitMessage, WorkerInterceptorSpec } from './interceptor-spec.types';
import type { WorkerInterceptorFn } from './worker-interceptor.types';

const INIT_MESSAGE_TYPE: WorkerInterceptorInitMessage['type'] = 'init-interceptors';

type CustomFactory = (config?: unknown) => WorkerInterceptorFn;

const customRegistry = new Map<string, CustomFactory>();

/**
 * Registers a custom interceptor factory that can be referenced from
 * `withWorkerInterceptors([workerCustom('my-name', config)])`.
 *
 * Must be called inside the worker file BEFORE `createConfigurableWorkerPipeline()`.
 *
 * @example
 * ```typescript
 * // app.worker.ts
 * import { createConfigurableWorkerPipeline, registerInterceptor } from '@angular-helpers/worker-http/interceptors';
 *
 * registerInterceptor('auth-token', (config: { token: string }) => async (req, next) => {
 *   const headers = { ...req.headers, authorization: [`Bearer ${config.token}`] };
 *   return next({ ...req, headers });
 * });
 *
 * createConfigurableWorkerPipeline();
 * ```
 */
export function registerInterceptor(name: string, factory: CustomFactory): void {
  customRegistry.set(name, factory);
}

/** Test-only: clears the custom registry. */
export function __clearCustomRegistry(): void {
  customRegistry.clear();
}

/**
 * Resolves a single spec to its concrete `WorkerInterceptorFn`.
 *
 * Exported for test use. Throws on unknown `kind` or unregistered custom name
 * so misconfiguration fails loudly at init time, not on the first request.
 */
export function resolveSpec(spec: WorkerInterceptorSpec): WorkerInterceptorFn {
  switch (spec.kind) {
    case 'logging':
      return loggingInterceptor(spec.config);
    case 'retry':
      return retryInterceptor(spec.config);
    case 'cache':
      return cacheInterceptor(spec.config);
    case 'hmac-signing':
      return hmacSigningInterceptor(spec.config);
    case 'rate-limit':
      return rateLimitInterceptor(spec.config);
    case 'content-integrity':
      return contentIntegrityInterceptor(spec.config);
    case 'custom': {
      const factory = customRegistry.get(spec.name);
      if (typeof factory !== 'function') {
        throw new Error(
          `[worker-http] Custom interceptor "${spec.name}" was not registered. ` +
            `Call registerInterceptor("${spec.name}", factory) in your worker file before createConfigurableWorkerPipeline().`,
        );
      }
      return factory(spec.config);
    }
    default: {
      const exhaustive: never = spec;
      throw new Error(`[worker-http] Unknown interceptor spec kind: ${JSON.stringify(exhaustive)}`);
    }
  }
}

const BUFFERABLE_MESSAGE_TYPES = new Set([
  'batch',
  'request',
  'cancel',
  'ping',
  'cache-invalidate',
]);

interface PendingSharedPort {
  port: MessagePort;
  listener: (event: MessageEvent) => void;
  pending: MessageEvent[];
}

function createSharedWorkerConfigurablePipeline(): void {
  const pendingPorts: PendingSharedPort[] = [];
  let initialized = false;
  let sharedChain: RequestHandler | null = null;
  let sharedCacheRegistry: WorkerCacheRegistry | null = null;
  let fallbackScheduled = false;

  const finalize = (specs: readonly WorkerInterceptorSpec[]) => {
    if (initialized) return;
    initialized = true;

    const connectedPorts = pendingPorts.splice(0, pendingPorts.length);
    for (const entry of connectedPorts) {
      entry.port.removeEventListener('message', entry.listener as EventListener);
    }

    // Resolve specs before attaching loops so unregistered custom factories fail loudly.
    const pipelineCacheRegistry = createWorkerCacheRegistry();
    const fns = runWithCacheRegistry(pipelineCacheRegistry, () =>
      specs.map((spec) => resolveSpec(spec)),
    );
    sharedCacheRegistry = pipelineCacheRegistry;
    sharedChain = buildChain(fns, (req, signal, onEvent) => executeFetch(req, signal, onEvent));

    for (const entry of connectedPorts) {
      attachPortLoop(entry.port, sharedChain, sharedCacheRegistry);
      for (const buffered of entry.pending) {
        entry.port.dispatchEvent(buffered);
      }
    }
  };

  const connectHandler = (event: MessageEvent) => {
    const port = event.ports?.[0];
    if (!port) return;

    if (sharedChain && sharedCacheRegistry) {
      attachPortLoop(port, sharedChain, sharedCacheRegistry);
      port.start();
      return;
    }

    if (initialized) {
      // Initialization already failed loudly; do not buffer or fall back to an empty chain.
      return;
    }

    const pending: MessageEvent[] = [];
    const listener = (messageEvent: MessageEvent) => {
      if (initialized) return;
      const data = messageEvent.data ?? {};

      if (data.type === INIT_MESSAGE_TYPE) {
        const specs = (data as WorkerInterceptorInitMessage).specs ?? [];
        finalize(specs);
        return;
      }

      if (BUFFERABLE_MESSAGE_TYPES.has(data.type)) {
        pending.push(messageEvent);
        if (!fallbackScheduled) {
          fallbackScheduled = true;
          queueMicrotask(() => {
            if (!initialized) {
              finalize([]);
            }
          });
        }
      }
    };

    pendingPorts.push({ port, listener, pending });
    port.addEventListener('message', listener as EventListener);
    port.start();
  };

  self.addEventListener('connect', connectHandler as EventListener);
}

/**
 * Creates a worker-side pipeline whose interceptor chain is supplied at
 * runtime via the init handshake message sent by `WorkerHttpBackend`.
 *
 * Behavior:
 *  - Supports both Dedicated Workers (`self.onmessage`) and Shared Workers
 *    (`'onconnect' in self`), sharing a single initialized interceptor chain
 *    across all connected `MessagePort` instances in `SharedWorker` mode.
 *  - Listens for the first `init-interceptors` message and builds the chain
 *    from the received specs.
 *  - Until init arrives, incoming `batch`, `request`, `cancel`, and `ping`
 *    messages are buffered (per port in `SharedWorker` mode) and replayed once
 *    the chain is ready.
 *  - If no init arrives (e.g. worker used standalone without
 *    `withWorkerInterceptors`), the pipeline falls back to an empty chain on
 *    the next microtask so every request goes straight to `fetch()`.
 *
 * Custom interceptor factories must be registered with
 * `registerInterceptor(name, factory)` before this call.
 */
export function createConfigurableWorkerPipeline(): void {
  if ('onconnect' in self) {
    createSharedWorkerConfigurablePipeline();
    return;
  }

  type PendingMessage = MessageEvent;
  const pending: PendingMessage[] = [];
  let initialized = false;
  let fallbackScheduled = false;

  const finalize = (specs: readonly WorkerInterceptorSpec[]) => {
    if (initialized) return;
    initialized = true;
    // Clear initial handler to prevent double handling and infinite loops.
    self.onmessage = null;

    // Resolve specs before attaching the loop so unregistered custom factories fail loudly.
    const pipelineCacheRegistry = createWorkerCacheRegistry();
    const fns = runWithCacheRegistry(pipelineCacheRegistry, () =>
      specs.map((spec) => resolveSpec(spec)),
    );
    const chain = buildChain(fns, (req, signal, onEvent) => executeFetch(req, signal, onEvent));

    // Swap to the regular request loop and replay any buffered messages.
    attachRequestLoop(chain, pipelineCacheRegistry);

    const bufferedMessages = pending.splice(0, pending.length);
    for (const buffered of bufferedMessages) {
      self.dispatchEvent(buffered);
    }
  };

  const initialHandler = (event: MessageEvent) => {
    if (initialized) return;
    const data = event.data ?? {};

    if (data.type === INIT_MESSAGE_TYPE) {
      const specs = (data as WorkerInterceptorInitMessage).specs ?? [];
      finalize(specs);
      return;
    }

    if (BUFFERABLE_MESSAGE_TYPES.has(data.type)) {
      pending.push(event);
      if (!fallbackScheduled) {
        fallbackScheduled = true;
        queueMicrotask(() => {
          if (!initialized) {
            finalize([]);
          }
        });
      }
    }
  };

  self.onmessage = initialHandler;
}
