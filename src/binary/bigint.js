import { range, type } from '../error.js';
import { BIGINT, LITTLE_ENDIAN, view } from './utils.js';
import { CAP_U8, I64, SIGNED, U8, U64 } from './number.js';
import { decode as decodeText } from '../text.js';

/** @typedef {import('./utils.js').Encoder} Encoder */
/** @typedef {import('./utils.js').Decoder} Decoder */

const CAP_U64 = 2n ** 64n;
const MIN_I64 = -(CAP_U64 / 2n);

const GR8 = 1 << 7;

const GR8U = GR8 | U8;
const GR8I = GR8 | SIGNED | U8;

const SIZES = {
  __proto__: null,
  [U64]: 8,
  [I64]: 8,
  [GR8I]: 0,
  [GR8U]: 0,
};

/**
 * @param {number} byteOffset
 * @returns {never}
 */
const truncated = byteOffset => range(`Truncated bigint at byte ${byteOffset}`);

/**
 * @param {number} byteOffset
 * @returns {never}
 */
const invalid = byteOffset => type(`Invalid bigint tag at byte ${byteOffset}`);

/**
 * @param {number} byteOffset
 * @returns {never}
 */
const unfit = byteOffset => range(`Bigint does not fit at byte ${byteOffset}`);

/**
 * @param {number} byteOffset
 * @returns {never}
 */
const tooWide = byteOffset => range(`Bigint is too wide at byte ${byteOffset}`);

/**
 * Encode a bigint entry as a kind byte plus a tag byte and payload:
 * BigUint64/BigInt64 when it fits, otherwise an ascii hex payload.
 * @param {Encoder} context
 * @param {bigint} value
 * @returns {void}
 */
export const encode = (context, value) => {
  const offset = context.index;
  let tag, size, digits;
  if (value >= MIN_I64 && value < CAP_U64) {
    tag = value < 0n ? I64 : U64;
    size = 8;
  }
  else {
    // wider than 64 bit: [tag][chars count][ascii hex], sign carried by the tag
    const negative = value < 0n;
    digits = (negative ? -value : value).toString(16);
    size = digits.length;
    // one length byte caps the hex form at 255 chars
    if (size >= CAP_U8) tooWide(offset);
    tag = negative ? GR8I : GR8U;
  }
  const total = SIZES[tag] ? size + 2 : size + 3;
  if (!context.grow(offset + total)) unfit(offset);
  const data = context.data;
  const view = context.view;
  view[offset] = BIGINT;
  view[offset + 1] = tag;
  if (tag === I64) {
    data.setBigInt64(offset + 2, value, LITTLE_ENDIAN);
  }
  else if (tag === U64) {
    data.setBigUint64(offset + 2, value, LITTLE_ENDIAN);
  }
  else {
    view[offset + 2] = size;
    for (let i = 0; i < size; i++)
      view[offset + 3 + i] = /** @type {string} */ (digits).charCodeAt(i);
  }
  context.index = offset + total;
};

/**
 * Decode a bigint entry with its kind byte at the current context index.
 * Throws TypeError for an unknown tag, RangeError when truncated and
 * SyntaxError for malformed wide hex.
 * @param {Decoder} context
 * @returns {bigint}
 */
export const decode = (context) => {
  const data = context.data;
  const bytes = context.view;
  const offset = context.index;
  const tag = bytes[offset + 1];
  if (tag === void 0) truncated(offset);
  const size = SIZES[tag];
  if (size) {
    if (bytes.length < (offset + 10)) truncated(offset);
    context.index = offset + 10;
    return tag === I64 ?
      data.getBigInt64(offset + 2, LITTLE_ENDIAN) :
      data.getBigUint64(offset + 2, LITTLE_ENDIAN);
  }
  if (size !== 0) invalid(offset + 1);
  const length = bytes[offset + 2];
  if (!length || bytes.length < (offset + 3 + length)) truncated(offset);
  const start = offset + 3;
  const big = BigInt('0x' + decodeText(view(context, start, length)));
  context.index = start + length;
  return tag === GR8I ? -big : big;
};
