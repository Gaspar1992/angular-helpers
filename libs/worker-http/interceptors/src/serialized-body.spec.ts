import { describe, expect, it } from 'vitest';
import {
  isSerializedFormDataBody,
  isSerializedUrlSearchParamsBody,
  type SerializedFormDataBody,
  type SerializedUrlSearchParamsBody,
} from './serialized-body';

describe('serialized-body type guards', () => {
  describe('isSerializedFormDataBody', () => {
    it('returns true for a valid SerializedFormDataBody descriptor', () => {
      const descriptor: SerializedFormDataBody = {
        __workerHttpBodyType: 'form-data',
        entries: [{ name: 'field', value: 'hello' }],
      };

      expect(isSerializedFormDataBody(descriptor)).toBe(true);
    });

    it('returns false for null, primitives, and malformed descriptors', () => {
      expect(isSerializedFormDataBody(null)).toBe(false);
      expect(isSerializedFormDataBody(undefined)).toBe(false);
      expect(isSerializedFormDataBody('form-data')).toBe(false);
      expect(
        isSerializedFormDataBody({ __workerHttpBodyType: 'url-search-params', value: '' }),
      ).toBe(false);
      expect(
        isSerializedFormDataBody({ __workerHttpBodyType: 'form-data', entries: 'not-array' }),
      ).toBe(false);
    });
  });

  describe('isSerializedUrlSearchParamsBody', () => {
    it('returns true for a valid SerializedUrlSearchParamsBody descriptor', () => {
      const descriptor: SerializedUrlSearchParamsBody = {
        __workerHttpBodyType: 'url-search-params',
        value: 'a=1&b=2',
      };

      expect(isSerializedUrlSearchParamsBody(descriptor)).toBe(true);
    });

    it('returns false for null, primitives, and malformed descriptors', () => {
      expect(isSerializedUrlSearchParamsBody(null)).toBe(false);
      expect(isSerializedUrlSearchParamsBody(undefined)).toBe(false);
      expect(isSerializedUrlSearchParamsBody('a=1')).toBe(false);
      expect(
        isSerializedUrlSearchParamsBody({ __workerHttpBodyType: 'form-data', entries: [] }),
      ).toBe(false);
      expect(
        isSerializedUrlSearchParamsBody({ __workerHttpBodyType: 'url-search-params', value: 123 }),
      ).toBe(false);
    });
  });
});
