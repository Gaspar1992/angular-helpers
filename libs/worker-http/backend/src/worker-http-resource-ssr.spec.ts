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
});
