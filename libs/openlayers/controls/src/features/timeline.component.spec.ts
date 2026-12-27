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
});
