export function startMessagePort(target: Worker | MessagePort): void {
  if ('start' in target && typeof target.start === 'function') {
    target.start();
  }
}
