import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { provideAiDemo } from './ai-demo-fallback.provider';
import { AiDemoComponent } from './ai-demo.component';

describe('AiDemoComponent', () => {
  it('renders DemoHeroComponent and all three interactive AI widgets', async () => {
    TestBed.configureTestingModule({
      imports: [AiDemoComponent],
      providers: [provideRouter([]), provideAiDemo({ tokenDelayMs: 0, structuredDelayMs: 0 })],
    });

    const fixture = TestBed.createComponent(AiDemoComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-demo-hero')).toBeTruthy();
    expect(host.querySelector('h1')?.textContent).toContain('On-Device AI & Streaming Signals');
    expect(host.querySelector('app-ai-streaming-chat-widget')).toBeTruthy();
    expect(host.querySelector('app-ai-structured-json-widget')).toBeTruthy();
    expect(host.querySelector('app-ai-diagnostics-widget')).toBeTruthy();

    const secondaryGrid = host.querySelector('[data-testid="ai-demo-secondary-grid"]');
    expect(secondaryGrid).toBeTruthy();
    expect(secondaryGrid?.classList.contains('lg:grid-cols-2')).toBe(true);
    expect(secondaryGrid?.classList.contains('items-stretch')).toBe(true);
    expect(secondaryGrid?.querySelector('app-ai-streaming-chat-widget')).toBeNull();
    expect(secondaryGrid?.querySelector('app-ai-structured-json-widget')).toBeTruthy();
    expect(secondaryGrid?.querySelector('app-ai-diagnostics-widget')).toBeTruthy();

    fixture.destroy();
  });
});
