import { Injectable, Injector, inject, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnyAiToolDescriptor } from '../models/ai.types';
import { AiSchemaValidationError, type StandardSchemaV1 } from '../utils/ai-schema';
import { defineAiTool } from '../utils/define-ai-tool';
import { AiToolRegistry } from './ai-tool-registry.service';

@Injectable({ providedIn: 'root' })
class MultiplierService {
  readonly factor = 3;
}

describe('AiToolRegistry', () => {
  let registry: AiToolRegistry;
  let injector: Injector;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    registry = TestBed.inject(AiToolRegistry);
    injector = TestBed.inject(Injector);
    registry.clear();
  });

  it('registers, queries, updates, and unregisters tools reactively', () => {
    const tool = defineAiTool({
      name: 'echo',
      description: 'Echoes text',
      execute: () => 'ok',
    }) as unknown as AnyAiToolDescriptor;

    expect(registry.has('echo')).toBe(false);
    expect(registry.tools()).toEqual([]);

    registry.register(tool, injector);
    expect(registry.has('echo')).toBe(true);
    expect(registry.get('echo')).toBe(tool);
    expect(registry.tools()).toHaveLength(1);

    registry.unregister('missing');
    expect(registry.tools()).toHaveLength(1);

    registry.unregister('echo');
    expect(registry.has('echo')).toBe(false);
    expect(registry.tools()).toEqual([]);
  });

  it('executes registered tool inside its captured injection context', async () => {
    const tool = defineAiTool({
      name: 'multiply',
      description: 'Multiplies a value by DI factor',
      inputSchema: {
        type: 'object',
        properties: { value: { type: 'number' } },
        required: ['value'],
      } as const,
      execute: ({ value }) => value * inject(MultiplierService).factor,
    }) as unknown as AnyAiToolDescriptor;

    registry.register(tool, injector);
    await expect(registry.execute('multiply', { value: 7 })).resolves.toBe(21);
  });

  it('executes registered tool without an injector when none was captured', async () => {
    const tool = defineAiTool({
      name: 'plain',
      description: 'No DI required',
      execute: () => 'plain-result',
    }) as unknown as AnyAiToolDescriptor;

    registry.register(tool);
    await expect(registry.execute('plain', {})).resolves.toBe('plain-result');
  });

  it('throws when executing an unknown tool', async () => {
    await expect(registry.execute('does_not_exist', {})).rejects.toThrow(/unknown tool/);
  });

  it('validates JSON Schema tool arguments before invoking execute()', async () => {
    const executeSpy = vi.fn(({ value }: { value: number }) => value * 2);
    const tool = defineAiTool({
      name: 'double',
      description: 'Doubles a numeric value',
      inputSchema: {
        type: 'object',
        properties: { value: { type: 'number' } },
        required: ['value'],
      } as const,
      execute: executeSpy,
    }) as unknown as AnyAiToolDescriptor;

    registry.register(tool, injector);

    await expect(registry.execute('double', { value: 'not-a-number' })).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );
    expect(executeSpy).not.toHaveBeenCalled();

    await expect(registry.execute('double', {})).rejects.toBeInstanceOf(AiSchemaValidationError);
    expect(executeSpy).not.toHaveBeenCalled();

    await expect(registry.execute('double', { value: 5 })).resolves.toBe(10);
    expect(executeSpy).toHaveBeenCalledTimes(1);
  });

  it('validates and transforms Standard Schema v1 tool arguments before invoking execute()', async () => {
    const standardInput: StandardSchemaV1<{ query: string }, { query: string }> = {
      '~standard': {
        version: 1,
        vendor: 'zod',
        validate(value) {
          if (
            typeof value === 'object' &&
            value !== null &&
            typeof (value as { query?: unknown }).query === 'string' &&
            (value as { query: string }).query.trim().length > 0
          ) {
            return { value: { query: (value as { query: string }).query.trim().toLowerCase() } };
          }
          return {
            issues: [{ message: 'query must be a non-empty string', path: ['query'] }],
          };
        },
      },
    };

    const executeSpy = vi.fn(({ query }: { query: string }) => `found:${query}`);
    const tool = defineAiTool({
      name: 'search_standard',
      description: 'Search with Standard Schema input validation',
      inputSchema: standardInput,
      execute: executeSpy,
    }) as unknown as AnyAiToolDescriptor;

    registry.register(tool, injector);

    await expect(registry.execute('search_standard', { query: '   ' })).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );
    expect(executeSpy).not.toHaveBeenCalled();

    await expect(registry.execute('search_standard', { query: '  Angular  ' })).resolves.toBe(
      'found:angular',
    );
    expect(executeSpy).toHaveBeenCalledWith({ query: 'angular' }, undefined);
  });

  it('preserves caller runInInjectionContext across async schema validation when no injector was captured at registration', async () => {
    const tool = defineAiTool({
      name: 'caller_di_multiply',
      description: 'Uses caller injection context after schema validation',
      inputSchema: {
        type: 'object',
        properties: { value: { type: 'number' } },
        required: ['value'],
      } as const,
      execute: ({ value }) => value * inject(MultiplierService).factor,
    }) as unknown as AnyAiToolDescriptor;

    registry.register(tool);
    await expect(
      runInInjectionContext(injector, () => registry.execute('caller_di_multiply', { value: 4 })),
    ).resolves.toBe(12);
  });
});
