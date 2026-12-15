import { range } from '../error.js';
import decodeAscii from '../ascii/decode.js';
import { ASCII, STRING, isLength } from './utils.js';
import { decode as decodeNumber, encode as encodeNumber, U8 } from './number.js';
import { decode as decodeText, encode as encodeText, encodeInto } from '../text.js';

/** @typedef {import('./utils.js').Encoder} Encoder */
/** @typedef {import('./utils.js').Decoder} Decoder */

// (4GB / 3) - 10: worst-case UTF-8 bytes plus the largest length prefix
const MAX_STRING = (2 ** 32) / 3 - 10;

/**
 * @param {number} byteOffset
 * @returns {never}
 */
const invalid = byteOffset => range(`Invalid string entry at byte ${byteOffset}`);

/**
 * @param {number} byteOffset
 * @returns {never}
 */
const truncated = byteOffset => range(`Truncated string at byte ${byteOffset}`);

/**
 * @param {number} byteOffset
 * @returns {never}
 */
const unfit = byteOffset => range(`String does not fit at byte ${byteOffset}`);

/**
 * @param {number} byteOffset
 * @returns {never}
 */
const tooBig = byteOffset => range(`String is too big at byte ${byteOffset}`);

/**
 * Encoded size of a number entry with `length` as payload.
 * @param {number} length
 * @returns {number}
 */
const prefixSize = length => (
  length < 2 ** 8 ? 3 :
  length < 2 ** 16 ? 4 :
  6
);

/**
 * Encode `value` into a temporary ArrayBuffer and copy the exact bytes.
 * @param {Encoder} context
 * @param {number} offset
 * @param {string} value
 * @param {number} kind
 * @returns {void}
 */
const encodeCopy = (context, offset, value, kind) => {
  const bytes = encodeText(value);
  const written = bytes.length;
  const size = prefixSize(written);
  if (!context.grow(offset + size + written)) unfit(offset);
  context.view.set(bytes, offset + size);
  context.index = offset;
  encodeNumber(context, written, kind);
  context.index = offset + size + written;
};

/**
 * Encode a string entry as a kind byte, number encoding of the utf8 byte length
 * and utf8 bytes. Short ASCII strings are written directly. Longer strings are
 * encoded once with `TextEncoder#encodeInto` after optimistically reserving
 * `value.length * 3` bytes. When native codecs reject the target buffer, the
 * UTF-8 bytes are encoded into a temporary `ArrayBuffer` and copied over.
 * @param {Encoder} context
 * @param {string} value
 * @param {number} [kind=STRING] leading kind byte
 * @returns {void}
 */
export const encode = (context, value, kind = STRING) => {
  const offset = context.index;
  const length = value.length;

  // short object keys, symbols and field names: write bytes directly
  if (length < 62) {
    const header = kind === STRING ? 2 : 3;
    if (!context.grow(offset + header + length)) unfit(offset);
    const view = context.view;
    let ascii = true;
    for (let i = 0; i < length; i++) {
      const c = value.charCodeAt(i);
      if (c > 0x7F) { ascii = false; break; }
      view[offset + header + i] = c;
    }
    if (ascii) {
      view[offset] = kind;
      if (kind === STRING) {
        view[offset] = ASCII;
        view[offset + 1] = length;
      }
      else {
        view[offset + 1] = U8;
        view[offset + 2] = length;
      }
      context.index = offset + header + length;
      return;
    }
  }

  if (length > MAX_STRING) tooBig(offset);

  if (context.copy) {
    // the browser path: TextEncoder can only allocate a regular ArrayBuffer
    return encodeCopy(context, offset, value, kind);
  }

  const max = length * 3;
  const reserve = prefixSize(max);
  if (!context.grow(offset + reserve + max))
    // a fixed target may still fit the exact UTF-8 bytes
    return encodeCopy(context, offset, value, kind);

  const view = context.view;
  const target = view.subarray(offset + reserve, offset + reserve + max);
  const { written } = encodeInto(value, target);

  const size = prefixSize(written);
  if (size !== reserve) {
    view.subarray(offset, offset + reserve + written)
      .copyWithin(size, reserve, reserve + written);
  }

  context.index = offset;
  encodeNumber(context, written, kind);
  context.index = offset + size + written;
};

/**
 * Decode a string entry with its kind byte, encoded as
 * a number encoding of the utf8 byte length + utf8 bytes.
 * Throws TypeError/RangeError when invalid or truncated. When native codecs
 * reject the backing buffer, the string bytes are copied before decoding.
 * @param {Decoder} context
 * @returns {string}
 */
export const decode = (context) => {
  const bytes = context.view;
  const offset = context.index;
  if (bytes[offset] === ASCII) {
    const length = bytes[offset + 1];
    if (length === void 0) truncated(offset);
    const start = offset + 2;
    const end = start + length;
    if (end > bytes.length) truncated(start);
    context.index = end;
    if (!length) return '';
    return decodeAscii(bytes.subarray(start, end));
  }
  const length = /** @type {number} */ (decodeNumber(context));
  if (!isLength(length)) invalid(offset);
  const start = context.index;
  const end = start + length;
  if (end > bytes.length) truncated(start);
  context.index = end;
  const view = bytes.subarray(start, end);
  return decodeText(context.copy ? view.slice() : view);
};
