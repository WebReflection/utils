import { range, type } from '../error.js';
import { BIGINT, LITTLE_ENDIAN, checkLength } from './utils.js';
import { I64, SIGNED, U8, U64, detail, encode as encodeNumber } from './number.js';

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
 * Encode a bigint entry as a kind byte plus a tag byte and payload:
 * BigUint64/BigInt64 when it fits, otherwise packed raw bytes.
 * @param {Encoder} context
 * @param {bigint} value
 * @returns {void}
 */
export const encode = (context, value) => {
  const offset = context.index;
  let tag, size, digits, total;
  if (value >= MIN_I64 && value < CAP_U64) {
    tag = value < 0n ? I64 : U64;
    size = 8;
    total = 10;
  }
  else {
    // wider than 64 bit: [tag][number byte length][raw bytes]
    const negative = value < 0n;
    digits = (negative ? -value : value).toString(16);
    if (digits.length & 1) digits = `0${digits}`;
    size = digits.length >> 1;
    const prefix = size < 2 ** 8 ? 3 : size < 2 ** 16 ? 4 : 6;
    total = 2 + prefix + size;
    tag = negative ? GR8I : GR8U;
  }
  if (!context.grow(offset + total)) unfit(offset);
  const data = context.data;
  const view = context.view;
  view[offset] = BIGINT;
  view[offset + 1] = tag;
  if (tag === I64) {
    data.setBigInt64(offset + 2, value, LITTLE_ENDIAN);
    context.index = offset + 10;
  }
  else if (tag === U64) {
    data.setBigUint64(offset + 2, value, LITTLE_ENDIAN);
    context.index = offset + 10;
  }
  else {
    context.index = offset + 2;
    encodeNumber(context, size);
    /** @type {any} */ (view.subarray(context.index)).setFromHex(digits);
    context.index += size;
  }
};

/**
 * Decode a bigint entry with its kind byte at the current context index.
 * Throws TypeError for an unknown tag and RangeError when malformed or
 * truncated.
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
  context.index = offset + 2;
  const length = detail(context, 'bigint length');
  checkLength('bigint length', length, offset + 1);
  if (!length) truncated(offset);
  const start = context.index;
  const end = start + length;
  if (bytes.length < end) truncated(offset);
  const big = BigInt(`0x${/** @type {any} */ (context.view.subarray(start, end)).toHex()}`);
  context.index = end;
  return tag === GR8I ? -big : big;
};
