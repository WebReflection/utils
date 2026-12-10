import { decode as decodeNumber, encode as encodeNumber, sizeOf as numberSizeOf, U8 } from './number.js';
import { STRING, Uint8Array, copyLoop, grow } from './utils.js';
import { bytesLength, decode as decodeText, encode as encodeText, encodeInto } from '../text.js';

const { isInteger } = Number;

const scratch = new Uint8Array(64);
scratch[0] = STRING;
scratch[1] = U8;

/**
 * Valid length/prefix: a non-negative integer number.
 * @param {number|undefined} value
 * @returns {boolean}
 */
const isLength = (value) => isInteger(value) && -1 < /** @type {number} */ (value);

/**
 * Encode a string entry as a kind byte, number encoding of the utf8 byte length and utf8 bytes.
 * Without a dataView returns a fresh Uint8Array; with one writes into it
 * and returns the bytes written. Short ASCII strings are copied directly and,
 * for those, a resizable/growable buffer is grown to the exact size.
 * @param {string} value
 * @param {number} [byteOffset=0] only used when a dataView is provided
 * @param {DataView} [dataView] target for the encoded bytes
 * @returns {Uint8Array|number|undefined}
 */
export const encode = (value, byteOffset = 0, dataView = void 0) => {
  const length = value.length;

  if (length < 62) {
    const size = 3 + length;
    let ascii = true;
    for (let i = 0; i < length; i++) {
      const c = value.charCodeAt(i);
      if (c > 0x7F) { ascii = false; break; }
      scratch[3 + i] = c;
    }
    if (ascii) {
      scratch[2] = length;
      if (!dataView) return size < 34 ? copyLoop(scratch, size) : scratch.slice(0, size);
      if (!grow(dataView, byteOffset + size)) return;
      copyLoop(scratch, size, new Uint8Array(dataView.buffer, dataView.byteOffset + byteOffset, size));
      return size;
    }
  }

  if (!dataView) {
    const bytes = encodeText(value);
    const prefix = /** @type {Uint8Array} */ (encodeNumber(bytes.length));
    prefix[0] = STRING;
    const out = new Uint8Array(prefix.length + bytes.length);
    out.set(prefix);
    out.set(bytes, prefix.length);
    return out;
  }

  const start = dataView.byteOffset + byteOffset;
  const bytes = bytesLength(value);
  const prefix = /** @type {number} */ (encodeNumber(bytes, byteOffset, dataView));
  if (!prefix) return;
  dataView.setUint8(byteOffset, STRING);
  const total = prefix + bytes;
  if (!grow(dataView, byteOffset + total)) return;
  const { read, written } = encodeInto(value, new Uint8Array(dataView.buffer, start + prefix, bytes));
  if (read < value.length || written !== bytes) return;
  return total;
};

/**
 * Decode a string entry with its kind byte, encoded as
 * a number encoding of the utf8 byte length + utf8 bytes.
 * Returns undefined when `details` is invalid or truncated.
 * Pass `details(value, byteOffset)` to avoid parsing the length twice.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @param {StringDetails} [info]
 * @returns {string|undefined}
 */
export const decode = (value, byteOffset = 0, info = details(value, byteOffset)) => {
  if (!info) return;
  const start = byteOffset + info.prefix;
  return decodeText(value.subarray(start, start + info.length));
};

/**
 * @typedef {Object} StringDetails
 * @property {number} length the actual length in bytes of the string
 * @property {number} prefix the size in bytes of the kind and length prefix
 * @property {number} size the total encoded size (prefix + payload)
 */

/**
 * Encoded details of the string entry at `byteOffset`, undefined when invalid.
 * Use `size` to advance a cursor after `decode`; DataView.byteOffset is read-only.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @returns {StringDetails|undefined}
 */
export const details = (value, byteOffset = 0) => {
  const length = /** @type {number} */ (decodeNumber(value, byteOffset));
  const prefix = numberSizeOf(value, byteOffset);
  // a number tag always has a non-zero prefix, and the payload must fit
  if (isLength(length) && (byteOffset + prefix + length) <= value.length)
    return { length, prefix, size: prefix + length };
};
