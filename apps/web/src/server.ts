import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { join } from 'node:path';

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
app.disable('x-powered-by');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
  next();
});

const angularApp = new AngularNodeAppEngine();

/**
 * Guarded, opt-in Google ADK SSR example route (`POST /api/ai/adk`).
 * Remains disabled unless `GEMINI_API_KEY` is set in the server environment, so SSR builds
 * and tests never require credentials or load `@google/adk` into browser bundles.
 */
let adkExampleHandlerPromise: Promise<express.RequestHandler> | undefined;

async function loadAdkExampleHandler(): Promise<express.RequestHandler> {
  const adkModuleId = '@google/adk';
  const helperModuleId = '@angular-helpers/ai/adk';
  const [{ InMemoryRunner, LlmAgent }, { createAdkExpressHandler }] = await Promise.all([
    import(/* @vite-ignore */ adkModuleId),
    import(/* @vite-ignore */ helperModuleId),
  ]);
  const agent = new LlmAgent({
    name: 'angular_helpers_assistant',
    model: process.env['ADK_MODEL'] || 'gemini-2.5-flash',
    instruction: 'You are a concise, helpful Angular assistant.',
  });
  const runner = new InMemoryRunner({
    agent,
    appName: 'angular-helpers-web',
  });
  return createAdkExpressHandler({
    runner,
    resolveSessionId: () => undefined,
    defaultMode: 'stateless',
    maxLlmCalls: 5,
  });
}

export async function getAdkExampleHandler(
  loadHandler: () => Promise<express.RequestHandler> = loadAdkExampleHandler,
): Promise<express.RequestHandler> {
  if (!adkExampleHandlerPromise) {
    adkExampleHandlerPromise = loadHandler().catch((error: unknown) => {
      adkExampleHandlerPromise = undefined;
      throw error;
    });
  }
  return adkExampleHandlerPromise;
}

app.post('/api/ai/adk', express.json({ limit: '256kb' }), (req, res, next) => {
  if (!process.env['GEMINI_API_KEY']) {
    res.status(503).json({
      error: 'ADK example endpoint is disabled. Set GEMINI_API_KEY on the SSR server to enable.',
    });
    return;
  }
  getAdkExampleHandler()
    .then((handler) => handler(req, res, next))
    .catch(next);
});

/**
 * Serve static files from /browser
 */
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
    .catch(next);
});

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);
