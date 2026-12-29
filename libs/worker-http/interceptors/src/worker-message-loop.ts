import { attachPortLoop } from './worker-port-loop';
import type { WorkerCacheRegistry } from './worker-cache-registry';
import type { RequestHandler } from './worker-fetch-executor';

/**
 * Wires up the worker's request handler around a built request chain.
 *
 * Automatically detects if running in a Dedicated Worker or Shared Worker context
 * and attaches the appropriate listeners.
 */
export function attachRequestLoop(
  chain: RequestHandler,
  cacheRegistry?: WorkerCacheRegistry,
): () => void {
  const disposers: Array<() => void> = [];

  // Shared Worker context
  if ('onconnect' in self) {
    const connectHandler = (event: any) => {
      const port = event.ports[0];
      disposers.push(
        cacheRegistry ? attachPortLoop(port, chain, cacheRegistry) : attachPortLoop(port, chain),
      );
      port.start();
    };
    self.addEventListener('connect', connectHandler);
    disposers.push(() => self.removeEventListener('connect', connectHandler));
  } else {
    // Dedicated Worker context
    disposers.push(
      cacheRegistry
        ? attachPortLoop(self as any, chain, cacheRegistry)
        : attachPortLoop(self as any, chain),
    );
  }

  return () => {
    for (const dispose of disposers) {
      dispose();
    }
    disposers.length = 0;
  };
}
