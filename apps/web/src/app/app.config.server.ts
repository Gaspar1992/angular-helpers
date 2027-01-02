import { mergeApplicationConfig, type ApplicationConfig } from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';
import { highlightCodeSync } from './shared/components/code-block/code-highlighter-engine';
import { SERVER_CODE_HIGHLIGHTER } from './shared/components/code-block/code-highlighter.service';

const serverConfig: ApplicationConfig = {
  providers: [
    provideServerRendering(withRoutes(serverRoutes)),
    { provide: SERVER_CODE_HIGHLIGHTER, useValue: highlightCodeSync },
  ],
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
