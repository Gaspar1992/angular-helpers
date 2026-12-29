import { Injectable, Injector, computed, runInInjectionContext, signal } from '@angular/core';
import type { AnyAiToolDescriptor } from '../models/ai.types';

interface RegisteredToolEntry {
  readonly descriptor: AnyAiToolDescriptor;
  readonly injector?: Injector;
}

/**
 * DI-scoped registry of AI tools shared between inbound prompting
 * (`injectLanguageModel`) and outbound exposure (`@angular-helpers/ai/webmcp`).
 */
@Injectable({ providedIn: 'root' })
export class AiToolRegistry {
  private readonly entries = signal<ReadonlyMap<string, RegisteredToolEntry>>(new Map());
  private readonly registerListeners = new Set<
    (tool: AnyAiToolDescriptor, injector?: Injector) => void
  >();

  /** Readonly snapshot of all currently registered tool descriptors. */
  readonly tools = computed<readonly AnyAiToolDescriptor[]>(() =>
    Array.from(this.entries().values(), (entry) => entry.descriptor),
  );

  /** Registers or replaces a tool descriptor, optionally capturing its DI injector. */
  register(tool: AnyAiToolDescriptor, injector?: Injector): void {
    this.entries.update((current) => {
      const next = new Map(current);
      next.set(tool.name, { descriptor: tool, injector });
      return next;
    });

    for (const listener of this.registerListeners) {
      listener(tool, injector);
    }
  }

  /**
   * Subscribes to tool registrations, immediately replaying any already-registered
   * tools along with their captured DI injectors. Returns an unsubscribe callback.
   */
  onRegister(listener: (tool: AnyAiToolDescriptor, injector?: Injector) => void): () => void {
    this.registerListeners.add(listener);
    for (const entry of this.entries().values()) {
      listener(entry.descriptor, entry.injector);
    }

    return () => {
      this.registerListeners.delete(listener);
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
   * Executes a registered tool by name inside its captured DI injector when available.
   * Throws if no tool is registered under `name`.
   */
  async execute(name: string, args: unknown, client?: unknown): Promise<unknown> {
    const entry = this.entries().get(name);
    if (!entry) {
      throw new Error(`AiToolRegistry: unknown tool "${name}".`);
    }

    const invoke = () => entry.descriptor.execute(args as never, client);
    return entry.injector ? await runInInjectionContext(entry.injector, invoke) : await invoke();
  }

  /** Removes all registered tools. */
  clear(): void {
    this.entries.set(new Map());
  }
}
