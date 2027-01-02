export function linkAbortSignal(
  controller: AbortController,
  externalSignal?: AbortSignal,
): () => void {
  if (!externalSignal) {
    return () => {};
  }
  if (externalSignal.aborted) {
    controller.abort(externalSignal.reason);
    return () => {};
  }
  const onAbort = (): void => {
    if (!controller.signal.aborted) {
      controller.abort(externalSignal.reason);
    }
  };
  externalSignal.addEventListener('abort', onAbort, { once: true });
  return () => {
    externalSignal.removeEventListener('abort', onAbort);
  };
}
