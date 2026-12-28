import '@angular/compiler';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, take } from 'rxjs';
import { WebAudioService, type AudioAnalyserData } from './web-audio.service';
import { BrowserCapabilityService } from '@angular-helpers/browser-web-apis/common';

describe('WebAudioService', () => {
  let service: WebAudioService;
  let mockContextInstance: any;

  beforeEach(() => {
    mockContextInstance = {
      state: 'running',
      destination: {},
      resume: vi.fn().mockResolvedValue(undefined),
      close: vi.fn(function (this: any) {
        this.state = 'closed';
        return Promise.resolve();
      }),
      createOscillator: vi.fn().mockReturnValue({
        type: 'sine',
        frequency: { value: 440 },
      }),
      createGain: vi.fn().mockReturnValue({
        gain: { value: 1 },
      }),
      createAnalyser: vi.fn().mockReturnValue({
        fftSize: 2048,
        frequencyBinCount: 1024,
        getByteFrequencyData: vi.fn(),
        getByteTimeDomainData: vi.fn(),
      }),
      createBufferSource: vi.fn().mockReturnValue({
        buffer: null,
        loop: false,
        connect: vi.fn(),
        start: vi.fn(),
      }),
      decodeAudioData: vi.fn().mockResolvedValue({ duration: 5, numberOfChannels: 2 }),
    };

    const MockAudioContext = vi.fn(function () {
      return mockContextInstance;
    });

    vi.stubGlobal('AudioContext', MockAudioContext);
    vi.stubGlobal('isSecureContext', true);

    TestBed.configureTestingModule({
      providers: [WebAudioService, BrowserCapabilityService],
    });
    service = TestBed.inject(WebAudioService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should be created and verify support', () => {
    expect(service).toBeTruthy();
    expect(service.isSupported()).toBe(true);
  });

  it('should initialize and return AudioContext', () => {
    const ctx = service.getContext();
    expect(ctx).toBeDefined();
    expect(service.getState()).toBe('running');
  });

  it('should resume suspended context', async () => {
    const ctx = service.getContext();
    ctx.state = 'suspended';
    await service.resume();
    expect(mockContextInstance.resume).toHaveBeenCalled();
  });

  it('should close AudioContext and reset state', async () => {
    service.getContext();
    expect(service.getState()).toBe('running');

    await service.close();
    expect(mockContextInstance.close).toHaveBeenCalled();
    expect(service.getState()).toBe('closed');
  });

  it('should create oscillator with parameters', () => {
    const osc = service.createOscillator('triangle', 880);
    expect(osc.type).toBe('triangle');
    expect(osc.frequency.value).toBe(880);
  });

  it('should create gain node with parameters', () => {
    const gain = service.createGain(0.5);
    expect(gain.gain.value).toBe(0.5);
  });

  it('should create analyser node with parameters', () => {
    const analyser = service.createAnalyser(1024);
    expect(analyser.fftSize).toBe(1024);
  });

  it('should watch analyser data', async () => {
    const analyser = service.createAnalyser();
    const data$ = service.watchAnalyser(analyser, 10);
    const result = await firstValueFrom(data$.pipe(take(1)));

    expect(result.frequencyData).toBeInstanceOf(Uint8Array);
    expect(result.timeDomainData).toBeInstanceOf(Uint8Array);
  });

  it('should decode audio data', async () => {
    const buffer = new ArrayBuffer(8);
    const audioBuf = await service.decodeAudioData(buffer);
    expect(audioBuf.duration).toBe(5);
  });

  it('should play buffer via buffer source node', () => {
    const mockAudioBuf = { duration: 5 } as AudioBuffer;
    const source = service.playBuffer(mockAudioBuf, true);
    expect(source.buffer).toBe(mockAudioBuf);
    expect(source.loop).toBe(true);
    expect(source.connect).toHaveBeenCalled();
    expect(source.start).toHaveBeenCalledWith(0);
  });

  it('should throw when Web Audio is unsupported', () => {
    delete (window as any).AudioContext;
    delete (window as any).webkitAudioContext;
    delete (globalThis as any).AudioContext;
    delete (globalThis as any).webkitAudioContext;
    expect(service.isSupported()).toBe(false);
    expect(() => service.getContext()).toThrow('Web Audio API not supported');
  });

  describe('watchAnalyser optimizations', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    function createStatefulMockContext(initialState: 'running' | 'suspended' | 'closed') {
      const listeners = new Set<() => void>();
      const ctx = {
        state: initialState,
        addEventListener: vi.fn((event: string, listener: () => void) => {
          if (event === 'statechange') {
            listeners.add(listener);
          }
        }),
        removeEventListener: vi.fn((event: string, listener: () => void) => {
          if (event === 'statechange') {
            listeners.delete(listener);
          }
        }),
        setState(nextState: 'running' | 'suspended' | 'closed') {
          ctx.state = nextState;
          for (const listener of Array.from(listeners)) {
            listener();
          }
        },
        listenerCount() {
          return listeners.size;
        },
      };
      return ctx;
    }

    function createMockAnalyser(
      context?: ReturnType<typeof createStatefulMockContext>,
      frequencyBinCount = 16,
    ) {
      let tick = 0;
      const analyser = {
        frequencyBinCount,
        context,
        getByteFrequencyData: vi.fn((arr: Uint8Array) => {
          tick += 1;
          arr.fill(tick);
        }),
        getByteTimeDomainData: vi.fn((arr: Uint8Array) => {
          arr.fill(tick + 100);
        }),
      };
      return analyser as unknown as AnalyserNode & {
        frequencyBinCount: number;
        getByteFrequencyData: ReturnType<typeof vi.fn>;
        getByteTimeDomainData: ReturnType<typeof vi.fn>;
      };
    }

    it('should schedule setInterval and statechange inside NgZone.runOutsideAngular with 0 NgZone.run calls', () => {
      vi.useFakeTimers();

      const runOutsideAngular = vi.fn((fn: () => unknown) => fn());
      const run = vi.fn((fn: () => unknown) => fn());
      const mockZone = {
        runOutsideAngular,
        run,
      } as unknown as NgZone;

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          WebAudioService,
          BrowserCapabilityService,
          { provide: NgZone, useValue: mockZone },
        ],
      });
      const zonedService = TestBed.inject(WebAudioService);

      const ctx = createStatefulMockContext('running');
      const analyser = createMockAnalyser(ctx);
      const emitted: AudioAnalyserData[] = [];

      const sub = zonedService.watchAnalyser(analyser, 20).subscribe((d) => emitted.push(d));

      expect(runOutsideAngular).toHaveBeenCalled();
      expect(ctx.addEventListener).toHaveBeenCalledWith('statechange', expect.any(Function));

      vi.advanceTimersByTime(60);

      expect(emitted).toHaveLength(3);
      expect(run).not.toHaveBeenCalled();

      sub.unsubscribe();
      expect(ctx.listenerCount()).toBe(0);
    });

    it('should work in zoneless mode when NgZone is null and respect runOutsideAngular: false', () => {
      vi.useFakeTimers();

      // Zoneless mode (NgZone = null)
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [WebAudioService, BrowserCapabilityService, { provide: NgZone, useValue: null }],
      });
      const zonelessService = TestBed.inject(WebAudioService);
      const analyserA = createMockAnalyser(createStatefulMockContext('running'));
      const emittedA: AudioAnalyserData[] = [];

      const subA = zonelessService.watchAnalyser(analyserA, 25).subscribe((d) => emittedA.push(d));
      vi.advanceTimersByTime(50);
      expect(emittedA).toHaveLength(2);
      subA.unsubscribe();

      // runOutsideAngular: false
      const runOutsideAngular = vi.fn((fn: () => unknown) => fn());
      const mockZone = {
        runOutsideAngular,
        run: vi.fn((fn: () => unknown) => fn()),
      } as unknown as NgZone;

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          WebAudioService,
          BrowserCapabilityService,
          { provide: NgZone, useValue: mockZone },
        ],
      });
      const inZoneService = TestBed.inject(WebAudioService);
      const analyserB = createMockAnalyser(createStatefulMockContext('running'));
      const emittedB: AudioAnalyserData[] = [];

      const subB = inZoneService
        .watchAnalyser(analyserB, 25, { runOutsideAngular: false })
        .subscribe((d) => emittedB.push(d));
      vi.advanceTimersByTime(50);

      expect(emittedB).toHaveLength(2);
      expect(runOutsideAngular).not.toHaveBeenCalled();
      subB.unsubscribe();
    });

    it('should reuse Uint8Array buffers by default, resize when frequencyBinCount changes, and copy when clone is true', () => {
      vi.useFakeTimers();

      const analyser = createMockAnalyser(createStatefulMockContext('running'), 16);
      const defaultEmissions: AudioAnalyserData[] = [];
      const subDefault = service
        .watchAnalyser(analyser, 20)
        .subscribe((d) => defaultEmissions.push(d));

      vi.advanceTimersByTime(40);
      expect(defaultEmissions).toHaveLength(2);
      expect(defaultEmissions[0].frequencyData).toBe(defaultEmissions[1].frequencyData);
      expect(defaultEmissions[0].timeDomainData).toBe(defaultEmissions[1].timeDomainData);
      expect(defaultEmissions[0].frequencyData.length).toBe(16);

      // Dynamically resize frequencyBinCount
      analyser.frequencyBinCount = 32;
      vi.advanceTimersByTime(20);
      expect(defaultEmissions).toHaveLength(3);
      expect(defaultEmissions[2].frequencyData.length).toBe(32);
      expect(defaultEmissions[2].timeDomainData.length).toBe(32);
      expect(defaultEmissions[2].frequencyData).not.toBe(defaultEmissions[1].frequencyData);

      // Subsequent tick reuses the resized buffer
      vi.advanceTimersByTime(20);
      expect(defaultEmissions).toHaveLength(4);
      expect(defaultEmissions[3].frequencyData).toBe(defaultEmissions[2].frequencyData);
      expect(defaultEmissions[3].timeDomainData).toBe(defaultEmissions[2].timeDomainData);

      subDefault.unsubscribe();

      // Clone mode allocates fresh copies per tick
      const clonedEmissions: AudioAnalyserData[] = [];
      const subClone = service
        .watchAnalyser(analyser, 20, { clone: true })
        .subscribe((d) => clonedEmissions.push(d));

      vi.advanceTimersByTime(40);
      expect(clonedEmissions).toHaveLength(2);
      expect(clonedEmissions[0].frequencyData).not.toBe(clonedEmissions[1].frequencyData);
      expect(clonedEmissions[0].timeDomainData).not.toBe(clonedEmissions[1].timeDomainData);
      expect(clonedEmissions[0].frequencyData[0]).not.toBe(clonedEmissions[1].frequencyData[0]);

      subClone.unsubscribe();
    });

    it('should share one timer and native read pair across 4 concurrent subscribers and clean up after last unsubscribe', () => {
      vi.useFakeTimers();

      const ctx = createStatefulMockContext('running');
      const analyser = createMockAnalyser(ctx, 16);

      const stream1$ = service.watchAnalyser(analyser, 20);
      const stream2$ = service.watchAnalyser(analyser, 20);
      const stream3$ = service.watchAnalyser(analyser, 20, {});
      const stream4$ = service.watchAnalyser(analyser, 20, {
        runOutsideAngular: true,
        clone: false,
        pauseWhenSuspended: true,
      });

      expect(stream1$).toBe(stream2$);
      expect(stream1$).toBe(stream3$);
      expect(stream1$).toBe(stream4$);

      const counts = [0, 0, 0, 0];
      const subs = [
        stream1$.subscribe(() => counts[0]++),
        stream2$.subscribe(() => counts[1]++),
        stream3$.subscribe(() => counts[2]++),
        stream4$.subscribe(() => counts[3]++),
      ];

      vi.advanceTimersByTime(60);

      expect(counts).toEqual([3, 3, 3, 3]);
      expect(analyser.getByteFrequencyData).toHaveBeenCalledTimes(3);
      expect(analyser.getByteTimeDomainData).toHaveBeenCalledTimes(3);

      // Unsubscribe first 3 subscribers — stream stays active
      subs[0].unsubscribe();
      subs[1].unsubscribe();
      subs[2].unsubscribe();

      vi.advanceTimersByTime(20);
      expect(counts).toEqual([3, 3, 3, 4]);
      expect(analyser.getByteFrequencyData).toHaveBeenCalledTimes(4);
      expect(analyser.getByteTimeDomainData).toHaveBeenCalledTimes(4);

      // Unsubscribe last subscriber — polling stops and cache entry is removed
      subs[3].unsubscribe();
      vi.advanceTimersByTime(100);
      expect(analyser.getByteFrequencyData).toHaveBeenCalledTimes(4);
      expect(analyser.getByteTimeDomainData).toHaveBeenCalledTimes(4);
      expect(ctx.listenerCount()).toBe(0);

      // Re-subscribing creates a fresh stream
      const freshStream$ = service.watchAnalyser(analyser, 20);
      expect(freshStream$).not.toBe(stream1$);
    });

    it('should pause when AudioContext is suspended, resume on statechange to running, and stop when closed', () => {
      vi.useFakeTimers();

      const ctx = createStatefulMockContext('suspended');
      const analyser = createMockAnalyser(ctx, 16);
      const emitted: AudioAnalyserData[] = [];

      const sub = service.watchAnalyser(analyser, 20).subscribe((d) => emitted.push(d));

      // Starts suspended: no polling
      vi.advanceTimersByTime(100);
      expect(emitted).toHaveLength(0);
      expect(analyser.getByteFrequencyData).not.toHaveBeenCalled();

      // Resume -> polling starts
      ctx.setState('running');
      vi.advanceTimersByTime(60);
      expect(emitted).toHaveLength(3);
      expect(analyser.getByteFrequencyData).toHaveBeenCalledTimes(3);

      // Suspend again -> polling pauses
      ctx.setState('suspended');
      vi.advanceTimersByTime(100);
      expect(emitted).toHaveLength(3);
      expect(analyser.getByteFrequencyData).toHaveBeenCalledTimes(3);

      // Resume again -> polling resumes
      ctx.setState('running');
      vi.advanceTimersByTime(40);
      expect(emitted).toHaveLength(5);

      // Close -> polling stops permanently and does not restart
      ctx.setState('closed');
      vi.advanceTimersByTime(100);
      expect(emitted).toHaveLength(5);
      expect(ctx.listenerCount()).toBe(0);

      ctx.setState('running');
      vi.advanceTimersByTime(100);
      expect(emitted).toHaveLength(5);

      sub.unsubscribe();
    });

    it('should continue polling while suspended when pauseWhenSuspended is false and stop when closed', () => {
      vi.useFakeTimers();

      const ctx = createStatefulMockContext('suspended');
      const analyser = createMockAnalyser(ctx, 16);
      const emitted: AudioAnalyserData[] = [];

      const sub = service
        .watchAnalyser(analyser, 20, { pauseWhenSuspended: false })
        .subscribe((d) => emitted.push(d));

      vi.advanceTimersByTime(40);
      expect(emitted).toHaveLength(2);

      ctx.setState('closed');
      vi.advanceTimersByTime(60);
      expect(emitted).toHaveLength(2);

      sub.unsubscribe();
    });
  });
});
