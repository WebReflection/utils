import { range, type } from '../error.js';
import { ARRAY, OBJECT, CUSTOM, FALSE, NULL, NUMBER, BIGINT, STRING, SYMBOL, TRUE, RECURSIVE, createContext, data, isLength, view, writeKind } from './utils.js';

import { encode as encodeBigInt, decode as decodeBigInt } from './bigint.js';
import { encode as encodeNumber, decode as decodeNumber } from './number.js';
import { encode as encodeString, decode as decodeString } from './string.js';
import { encode as encodeSymbol, decode as decodeSymbol } from './symbol.js';

/** @typedef {import('./utils.js').Decoder} Decoder */

/**
 * @typedef {object} Custom
 * @property {(value: unknown) => boolean} is
 * @property {(value: unknown) => unknown} to
 * @property {(value: unknown) => unknown} from
 */

/**
 * Shared custom type entries.
 * @typedef {Iterable<[string, Custom]>} Extras
 */

/**
 * @typedef {object} Binary
 * @property {(value: unknown) => Uint8Array} encode
 * @property {(value: Uint8Array) => unknown} decode
 * @property {(entries: Extras) => Binary} register
 */

const { Date } = globalThis;
const { isArray } = Array;
const { ownKeys, defineProperty } = Reflect;

/** @type {Extras} */
const extras = [
  ['Date', /** @type {Custom} */({
    is: value => value instanceof Date,
    to: value => /** @type {Date} */(value).toISOString(),
    from: value => new Date(/** @type {string} */(value)),
  })]
];

/**
 * Validate a non-negative integer length/size.
 * @param {string} what
 * @param {number} length
 * @param {number} offset
 * @returns {void}
 */
const checkLength = (what, length, offset) => {
  if (!isLength(length)) invalid(what, offset);
};

/**
 * Throw a `RangeError` for an invalid `what` at `offset`.
 * @param {string} what
 * @param {number} offset
 * @returns {never}
 */
const invalid = (what, offset) => range(`Invalid ${what} at byte ${offset}`);

/**
 * Create a binary codec bound to `buffer` at `byteOffset`.
 *
 * The returned `encode` writes one value into the buffer, growing it when it is
 * resizable/growable, and returns a `Uint8Array` subarray of the encoded bytes.
 * The subarray is a live view: use it as is or slice/clone it when it must
 * outlive the next encode. Fixed-length buffers throw a `RangeError` when the
 * encoded value does not fit.
 *
 * The returned `decode` requires a `Uint8Array` and decodes its first entry:
 * pass the subarray returned by `encode` or a fresh `Uint8Array`.
 * @param {ArrayBufferLike} buffer regular or shared, fixed, resizable or growable
 * @param {number} [byteOffset=0] where encoded data starts
 * @returns {Binary}
 */
