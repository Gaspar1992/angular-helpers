import {
  Injectable,
  Injector,
  computed,
  inject,
  runInInjectionContext,
  signal,
} from '@angular/core';
import type { AnyAiToolDescriptor } from '../models/ai.types';
import { validateAiSchema } from '../utils/ai-schema';

interface RegisteredToolEntry {
  readonly descriptor: AnyAiToolDescriptor;
  readonly injector?: Injector;
  readonly token: symbol;
}

/**
 * DI-scoped registry of AI tools shared between inbound prompting
 * (`injectLanguageModel`) and outbound exposure (`@angular-helpers/ai/webmcp`).
 */
@Injectable({ providedIn: 'root' })
export class AiToolRegistry {
  private readonly defaultInjector = (() => {
    try {
      return inject(Injector);
    } catch {
      return undefined;
    }
  })();

  private readonly entries = signal<ReadonlyMap<string, RegisteredToolEntry>>(new Map());

  /** Readonly snapshot of all currently registered tool descriptors. */
  readonly tools = computed<readonly AnyAiToolDescriptor[]>(() =>
    Array.from(this.entries().values(), (entry) => entry.descriptor),
  );

  /**
   * Registers or replaces a tool descriptor, optionally capturing its DI injector,
   * and returns an idempotent disposer that removes the entry only if this
   * registration still owns `tool.name`.
   */
  register(tool: AnyAiToolDescriptor, injector?: Injector): () => void {
    const token = Symbol(tool.name);
    this.entries.update((current) => {
      const next = new Map(current);
      next.set(tool.name, { descriptor: tool, injector, token });
      return next;
    });

    let disposed = false;
    return () => {
      if (disposed) {
        return;
      }
      disposed = true;
      this.entries.update((current) => {
        const existing = current.get(tool.name);
        if (!existing || existing.token !== token) {
          return current;
        }
        const next = new Map(current);
        next.delete(tool.name);
        return next;
      });
    };
  }

  /** Unregisters a tool by name if present. */
  unregister(name: string): void {
    this.entries.update((current) => {
      if (!current.has(name)) {
        return current;
      }
      const next = new Map(current);
      next.delete(name);
      return next;
    });
  }

  /** Returns the registered descriptor for `name`, if any. */
  get(name: string): AnyAiToolDescriptor | undefined {
    return this.entries().get(name)?.descriptor;
  }

  /** Checks whether a tool with `name` is currently registered. */
  has(name: string): boolean {
    return this.entries().has(name);
  }

  /**
   * Validates tool arguments (when `inputSchema` is declared) and executes a
   * registered tool by name inside its captured DI injector when available.
   * Throws if no tool is registered under `name` or if validation fails.
   */
  async execute(name: string, args: unknown, client?: unknown): Promise<unknown> {
    const entry = this.entries().get(name);
    if (!entry) {
      throw new Error(`AiToolRegistry: unknown tool "${name}".`);
    }

    const activeInjector =
      entry.injector ??
      (() => {
        try {
          return inject(Injector);
        } catch {
          return this.defaultInjector;
        }
      })();

    const validatedArgs = entry.descriptor.inputSchema
      ? await validateAiSchema(entry.descriptor.inputSchema, args)
      : args;

    const invoke = () => entry.descriptor.execute(validatedArgs as never, client);
    return activeInjector ? await runInInjectionContext(activeInjector, invoke) : await invoke();
  }

  /** Removes all registered tools. */
  clear(): void {
    this.entries.set(new Map());
  }
}
