import { range } from '../error.js';
import { decode as decodeNumber } from './number.js';

/** @internal */
export const FALSE      = 0;

/** @internal */
export const TRUE       = 1 << 0;

/** @internal */
export const NULL       = 1 << 1;

/** @internal */
export const NUMBER     = 1 << 2;

/** @internal */
export const BIGINT     = 1 << 3;

/** @internal */
export const STRING     = 1 << 4;

/** @internal */
export const SYMBOL     = 1 << 5;

/** @internal */
export const OBJECT     = 1 << 6;

/** @internal */
export const ARRAY      = 1 << 7;

/** @internal */
export const CUSTOM = OBJECT | ARRAY;

/** @internal */
export const ASYNC = OBJECT | ARRAY | NUMBER;

/** @internal */
export const BUFFER = OBJECT | NUMBER;

/** @internal */
export const DATE = STRING | NUMBER;

/** @internal */
export const VIEW = ARRAY | NUMBER;

/** @internal */
export const RECURSIVE  = 255;

/** @internal */
export const LITTLE_ENDIAN = true;

const CAP_GROW = 2 ** 16;

const { ceil, min } = Math;
const { isInteger } = Number;
const { DataView, Uint8Array } = globalThis;

/**
 * @typedef {Object} Decoder
 * @property {DataView} data
 * @property {Uint8Array} view
 * @property {number} index
 * @property {boolean} copy strings must be copied before decoding
 */

/**
 * @typedef {Object} Encoder
 * @property {DataView} data
 * @property {Uint8Array} view
 * @property {number} index
 * @property {boolean} copy strings must be copied before encoding
 * @property {(end: number) => boolean} grow
 */

/**
 * Create the shared context used by every binary codec.
 *
 * Resize-ability and the maximum byte length are resolved once per instance;
 * `grow` only checks that `end` fits and, when needed, resizes the buffer.
 * @param {ArrayBufferLike} buffer
 * @param {number} byteOffset
 * @returns {Encoder}
 */
export const createContext = (buffer, byteOffset) => {
  const view = () => new Uint8Array(buffer, byteOffset);

  const growable = /** @type {SharedArrayBuffer} */ (buffer).growable;
  const resizable = growable ?? /** @type {ArrayBuffer} */ (buffer).resizable;
  const maxByteLength = growable || resizable ?
    /** @type {ArrayBufferLike} */ (buffer).maxByteLength :
    buffer.byteLength;

  const resize = growable ?
    /** @type {SharedArrayBuffer} */ (buffer).grow :
    resizable ?
      /** @type {ArrayBuffer} */ (buffer).resize :
      null;

  const data = new DataView(buffer, byteOffset);

  const context = {
    data,
    index: 0,
    copy: false,
    view: view(),
    /**
     * Ensure `end` bytes are available from the DataView start.
     * Returns false when the buffer is fixed or its maximum byte length is
     * smaller than needed.
     * @param {number} end
     * @returns {boolean}
     */
    grow(end) {
      if (end <= data.byteLength) return true;
      const required = byteOffset + end;
      if (!resize || required > maxByteLength) return false;
      resize.call(buffer, min(
        maxByteLength,
        ceil(required / CAP_GROW) * CAP_GROW
      ));
      // a Uint8Array view does not track buffer growth, unlike a DataView
      context.view = view();
      return true;
    },
  };

  return context;
};

/**
 * Return a `DataView` bounded to the passed view.
 * @param {Uint8Array} view
 * @returns {DataView}
 */
export const data = ({ buffer, byteOffset, byteLength }) => new DataView(
  buffer,
  byteOffset,
  byteLength
);

/**
 * Valid length/size: a non-negative integer number.
 * @param {number|undefined} value
 * @returns {boolean}
 */
export const isLength = (value) => isInteger(value) && -1 < /** @type {number} */ (value);

/**
 * Throw a `RangeError` for an invalid `what` at `offset`.
 * @internal
 * @param {string} what
 * @param {number} offset
 * @returns {never}
 */
export const invalid = (what, offset) => range(`Invalid ${what} at byte ${offset}`);

/**
 * Validate a non-negative integer length/size.
 * @internal
 * @param {string} what
 * @param {number} length
 * @param {number} offset
 * @returns {void}
 */
export const checkLength = (what, length, offset) => {
  if (!isLength(length)) invalid(what, offset);
};

/**
 * Decode a NUMBER-kinded number entry at the current context index.
 * @internal
 * @param {Decoder} context
 * @param {string} what invalid-kind label
 * @returns {number}
 */
export const detail = (context, what) => {
  const at = context.index;
  if (context.view[at] !== NUMBER) invalid(what, at);
  return decodeNumber(context);
};

/**
 * Return a `Uint8Array` view of the encoded bytes.
 * @param {{ data: DataView }} context
 * @param {number} offset relative to the context view
 * @param {number} length
 * @returns {Uint8Array}
 */
export const view = ({ data: { buffer, byteOffset } }, offset, length) => new Uint8Array(
  buffer,
  byteOffset + offset,
  length
);

/**
 * Write a single kind byte at the current context index.
 * @param {Encoder} context
 * @param {number} kind
 * @returns {void}
 */
export const writeKind = (context, kind) => {
  const index = context.index;
  if (!context.grow(index + 1))
    range(`Value does not fit at byte ${index}`);
  context.view[index] = kind;
  context.index = index + 1;
};
