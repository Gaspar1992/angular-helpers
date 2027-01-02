import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideAi, withFallbackProvider, type AiProvider } from '@angular-helpers/ai';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideAiDemo } from '../ai-demo-fallback.provider';
import { AiResourcesRoutingWidgetComponent } from './ai-resources-routing-widget.component';

describe('AiResourcesRoutingWidgetComponent', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('uses aria-disabled with click guard on Stop button and retains keyboard focus when stopping', () => {
    TestBed.configureTestingModule({
      imports: [AiResourcesRoutingWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 50, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiResourcesRoutingWidgetComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const reloadBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-resource-reload-btn"]',
      )!;
      const stopBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="ai-resource-stop-btn"]',
      )!;
      expect(reloadBtn).toBeTruthy();
      expect(stopBtn).toBeTruthy();

      // Trigger reload to ensure activeResource().isLoading() is true
      reloadBtn.click();
      fixture.detectChanges();

      expect(stopBtn.disabled).toBe(false);
      expect(stopBtn.getAttribute('aria-disabled')).toBeNull();

      // Focusing and clicking Stop stops stream, sets aria-disabled="true", and keeps focus
      stopBtn.focus();
      expect(document.activeElement).toBe(stopBtn);

      stopBtn.click();
      fixture.detectChanges();

      expect(stopBtn.disabled).toBe(false);
      expect(stopBtn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(stopBtn);

      // Repeated activation while aria-disabled="true" is guarded with preventDefault
      const activeResource = (
        fixture.componentInstance as unknown as {
          activeResource: () => { stop: () => void };
        }
      ).activeResource();
      const stopSpy = vi.spyOn(activeResource, 'stop');

      const guardedEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      stopBtn.dispatchEvent(guardedEvent);
      expect(guardedEvent.defaultPrevented).toBe(true);
      expect(stopSpy).not.toHaveBeenCalled();
    } finally {
      fixture.destroy();
      host.remove();
    }
  });

  it('announces selectTopic, reload, stop, clear, and resolved transitions politely without mount noise', async () => {
    TestBed.configureTestingModule({
      imports: [AiResourcesRoutingWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 20, structuredDelayMs: 0 })],
    });

    const liveAnnouncer = TestBed.inject(LiveAnnouncerService);
    const announceSpy = vi.spyOn(liveAnnouncer, 'announce');

    const fixture = TestBed.createComponent(AiResourcesRoutingWidgetComponent);
    fixture.detectChanges();

    // Initial mount must not emit a spurious announcement synchronously
    expect(announceSpy).not.toHaveBeenCalled();

    const host = fixture.nativeElement as HTMLElement;

    // Wait for initial auto-load to resolve
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="ai-resource-status"]')?.textContent).toContain(
        'resolved',
      );
    });
    expect(announceSpy).toHaveBeenCalledWith('AI resource resolved.');

    // Click a topic preset
    announceSpy.mockClear();
    const presetButtons = Array.from(host.querySelectorAll<HTMLButtonElement>('button'));
    const zonelessPreset = presetButtons.find((btn) =>
      btn.textContent?.includes('Zoneless vs Zone.js'),
    );
    expect(zonelessPreset).toBeTruthy();
    zonelessPreset!.click();
    fixture.detectChanges();

    expect(announceSpy).toHaveBeenCalledWith('Topic set to Zoneless vs Zone.js.');

    // Wait for the new topic to resolve
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="ai-resource-status"]')?.textContent).toContain(
        'resolved',
      );
    });
    expect(announceSpy).toHaveBeenCalledWith('AI resource resolved.');

    // Reload and then stop while loading/streaming
    announceSpy.mockClear();
    const reloadBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-resource-reload-btn"]',
    );
    const stopBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-resource-stop-btn"]');
    reloadBtn!.click();
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('Reloading AI resource.');

    stopBtn!.click();
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('AI resource stopped.');

    // Clear resets topic and announces politely
    announceSpy.mockClear();
    const clearBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-resource-clear-btn"]');
    clearBtn!.click();
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('AI resource cleared.');

    fixture.destroy();
  });

  it('renders a role="alert" error banner with Retry button and announces resource errors assertively', async () => {
    let attempts = 0;
    const createSession = async () => ({
      contextUsage: 0,
      contextWindow: 4096,
      prompt: async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('Provider rate limit exceeded');
        }
        return 'Recovered bullet summary';
      },
      promptStreaming: () => ({
        [Symbol.asyncIterator]: () => {
          attempts += 1;
          const currentAttempt = attempts;
          let done = false;
          return {
            next: () => {
              if (currentAttempt === 1) {
                return Promise.reject(new Error('Provider rate limit exceeded'));
              }
              if (done) {
                return Promise.resolve({ done: true as const, value: undefined });
              }
              done = true;
              return Promise.resolve({
                done: false as const,
                value: 'Recovered bullet summary',
              });
            },
          };
        },
      }),
      promptStructured: async () => {
        throw new Error('Provider rate limit exceeded');
      },
      promptStructuredStreaming: () => ({
        [Symbol.asyncIterator]: () => ({
          next: () => Promise.reject(new Error('Provider rate limit exceeded')),
        }),
      }),
      clone: () => createSession(),
      measureContextUsage: async () => 0,
      onContextOverflow: () => () => undefined,
      destroy: () => undefined,
    });

    const flakyProvider: AiProvider = {
      kind: 'fallback',
      availability: async () => 'available',
      createSession,
    };

    TestBed.configureTestingModule({
      imports: [AiResourcesRoutingWidgetComponent],
      providers: [provideRouter([]), provideAi(withFallbackProvider(() => flakyProvider))],
    });

    const liveAnnouncer = TestBed.inject(LiveAnnouncerService);
    const announceSpy = vi.spyOn(liveAnnouncer, 'announce');

    const fixture = TestBed.createComponent(AiResourcesRoutingWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(host.querySelector('[data-testid="ai-resource-status"]')?.textContent).toContain(
        'error',
      );
      const alertBanner = host.querySelector('[data-testid="ai-resource-error"]');
      expect(alertBanner).toBeTruthy();
      expect(alertBanner?.getAttribute('role')).toBe('alert');
      expect(alertBanner?.textContent).toContain('Provider rate limit exceeded');
      expect(announceSpy).toHaveBeenCalledWith(
        'AI resource error: Provider rate limit exceeded',
        'assertive',
      );
    });

    const retryBtn = host.querySelector<HTMLButtonElement>('[data-testid="ai-resource-retry-btn"]');
    const reloadBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-resource-reload-btn"]',
    )!;
    expect(retryBtn).toBeTruthy();
    expect(retryBtn?.disabled).toBe(false);
    expect(retryBtn?.getAttribute('aria-disabled')).toBeNull();

    document.body.appendChild(host);
    try {
      retryBtn!.focus();
      retryBtn!.click();
      fixture.detectChanges();

      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(host.querySelector('[data-testid="ai-resource-status"]')?.textContent).toContain(
          'resolved',
        );
        expect(host.querySelector('[data-testid="ai-resource-error"]')).toBeNull();
        expect(host.querySelector('[data-testid="ai-resource-output"]')?.textContent).toContain(
          'Recovered bullet summary',
        );
      });
      expect(document.activeElement).toBe(reloadBtn);
    } finally {
      fixture.destroy();
      host.remove();
    }
  });

  it('shows a loading indicator while loading with empty output and guards Reload and Clear buttons', async () => {
    let resolveFirstChunk: ((value: IteratorResult<string, undefined>) => void) | null = null;
    const createSession = async () => ({
      contextUsage: 0,
      contextWindow: 4096,
      prompt: async () => 'Deferred result',
      promptStreaming: () => ({
        [Symbol.asyncIterator]: () => {
          let emitted = false;
          return {
            next: () => {
              if (emitted) {
                return Promise.resolve({ done: true as const, value: undefined });
              }
              emitted = true;
              return new Promise<IteratorResult<string, undefined>>((resolve) => {
                resolveFirstChunk = resolve;
              });
            },
          };
        },
      }),
      promptStructured: async () => ({}) as never,
      promptStructuredStreaming: () => ({
        [Symbol.asyncIterator]: () => ({
          next: () => Promise.resolve({ done: true as const, value: undefined }),
        }),
      }),
      clone: () => createSession(),
      measureContextUsage: async () => 0,
      onContextOverflow: () => () => undefined,
      destroy: () => undefined,
    });

    const deferredProvider: AiProvider = {
      kind: 'fallback',
      availability: async () => 'available',
      createSession,
    };

    TestBed.configureTestingModule({
      imports: [AiResourcesRoutingWidgetComponent],
      providers: [provideRouter([]), provideAi(withFallbackProvider(() => deferredProvider))],
    });

    const fixture = TestBed.createComponent(AiResourcesRoutingWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const reloadBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-resource-reload-btn"]',
    )!;
    const clearBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-resource-clear-btn"]',
    )!;
    const topicInput = host.querySelector<HTMLInputElement>(
      '[data-testid="ai-resource-topic-input"]',
    )!;

    document.body.appendChild(host);
    try {
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(host.querySelector('[data-testid="ai-resource-loading"]')).toBeTruthy();
        expect(reloadBtn.disabled).toBe(false);
        expect(reloadBtn.getAttribute('aria-disabled')).toBe('true');
        expect(clearBtn.disabled).toBe(false);
        expect(clearBtn.getAttribute('aria-disabled')).toBe('true');
      });

      resolveFirstChunk!({ done: false, value: 'Deferred result' });
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(host.querySelector('[data-testid="ai-resource-loading"]')).toBeNull();
        expect(host.querySelector('[data-testid="ai-resource-output"]')?.textContent).toContain(
          'Deferred result',
        );
        expect(reloadBtn.disabled).toBe(false);
        expect(reloadBtn.getAttribute('aria-disabled')).toBeNull();
        expect(clearBtn.disabled).toBe(false);
        expect(clearBtn.getAttribute('aria-disabled')).toBeNull();
      });

      clearBtn.focus();
      clearBtn.click();
      fixture.detectChanges();
      expect(reloadBtn.disabled).toBe(false);
      expect(reloadBtn.getAttribute('aria-disabled')).toBe('true');
      expect(clearBtn.disabled).toBe(false);
      expect(clearBtn.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(clearBtn);

      // Whitespace-only input keeps Reload aria-disabled while allowing Clear
      topicInput.value = '   ';
      topicInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(reloadBtn.disabled).toBe(false);
      expect(reloadBtn.getAttribute('aria-disabled')).toBe('true');
      expect(clearBtn.disabled).toBe(false);
      expect(clearBtn.getAttribute('aria-disabled')).toBeNull();
    } finally {
      fixture.destroy();
      host.remove();
    }
  });

  it('debounces topic input, cancels pending timers on selectTopic/clear, and cleans up on destroy', async () => {
    const requestedPrompts: string[] = [];
    const createSession = async () => ({
      contextUsage: 0,
      contextWindow: 4096,
      prompt: async (input: unknown) => {
        const text = String(input);
        requestedPrompts.push(text);
        return `Result: ${text}`;
      },
      promptStreaming: (input: unknown) => ({
        [Symbol.asyncIterator]: () => {
          const text = String(input);
          requestedPrompts.push(text);
          let done = false;
          return {
            next: () => {
              if (done) {
                return Promise.resolve({ done: true as const, value: undefined });
              }
              done = true;
              return Promise.resolve({ done: false as const, value: `Result: ${text}` });
            },
          };
        },
      }),
      promptStructured: async () => ({}) as never,
      promptStructuredStreaming: () => ({
        [Symbol.asyncIterator]: () => ({
          next: () => Promise.resolve({ done: true as const, value: undefined }),
        }),
      }),
      clone: () => createSession(),
      measureContextUsage: async () => 0,
      onContextOverflow: () => () => undefined,
      destroy: () => undefined,
    });

    const trackingProvider: AiProvider = {
      kind: 'fallback',
      availability: async () => 'available',
      createSession,
    };

    TestBed.configureTestingModule({
      imports: [AiResourcesRoutingWidgetComponent],
      providers: [provideRouter([]), provideAi(withFallbackProvider(() => trackingProvider))],
    });

    const fixture = TestBed.createComponent(AiResourcesRoutingWidgetComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(requestedPrompts.length).toBe(1);
    });
    requestedPrompts.length = 0;

    const topicInput = host.querySelector<HTMLInputElement>(
      '[data-testid="ai-resource-topic-input"]',
    )!;

    // Rapid keystrokes should coalesce into a single debounced request
    for (const value of ['S', 'Si', 'Sig', 'Signals']) {
      topicInput.value = value;
      topicInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }
    expect(requestedPrompts).toEqual([]);

    await vi.waitFor(
      () => {
        fixture.detectChanges();
        expect(requestedPrompts).toEqual(['Explain Signals in 2 bullets']);
      },
      { timeout: 1500 },
    );
    requestedPrompts.length = 0;

    // Typing then clicking Clear cancels the pending debounce timer
    topicInput.value = 'Should be cancelled';
    topicInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const clearBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="ai-resource-clear-btn"]',
    )!;
    clearBtn.click();
    fixture.detectChanges();

    await new Promise((resolve) => setTimeout(resolve, 350));
    fixture.detectChanges();
    expect(requestedPrompts).toEqual([]);

    // Typing then destroying clears the pending timer without late requests
    topicInput.value = 'Destroyed before debounce';
    topicInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    fixture.destroy();

    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(requestedPrompts).toEqual([]);
  });

  it('renders all 5 provider drivers in full with stacked mobile layout and no truncate or shrink-0 classes', () => {
    TestBed.configureTestingModule({
      imports: [AiResourcesRoutingWidgetComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiResourcesRoutingWidgetComponent);
    fixture.detectChanges();

    try {
      const host = fixture.nativeElement as HTMLElement;
      const items = Array.from(
        host.querySelectorAll<HTMLLIElement>('[data-testid="ai-provider-drivers-list"] > li'),
      );

      const expectedDrivers = [
        {
          name: 'createOpenAiCompatibleProvider',
          transport: 'OpenAI / Azure / OpenRouter SSE',
        },
        {
          name: 'createGeminiProvider',
          transport: 'Google Gemini streamGenerateContent',
        },
        {
          name: 'createAnthropicProvider',
          transport: 'Anthropic Messages API SSE',
        },
        {
          name: 'createOllamaProvider',
          transport: 'Local Ollama NDJSON stream',
        },
        {
          name: 'createHttpProxyProvider',
          transport: 'Custom BFF / server proxy endpoint',
        },
      ];

      expect(items).toHaveLength(expectedDrivers.length);

      for (const [index, item] of items.entries()) {
        const expected = expectedDrivers[index]!;
        const codeEl = item.querySelector('code');
        const transportEl = item.querySelector('span');

        expect(codeEl).toBeTruthy();
        expect(transportEl).toBeTruthy();
        expect(codeEl?.textContent?.trim()).toBe(expected.name);
        expect(transportEl?.textContent?.trim()).toBe(expected.transport);

        expect(item.classList.contains('flex-col')).toBe(true);
        expect(item.classList.contains('sm:flex-row')).toBe(true);
        expect(item.classList.contains('sm:flex-wrap')).toBe(true);

        expect(codeEl?.classList.contains('truncate')).toBe(false);
        expect(codeEl?.classList.contains('break-words')).toBe(true);

        expect(transportEl?.classList.contains('shrink-0')).toBe(false);
        expect(transportEl?.classList.contains('break-words')).toBe(true);
      }
    } finally {
      fixture.destroy();
    }
  });
});
