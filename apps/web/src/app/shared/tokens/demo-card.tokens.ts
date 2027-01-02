import { InjectionToken } from '@angular/core';

/**
 * When provided as `true`, suppresses the header Docs link and deep-link focus UI
 * inside `DemoCardComponent` (used when embedding demos inside Docs or AI Studio).
 */
export const DEMO_CARD_HIDE_DOCS_LINK = new InjectionToken<boolean>('DEMO_CARD_HIDE_DOCS_LINK');
