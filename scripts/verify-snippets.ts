#!/usr/bin/env node
/**
 * Hero & Demo Code Snippet Verification Script
 *
 * Run with: pnpm run verify:snippets
 *
 * Extracts all HOME_CODE_TABS snippets and covered paired tsCode/htmlCode
 * demo snippets, verifies rendered HTML text matches raw copy text for every
 * hero tab, and compiles all extracted snippets with Angular's ngc compiler
 * under strictTemplates: true against workspace package exports.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { HOME_CODE_TABS } from '../apps/web/src/app/home/config/home.config';
import { BROWSER_API_SNIPPETS } from '../apps/web/src/app/demo/browser-apis/browser-apis.snippets';
import { AI_SERVICES } from '../apps/web/src/app/docs/data/ai.data';
import { BROWSER_WEB_APIS_SERVICES } from '../apps/web/src/app/docs/data/browser-web-apis.data';
import { CORE_SERVICES } from '../apps/web/src/app/docs/data/core.data';
import { OPENLAYERS_SERVICES } from '../apps/web/src/app/docs/data/openlayers.data';
import { SECURITY_SERVICES } from '../apps/web/src/app/docs/data/security.data';
import { STORAGE_SERVICES } from '../apps/web/src/app/docs/data/storage.data';
import { WORKER_HTTP_ENTRIES } from '../apps/web/src/app/docs/data/worker-http.data';
import { YJS_SERVICES } from '../apps/web/src/app/docs/data/yjs.data';
import type { ServiceDoc } from '../apps/web/src/app/docs/models/doc-meta.model';

const WORKSPACE_ROOT = path.resolve(import.meta.dirname, '..');

/**
 * Browser API demo snippet IDs verified by ngc with strictTemplates: true.
 * Additional demo snippets can be added here as they are audited against
 * current package exports.
 */
const COVERED_BROWSER_API_SNIPPET_IDS = [
  'page-visibility',
  'network-information',
  'media-recorder',
  'speech-synthesis',
  'screen-wake-lock',
  'screen-orientation',
  'fullscreen',
  'vibration',
  'eye-dropper',
  'clipboard',
  'broadcast-channel',
  'geolocation',
] as const;

const COVERED_DOC_EXAMPLES: ReadonlyArray<{
  pkg: string;
  docs: readonly ServiceDoc[];
  ids: readonly string[];
}> = [
  {
    pkg: 'openlayers',
    docs: OPENLAYERS_SERVICES,
    ids: ['webgl-vector-layer'],
  },
  {
    pkg: 'core',
    docs: CORE_SERVICES,
    ids: [
      'inject-platform',
      'is-transferable',
      'worker-pool',
      'assert-injector',
      'signal-state',
      'patch-state',
      'with-storage-sync',
      'rx-method',
      'pausable',
      'debounced-signal',
      'throttled-signal',
      'timer-signal',
      'previous-signal',
      'history-signal',
      'inject-params',
      'inject-query-params',
      'linked-query-param',
    ],
  },
  {
    pkg: 'browser-web-apis',
    docs: BROWSER_WEB_APIS_SERVICES,
    ids: [
      'inject-battery-resource',
      'inject-network-information-resource',
      'device-motion',
      'device-orientation',
      'speech-recognition',
      'web-hid',
      'web-serial',
      'inject-active-element',
      'inject-click-outside',
      'inject-element-bounding',
      'inject-event-listener',
      'inject-window-size',
      'inject-media-query',
      'inject-mouse-position',
      'inject-window-scroll',
      'inject-document-title',
      'inject-permission-state',
    ],
  },
  {
    pkg: 'security',
    docs: SECURITY_SERVICES,
    ids: [
      'web-crypto',
      'secure-storage',
      'input-sanitizer',
      'password-strength',
      'jwt',
      'hibp',
      'csrf',
      'sensitive-clipboard',
      'security-validators',
      'signal-forms-validators',
    ],
  },
  {
    pkg: 'storage',
    docs: STORAGE_SERVICES,
    ids: ['storage-transport'],
  },
  {
    pkg: 'worker-http',
    docs: WORKER_HTTP_ENTRIES,
    ids: ['serializer', 'crypto', 'streams-polyfill'],
  },
  {
    pkg: 'yjs',
    docs: YJS_SERVICES,
    ids: ['yjs-signal', 'inject-yjs-undo-manager', 'yjs-provider'],
  },
  {
    pkg: 'ai',
    docs: AI_SERVICES,
    ids: AI_SERVICES.map((doc) => doc.id),
  },
];

