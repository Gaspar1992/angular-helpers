import { TestBed } from '@angular/core/testing';
import {
  createEnvironmentInjector,
  EnvironmentInjector,
  runInInjectionContext,
} from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { createPausable } from './pausable';

describe('createPausable', () => {
  it('should start active by default and invoke teardown on pause and destroy', () => {
    const teardown = vi.fn();
    const onStart = vi.fn(() => teardown);
    const onStop = vi.fn();
    const onDispose = vi.fn();

    const envInjector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));

    const controller = runInInjectionContext(envInjector, () =>
      createPausable({ onStart, onStop, onDispose }),
    );

    expect(controller.isActive()).toBe(true);
    expect(onStart).toHaveBeenCalledTimes(1);

    // Idempotent resume while already active
    controller.resume();
    expect(onStart).toHaveBeenCalledTimes(1);

    // Pause invokes teardown and onStop
    controller.pause();
    expect(controller.isActive()).toBe(false);
    expect(teardown).toHaveBeenCalledTimes(1);
    expect(onStop).toHaveBeenCalledTimes(1);

    // Idempotent pause while already paused
    controller.pause();
    expect(teardown).toHaveBeenCalledTimes(1);
    expect(onStop).toHaveBeenCalledTimes(1);

    // Resume restarts
    controller.resume();
    expect(controller.isActive()).toBe(true);
    expect(onStart).toHaveBeenCalledTimes(2);

    // Destroy permanently stops and invokes teardown + onDispose
    envInjector.destroy();
    expect(controller.isActive()).toBe(false);
    expect(teardown).toHaveBeenCalledTimes(2);
    expect(onDispose).toHaveBeenCalledTimes(1);

    // Resume after destroy is a no-op
    controller.resume();
    expect(controller.isActive()).toBe(false);
    expect(onStart).toHaveBeenCalledTimes(2);
  });

  it('should skip initial start when immediate is false until resume is called', () => {
    const teardown = vi.fn();
    const onStart = vi.fn(() => teardown);

    TestBed.runInInjectionContext(() => {
      const controller = createPausable({ immediate: false, onStart });

      expect(controller.isActive()).toBe(false);
      expect(onStart).not.toHaveBeenCalled();

      controller.resume();
      expect(controller.isActive()).toBe(true);
      expect(onStart).toHaveBeenCalledTimes(1);

      controller.pause();
      expect(controller.isActive()).toBe(false);
      expect(teardown).toHaveBeenCalledTimes(1);
    });
  });

  it('should permanently dispose on stop so subsequent resume calls are no-ops', () => {
    const teardown = vi.fn();
    const onStart = vi.fn(() => teardown);
    const onDispose = vi.fn();

    TestBed.runInInjectionContext(() => {
      const controller = createPausable({ onStart, onDispose });

      expect(controller.isActive()).toBe(true);
      controller.stop();
      expect(controller.isActive()).toBe(false);
      expect(teardown).toHaveBeenCalledTimes(1);
      expect(onDispose).toHaveBeenCalledTimes(1);

      // Idempotent stop
      controller.stop();
      expect(teardown).toHaveBeenCalledTimes(1);
      expect(onDispose).toHaveBeenCalledTimes(1);

      // Resume after stop is a no-op
      controller.resume();
      expect(controller.isActive()).toBe(false);
      expect(onStart).toHaveBeenCalledTimes(1);
    });
  });

  it('should keep isActive false and treat pause/resume as no-ops when enabled is false', () => {
    const onStart = vi.fn();

    TestBed.runInInjectionContext(() => {
      const controller = createPausable({ enabled: false, onStart });

      expect(controller.isActive()).toBe(false);
      expect(onStart).not.toHaveBeenCalled();

      controller.resume();
      expect(controller.isActive()).toBe(false);
      expect(onStart).not.toHaveBeenCalled();

      controller.pause();
      expect(controller.isActive()).toBe(false);

      controller.stop();
      expect(controller.isActive()).toBe(false);
    });
  });
});
