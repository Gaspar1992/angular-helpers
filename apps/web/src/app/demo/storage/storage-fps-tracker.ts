export function startFpsTracker(onFps: (fps: number) => void): () => void {
  if (
    typeof requestAnimationFrame !== 'function' ||
    typeof cancelAnimationFrame !== 'function' ||
    typeof performance === 'undefined' ||
    typeof performance.now !== 'function'
  ) {
    return () => undefined;
  }

  let frames = 0;
  let lastTime = performance.now();
  let animFrameId: number | null = null;
  let stopped = false;

  const tick = () => {
    if (stopped) return;
    frames++;
    const now = performance.now();
    if (now >= lastTime + 1000) {
      onFps(Math.round((frames * 1000) / (now - lastTime)));
      frames = 0;
      lastTime = now;
    }
    animFrameId = requestAnimationFrame(tick);
  };

  animFrameId = requestAnimationFrame(tick);

  return () => {
    stopped = true;
    if (animFrameId !== null) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
  };
}
