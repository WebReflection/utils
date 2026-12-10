import { range, type } from '../error.js';
import { LITTLE_ENDIAN, NUMBER } from './utils.js';

/** @typedef {import('./utils.js').Encoder} Encoder */
/** @typedef {import('./utils.js').Decoder} Decoder */

const { fround } = Math;
const { isFinite, isInteger } = Number;

export const CAP_U8 = 2 ** 8;
const CAP_U16 = CAP_U8 ** 2;
const CAP_U32 = CAP_U16 ** 2;

const MIN_I8 = -(CAP_U8 / 2);
const MIN_I16 = -(CAP_U16 / 2);
const MIN_I32 = -(CAP_U32 / 2);

export const SIGNED = 1 << 0;
export const FLOAT  = 1 << 1;

export const U8     = 1 << 3;
export const U16    = 1 << 4;
export const U32    = 1 << 5;
export const U64    = 1 << 6;

export const I8     = SIGNED | U8;
export const I16    = SIGNED | U16;
export const I32    = SIGNED | U32;
export const I64    = SIGNED | U64;

export const F16    = FLOAT | I16;
export const F32    = FLOAT | I32;
export const F64    = FLOAT | I64;

const SIZES = {
  __proto__: null,
  [U8]: 1,
  [I8]: 1,
  [U16]: 2,
  [I16]: 2,
  [U32]: 4,
  [I32]: 4,
  [U64]: 8,
  [I64]: 8,
  [F16]: 2,
  [F32]: 4,
  [F64]: 8,
};

/**
 * @param {number} byteOffset
 * @returns {never}
 */
const truncated = byteOffset => range(`Truncated number at byte ${byteOffset}`);

/**
 * @param {number} byteOffset
 * @returns {never}
 */
const invalid = byteOffset => type(`Invalid number tag at byte ${byteOffset}`);

/**
 * @param {number} index
 * @returns {never}
 */
const unfit = index => range(`Number does not fit at byte ${index}`);

/**
 * Write `n` as F16 at `index`, growing the target when possible.
 * @param {Encoder} context
 * @param {number} index
 * @param {number} n
 * @returns {boolean}
 */
const setF16 = (context, index, n) => {
  if (!context.grow(index + 2)) return false;
  context.data.setFloat16(index, n, LITTLE_ENDIAN);
  return true;
};

/**
 * Screen a number and return its tag, writing the F16 payload directly when
 * that is already the final representation (including -0).
 * @param {Encoder} context
 * @param {number} value
 * @param {number} offset kind byte offset
 * @returns {number}
 */
const parse = (context, value, offset) => {
  if (!isFinite(value)) type(`Unsupported number at byte ${offset}`);
  if (isInteger(value)) {
    if (value < MIN_I32) return I64;
    else if (value < MIN_I16) return I32;
    else if (value < MIN_I8) return I16;
    else if (value < 0) return I8;
    // -0 needs a float payload, +0 is a plain U8
    else if (!value) {
      if (1 / value > 0) return U8;
      if (setF16(context, offset + 2, value)) return F16;
      return unfit(offset);
    }
    else if (value < CAP_U8) return U8;
    else if (value < CAP_U16) return U16;
    else if (value < CAP_U32) return U32;
    else return U64;
  }
  else if (fround(value) === value) {
    if (setF16(context, offset + 2, value))
      return context.data.getFloat16(offset + 2, LITTLE_ENDIAN) === value ?
        F16 : F32;
    return unfit(offset);
  }
  else return F64;
};

/**
 * Encode a number entry as a kind byte, a tag byte and a payload, growing the
 * target buffer when needed.
 * @param {Encoder} context
 * @param {number} value
 * @param {number} [kind=NUMBER] leading kind byte
 * @returns {void}
 */
export const encode = (context, value, kind = NUMBER) => {
  const offset = context.index;
  const tag = parse(context, value, offset);
  // width bits start at bit 3: payload bytes are tag >> 3
  const total = (tag >> 3) + 2;
  if (!context.grow(offset + total)) unfit(offset);
  const data = context.data;
  const view = context.view;
  view[offset] = kind;
  view[offset + 1] = tag;
  const i = offset + 2;
  const payload = tag === I8 ? ~value : value;
  switch (tag) {
    case U8:
    case I8:
      view[i] = payload;
      break;
    case U16:
      data.setUint16(i, payload, LITTLE_ENDIAN);
      break;
    case I16:
      data.setInt16(i, payload, LITTLE_ENDIAN);
      break;
    case U32:
      data.setUint32(i, payload, LITTLE_ENDIAN);
      break;
    case I32:
      data.setInt32(i, payload, LITTLE_ENDIAN);
      break;
    case U64:
    case I64:
    case F64:
      // stored as float64: every finite double roundtrips bit-exactly
      data.setFloat64(i, payload, LITTLE_ENDIAN);
      break;
    case F32:
      data.setFloat32(i, payload, LITTLE_ENDIAN);
      break;
  }
  context.index = offset + total;
};

/**
 * Decode a number entry with its kind byte at the current context index.
 * Throws TypeError for an unknown tag and RangeError when truncated.
 * @param {Decoder} context
 * @returns {number}
 */
export const decode = (context) => {
  const data = context.data;
  const view = context.view;
  const offset = context.index;
  const tag = view[offset + 1];
  if (tag === void 0) truncated(offset);
  const size = SIZES[tag];
  if (!size) invalid(offset + 1);
  if (view.length < (offset + 2 + size)) truncated(offset);
  const i = offset + 2;
  context.index = i + size;
  switch (tag) {
    case U8: return view[i];
    case I8: return ~view[i];
    case U16: return data.getUint16(i, LITTLE_ENDIAN);
    case I16: return data.getInt16(i, LITTLE_ENDIAN);
    case U32: return data.getUint32(i, LITTLE_ENDIAN);
    case I32: return data.getInt32(i, LITTLE_ENDIAN);
    case F32: return data.getFloat32(i, LITTLE_ENDIAN);
    case F16: return data.getFloat16(i, LITTLE_ENDIAN);
    default: return data.getFloat64(i, LITTLE_ENDIAN);
  }
};
