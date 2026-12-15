import { range, type } from '../error.js';
import { ASCII, ASYNC, ARRAY, OBJECT, CUSTOM, FALSE, NULL, NUMBER, BIGINT, STRING, SYMBOL, TRUE, RECURSIVE, BUFFER, DATE, ERROR, VIEW, createContext, data, writeKind, checkLength, invalid } from './utils.js';

import { encode as encodeBigInt, decode as decodeBigInt } from './bigint.js';
import { encode as encodeNumber, decode as decodeNumber } from './number.js';
import { encode as encodeString, decode as decodeString } from './string.js';
import { encode as encodeSymbol, decode as decodeSymbol } from './symbol.js';
import { encode as encodeBuffer, decode as decodeBuffer, isShared } from './buffer.js';
import { aggregateErrorId, createError, errorId } from './errors.js';
import { encode as encodeView, encodeBytes as encodeViewBytes, decode as decodeView, create as createView, idOf as viewIdOf } from './view.js';

import { decode as decodeText, encodeInto } from '../text.js';

/** @typedef {import('./utils.js').Decoder} Decoder */

/**
 * @typedef {object} Custom
 * @property {boolean} [async] ignored: `to()` thenables are detected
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
 * @property {(value: unknown) => Uint8Array|Promise<Uint8Array>} encode
 * @property {(value: Uint8Array) => unknown} decode
 * @property {(entries: Extras) => Binary} register
 */

const { ArrayBuffer, Date } = globalThis;
const Buffer = /** @type {any} */ (globalThis).Buffer;
/* c8 ignore next */
const isBuffer = typeof Buffer === 'function' ? Buffer.isBuffer : null;
const { isArray } = Array;
const { isView } = ArrayBuffer;
const { toStringTag } = Symbol;
const { ownKeys, defineProperty } = Reflect;
const { getPrototypeOf, prototype } = Object;

/**
 * @param {unknown} value
 * @returns {boolean}
 */
const isThenable = value => value != null && typeof /** @type {any} */ (value).then === 'function';

/* c8 ignore start */
/**
 * @param {ArrayBufferLike} buffer
 * @returns {boolean} true when native text codecs reject this buffer
 */
const unsupported = (buffer) => {
  try {
    const view = new Uint8Array(buffer, 0, 1);
    encodeInto('a', view);
    decodeText(view);
    return false;
  }
  catch {
    return true;
  }
};

let copyShared = false;
try {
  if (typeof SharedArrayBuffer === 'function')
    copyShared = unsupported(new SharedArrayBuffer(1));
}
catch {}

let copyResizable = false;
try {
  copyResizable = unsupported(new ArrayBuffer(1, { maxByteLength: 2 }));
}
catch {}
/* c8 ignore stop */

/**
 * @param {ArrayBufferLike} buffer
 * @returns {boolean} whether string bytes need a copy for this buffer
 */
const copyOf = buffer => (
  /** @type {any} */ (buffer)[toStringTag] === 'SharedArrayBuffer' ?
    copyShared :
    /** @type {any} */ (buffer).resizable === true ? copyResizable : false
);

/**
 * @param {import('./utils.js').Encoder} context
 * @param {Date} value
 * @returns {void}
 */
const encodeDate = (context, value) => encodeNumber(context, value.getTime(), DATE);

/**
 * @param {Decoder} context
 * @returns {Date}
 */
const decodeDate = (context) => new Date(decodeNumber(context));

/**
 * A value decoded later, once its async dependencies are read and resolved.
 */
