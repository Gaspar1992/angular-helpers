import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'path';
import ts from 'typescript';

function stripDocCodeExamplesPlugin(): Plugin {
  return {
    name: 'strip-doc-code-examples',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').includes('/apps/web/src/app/docs/data/')) {
        return null;
      }
      const sourceFile = ts.createSourceFile(
        id,
        code,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TS,
      );
      const result = ts.transform(sourceFile, [
        (context) => {
          const visit: ts.Visitor = (node) => {
            if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) {
              if (node.name.text === 'example') {
                return context.factory.updatePropertyAssignment(
                  node,
                  node.name,
                  context.factory.createStringLiteral(''),
                );
              }
              if (node.name.text === 'guides') {
                return context.factory.updatePropertyAssignment(
                  node,
                  node.name,
                  context.factory.createArrayLiteralExpression([]),
                );
              }
            }
            return ts.visitEachChild(node, visit, context);
          };
          return (rootNode) => ts.visitNode(rootNode, visit) as ts.SourceFile;
        },
      ]);
      const printer = ts.createPrinter();
      const transformed = printer.printFile(result.transformed[0]);
      result.dispose();
      return { code: transformed, map: null };
    },
  };
}

const FORBIDDEN_SEARCH_WORKER_MODULE_PATTERN =
  /(?:^|\/)(?:node_modules\/)?(?:@angular\/|rxjs(?:\/|$))/;

function forbidFrameworkInSearchWorkerPlugin(): Plugin {
  return {
    name: 'forbid-framework-in-search-worker',
    generateBundle(_options, bundle) {
      const visited = new Set<string>();
      const forbiddenModules = new Set<string>();

      const inspectChunk = (fileName: string) => {
        if (visited.has(fileName)) return;
        visited.add(fileName);

        const item = bundle[fileName];
        if (!item || item.type !== 'chunk') return;

        for (const moduleId of Object.keys(item.modules)) {
          const normalized = moduleId.replace(/\\/g, '/');
          if (FORBIDDEN_SEARCH_WORKER_MODULE_PATTERN.test(normalized)) {
            forbiddenModules.add(normalized);
          }
        }

        for (const importedFile of item.imports) {
          inspectChunk(importedFile);
        }
      };

      inspectChunk('search.worker.js');

      if (forbiddenModules.size > 0) {
        const sample = [...forbiddenModules].slice(0, 10).join('\n  - ');
        this.error(
          `search.worker.js must not bundle @angular/ or rxjs modules (found ${forbiddenModules.size}):\n  - ${sample}`,
        );
      }
    },
  };
}

export default defineConfig({
  plugins: [stripDocCodeExamplesPlugin(), forbidFrameworkInSearchWorkerPlugin()],
  resolve: {
    tsconfigPaths: true,
    alias: [
      {
        find: '@angular-helpers/core/utils',
        replacement: resolve(import.meta.dirname, 'libs/core/utils/src/index.ts'),
      },
      {
        find: '@angular-helpers/storage/worker',
        replacement: resolve(import.meta.dirname, 'libs/storage/worker/src/index.ts'),
      },
    ],
  },

  build: {
    lib: {
      entry: {
        'echo.worker': resolve(import.meta.dirname, 'apps/web/src/workers/echo.worker.ts'),
        'http-api.worker': resolve(import.meta.dirname, 'apps/web/src/workers/http-api.worker.ts'),
        'benchmark.worker': resolve(
          import.meta.dirname,
          'apps/web/src/workers/benchmark.worker.ts',
        ),
        'regex.worker': resolve(
          import.meta.dirname,
          'libs/security/regex/src/workers/regex.worker.ts',
        ),
        'search.worker': resolve(import.meta.dirname, 'apps/web/src/workers/search.worker.ts'),
        'storage.worker': resolve(
          import.meta.dirname,
          'apps/web/src/workers/app-storage.worker.ts',
        ),
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    outDir: 'apps/web/public/assets/workers',
    emptyOutDir: true,
    copyPublicDir: false,
    rollupOptions: {},
  },
});
