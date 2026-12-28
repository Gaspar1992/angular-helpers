import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { OlTimelineComponent } from './timeline.component';
import { OlTimeService, OlZoneHelper } from '@angular-helpers/openlayers/core';
import { render, RenderResult } from '@angular-helpers/testing';

describe('OlTimelineComponent', () => {
  let result: RenderResult<OlTimelineComponent>;
  let component: OlTimelineComponent;
  let timeService: OlTimeService;

  beforeEach(async () => {
    result = await render(OlTimelineComponent, {
      providers: [OlTimeService, OlZoneHelper],
      inputs: {
        startTime: 1000,
        endTime: 5000,
        playSpeed: 10,
        loop: false,
      },
    });

    component = result.component;
    timeService = TestBed.inject(OlTimeService);
  });

  it('should initialize and set default values correctly', () => {
    expect(component).toBeTruthy();
    expect(component.startTime()).toBe(1000);
    expect(component.endTime()).toBe(5000);
    expect(component.currentTime()).toBe(1000);
    expect(component.speed()).toBe(10);
    expect(component.isPlaying()).toBe(false);
  });

  it('should toggle play and pause correctly', () => {
    const playSpy = vi.spyOn(timeService, 'play');
    const pauseSpy = vi.spyOn(timeService, 'pause');
    const playStateSpy = vi.spyOn(component.playStateChange, 'emit');

    component.togglePlay();
    expect(playSpy).toHaveBeenCalled();
    expect(playStateSpy).toHaveBeenCalledWith(true);

    // Mock play state
    vi.spyOn(timeService, 'isPlaying').mockReturnValue(true);
    component.togglePlay();
    expect(pauseSpy).toHaveBeenCalled();
    expect(playStateSpy).toHaveBeenCalledWith(false);
  });

  it('should handle scrubbing correctly', () => {
    const setTimeSpy = vi.spyOn(timeService, 'setTime');
    const timeChangeSpy = vi.spyOn(component.timeChange, 'emit');

    const mockEvent = {
      target: { value: '2500' },
    } as unknown as Event;

    component.onScrub(mockEvent);
    expect(setTimeSpy).toHaveBeenCalledWith(2500);

    TestBed.tick();
    expect(timeChangeSpy).toHaveBeenCalledWith(2500);
  });

  it('should handle speed changes correctly', () => {
    const setSpeedSpy = vi.spyOn(timeService, 'setSpeed');

    const mockEvent = {
      target: { value: '60' },
    } as unknown as Event;

    component.onSpeedChange(mockEvent);
    expect(setSpeedSpy).toHaveBeenCalledWith(60);
  });

  it('should loop time-series when currentTime reaches endTime and loop is true', async () => {
    result.fixture.componentRef.setInput('loop', true);
    result.fixture.detectChanges();

    const setTimeSpy = vi.spyOn(timeService, 'setTime');

    // Simulate playing and reaching the end
    timeService.play();
    timeService.setTime(5500);
    result.fixture.detectChanges();
    TestBed.tick();

    expect(setTimeSpy).toHaveBeenCalledWith(1000);
  });

  it('should stop playback when currentTime reaches endTime and loop is false', async () => {
    result.fixture.componentRef.setInput('loop', false);
    result.fixture.detectChanges();

    const pauseSpy = vi.spyOn(timeService, 'pause');
    const setTimeSpy = vi.spyOn(timeService, 'setTime');

    // Simulate playing and reaching the end
    timeService.play();
    timeService.setTime(5500);
    result.fixture.detectChanges();
    TestBed.tick();

    expect(pauseSpy).toHaveBeenCalled();
    expect(setTimeSpy).toHaveBeenCalledWith(5000);
  });

  it('removes aria-live from time display, binds aria-valuetext, hides decorative SVGs, and announces discrete play/pause transitions', () => {
    const timeDisplay = result.query('.ol-timeline__time-display') as HTMLElement;
    expect(timeDisplay.getAttribute('aria-live')).toBeNull();

    const slider = result.query('.ol-timeline__slider') as HTMLInputElement;
    expect(slider.getAttribute('aria-valuetext')).toBe(component.formattedTime());

    const playSvg = result.query('.ol-timeline__btn svg');
    expect(playSvg?.getAttribute('aria-hidden')).toBe('true');

    const statusNode = result.query('[role="status"]') as HTMLElement;
    expect(statusNode).toBeTruthy();
    expect(statusNode.getAttribute('aria-live')).toBe('polite');
    expect(statusNode.textContent?.trim()).toBe('');

    component.togglePlay();
    result.fixture.detectChanges();
    expect(statusNode.textContent?.trim()).toBe('Playback started');

    const pauseSvg = result.query('.ol-timeline__btn svg');
    expect(pauseSvg?.getAttribute('aria-hidden')).toBe('true');

    component.togglePlay();
    result.fixture.detectChanges();
    expect(statusNode.textContent?.trim()).toBe('Playback paused');
  });

  it('does not re-invoke the default locale formatter on sub-second updates within the same second', () => {
    const formatSpy = vi.spyOn(Intl.DateTimeFormat.prototype, 'format', 'get');
    // Force initial evaluation at t = 1000ms
    expect(component.formattedTime()).toBeTruthy();
    formatSpy.mockClear();

    // Sub-second updates within the [1000, 1999] second window should not re-format
    for (const ts of [1016, 1050, 1250, 1500, 1999]) {
      timeService.setTime(ts);
      result.fixture.detectChanges();
      expect(component.formattedTime()).toBeTruthy();
    }
    expect(formatSpy).not.toHaveBeenCalled();

    // Crossing into the next second (2000ms) invokes the formatter exactly once
    timeService.setTime(2000);
    result.fixture.detectChanges();
    expect(component.formattedTime()).toBeTruthy();
    expect(formatSpy).toHaveBeenCalledTimes(1);

    // Further sub-second updates within [2000, 2999] do not re-format
    timeService.setTime(2500);
    result.fixture.detectChanges();
    expect(component.formattedTime()).toBeTruthy();
    expect(formatSpy).toHaveBeenCalledTimes(1);

    formatSpy.mockRestore();
  });

  it('uses shared --ol-control-* CSS custom properties with WCAG AA fallbacks and forced-colors rules', () => {
    const styles = (
      (OlTimelineComponent as unknown as { ɵcmp?: { styles?: string[] } }).ɵcmp?.styles ?? []
    )
      .join('\n')
      .replaceAll('--%NS%', '--');

    expect(styles).toContain('var(--ol-control-bg, rgba(255, 255, 255, 0.95))');
    expect(styles).toContain('var(--ol-control-color, #333333)');
    expect(styles).toContain('var(--ol-control-active-color, #1d4ed8)');
    expect(styles).toContain('var(--ol-control-slider-track, #767676)');
    expect(styles).toContain('var(--ol-control-input-border, #767676)');
    expect(styles).toContain('var(--ol-control-focus-ring, #0b57d0)');
    expect(styles).toContain('var(--ol-control-focus-halo, #ffffff)');
    expect(styles).toContain('var(--ol-control-shadow, 0 1px 4px rgba(0, 0, 0, 0.3))');
    expect(styles).toContain('@media (forced-colors: active)');
    expect(styles).toContain('1px solid CanvasText');
    expect(styles).toContain('Highlight');
    expect(styles).toContain('ButtonBorder');
  });

  it('computes and binds default slider step for 4-second, 24-hour, sub-second, and zero/inverted ranges', () => {
    const slider = result.query('.ol-timeline__slider') as HTMLInputElement;

    // Default fixture: 4-second range (1000..5000) -> 1000 ms
    expect(component.effectiveStep()).toBe(1000);
    expect(slider.getAttribute('step')).toBe('1000');

    // 24-hour range (86,400,000 ms) -> 864,000 ms (1% rounded to whole seconds)
    result.fixture.componentRef.setInput('startTime', 1700000000000);
    result.fixture.componentRef.setInput('endTime', 1700086400000);
    result.fixture.detectChanges();
    expect(component.effectiveStep()).toBe(864000);
    expect(slider.getAttribute('step')).toBe('864000');

    // Sub-second range (500 ms) -> 5 ms
    result.fixture.componentRef.setInput('startTime', 1000);
    result.fixture.componentRef.setInput('endTime', 1500);
    result.fixture.detectChanges();
    expect(component.effectiveStep()).toBe(5);
    expect(slider.getAttribute('step')).toBe('5');

    // Very small sub-second range (20 ms) -> clamped to minimum 1 ms
    result.fixture.componentRef.setInput('startTime', 1000);
    result.fixture.componentRef.setInput('endTime', 1020);
    result.fixture.detectChanges();
    expect(component.effectiveStep()).toBe(1);
    expect(slider.getAttribute('step')).toBe('1');

    // Zero-span range -> 1 ms
    result.fixture.componentRef.setInput('startTime', 1000);
    result.fixture.componentRef.setInput('endTime', 1000);
    result.fixture.detectChanges();
    expect(component.effectiveStep()).toBe(1);
    expect(slider.getAttribute('step')).toBe('1');

    // Inverted range (endTime < startTime) -> 1 ms
    result.fixture.componentRef.setInput('startTime', 5000);
    result.fixture.componentRef.setInput('endTime', 1000);
    result.fixture.detectChanges();
    expect(component.effectiveStep()).toBe(1);
    expect(slider.getAttribute('step')).toBe('1');
  });

  it('uses custom step when valid and falls back to computed step for invalid values', () => {
    const slider = result.query('.ol-timeline__slider') as HTMLInputElement;

    result.fixture.componentRef.setInput('startTime', 1700000000000);
    result.fixture.componentRef.setInput('endTime', 1700086400000);
    result.fixture.componentRef.setInput('step', 1000);
    result.fixture.detectChanges();

    expect(component.effectiveStep()).toBe(1000);
    expect(slider.getAttribute('step')).toBe('1000');

    for (const invalidStep of [
      0,
      -500,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      result.fixture.componentRef.setInput('step', invalidStep);
      result.fixture.detectChanges();
      expect(component.effectiveStep()).toBe(864000);
      expect(slider.getAttribute('step')).toBe('864000');
    }
  });

  it('supports coarse keyboard scrubbing with PageUp, PageDown, Home, and End with boundary clamping', () => {
    const slider = result.query('.ol-timeline__slider') as HTMLInputElement;
    const setTimeSpy = vi.spyOn(timeService, 'setTime');

    // 24-hour range: span = 86,400,000, coarseJump = 8,640,000 (10%)
    result.fixture.componentRef.setInput('startTime', 1700000000000);
    result.fixture.componentRef.setInput('endTime', 1700086400000);
    result.fixture.detectChanges();
    setTimeSpy.mockClear();

    // PageUp advances by 10% (8,640,000 ms)
    const pageUpEvent = new KeyboardEvent('keydown', { key: 'PageUp', cancelable: true });
    slider.dispatchEvent(pageUpEvent);
    expect(pageUpEvent.defaultPrevented).toBe(true);
    expect(setTimeSpy).toHaveBeenLastCalledWith(1700008640000);

    // End jumps to endTime
    const endEvent = new KeyboardEvent('keydown', { key: 'End', cancelable: true });
    slider.dispatchEvent(endEvent);
    expect(endEvent.defaultPrevented).toBe(true);
    expect(setTimeSpy).toHaveBeenLastCalledWith(1700086400000);

    // PageUp at endTime clamps to endTime
    const clampedUpEvent = new KeyboardEvent('keydown', { key: 'PageUp', cancelable: true });
    slider.dispatchEvent(clampedUpEvent);
    expect(clampedUpEvent.defaultPrevented).toBe(true);
    expect(setTimeSpy).toHaveBeenLastCalledWith(1700086400000);

    // PageDown moves back by 10%
    const pageDownEvent = new KeyboardEvent('keydown', { key: 'PageDown', cancelable: true });
    slider.dispatchEvent(pageDownEvent);
    expect(pageDownEvent.defaultPrevented).toBe(true);
    expect(setTimeSpy).toHaveBeenLastCalledWith(1700077760000);

    // Home jumps to startTime
    const homeEvent = new KeyboardEvent('keydown', { key: 'Home', cancelable: true });
    slider.dispatchEvent(homeEvent);
    expect(homeEvent.defaultPrevented).toBe(true);
    expect(setTimeSpy).toHaveBeenLastCalledWith(1700000000000);

    // PageDown at startTime clamps to startTime
    const clampedDownEvent = new KeyboardEvent('keydown', { key: 'PageDown', cancelable: true });
    slider.dispatchEvent(clampedDownEvent);
    expect(clampedDownEvent.defaultPrevented).toBe(true);
    expect(setTimeSpy).toHaveBeenLastCalledWith(1700000000000);

    // Unhandled keys (e.g. ArrowRight) are left to native range input handling
    setTimeSpy.mockClear();
    const arrowEvent = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true });
    slider.dispatchEvent(arrowEvent);
    expect(arrowEvent.defaultPrevented).toBe(false);
    expect(setTimeSpy).not.toHaveBeenCalled();
  });

  it('uses at least effectiveStep for PageUp/PageDown on short ranges and clamps when endTime <= startTime', () => {
    const slider = result.query('.ol-timeline__slider') as HTMLInputElement;

    // Default 4-second range (1000..5000): span/10 = 400 < effectiveStep (1000), so coarseJump = 1000
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp', cancelable: true }));
    expect(component.currentTime()).toBe(2000);

    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', cancelable: true }));
    expect(component.currentTime()).toBe(1000);

    // Inverted range (endTime <= startTime) clamps safely
    result.fixture.componentRef.setInput('startTime', 5000);
    result.fixture.componentRef.setInput('endTime', 5000);
    result.fixture.detectChanges();

    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp', cancelable: true }));
    expect(component.currentTime()).toBe(5000);

    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', cancelable: true }));
    expect(component.currentTime()).toBe(5000);
  });
});
