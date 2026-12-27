import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { SerializerComparisonCardComponent } from './serializer-comparison-card.component';

describe('SerializerComparisonCardComponent', () => {
  it('exposes a named group and updates aria-pressed when selecting payload samples', async () => {
    TestBed.configureTestingModule({
      imports: [SerializerComparisonCardComponent],
      providers: [provideRouter([]), WorkerHttpDemoLogService],
    });

    const fixture = TestBed.createComponent(SerializerComparisonCardComponent);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const group = host.querySelector<HTMLElement>(
      '[role="group"][aria-label="Serializer payload samples"]',
    );
    expect(group).not.toBeNull();

    const buttons = Array.from(group?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    expect(buttons.length).toBe(3);

    for (const btn of buttons) {
      expect(btn.getAttribute('type')).toBe('button');
      expect(btn.getAttribute('aria-pressed')).toBe('false');
    }

    buttons[0].click();
    fixture.detectChanges();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(buttons[0].disabled).toBe(false);
    });

    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[1].getAttribute('aria-pressed')).toBe('false');
    expect(buttons[2].getAttribute('aria-pressed')).toBe('false');

    buttons[1].click();
    fixture.detectChanges();

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(buttons[1].disabled).toBe(false);
    });

    expect(buttons[0].getAttribute('aria-pressed')).toBe('false');
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[2].getAttribute('aria-pressed')).toBe('false');

    fixture.destroy();
  });
});