function htmlToText(html: string): string {
  return JSDOM.fragment(html).textContent ?? '';
}

function findFirstDiffLine(expected: string, actual: string): string {
  const expectedLines = expected.split('\n');
  const actualLines = actual.split('\n');
  const maxLines = Math.max(expectedLines.length, actualLines.length);

  for (let i = 0; i < maxLines; i++) {
    if (expectedLines[i] !== actualLines[i]) {
      return `Line ${i + 1}:\n  raw:  ${JSON.stringify(expectedLines[i] ?? '<EOF>')}\n  html: ${JSON.stringify(actualLines[i] ?? '<EOF>')}`;
    }
  }

  return 'Content differs';
}

function verifyHeroHtmlParity(): boolean {
  console.log('🔎 Checking hero snippet HTML vs raw text parity...');
  let allMatched = true;

  for (const tab of HOME_CODE_TABS) {
    const renderedText = htmlToText(tab.html);
    if (renderedText !== tab.raw) {
      allMatched = false;
      console.error(`❌ Hero snippet "${tab.title}" rendered HTML text does not match raw text:`);
      console.error(findFirstDiffLine(tab.raw, renderedText));
    }
  }

  if (allMatched) {
    console.log(`✅ All ${HOME_CODE_TABS.length} hero snippets match between raw and html\n`);
  }

  return allMatched;
}

