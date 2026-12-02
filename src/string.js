import { sizeOf as numberSizeOf, typed as typedNumber, untyped as untypedNumber, U8 } from './number.js';
import { decode, encode, encodeInto } from './text.js';
import { Uint8Array, copyLoop, grow } from './uint8array.js';

const { isInteger } = Number;

const scratch = new Uint8Array(64);
scratch[0] = U8;

/**
 * Split via RegExp and yield each chunk around the split.
 * Useful to avoid bloating long content into an array to then
 * search via `includes(content)` or loop it over again.
 * @param {string} content
 * @param {RegExp} re
 * @returns
 */
export function* split(content, re = /\r?\n/g) {
  let p = 0, match;
  while (match = re.exec(content)) {
    yield content.slice(p, match.index);
    p = match.index + match[0].length;
  }
  yield content.slice(p);
}

/**
 * Valid length/prefix: a non-negative integer number.
 * @param {number|bigint|undefined} value
 * @returns {boolean}
 */
const isLength = (value) => isInteger(value) && /** @type {number} */ (value) >= 0;

/**
 * Encode a string as number.typed(utf8 byte length) + utf8 bytes.
 * Without a dataView returns a fresh Uint8Array; with one writes into it
 * and returns the bytes written. Short ASCII strings are copied directly and,
 * for those, a resizable/growable buffer is grown to the exact size.
 * @param {string} value
 * @param {number} [byteOffset=0] only used when a dataView is provided
 * @param {DataView} [dataView] target for the encoded bytes
 * @returns {Uint8Array|number|undefined}
 */
export const typed = (value, byteOffset = 0, dataView = void 0) => {
  const length = value.length;

  if (length < 63) {
    const size = 2 + length;
    let ascii = true;
    for (let i = 0; i < length; i++) {
      const c = value.charCodeAt(i);
      if (c > 0x7F) { ascii = false; break; }
      scratch[2 + i] = c;
    }
    if (ascii) {
      scratch[1] = length;
      if (!dataView) return size < 33 ? copyLoop(scratch, size) : scratch.slice(0, size);
      if (!grow(dataView, byteOffset + size)) return;
      copyLoop(scratch, size, new Uint8Array(dataView.buffer, dataView.byteOffset + byteOffset, size));
      return size;
    }
  }

  if (!dataView) {
    const bytes = encode(value);
    const prefix = /** @type {Uint8Array} */ (typedNumber(bytes.length));
    const out = new Uint8Array(prefix.length + bytes.length);
    out.set(prefix);
    out.set(bytes, prefix.length);
    return out;
  }

  const start = dataView.byteOffset + byteOffset;
  const end = dataView.byteOffset + dataView.byteLength;
  if (end - start < 5) return;
  const { read, written } = encodeInto(value, new Uint8Array(dataView.buffer, start + 5, end - start - 5));
  if (read < value.length) return;
  const prefix = /** @type {number} */ (typedNumber(written, 'number', byteOffset, dataView));
  if (prefix !== 5) {
    const entry = new Uint8Array(dataView.buffer, start, end - start);
    entry.copyWithin(prefix, 5, 5 + written);
  }
  return prefix + written;
};

/**
 * Decode a string encoded as number.typed(utf8 byte length) + utf8 bytes.
 * Returns undefined when `details` is invalid or truncated.
 * Pass `details(value, byteOffset)` to avoid parsing the length twice.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @param {StringDetails} [info]
 * @returns {string|undefined}
 */
export const untyped = (value, byteOffset = 0, info = details(value, byteOffset)) => {
  if (!info) return;
  const start = byteOffset + info.prefix;
  return decode(value.subarray(start, start + info.length));
};

/**
 * @typedef {Object} StringDetails
 * @property {number} length the actual length in bytes of the string
 * @property {number} prefix the size in bytes of the length prefix
 * @property {number} size the total encoded size (prefix + payload)
 */

/**
 * Encoded details of the string entry at `byteOffset`, undefined when invalid.
 * Use `size` to advance a cursor after `untyped`; DataView.byteOffset is read-only.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @returns {StringDetails|undefined}
 */
export const details = (value, byteOffset = 0) => {
  const length = /** @type {number} */ (untypedNumber(value, byteOffset));
  const prefix = numberSizeOf(value, byteOffset);
  // a number tag always has a non-zero prefix, and the payload must fit
  if (isLength(length) && (byteOffset + prefix + length) <= value.length)
    return { length, prefix, size: prefix + length };
};
