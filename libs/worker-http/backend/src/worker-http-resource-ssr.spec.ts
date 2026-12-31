// @vitest-environment node
import '@angular/compiler';
import { describe, expect, it } from 'vitest';
import { provideZonelessChangeDetection } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { HttpBackend, HttpResponse, provideHttpClient, withFetch } from '@angular/common/http';
import { createApplication } from '@angular/platform-browser';
import { platformServer, provideServerRendering } from '@angular/platform-server';
import { of } from 'rxjs';

import { workerHttpResource } from './worker-http-resource';

describe('workerHttpResource (Node / SSR environment without window or document)', () => {
  it('executes safely without throwing when window and document are undefined', async () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');

    const mockBackend: HttpBackend = {
      handle: () => of(new HttpResponse({ status: 200, body: { message: 'hello-ssr' } })),
    };

    const platform = platformServer([
      {
        provide: DOCUMENT,
        useValue: {
          location: { origin: 'http://localhost', href: 'http://localhost/' },
          cookie: '',
        },
      },
    ]);
    try {
      const appRef = await createApplication(
        {
          providers: [
            provideServerRendering(),
            provideZonelessChangeDetection(),
            provideHttpClient(withFetch()),
            { provide: HttpBackend, useValue: mockBackend },
          ],
        },
        { platformRef: platform },
      );

      try {
        const res = workerHttpResource<{ message: string }>('/api/ssr-node', {
          injector: appRef.injector,
          workerContext: { cacheTags: ['ssr'] },
          refetchOnWindowFocus: true,
          refetchOnReconnect: true,
          refetchInterval: 5000,
        });

        appRef.tick();
        await appRef.whenStable();
        expect(res.value()).toEqual({ message: 'hello-ssr' });
      } finally {
        appRef.destroy();
      }
    } finally {
      platform.destroy();
    }
  });

  it('executes .text(), .blob(), and .arrayBuffer() sub-constructors safely in SSR', async () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');

    const mockBlob = new Blob(['ssr-blob'], { type: 'text/plain' });
    const mockBuffer = new Uint8Array([7, 8, 9]).buffer;

    const mockBackend: HttpBackend = {
      handle: (req) => {
        if (req.responseType === 'text') {
          return of(new HttpResponse({ status: 200, body: 'hello-ssr-text' }));
        }
        if (req.responseType === 'blob') {
          return of(new HttpResponse({ status: 200, body: mockBlob }));
        }
        if (req.responseType === 'arraybuffer') {
          return of(new HttpResponse({ status: 200, body: mockBuffer }));
        }
        return of(new HttpResponse({ status: 200, body: null }));
      },
    };

    const platform = platformServer([
      {
        provide: DOCUMENT,
        useValue: {
          location: { origin: 'http://localhost', href: 'http://localhost/' },
          cookie: '',
        },
      },
    ]);
    try {
      const appRef = await createApplication(
        {
          providers: [
            provideServerRendering(),
            provideZonelessChangeDetection(),
            provideHttpClient(withFetch()),
            { provide: HttpBackend, useValue: mockBackend },
          ],
        },
        { platformRef: platform },
      );

      try {
        const textRes = workerHttpResource.text('/api/ssr-text', {
          injector: appRef.injector,
          workerContext: { cacheTags: ['ssr-text'] },
          refetchOnWindowFocus: true,
          refetchOnReconnect: true,
          refetchInterval: 5000,
          defaultValue: '',
        });
        const blobRes = workerHttpResource.blob('/api/ssr-blob', {
          injector: appRef.injector,
          parse: (blob) => blob.size,
          defaultValue: 0,
        });
        const bufferRes = workerHttpResource.arrayBuffer('/api/ssr-buffer', {
          injector: appRef.injector,
          parse: (buf) => Array.from(new Uint8Array(buf)),
          defaultValue: [] as number[],
        });

        appRef.tick();
        await appRef.whenStable();

        expect(textRes.value()).toBe('hello-ssr-text');
        expect(blobRes.value()).toBe(mockBlob.size);
        expect(bufferRes.value()).toEqual([7, 8, 9]);
      } finally {
        appRef.destroy();
      }
    } finally {
      platform.destroy();
    }
  });
});
