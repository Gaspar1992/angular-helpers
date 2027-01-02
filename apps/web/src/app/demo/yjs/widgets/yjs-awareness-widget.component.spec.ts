import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { YjsAwarenessWidgetComponent } from './yjs-awareness-widget.component';

describe('YjsAwarenessWidgetComponent', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('hands focus to the next peer Disconnect button and then to Simulate Join when disconnecting peers', () => {
    TestBed.configureTestingModule({
      imports: [YjsAwarenessWidgetComponent],
      providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(YjsAwarenessWidgetComponent);
    const host = fixture.nativeElement as HTMLElement;
    document.body.appendChild(host);
    try {
      fixture.detectChanges();

      const simulateJoinBtn = host.querySelector<HTMLButtonElement>(
        '[data-testid="yjs-simulate-join-btn"]',
      )!;
      expect(simulateJoinBtn).toBeTruthy();

      // Add two simulated remote peers
      simulateJoinBtn.click();
      simulateJoinBtn.click();
      fixture.detectChanges();

      const disconnectButtons = () =>
        Array.from(
          host.querySelectorAll<HTMLButtonElement>('[data-testid="yjs-disconnect-peer-btn"]'),
        );

      expect(disconnectButtons().length).toBe(2);

      // Disconnecting the first peer moves focus to the remaining peer's Disconnect button
      const [firstDisconnect, secondDisconnect] = disconnectButtons();
      firstDisconnect.focus();
      expect(document.activeElement).toBe(firstDisconnect);

      firstDisconnect.click();
      fixture.detectChanges();

      expect(disconnectButtons().length).toBe(1);
      expect(document.activeElement).toBe(secondDisconnect);

      // Disconnecting the last peer moves focus to Simulate Join
      secondDisconnect.click();
      fixture.detectChanges();

      expect(disconnectButtons().length).toBe(0);
      expect(document.activeElement).toBe(simulateJoinBtn);
    } finally {
      fixture.destroy();
      host.remove();
    }
  });
});