class Lazy {
  constructor() {
    /** @type {unknown} */
    this.value = void 0;
    this.done = false;
    /** @type {null | ((value: unknown) => void)[]} */
    this.setters = null;
    /** @type {null | Lazy[]} */
    this.dependents = null;
    /** @type {Custom | null} */
    this.entry = null;
    /** @type {unknown} */
    this.intermediate = void 0;
    /** @type {Set<Lazy> | null} */
    this.pending = null;
    /** @type {Set<object> | null} */
    this.cleaned = null;
    this.queued = false;
  }
}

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
  const registry = new Map;
  /** @type {Promise<unknown>[]} */
  const lazy = [];
  let lazyIndex = 0;
  const discardLazy = () => {
    if (lazy.length) Promise.all(lazy.splice(0)).catch(() => {});
  };
  const context = createContext(buffer, byteOffset);
  context.copy = copyOf(buffer);
  const decoder = {
    data: context.data,
    view: context.view,
    index: 0,
    copy: context.copy,
  };
  let maxAsync = -1;
  /** @type {Lazy[]} */
  const asyncRefs = [];
  /** @type {Lazy[]} */
  const scopes = [];
  /** @type {Lazy[]} */
  const ready = [];
  /** @type {Set<Lazy>} */
  const unresolved = new Set;
  /** @type {Set<number>} */
  const active = new Set;

  /** @returns {Uint8Array} */
  const encoded = () => context.view.subarray(0, context.index);

  /**
   * Write a RECURSIVE reference when `value` was already cached.
   * @param {unknown} value
   * @param {Map<unknown, number>|null} cache
   * @returns {boolean} true when a reference was written
   */
  const cached = (value, cache) => {
    if (!cache) return false;
    const known = cache.get(value);
    if (known === void 0) {
      cache.set(value, context.index);
      return false;
    }
    encodeNumber(context, known, RECURSIVE);
    return true;
  };

  /**
   * @param {unknown} value
   * @param {Map<unknown, number>|null} cache
   * @returns {void}
   */
  const write = (value, cache) => {
    switch (typeof value) {
      case 'number': return encodeNumber(context, value);
      case 'string':
        // references cost at least as much as these inline entries
        if (value.length > 2 && cached(value, cache)) return;
        return encodeString(context, value);
      case 'boolean': return writeKind(context, value ? TRUE : FALSE);
      case 'bigint': return encodeBigInt(context, value);
      case 'symbol':
        if (cached(value, cache)) return;
        return encodeSymbol(context, value);
      case 'object': {
        if (!value) return writeKind(context, NULL);
        if (cached(value, cache)) return;
        if (registry.size) {
          for (const [k, v] of registry) {
            if (v.is(value)) {
              const result = v.to(value);
              writeKind(context, CUSTOM);
              write(k, cache);
              if (isThenable(result)) {
                const index = lazyIndex++;
                lazy.push(/** @type {Promise<unknown>} */ (result));
                encodeNumber(context, index, ASYNC);
              }
              else {
                write(result, cache);
              }
              return;
            }
          }
        }
        if (isArray(value)) {
          const length = value.length;
          encodeNumber(context, length, ARRAY);
          for (let i = 0; i < length; i++) write(value[i], cache);
          return;
        }
        if (isView(value)) {
          const buffer = value.buffer;
          if (buffer === context.data.buffer)
            type(`View is the target buffer at byte ${context.index}`);
          if (isBuffer && isBuffer(value)) {
            // never publish Node/Bun's shared slab: encode only this Buffer
            encodeViewBytes(context, value.byteLength);
            encodeBuffer(context, /** @type {Uint8Array} */ (value));
            return;
          }
          encodeView(context, value, viewIdOf(value));
          write(buffer, cache);
          return;
        }
        if (value instanceof ArrayBuffer) {
          if (value === context.data.buffer)
            type(`Buffer is the target buffer at byte ${context.index}`);
          encodeBuffer(context, value);
          return;
        }
        if (value instanceof Date) {
          encodeDate(context, value);
          return;
        }
        if (value instanceof Error) {
          const error = /** @type {Error & { cause?: unknown, errors?: unknown }} */ (value);
          const id = errorId(error);
          writeKind(context, ERROR);
          writeKind(context, id);
          write(error.name, cache);
          write(error.message, cache);
          write(error.stack, cache);
          write(error.cause, cache);
          if (id === aggregateErrorId) write(error.errors, cache);
          return;
        }
        if (isShared(value))
          type(`SharedArrayBuffer is not supported at byte ${context.index}`);

        const keys = ownKeys(value);
        const length = keys.length;
        encodeNumber(context, length, OBJECT);
        for (let i = 0; i < length; i++) {
          const key = keys[i];
          write(key, cache);
          write(/** @type {Record<PropertyKey, unknown>} */ (value)[key], cache);
        }
        return;
      }
      case 'undefined':
        // JSON-compatible: nested holes/undefined are encoded as null
        return writeKind(context, NULL);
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
      const target = /** @type {number} */ (decodeNumber(decoder));
      const targetKind = decoder.view[target];
      if (targetKind !== ASCII && targetKind !== STRING && targetKind !== SYMBOL)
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

    if (kind !== ASCII && kind !== STRING && kind !== SYMBOL)
      invalid('object key', offset);

    return /** @type {PropertyKey} */ (read(cache));
  };

  /**
   * Register `lazy` with every active custom/extra scope.
   * @param {Lazy} lazy
   * @returns {Lazy}
   */
  const track = (lazy) => {
    // only the innermost scope needs the raw dependency: outer scopes wait
    // for this scope's custom/extra Lazy instead
    const scope = scopes[scopes.length - 1];
    if (scope) {
      const pending = scope.pending ?? (scope.pending = new Set);
      if (!pending.has(lazy)) {
        pending.add(lazy);
        (lazy.dependents ??= []).push(scope);
      }
    }
    return lazy;
  };

  /**
   * @param {Lazy} lazy
   * @returns {void}
   */
  const enqueue = (lazy) => {
    if (!lazy.queued) {
      lazy.queued = true;
      ready.push(lazy);
    }
  };

  /**
   * Resolve a lazy value and notify every setter/dependent scope.
   * @param {Lazy} lazy
   * @param {unknown} value
   * @returns {void}
   */
  const resolve = (lazy, value) => {
    lazy.done = true;
    lazy.value = value;
    if (lazy.setters)
      for (let i = 0; i < lazy.setters.length; i++)
        lazy.setters[i](value);
    if (lazy.dependents)
      for (let i = 0; i < lazy.dependents.length; i++) {
        const scope = lazy.dependents[i];
        const pending = /** @type {Set<Lazy>} */ (scope.pending);
        pending.delete(lazy);
        if (!pending.size) enqueue(scope);
      }
  };

  /**
   * Resolve every ready lazy until no more can make progress.
   * @returns {void}
   */
  const flush = () => {
    while (ready.length) {
      const lazy = /** @type {Lazy} */ (ready.pop());
      unresolved.delete(lazy);
      resolve(
        lazy,
        lazy.entry ? lazy.entry.from(lazy.intermediate) : lazy.intermediate
      );
    }
  };

  /**
   * Track a cached lazy or every lazy reachable from a cached plain container,
   * walking each container at most once per custom scope.
   * @param {unknown} value
   * @returns {unknown}
   */
  const trackValue = (value) => {
    // without an enclosing custom scope tracking cannot add dependencies
    if (maxAsync < 0 || !scopes.length) return value;
    if (value instanceof Lazy) {
      if (!value.done) track(value);
      return value;
    }
    if (!value || typeof value !== 'object') return value;
    const array = isArray(value);
    if (!array) {
      const proto = getPrototypeOf(value);
      if (proto !== prototype && proto !== null) return value;
    }
    const scope = scopes[scopes.length - 1];
    const cleaned = scope.cleaned ?? (scope.cleaned = new Set);
    if (cleaned.has(value)) return value;
    cleaned.add(value);
    if (array) {
      for (let i = 0; i < value.length; i++) trackValue(value[i]);
    }
    else {
      for (const key of ownKeys(value))
        trackValue(/** @type {any} */ (value)[key]);
    }
    return value;
  };

  /**
   * @param {Map<number, unknown>} cache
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
      case ASYNC: {
        const offset = decoder.index;
        const index = decodeNumber(decoder);
        checkLength('async index', index, offset + 1);
        if (index >= decoder.view.length)
          invalid('async index', offset + 1);
        if (index > maxAsync) maxAsync = index;
        let lazy = asyncRefs[index];
        if (!lazy) asyncRefs[index] = lazy = new Lazy;
        return track(lazy);
      }
      case ASCII:
      case STRING: {
        const offset = decoder.index;
        const value = decodeString(decoder);
        cache.set(offset, value);
        return value;
      }
      case SYMBOL: {
        const offset = decoder.index;
        const value = decodeSymbol(decoder);
        cache.set(offset, value);
        return value;
      }
      case DATE: {
        const offset = decoder.index;
        const value = decodeDate(decoder);
        cache.set(offset, value);
        return value;
      }
      case ERROR: {
        const offset = decoder.index;
        decoder.index += 1;
        const id = decoder.view[decoder.index];
        if (id === void 0) invalid('error type', offset + 1);
        decoder.index += 1;
        const name = read(cache);
        const message = read(cache);
        const stack = read(cache);
        const error = /** @type {Error & { cause?: unknown, errors?: unknown }} */ (
          createError(id, name, message, stack, offset + 1)
        );
        cache.set(offset, error);
        const cause = read(cache);
        if (cause instanceof Lazy)
          (cause.setters ??= []).push(v => error.cause = v);
        else if (cause !== null)
          error.cause = cause;
        if (id === aggregateErrorId) {
          const errors = read(cache);
          if (!Array.isArray(errors)) invalid('error errors', offset + 1);
          error.errors = errors;
        }
        return error;
      }
      case ARRAY: {
        const offset = decoder.index;
        const length = /** @type {number} */ (decodeNumber(decoder));
        checkLength('array length', length, offset + 1);
        /** @type {unknown[]} */
        const array = [];
        // register before elements so self references resolve to this array
        cache.set(offset, array);
        for (let i = 0; i < length; i++) {
          const value = read(cache);
          array[i] = value;
          if (maxAsync >= 0 && value instanceof Lazy)
            (value.setters ??= []).push(v => array[i] = v);
        }
        return array;
      }
      case BUFFER: {
        const offset = decoder.index;
        const value = decodeBuffer(decoder);
        cache.set(offset, value);
        return value;
      }
      case VIEW: {
        const offset = decoder.index;
        const info = decodeView(decoder);
        active.add(offset);
        let buffer;
        try {
          buffer = read(cache);
        }
        finally {
          active.delete(offset);
        }
        const value = createView(info, buffer);
        cache.set(offset, value);
        return value;
      }
      case OBJECT: {
        const offset = decoder.index;
        const length = /** @type {number} */ (decodeNumber(decoder));
        checkLength('object size', length, offset + 1);
        /** @type {Record<PropertyKey, unknown>} */
        const object = {};
        // register before entries so self references resolve to this object
        cache.set(offset, object);
        for (let i = 0; i < length; i++) {
          const key = readKey(cache);
          const value = read(cache);
          if (key === '__proto__') {
            defineProperty(object, key, {
              value,
              writable: true,
              enumerable: true,
              configurable: true,
            });
            if (maxAsync >= 0 && value instanceof Lazy)
              (value.setters ??= []).push(v => defineProperty(object, key, {
                value: v,
                writable: true,
                enumerable: true,
                configurable: true,
              }));
          }
          else {
            object[key] = value;
            if (maxAsync >= 0 && value instanceof Lazy)
              (value.setters ??= []).push(v => object[key] = v);
          }
        }
        return object;
      }
      case CUSTOM: {
        const offset = decoder.index;
        decoder.index += 1;
        const entry = registry.get(/** @type {string} */ (read(cache)));
        if (!entry) return invalid('custom type', offset + 1);
        const lazy = new Lazy;
        lazy.entry = entry;
        scopes.push(lazy);
        active.add(offset);
        let intermediate;
        try {
          intermediate = read(cache);
        }
        finally {
          active.delete(offset);
          scopes.pop();
          lazy.cleaned = null;
        }
        if (maxAsync >= 0 && intermediate instanceof Lazy)
          (intermediate.setters ??= []).push(v => lazy.intermediate = v);
        lazy.intermediate = intermediate;
        if (!lazy.pending) {
          const value = entry.from(intermediate);
          cache.set(offset, value);
          return value;
        }
        unresolved.add(lazy);
        cache.set(offset, lazy);
        return track(lazy);
      }
      case RECURSIVE: {
        const offset = decoder.index;
        const target = /** @type {number} */ (decodeNumber(decoder));
        switch (decoder.view[target]) {
          case ASCII:
          case STRING:
          case ARRAY:
          case OBJECT:
          case BUFFER:
          case VIEW:
          case CUSTOM:
          case SYMBOL:
          case DATE:
          case ERROR: {
            let value = cache.get(target);
            if (value !== void 0) return trackValue(value);
            if (active.has(target))
              range(`Cyclic recursive offset at byte ${offset + 1}`);
            active.add(target);
            const resume = decoder.index;
            decoder.index = target;
            try {
              value = read(cache);
            }
            finally {
              decoder.index = resume;
              active.delete(target);
            }
            return value;
          }
          default: invalid('recursive offset', offset + 1);
        }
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
     * @returns {Uint8Array|Promise<Uint8Array>}
     */
    encode(value) {
      if (lazy.length) type('Encode already in progress');
      if (value === void 0) type('Unsupported value at byte 0');
      lazyIndex = 0;
      context.sync();
      context.index = 0;
      try {
        // top-level primitives never need the reference cache
        const cache = value !== null && typeof value === 'object' ? new Map : null;
        write(value, cache);
        if (!lazy.length) return encoded();
        return (async () => {
          try {
            while (lazy.length) {
              const values = await Promise.all(lazy);
              lazy.splice(0);
              for (let i = 0; i < values.length; i++)
                write(values[i], cache);
            }
            return encoded();
          }
          finally {
            discardLazy();
          }
        })();
      }
      catch (error) {
        discardLazy();
        throw error;
      }
    },

    /**
     * Decode the first entry in `value`.
     * @param {Uint8Array} value the subarray returned by `encode` or a fresh view
     * @returns {unknown}
     */
    decode(value) {
      decoder.index = 0;
      decoder.view = value;
      decoder.copy = copyOf(value.buffer);
      decoder.data = value.buffer === buffer && value.byteOffset === byteOffset ?
        context.data :
        data(value);
      switch (value[0]) {
        case FALSE: return false;
        case TRUE: return true;
        case NULL: return null;
        case NUMBER: return decodeNumber(decoder);
        case BIGINT: return decodeBigInt(decoder);
        case ASCII:
        case STRING: return decodeString(decoder);
        case SYMBOL: return decodeSymbol(decoder);
        case DATE: return decodeDate(decoder);
        case BUFFER: return decodeBuffer(decoder);
      }
      maxAsync = -1;
      asyncRefs.length = 0;
      scopes.length = 0;
      ready.length = 0;
      unresolved.clear();
      active.clear();
      const cache = new Map;
      const root = read(cache);
      if (maxAsync >= 0) {
        for (let i = 0; i <= maxAsync; i++) {
          let lazy = asyncRefs[i];
          if (!lazy) asyncRefs[i] = lazy = new Lazy;
          scopes.push(lazy);
          const intermediate = read(cache);
          if (maxAsync >= 0 && intermediate instanceof Lazy)
            (intermediate.setters ??= []).push(v => lazy.intermediate = v);
          lazy.intermediate = intermediate;
          scopes.pop();
          lazy.cleaned = null;
          if (lazy.pending) unresolved.add(lazy);
          else enqueue(lazy);
        }
        flush();
        if (unresolved.size) range('Unresolved async dependency');
      }
      if (root instanceof Lazy) return root.value;
      return root;
    },

    /**
     * Register custom value types. Each entry is `[name, { is, to, from }]`.
     * `name` is a non-empty string registry key. `is(value)` recognizes the
     * type, `to(value)` produces a supported intermediate value, and
     * `from(intermediate)` reconstructs it.
     * @param {Extras} entries
     * @returns {Binary}
     */
    register(entries) {
      for (const [key, value] of entries) {
        if (typeof key !== 'string' || !key)
          type('Invalid custom type name');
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
