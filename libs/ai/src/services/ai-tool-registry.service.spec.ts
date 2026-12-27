import { Injectable, Injector, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AnyAiToolDescriptor } from '../models/ai.types';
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
});