export default function Binary(buffer, byteOffset = 0) {
  /** @type {Map<string, Custom>} */
  const registry = new Map(extras);
  const context = createContext(buffer, byteOffset);
  const decoder = {
    data: context.data,
    view: context.view,
    index: 0,
  };

  /**
   * @param {unknown} value
   * @param {Map<unknown, number>} [cache]
   * @returns {void}
   */
  const write = (value, cache) => {
    switch (typeof value) {
      case 'number': return encodeNumber(context, value);
      case 'string': {
        cache ??= new Map;
        const known = cache.get(value);
        if (known !== void 0) {
          writeKind(context, RECURSIVE);
          return encodeNumber(context, known);
        }
        cache.set(value, context.index);
        return encodeString(context, value);
      }
      case 'symbol': {
        cache ??= new Map;
        const known = cache.get(value);
        if (known !== void 0) {
          writeKind(context, RECURSIVE);
          return encodeNumber(context, known);
        }
        cache.set(value, context.index);
        return encodeSymbol(context, value);
      }
      case 'boolean': return writeKind(context, value ? TRUE : FALSE);
      case 'bigint': return encodeBigInt(context, value);
      case 'object': {
        if (!value) return writeKind(context, NULL);
        cache ??= new Map;
        const known = cache.get(value);
        if (known !== void 0) {
          writeKind(context, RECURSIVE);
          return encodeNumber(context, known);
        }
        cache.set(value, context.index);
        if (isArray(value)) {
          const length = value.length;
          writeKind(context, ARRAY);
          encodeNumber(context, length);
          for (let i = 0; i < length; i++) write(value[i], cache);
          return;
        }
        else {
          for (const [k, v] of registry) {
            if (v.is(value)) {
              writeKind(context, CUSTOM);
              write(k, cache);
              write(v.to(value), cache);
              return;
            }
          }
          const keys = ownKeys(value);
          const length = keys.length;
          writeKind(context, OBJECT);
          encodeNumber(context, length);
          for (let i = 0; i < length; i++) {
            const key = keys[i];
            write(key, cache);
            write(/** @type {Record<PropertyKey, unknown>} */ (value)[key], cache);
          }
          return;
        }
      }
      case 'undefined':
        if (cache) {
          // JSON-compatible: holes/undefined are encoded as null
          return writeKind(context, NULL);
        }
      default: type(`Unsupported value at byte ${context.index}`);
    }
  };

  /**
   * Read a string or symbol key, following recursive references.
   * @param {Map<number, unknown>} cache
   * @returns {PropertyKey}
   */
  const readKey = (cache) => {
    const offset = decoder.index;
    const kind = decoder.view[offset];

    if (kind === RECURSIVE) {
      decoder.index += 1;
      const target = /** @type {number} */ (decodeNumber(decoder));
      const targetKind = decoder.view[target];
      if (targetKind !== STRING && targetKind !== SYMBOL)
        invalid('object key', offset + 1);
      const known = cache.get(target);
      if (known !== void 0)
        return /** @type {PropertyKey} */ (known);
      const resume = decoder.index;
      decoder.index = target;
      const value = /** @type {PropertyKey} */ (read(cache));
      decoder.index = resume;
      return value;
    }

    if (kind !== STRING && kind !== SYMBOL)
      invalid('object key', offset);

    return /** @type {PropertyKey} */ (read(cache));
  };

  /**
   * @param {Map<number, unknown>} [cache]
   * @returns {unknown}
   */
  const read = (cache) => {
    switch (decoder.view[decoder.index]) {
      case FALSE:
        decoder.index += 1;
        return false;
      case TRUE:
        decoder.index += 1;
        return true;
      case NULL:
        decoder.index += 1;
        return null;
      case NUMBER: return decodeNumber(decoder);
      case BIGINT: return decodeBigInt(decoder);
      case STRING: {
        const offset = decoder.index;
        const value = decodeString(decoder);
        cache?.set(offset, value);
        return value;
      }
      case SYMBOL: {
        const offset = decoder.index;
        const value = decodeSymbol(decoder);
        cache?.set(offset, value);
        return value;
      }
      case ARRAY: {
        cache ??= new Map;
        const offset = decoder.index;
        decoder.index += 1;
        const length = /** @type {number} */ (decodeNumber(decoder));
        checkLength('array length', length, offset + 1);
        /** @type {unknown[]} */
        const array = [];
        // register before elements so self references resolve to this array
        cache.set(offset, array);
        for (let i = 0; i < length; i++) array[i] = read(cache);
        return array;
      }
      case OBJECT: {
        cache ??= new Map;
        const offset = decoder.index;
        decoder.index += 1;
        const length = /** @type {number} */ (decodeNumber(decoder));
        checkLength('object size', length, offset + 1);
        /** @type {Record<PropertyKey, unknown>} */
        const object = {};
        // register before entries so self references resolve to this object
        cache.set(offset, object);
        for (let i = 0; i < length; i++) {
          const key = readKey(cache);
          if (key === '__proto__') {
            defineProperty(object, key, {
              value: read(cache),
              writable: true,
              enumerable: true,
              configurable: true,
            });
          }
          else object[key] = read(cache);
        }
        return object;
      }
      case CUSTOM: {
        cache ??= new Map;
        const offset = decoder.index;
        decoder.index += 1;
        const entry = registry.get(/** @type {string} */ (read(cache)));
        if (!entry) return invalid('custom type', offset + 1);
        const value = entry.from(read(cache));
        cache.set(offset, value);
        return value;
      }
      case RECURSIVE: {
        cache ??= new Map;
        const offset = decoder.index;
        decoder.index += 1;
        const target = /** @type {number} */ (decodeNumber(decoder));
        const kind = decoder.view[target];
        if (
          kind !== STRING &&
          kind !== SYMBOL &&
          kind !== ARRAY &&
          kind !== OBJECT &&
          kind !== CUSTOM
        )
          invalid('recursive offset', offset + 1);
        let value = cache.get(target);
        if (value !== void 0) return value;
        const resume = decoder.index;
        decoder.index = target;
        value = read(cache);
        decoder.index = resume;
        return value;
      }
      default: type(`Unknown binary kind at byte ${decoder.index}`);
    }
  };

  return {
    // @ts-ignore
    __proto__: Binary.prototype,

    /**
     * Encode one supported value at `byteOffset`.
     * @param {unknown} value
     * @returns {Uint8Array}
     */
    encode(value) {
      context.index = 0;
      write(value);
      return view(context, 0, context.index);
    },

    /**
     * Decode the first entry in `value`.
     * @param {Uint8Array} value the subarray returned by `encode` or a fresh view
     * @returns {unknown}
     */
    decode(value) {
      decoder.index = 0;
      decoder.view = value;
      decoder.data = value.buffer === buffer && value.byteOffset === byteOffset ?
        context.data :
        data(value);
      return read();
    },

    /**
     * Register custom value types. Each entry is `[name, { is, to, from }]`.
     * `name` is a string registry key. `is(value)` recognizes the type,
     * `to(value)` produces a supported intermediate value, and
     * `from(intermediate)` reconstructs it.
     * @param {Extras} entries
     * @returns {Binary}
     */
    register(entries) {
      for (const [key, value] of entries) {
        if (registry.has(key))
          type(`Duplicated custom type "${key}"`);
        if (
          !value ||
          typeof value.is !== 'function' ||
          typeof value.to !== 'function' ||
          typeof value.from !== 'function'
        )
          type(`Invalid custom type "${key}"`);
        registry.set(key, value);
      }
      return this;
    },
  };
}
