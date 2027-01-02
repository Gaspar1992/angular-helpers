import { Injectable, Injector, inject, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type { AnyAiToolDescriptor } from '../models/ai.types';
import { AiSchemaValidationError, type StandardSchemaV1 } from '@angular-helpers/ai/utils';
import {
  executeAiTool,
  markValidatedToolExecutor,
  wrapValidatedToolExecutor,
} from './ai-tool-execution';
import { defineAiTool } from './define-ai-tool';

@Injectable({ providedIn: 'root' })
class RolePolicyService {
  readonly prefix = 'role';
}

describe('ai-tool-execution', () => {
  it('validates JSON Schema arguments before calling tool.execute and preserves DI context', async () => {
    TestBed.configureTestingModule({});
    const injector = TestBed.inject(Injector);

    const calls: unknown[] = [];
    const tool = defineAiTool({
      name: 'set_role',
      description: 'Sets a user role to viewer or editor',
      inputSchema: {
        type: 'object',
        properties: { role: { type: 'string', enum: ['viewer', 'editor'] } },
        required: ['role'],
      } as const,
      execute: (args) => {
        calls.push(args);
        return `${inject(RolePolicyService).prefix}:${args.role}`;
      },
    }) as unknown as AnyAiToolDescriptor;

    await expect(
      runInInjectionContext(injector, () => executeAiTool(tool, { role: 'admin' })),
    ).rejects.toBeInstanceOf(AiSchemaValidationError);
    expect(calls).toHaveLength(0);

    await expect(
      runInInjectionContext(injector, () => executeAiTool(tool, { role: 'editor' })),
    ).resolves.toBe('role:editor');
    expect(calls).toEqual([{ role: 'editor' }]);
  });

  it('applies Standard Schema v1 transforms once and avoids double-validation when re-wrapped', async () => {
    const validateSpy = vi.fn((value: unknown) => {
      if (
        typeof value === 'object' &&
        value !== null &&
        typeof (value as { role?: unknown }).role === 'string'
      ) {
        const normalized = (value as { role: string }).role.trim().toLowerCase();
        if (normalized === 'viewer' || normalized === 'editor') {
          return { value: { role: normalized } };
        }
      }
      return { issues: [{ message: 'Invalid role', path: ['role'] }] };
    });

    const standardSchema: StandardSchemaV1<{ role: string }, { role: string }> = {
      '~standard': {
        version: 1,
        vendor: 'custom',
        validate: validateSpy,
      },
    };

    const executeSpy = vi.fn(({ role }: { role: string }, client?: unknown) => ({ role, client }));
    const tool = defineAiTool({
      name: 'set_role_standard',
      description: 'Sets normalized role',
      inputSchema: standardSchema,
      execute: executeSpy,
    }) as unknown as AnyAiToolDescriptor;

    const wrappedOnce = wrapValidatedToolExecutor(tool);
    const rewrappedDescriptor: AnyAiToolDescriptor = { ...tool, execute: wrappedOnce };
    const wrappedTwice = wrapValidatedToolExecutor(rewrappedDescriptor);

    expect(wrappedTwice).toBe(wrappedOnce);

    await expect(wrappedTwice({ role: '  ADMIN  ' } as never)).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );
    expect(executeSpy).not.toHaveBeenCalled();
    expect(validateSpy).toHaveBeenCalledTimes(1);

    await expect(
      executeAiTool(rewrappedDescriptor, { role: '  Viewer  ' }, { source: 'test' }),
    ).resolves.toEqual({ role: 'viewer', client: { source: 'test' } });
    expect(validateSpy).toHaveBeenCalledTimes(2);
    expect(executeSpy).toHaveBeenCalledWith({ role: 'viewer' }, { source: 'test' });
  });

  it('skips re-validation for executors marked with markValidatedToolExecutor and preserves sync schema-less tools', async () => {
    const syncTool = defineAiTool({
      name: 'ping',
      description: 'Returns pong synchronously',
      execute: () => 'pong',
    }) as unknown as AnyAiToolDescriptor;

    const syncWrapped = wrapValidatedToolExecutor(syncTool);
    expect(syncWrapped).toBe(syncTool.execute);
    expect(syncWrapped({} as never)).toBe('pong');

    const delegate = markValidatedToolExecutor(vi.fn(() => 'delegated'));
    const preValidatedTool: AnyAiToolDescriptor = {
      name: 'delegated_tool',
      description: 'Already validated by delegate',
      inputSchema: {
        type: 'object',
        properties: { role: { type: 'string', enum: ['viewer', 'editor'] } },
        required: ['role'],
      },
      execute: delegate,
    };

    expect(wrapValidatedToolExecutor(preValidatedTool)).toBe(delegate);
    await expect(executeAiTool(preValidatedTool, { role: 'admin' })).resolves.toBe('delegated');
    expect(delegate).toHaveBeenCalledWith({ role: 'admin' }, undefined);
  });
});
