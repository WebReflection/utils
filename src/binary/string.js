import { range } from '../error.js';
import { STRING, isLength, view } from './utils.js';
import { decode as decodeNumber, encode as encodeNumber, U8 } from './number.js';
import { decode as decodeText, encodeInto } from '../text.js';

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
 * `value.length * 3` bytes.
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
 * Throws TypeError/RangeError when invalid or truncated.
 * @param {Decoder} context
 * @returns {string}
 */
export const decode = (context) => {
  const offset = context.index;
  const length = /** @type {number} */ (decodeNumber(context));
  if (!isLength(length)) invalid(offset);
  const start = context.index;
  context.index += length;
  return decodeText(view(context, start, length));
};
