import type { Rule, SchematicContext, Tree } from '@angular-devkit/schematics';
import * as ts from 'typescript';
import {
  applyTextEdits,
  collectTypedReceivers,
  createMethodRenameEdit,
  createTodoCommentEdit,
  findImportDeclarations,
  getImportedLocalNames,
  getLineAndColumn,
  isProvenReceiver,
  parseSourceFile,
  type TextEdit,
  visitTypeScriptFiles,
} from '../../../../../scripts/schematics/migration-utils';

const PACKAGE_NAME = '@angular-helpers/browser-web-apis';
const TODO_TAG_STORAGE = 'TODO(@angular-helpers/browser-web-apis)';
const TODO_TAG_WS = 'TODO(@angular-helpers/browser-web-apis)';

/**
 * Maps the 14 removed `WebStorageService` compatibility wrappers to their
 * `storage.local.*` and `storage.session.*` namespace equivalents.
 */
const WEB_STORAGE_METHOD_MAP: Readonly<Record<string, string>> = {
  setLocalStorage: 'local.set',
  getLocalStorage: 'local.get',
  removeLocalStorage: 'local.remove',
  clearLocalStorage: 'local.clear',
  getLocalStorageSize: 'local.size',
  watchLocalStorage: 'local.watch',
  getNativeLocalStorage: 'local.native',
  setSessionStorage: 'session.set',
  getSessionStorage: 'session.get',
  removeSessionStorage: 'session.remove',
  clearSessionStorage: 'session.clear',
  getSessionStorageSize: 'session.size',
  watchSessionStorage: 'session.watch',
  getNativeSessionStorage: 'session.native',
};

/**
 * Guidance for the removed `WebSocketService` legacy methods.
 */
const WEBSOCKET_LEGACY_METHODS: Readonly<Record<string, string>> = {
  connect: 'Use WebSocketService.createClient(config: WebSocketClientConfig) instead of connect().',
  disconnect:
    'Use client.close() on the WebSocketClient returned by createClient() instead of disconnect().',
  send: 'Use client.send() on the WebSocketClient returned by createClient() instead of send().',
  sendRaw:
    'Use client.sendRaw() on the WebSocketClient returned by createClient() instead of sendRaw().',
  getStatus:
    'Use the client.status() signal (WebSocketStatusV2) on WebSocketClient instead of getStatus().',
  getMessages: 'Use client.messages$ on WebSocketClient instead of getMessages().',
  getMessagesByType:
    'Use client.messagesByType() on WebSocketClient instead of getMessagesByType().',
  getNativeWebSocket:
    'Use client.getNativeSocket() on WebSocketClient instead of getNativeWebSocket().',
  isConnected: "Use client.status() === 'connected' on WebSocketClient instead of isConnected().",
  getReadyState:
    'Use client.getNativeSocket()?.readyState on WebSocketClient instead of getReadyState().',
};

const WEBSOCKET_UNIQUE_METHODS = new Set([
  'sendRaw',
  'getMessagesByType',
  'getNativeWebSocket',
  'getReadyState',
]);

const WEBSOCKET_REMOVED_IMPORTS = new Set(['WebSocketStatus', 'WebSocketConfig']);

function looksLikeWebSocketReceiver(expr: ts.Expression): boolean {
  const text = expr.getText().toLowerCase();
  return text.includes('ws') || text.includes('socket');
}

/**
 * Migration schematic for `@angular-helpers/browser-web-apis@22.11.0`.
 *
 * - Rewrites the 14 removed `WebStorageService` wrapper calls to `local.*` and `session.*`.
 * - Flags ambiguous `WebStorageService` receivers and removed `WebSocketService` legacy APIs
 *   with idempotent `TODO` comments and warning logs.
 */
