import { range } from '../error.js';
import { STRING, isLength, view } from './utils.js';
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

  if (length < 62) {
    if (!context.grow(offset + 3 + length)) unfit(offset);
    const view = context.view;
    let ascii = true;
    for (let i = 0; i < length; i++) {
      const c = value.charCodeAt(i);
      if (c > 0x7F) { ascii = false; break; }
      view[offset + 3 + i] = c;
    }
    if (ascii) {
      view[offset] = kind;
      view[offset + 1] = U8;
      view[offset + 2] = length;
      context.index = offset + 3 + length;
      return;
    }
  }

  if (length > MAX_STRING) tooBig(offset);

  if (context.copy) {
    // the browser path: TextEncoder can only allocate a regular ArrayBuffer
    const bytes = encodeText(value);
    const written = bytes.length;
    const size = offset + prefixSize(written);
    if (!context.grow(size + written)) unfit(offset);
    context.view.set(bytes, size);
    context.index = offset;
    encodeNumber(context, written, kind);
    context.index = size + written;
    return;
  }

  const max = length * 3;
  const reserve = prefixSize(max);
  if (!context.grow(offset + reserve + max)) unfit(offset);

  const target = view(context, offset + reserve, max);
  const { written } = encodeInto(value, target);

  const size = prefixSize(written);
  if (size !== reserve) {
    view(context, offset, reserve + written).copyWithin(size, reserve, reserve + written);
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
  let offset = context.index;
  const length = /** @type {number} */ (decodeNumber(context));
  if (!isLength(length)) invalid(offset);
  offset = context.index;
  context.index += length;
  const bytes = view(context, offset, length);
  return decodeText(context.copy ? bytes.slice() : bytes);
};
