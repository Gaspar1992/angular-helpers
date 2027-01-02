// Observer services
export {
  IntersectionObserverService,
  type IntersectionObserverOptions,
} from './services/intersection-observer.service';
export {
  ResizeObserverService,
  type ResizeObserverOptions,
  type ElementSize,
} from './services/resize-observer.service';
export {
  MutationObserverService,
  type MutationObserverOptions,
} from './services/mutation-observer.service';
export {
  PerformanceObserverService,
  type PerformanceEntryType,
  type PerformanceObserverConfig,
} from './services/performance-observer.service';

// Signal inject* functions
export {
  injectIntersectionObserver,
  type InjectIntersectionObserverOptions,
  type IntersectionRef,
  type IntersectionRootInput,
} from './fns/inject-intersection-observer';
export { injectResizeObserver, type ResizeRef } from './fns/inject-resize-observer';
export { injectMutationObserver, type MutationRef } from './fns/inject-mutation-observer';
export {
  injectPerformanceObserver,
  type PerformanceObserverOptions,
  type PerformanceObserverRef,
} from './fns/inject-performance-observer';

// Providers
export { provideIntersectionObserver } from './providers/intersection-observer';
export { provideResizeObserver } from './providers/resize-observer';
export { provideMutationObserver } from './providers/mutation-observer';
export { providePerformanceObserver } from './providers/performance-observer';