export function migrate(): Rule {
  return (tree: Tree, context: SchematicContext) => {
    let updatedFiles = 0;

    visitTypeScriptFiles(tree, (filePath, content) => {
      if (!content.includes(PACKAGE_NAME)) {
        return;
      }

      const sourceFile = parseSourceFile(filePath, content);
      const storageClassNames = getImportedLocalNames(
        sourceFile,
        PACKAGE_NAME,
        'WebStorageService',
      );
      const wsClassNames = getImportedLocalNames(sourceFile, PACKAGE_NAME, 'WebSocketService');
      const wsStatusNames = getImportedLocalNames(sourceFile, PACKAGE_NAME, 'WebSocketStatus');
      const wsConfigNames = getImportedLocalNames(sourceFile, PACKAGE_NAME, 'WebSocketConfig');

      const hasWebStorage = storageClassNames.size > 0;
      const hasWebSocket =
        wsClassNames.size > 0 || wsStatusNames.size > 0 || wsConfigNames.size > 0;

      if (!hasWebStorage && !hasWebSocket) {
        return;
      }

      const storageReceivers = collectTypedReceivers(sourceFile, storageClassNames);
      const wsReceivers = collectTypedReceivers(sourceFile, wsClassNames);

      const edits: TextEdit[] = [];
      const commentedOffsets = new Set<number>();

      const addTodoOnce = (node: ts.Node, tag: string, message: string): void => {
        const edit = createTodoCommentEdit(sourceFile, node, tag, message);
        if (edit && !commentedOffsets.has(edit.start)) {
          commentedOffsets.add(edit.start);
          edits.push(edit);
        }
      };

      // Flag removed WebSocketStatus / WebSocketConfig imports
      if (wsStatusNames.size > 0 || wsConfigNames.size > 0) {
        for (const decl of findImportDeclarations(sourceFile, PACKAGE_NAME)) {
          const namedBindings = decl.importClause?.namedBindings;
          if (!namedBindings || !ts.isNamedImports(namedBindings)) {
            continue;
          }
          const removedFound = namedBindings.elements
            .map((el) => (el.propertyName ? el.propertyName.text : el.name.text))
            .filter((name) => WEBSOCKET_REMOVED_IMPORTS.has(name));

          if (removedFound.length > 0) {
            const { line } = getLineAndColumn(sourceFile, decl.getStart(sourceFile));
            const msg = `Removed WebSocketService types (${removedFound.join(', ')}). Migrate to WebSocketStatusV2 / WebSocketClientConfig with WebSocketService.createClient().`;
            addTodoOnce(decl, TODO_TAG_WS, msg);
            context.logger.warn(`${filePath}:${line} - ${msg}`);
          }
        }
      }

      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
          const receiver = node.expression.expression;
          const methodName = node.expression.name.text;

          // 1. WebStorageService 14 removed wrappers
          const storageReplacement = WEB_STORAGE_METHOD_MAP[methodName];
          if (hasWebStorage && storageReplacement) {
            if (isProvenReceiver(receiver, storageClassNames, storageReceivers)) {
              const edit = createMethodRenameEdit(sourceFile, node, storageReplacement);
              if (edit) {
                edits.push(edit);
              }
            } else {
              const { line } = getLineAndColumn(sourceFile, node.getStart(sourceFile));
              const msg = `Possible removed WebStorageService.${methodName}() call on ambiguous receiver. Migrate to storage.${storageReplacement}().`;
              addTodoOnce(node, TODO_TAG_STORAGE, msg);
              context.logger.warn(`${filePath}:${line} - ${msg}`);
            }
          }

          // 2. WebSocketService removed legacy methods
          const wsGuidance = WEBSOCKET_LEGACY_METHODS[methodName];
          if (hasWebSocket && wsGuidance) {
            const proven = isProvenReceiver(receiver, wsClassNames, wsReceivers);
            const likelyAmbiguousWs =
              !proven &&
              wsClassNames.size > 0 &&
              (WEBSOCKET_UNIQUE_METHODS.has(methodName) || looksLikeWebSocketReceiver(receiver));

            if (proven || likelyAmbiguousWs) {
              const { line } = getLineAndColumn(sourceFile, node.getStart(sourceFile));
              addTodoOnce(node, TODO_TAG_WS, wsGuidance);
              context.logger.warn(`${filePath}:${line} - ${wsGuidance}`);
            }
          }
        }

        // 3. Flag removed `heartbeatMessage` config property when WebSocketService/WebSocketConfig is imported
        if (
          hasWebSocket &&
          ts.isPropertyAssignment(node) &&
          ts.isIdentifier(node.name) &&
          node.name.text === 'heartbeatMessage'
        ) {
          const { line } = getLineAndColumn(sourceFile, node.getStart(sourceFile));
          const msg =
            'heartbeatMessage was removed with WebSocketConfig. Configure heartbeat via WebSocketClientConfig with WebSocketService.createClient().';
          addTodoOnce(node, TODO_TAG_WS, msg);
          context.logger.warn(`${filePath}:${line} - ${msg}`);
        }

        ts.forEachChild(node, visit);
      };

      visit(sourceFile);

      if (edits.length > 0) {
        const updated = applyTextEdits(content, edits);
        if (updated !== content) {
          tree.overwrite(filePath, updated);
          updatedFiles++;
        }
      }
    });

    if (updatedFiles > 0) {
      context.logger.info(
        `✓ Migrated @angular-helpers/browser-web-apis@22.11.0 APIs in ${updatedFiles} file(s).`,
      );
    }

    return tree;
  };
}
