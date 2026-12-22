import { describe, it, expect } from 'vitest';
import { mapFriendlyError } from './friendly-error';

describe('mapFriendlyError', () => {
  it('maps ChunkLoadError and dynamic import failures', () => {
    const chunkErr = new Error('Loading chunk 42 failed');
    chunkErr.name = 'ChunkLoadError';
    const mappedChunk = mapFriendlyError(chunkErr);
    expect(mappedChunk.kind).toBe('chunk-load');
    expect(mappedChunk.title).toBe('Unable to load this section');
    expect(mappedChunk.message).toContain('script could not be downloaded');
    expect(mappedChunk.technicalDetails).toBe('ChunkLoadError: Loading chunk 42 failed');

    const dynamicImportErr = new TypeError(
      'Failed to fetch dynamically imported module: https://example.com/chunk.js',
    );
    const mappedImport = mapFriendlyError(dynamicImportErr);
    expect(mappedImport.kind).toBe('chunk-load');
    expect(mappedImport.title).toBe('Unable to load this section');
  });

  it('maps NotAllowedError from DOMException or Error', () => {
    const domErr = new DOMException('Camera permission denied', 'NotAllowedError');
    const mapped = mapFriendlyError(domErr);
    expect(mapped.kind).toBe('not-allowed');
    expect(mapped.title).toBe('Permission required');
    expect(mapped.message).toContain('blocked access');
    expect(mapped.technicalDetails).toBe('NotAllowedError: Camera permission denied');
  });

  it('maps SecurityError from DOMException or Error', () => {
    const secErr = new DOMException('Blocked by insecure context', 'SecurityError');
    const mapped = mapFriendlyError(secErr);
    expect(mapped.kind).toBe('security');
    expect(mapped.title).toBe('Blocked by browser security');
    expect(mapped.message).toContain('secure context (HTTPS)');
    expect(mapped.technicalDetails).toBe('SecurityError: Blocked by insecure context');
  });

  it('maps other DOMException instances', () => {
    const domErr = new DOMException('Device not found', 'NotFoundError');
    const mapped = mapFriendlyError(domErr);
    expect(mapped.kind).toBe('dom');
    expect(mapped.title).toBe('Browser feature unavailable');
    expect(mapped.technicalDetails).toBe('NotFoundError: Device not found');

    const plainDomLike = { name: 'DOMException', message: 'Quota exceeded' };
    expect(mapFriendlyError(plainDomLike).kind).toBe('dom');
  });

  it('maps TypeError instances', () => {
    const typeErr = new TypeError("Cannot read properties of undefined (reading 'getMap')");
    const mapped = mapFriendlyError(typeErr);
    expect(mapped.kind).toBe('type');
    expect(mapped.title).toBe('Unexpected widget state');
    expect(mapped.technicalDetails).toBe(
      "TypeError: Cannot read properties of undefined (reading 'getMap')",
    );
  });

  it('maps generic Error and non-Error values safely', () => {
    const generic = mapFriendlyError(new Error('Boom'));
    expect(generic.kind).toBe('unknown');
    expect(generic.title).toBe('Something went wrong');
    expect(generic.technicalDetails).toBe('Error: Boom');

    const nameOnly = mapFriendlyError({ name: 'CustomError' });
    expect(nameOnly.technicalDetails).toBe('CustomError');

    const strVal = mapFriendlyError('NG0502');
    expect(strVal.kind).toBe('unknown');
    expect(strVal.technicalDetails).toBe('NG0502');

    const numVal = mapFriendlyError(404);
    expect(numVal.technicalDetails).toBe('404');

    const objVal = mapFriendlyError({ code: 'E_FAIL' });
    expect(objVal.technicalDetails).toBe('{"code":"E_FAIL"}');

    const emptyObj = mapFriendlyError({});
    expect(emptyObj.technicalDetails).toBeNull();

    const circular: Record<string, unknown> = {};
    circular['self'] = circular;
    expect(mapFriendlyError(circular).technicalDetails).toBe('[object Object]');

    expect(mapFriendlyError(null).technicalDetails).toBeNull();
    expect(mapFriendlyError(undefined).technicalDetails).toBeNull();
  });
});
