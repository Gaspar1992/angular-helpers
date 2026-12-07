/**
 * Logger interface for worker-http interceptors.
 * Follows the Null Object pattern via {@link NOOP_WORKER_HTTP_LOGGER} by default.
 */
export interface WorkerHttpLogger {
  log?(message: string, ...args: unknown[]): void;
  warn?(message: string, ...args: unknown[]): void;
  error?(message: string, ...args: unknown[]): void;
}

export const NOOP_WORKER_HTTP_LOGGER: Required<WorkerHttpLogger> = {
  log: () => {},
  warn: () => {},
  error: () => {},
};
