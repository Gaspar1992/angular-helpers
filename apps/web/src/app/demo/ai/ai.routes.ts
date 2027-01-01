import type { Routes } from '@angular/router';
import { provideAiDemo } from './ai-demo-fallback.provider';
import { AiDemoComponent } from './ai-demo.component';

export const AI_DEMO_ROUTES: Routes = [
  {
    path: '',
    component: AiDemoComponent,
    providers: [provideAiDemo()],
  },
];
