import { HttpContext, HttpContextToken } from '@angular/common/http';
import { describe, expect, it } from 'vitest';

import { mergeWorkerHttpContext } from './worker-http-context-utils';
import {
  WORKER_HTTP_CONTEXT,
  WORKER_HTTP_SIGNAL,
  WORKER_HTTP_TIMEOUT,
  WORKER_TARGET,
} from './worker-http-tokens';

const CUSTOM_FLAG = new HttpContextToken<string>(() => 'default');
const SECOND_FLAG = new HttpContextToken<number>(() => 0);

describe('mergeWorkerHttpContext', () => {
  it('defaults WORKER_TARGET to null and omits optional tokens when called with empty options', () => {
    const result = mergeWorkerHttpContext();

    expect(result.context.has(WORKER_TARGET)).toBe(true);
    expect(result.context.get(WORKER_TARGET)).toBeNull();
    expect(result.context.has(WORKER_HTTP_CONTEXT)).toBe(false);
    expect(result.context.has(WORKER_HTTP_TIMEOUT)).toBe(false);
    expect(result.context.has(WORKER_HTTP_SIGNAL)).toBe(false);
    expect(result.workerContext).toBeUndefined();
    expect(result.injectedCacheBypass).toBe(false);
  });

  it('merges baseContext, baseWorkerContext, requestContext, and requestWorkerContext in exact precedence order without mutating callers', () => {
    const baseContext = new HttpContext()
      .set(CUSTOM_FLAG, 'base')
      .set(SECOND_FLAG, 42)
      .set(WORKER_HTTP_CONTEXT, {
        fromBaseToken: true,
        layer1: 'baseToken',
        layer2: 'baseToken',
        layer3: 'baseToken',
      });
    const baseWorkerContext = {
      fromBaseWorker: true,
      layer1: 'baseWorker',
      layer2: 'baseWorker',
      layer3: 'baseWorker',
    };
    const requestContext = new HttpContext().set(CUSTOM_FLAG, 'request').set(WORKER_HTTP_CONTEXT, {
      fromReqToken: true,
      layer2: 'reqToken',
      layer3: 'reqToken',
    });
    const requestWorkerContext = {
      fromReqWorker: true,
      layer3: 'reqWorker',
    };

    const result = mergeWorkerHttpContext({
      baseContext,
      baseWorkerContext,
      requestContext,
      requestWorkerContext,
    });

    expect(result.context).not.toBe(baseContext);
    expect(result.context).not.toBe(requestContext);
    expect(result.context.get(CUSTOM_FLAG)).toBe('request');
    expect(result.context.get(SECOND_FLAG)).toBe(42);

    const expectedMerged = {
      fromBaseToken: true,
      fromBaseWorker: true,
      fromReqToken: true,
      fromReqWorker: true,
      layer1: 'baseWorker',
      layer2: 'reqToken',
      layer3: 'reqWorker',
    };
    expect(result.workerContext).toEqual(expectedMerged);
    expect(result.context.get(WORKER_HTTP_CONTEXT)).toEqual(expectedMerged);

    // Caller contexts and workerContext objects must remain untouched
    expect(baseContext.has(WORKER_TARGET)).toBe(false);
    expect(baseContext.get(CUSTOM_FLAG)).toBe('base');
    expect(baseContext.get(WORKER_HTTP_CONTEXT)).toEqual({
      fromBaseToken: true,
      layer1: 'baseToken',
      layer2: 'baseToken',
      layer3: 'baseToken',
    });
    expect(requestContext.has(WORKER_TARGET)).toBe(false);
    expect(requestContext.has(SECOND_FLAG)).toBe(false);
    expect(requestContext.get(WORKER_HTTP_CONTEXT)).toEqual({
      fromReqToken: true,
      layer2: 'reqToken',
      layer3: 'reqToken',
    });
    expect(baseWorkerContext).toEqual({
      fromBaseWorker: true,
      layer1: 'baseWorker',
      layer2: 'baseWorker',
      layer3: 'baseWorker',
    });
    expect(requestWorkerContext).toEqual({
      fromReqWorker: true,
      layer3: 'reqWorker',
    });
  });

  it('injects cacheBypass: true only when cacheBypass is requested and not already true', () => {
    const emptyInjected = mergeWorkerHttpContext({ cacheBypass: true });
    expect(emptyInjected.injectedCacheBypass).toBe(true);
    expect(emptyInjected.workerContext).toEqual({ cacheBypass: true });
    expect(emptyInjected.context.get(WORKER_HTTP_CONTEXT)).toEqual({ cacheBypass: true });

    const falseOverridden = mergeWorkerHttpContext({
      baseWorkerContext: { cacheBypass: false, tag: 'users' },
      cacheBypass: true,
    });
    expect(falseOverridden.injectedCacheBypass).toBe(true);
    expect(falseOverridden.workerContext).toEqual({ cacheBypass: true, tag: 'users' });

    const alreadyTrue = mergeWorkerHttpContext({
      requestWorkerContext: { cacheBypass: true, tag: 'users' },
      cacheBypass: true,
    });
    expect(alreadyTrue.injectedCacheBypass).toBe(false);
    expect(alreadyTrue.workerContext).toEqual({ cacheBypass: true, tag: 'users' });

    const disabled = mergeWorkerHttpContext({
      baseWorkerContext: { tag: 'users' },
      cacheBypass: false,
    });
    expect(disabled.injectedCacheBypass).toBe(false);
    expect(disabled.workerContext).toEqual({ tag: 'users' });
  });

  it('handles WORKER_TARGET explicit values, context preservation, and null defaulting', () => {
    const fromBase = new HttpContext().set(WORKER_TARGET, 'base-worker');
    const preserved = mergeWorkerHttpContext({ baseContext: fromBase });
    expect(preserved.context.get(WORKER_TARGET)).toBe('base-worker');

    const overriddenByString = mergeWorkerHttpContext({
      baseContext: fromBase,
      worker: 'explicit-worker',
    });
    expect(overriddenByString.context.get(WORKER_TARGET)).toBe('explicit-worker');

    const overriddenByNull = mergeWorkerHttpContext({
      baseContext: fromBase,
      worker: null,
    });
    expect(overriddenByNull.context.get(WORKER_TARGET)).toBeNull();
  });

  it('sets WORKER_HTTP_TIMEOUT when defined and preserves existing timeout otherwise', () => {
    const fromBase = new HttpContext().set(WORKER_HTTP_TIMEOUT, 5000);

    const preserved = mergeWorkerHttpContext({ baseContext: fromBase });
    expect(preserved.context.get(WORKER_HTTP_TIMEOUT)).toBe(5000);

    const overridden = mergeWorkerHttpContext({ baseContext: fromBase, timeout: 0 });
    expect(overridden.context.get(WORKER_HTTP_TIMEOUT)).toBe(0);
  });

  it('sets WORKER_HTTP_SIGNAL when an AbortSignal is provided', () => {
    const controller = new AbortController();
    const result = mergeWorkerHttpContext({ signal: controller.signal });

    expect(result.context.has(WORKER_HTTP_SIGNAL)).toBe(true);
    expect(result.context.get(WORKER_HTTP_SIGNAL)).toBe(controller.signal);
  });

  it('ignores non-object WORKER_HTTP_CONTEXT values in source contexts', () => {
    const invalidContext = new HttpContext().set(
      WORKER_HTTP_CONTEXT,
      null as unknown as Record<string, unknown>,
    );
    const result = mergeWorkerHttpContext({ baseContext: invalidContext });

    expect(result.workerContext).toBeUndefined();
    expect(result.context.has(WORKER_HTTP_CONTEXT)).toBe(false);
  });
});
