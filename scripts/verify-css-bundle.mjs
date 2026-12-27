/* oxlint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const browserDir = path.join(rootDir, 'dist', 'angular-helpers', 'browser');

// Calibrated to the current main baseline (~883 kB: ~698 kB main JS + ~185 kB global CSS)
// so CI catches regressions without failing on pre-existing JS growth.
const MAX_INITIAL_BUNDLE_BYTES = 900_000;
const MAX_GLOBAL_STYLES_BYTES = 190_000;

const FORBIDDEN_DAISYUI_SELECTORS = [
  '.tooltip',
  '.toast',
  '.tabs-border',
  '.collapse-title',
  '.collapse-content',
  '.steps',
  '.carousel',
  '.drawer',
  '.modal-box',
  '.timeline',
  '.chat-bubble',
  '.cally',
];

const REQUIRED_GLOBAL_TOKENS = [
  '--ah-bg-main',
  '--color-base-100',
  '.btn',
  '.badge',
  '.checkbox',
  '.divider',
  '.input',
  '.label',
  '.loading',
  '.range',
  '.select',
  '.table',
  '.textarea',
  '.toggle',
];

const errors = [];

function fail(message) {
  errors.push(message);
}

if (!fs.existsSync(browserDir)) {
  console.error(`Browser build output not found at ${browserDir}. Run "pnpm run build:web" first.`);
  process.exit(1);
}

const files = fs.readdirSync(browserDir);
const styleFile = files.find((f) => /^styles-.*\.css$/.test(f));
const mainFile = files.find((f) => /^main-.*\.js$/.test(f));

if (!styleFile) {
  fail('Could not locate global styles-*.css in dist/angular-helpers/browser.');
}
if (!mainFile) {
  fail('Could not locate main-*.js in dist/angular-helpers/browser.');
}

if (styleFile && mainFile) {
  const stylePath = path.join(browserDir, styleFile);
  const mainPath = path.join(browserDir, mainFile);
  const css = fs.readFileSync(stylePath, 'utf8');
  const styleBytes = Buffer.byteLength(css, 'utf8');
  const mainBytes = fs.statSync(mainPath).size;
  const totalInitialBytes = styleBytes + mainBytes;

  if (styleBytes > MAX_GLOBAL_STYLES_BYTES) {
    fail(
      `${styleFile} is ${(styleBytes / 1000).toFixed(2)} kB, exceeding the ${(MAX_GLOBAL_STYLES_BYTES / 1000).toFixed(2)} kB global CSS guardrail.`,
    );
  }

  if (totalInitialBytes > MAX_INITIAL_BUNDLE_BYTES) {
    fail(
      `Initial bundle (${mainFile} + ${styleFile}) is ${(totalInitialBytes / 1000).toFixed(2)} kB, exceeding the ${(MAX_INITIAL_BUNDLE_BYTES / 1000).toFixed(2)} kB guardrail.`,
    );
  }

  const olSelectors = css.match(/\.ol-[a-zA-Z0-9_-]+/g) ?? [];
  if (olSelectors.length > 0) {
    fail(
      `Found ${olSelectors.length} global OpenLayers selector(s) in ${styleFile} (e.g. ${olSelectors.slice(0, 5).join(', ')}). ol.css must remain lazy-loaded on /demo/openlayers.`,
    );
  }

  for (const selector of FORBIDDEN_DAISYUI_SELECTORS) {
    if (css.includes(selector)) {
      fail(
        `Unused DaisyUI selector "${selector}" reappeared in ${styleFile}. Check @plugin "daisyui" include list in apps/web/src/styles.css.`,
      );
    }
  }

  for (const token of REQUIRED_GLOBAL_TOKENS) {
    if (!css.includes(token)) {
      fail(`Expected retained token/selector "${token}" is missing from ${styleFile}.`);
    }
  }

  const indexHtmlPath = path.join(browserDir, 'index.html');
  let criticalBytes = 0;
  if (fs.existsSync(indexHtmlPath)) {
    const html = fs.readFileSync(indexHtmlPath, 'utf8');
    const styleMatch = html.match(/<style[^>]*>([\s\S]*?)<\/style>/);
    criticalBytes = styleMatch ? Buffer.byteLength(styleMatch[1], 'utf8') : 0;
    if (styleMatch && /\.ol-[a-zA-Z0-9_-]+/.test(styleMatch[1])) {
      fail('Found .ol-* selectors inlined in dist/angular-helpers/browser/index.html.');
    }
  }

  console.log(
    `CSS bundle check: ${styleFile} = ${(styleBytes / 1000).toFixed(2)} kB, ${mainFile} = ${(mainBytes / 1000).toFixed(2)} kB, initial total = ${(totalInitialBytes / 1000).toFixed(2)} kB, index.html critical CSS = ${(criticalBytes / 1000).toFixed(2)} kB.`,
  );
}

if (errors.length > 0) {
  console.error(`\nCSS bundle verification failed with ${errors.length} error(s):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('CSS bundle verification passed.');