function verifySnippetsWithNgc(): boolean {
  console.log('⚙️  Compiling hero and demo snippets with ngc (strictTemplates: true)...');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'angular-helpers-snippets-'));

  try {
    const symlinkType = process.platform === 'win32' ? 'junction' : 'dir';
    fs.symlinkSync(
      path.join(WORKSPACE_ROOT, 'node_modules'),
      path.join(tmpDir, 'node_modules'),
      symlinkType,
    );

    const files: string[] = [];
    const snippetLabels = new Map<string, string>();

    for (const tab of HOME_CODE_TABS) {
      const relPath = path.join('hero', tab.title);
      const absPath = path.join(tmpDir, relPath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, tab.raw, 'utf8');
      files.push(absPath);
      snippetLabels.set(relPath, `HOME_CODE_TABS[${tab.title}]`);
    }

    for (const id of COVERED_BROWSER_API_SNIPPET_IDS) {
      const snippet = BROWSER_API_SNIPPETS[id];
      if (!snippet) {
        console.error(`❌ Covered demo snippet "${id}" not found in BROWSER_API_SNIPPETS`);
        return false;
      }

      const relDir = path.join('demo', 'browser-apis', id);
      const absDir = path.join(tmpDir, relDir);
      fs.mkdirSync(absDir, { recursive: true });

      const templateMatch = snippet.tsCode.match(/templateUrl:\s*['"]\.\/([^'"]+)['"]/);
      if (templateMatch) {
        const htmlRelPath = path.join(relDir, templateMatch[1]);
        fs.writeFileSync(path.join(tmpDir, htmlRelPath), snippet.htmlCode, 'utf8');
        snippetLabels.set(htmlRelPath, `BROWSER_API_SNIPPETS[${id}] (htmlCode)`);
      }

      const tsRelPath = path.join(relDir, `${id}.component.ts`);
      const tsAbsPath = path.join(tmpDir, tsRelPath);
      fs.writeFileSync(tsAbsPath, snippet.tsCode, 'utf8');
      files.push(tsAbsPath);
      snippetLabels.set(tsRelPath, `BROWSER_API_SNIPPETS[${id}] (tsCode)`);
    }

    let coveredDocCount = 0;
    let coveredGuideFileCount = 0;
    for (const group of COVERED_DOC_EXAMPLES) {
      for (const id of group.ids) {
        const doc = group.docs.find((entry) => entry.id === id);
        if (!doc) {
          console.error(`❌ Covered doc example "${group.pkg}/${id}" not found in docs dataset`);
          return false;
        }
        const relPath = path.join('docs', group.pkg, `${id}.example.ts`);
        const absPath = path.join(tmpDir, relPath);
        fs.mkdirSync(path.dirname(absPath), { recursive: true });
        fs.writeFileSync(absPath, doc.example, 'utf8');
        files.push(absPath);
        snippetLabels.set(relPath, `DOCS[${group.pkg}/${id}]`);
        coveredDocCount += 1;

        for (const [guideIndex, guide] of (doc.guides ?? []).entries()) {
          if (!guide.files?.length) {
            continue;
          }
          const guideRelDir = path.join('docs', group.pkg, id, `guide-${guideIndex}`);
          const guideAbsDir = path.join(tmpDir, guideRelDir);
          fs.mkdirSync(guideAbsDir, { recursive: true });

          for (const guideFile of guide.files) {
            const fileRelPath = path.join(guideRelDir, guideFile.name);
            const fileAbsPath = path.join(tmpDir, fileRelPath);
            fs.mkdirSync(path.dirname(fileAbsPath), { recursive: true });
            fs.writeFileSync(fileAbsPath, guideFile.content, 'utf8');
            snippetLabels.set(
              fileRelPath,
              `DOCS[${group.pkg}/${id}] guide #${guideIndex + 1} (${guideFile.name})`,
            );
            if (guideFile.name.endsWith('.ts')) {
              files.push(fileAbsPath);
              coveredGuideFileCount += 1;
            }
          }
        }
      }
    }

    const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
    const rootTsconfigPath = path.join(WORKSPACE_ROOT, 'tsconfig.json');

    fs.writeFileSync(
      tsconfigPath,
      JSON.stringify(
        {
          extends: rootTsconfigPath,
          compilerOptions: {
            noEmit: true,
            rootDir: '/',
            types: [],
          },
          angularCompilerOptions: {
            strictInjectionParameters: true,
            strictInputAccessModifiers: true,
            strictTemplates: true,
            strictStandalone: true,
          },
          files,
        },
        null,
        2,
      ),
      'utf8',
    );

    const ngcBin = path.join(
      WORKSPACE_ROOT,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'ngc.cmd' : 'ngc',
    );

    try {
      execFileSync(ngcBin, ['-p', tsconfigPath], {
        cwd: WORKSPACE_ROOT,
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (error) {
      const execError = error as { stdout?: string; stderr?: string; message?: string };
      const diagnostics = [execError.stdout, execError.stderr]
        .filter((part): part is string => Boolean(part && part.trim().length > 0))
        .join('\n');

      const failingSnippets = new Set<string>();
      for (const [relPath, label] of snippetLabels) {
        const normalizedRelPath = relPath.split(path.sep).join('/');
        if (diagnostics.includes(normalizedRelPath) || diagnostics.includes(relPath)) {
          failingSnippets.add(label);
        }
      }

      console.error('❌ Snippet compilation failed!');
      if (failingSnippets.size > 0) {
        console.error('Failing snippets:');
        for (const label of failingSnippets) {
          console.error(`  - ${label}`);
        }
        console.error('');
      }
      console.error(diagnostics || execError.message || String(error));
      return false;
    }

    console.log(
      `✅ Compiled ${HOME_CODE_TABS.length} hero snippets, ${COVERED_BROWSER_API_SNIPPET_IDS.length} browser-apis demo snippets, ${coveredDocCount} docs examples, and ${coveredGuideFileCount} guide files with 0 ngc errors\n`,
    );
    return true;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const parityOk = verifyHeroHtmlParity();
const compileOk = verifySnippetsWithNgc();

if (!parityOk || !compileOk) {
  process.exit(1);
}

console.log('✅ All snippet verification checks passed!');
