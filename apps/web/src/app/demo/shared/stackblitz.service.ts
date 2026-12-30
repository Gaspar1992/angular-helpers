import { isPlatformBrowser } from '@angular/common';
import { DOCUMENT, Injectable, PLATFORM_ID, inject } from '@angular/core';
import { AnalyticsService } from '../../core/services/analytics.service';
import {
  BASE_ANGULAR_DEPENDENCIES,
  buildStackBlitzPayload,
  isRunnableComponentSnippet,
  validateRunnableComponentSnippet,
  type DemoProviderConfig,
  type StackBlitzDemoOptions,
  type StackBlitzPayload,
  type StackBlitzSnippetValidation,
} from './stackblitz-payload';

export {
  BASE_ANGULAR_DEPENDENCIES,
  buildStackBlitzPayload,
  isRunnableComponentSnippet,
  validateRunnableComponentSnippet,
  type DemoProviderConfig,
  type StackBlitzDemoOptions,
  type StackBlitzPayload,
  type StackBlitzSnippetValidation,
};

const STACKBLITZ_RUN_URL = 'https://stackblitz.com/run';

@Injectable({ providedIn: 'root' })
export class StackBlitzService {
  private readonly document = inject(DOCUMENT);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly analytics = inject(AnalyticsService);

  buildPayload(options: StackBlitzDemoOptions): StackBlitzPayload {
    return buildStackBlitzPayload(options);
  }

  openDemo(options: StackBlitzDemoOptions): void {
    if (!isPlatformBrowser(this.platformId) || options.releaseChannel === 'unpublished') {
      return;
    }

    const payload = this.buildPayload(options);
    const form = this.document.createElement('form');
    form.method = 'post';
    form.action = STACKBLITZ_RUN_URL;
    form.target = '_blank';
    form.style.display = 'none';

    const appendField = (name: string, value: string): void => {
      const input = this.document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      form.appendChild(input);
    };

    appendField('project[title]', payload.title);
    appendField('project[description]', payload.description);
    appendField('project[template]', payload.template);
    appendField('project[dependencies]', JSON.stringify(payload.dependencies));

    for (const [filePath, content] of Object.entries(payload.files)) {
      appendField(`project[files][${filePath}]`, content);
    }

    this.document.body.appendChild(form);
    this.analytics.trackEvent('open_stackblitz', {
      title: options.title,
      package: options.packageName,
    });
    form.submit();
    form.remove();
  }
}
