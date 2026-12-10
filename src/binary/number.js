import { range, type } from '../error.js';
import { LITTLE_ENDIAN, NUMBER, copyDirect, copyLoop, grow, view, data } from './utils.js';

const { fround } = Math;
const { isFinite, isInteger } = Number;

export const CAP_U8 = 2 ** 8;
const CAP_U16 = CAP_U8 ** 2;
const CAP_U32 = CAP_U16 ** 2;

const MIN_I8 = -(CAP_U8 / 2);
const MIN_I16 = -(CAP_U16 / 2);
const MIN_I32 = -(CAP_U32 / 2);

/**
 * Writes `n` as F16 at `index`, growing the target when possible.
 * @param {DataView} dataView
 * @param {number} index
 * @param {number} n
 * @returns {boolean}
 */
const setF16 = (dataView, index, n) => {
  if (data !== dataView && !grow(dataView, index + 2)) return false;
  dataView.setFloat16(index, n, LITTLE_ENDIAN);
  return true;
};

/**
 * Screens a number and returns its tag, writing the payload directly when it
 * is already known (F16, including -0).
 * @param {number} value
 * @param {number} index payload offset in dataView
 * @param {DataView} dataView target for the F16 payload
 * @returns {number|undefined}
 */
const parse = (value, index, dataView) => {
  if (!isFinite(value)) type(`Unsupported number at byte ${index - 2}`);
  if (isInteger(value)) {
    if (value < MIN_I32) return I64;
    else if (value < MIN_I16) return I32;
    else if (value < MIN_I8) return I16;
    else if (value < 0) return I8;
    // -0 needs a float payload, +0 is a plain U8
    else if (!value) {
      if (1 / value > 0) return U8;
      if (setF16(dataView, index, value)) return F16;
      range(`Number does not fit at byte ${index - 2}`);
    }
    else if (value < CAP_U8) return U8;
    else if (value < CAP_U16) return U16;
    else if (value < CAP_U32) return U32;
    else return U64;
  }
  else if (fround(value) === value) {
    if (setF16(dataView, index, value))
      return dataView.getFloat16(index, LITTLE_ENDIAN) === value ? F16 : F32;
    range(`Number does not fit at byte ${index - 2}`);
  }
  else return F64;
};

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
 * Encoded size in bytes of the number entry (kind + tag + payload) starting at `byteOffset`.
 * Throws TypeError for an unknown tag and RangeError when truncated.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @returns {number}
 */
export const sizeOf = (value, byteOffset = 0) => {
  const size = SIZES[value?.[byteOffset + 1]];
  if (!size) type(`Invalid number tag at byte ${byteOffset + 1}`);
  const total = size + 2;
  if (value.length < (byteOffset + total))
    range(`Truncated number at byte ${byteOffset}`);
  return total;
};

/**
 * Writes a number (kind + tag + payload) at `offset`, growing the target when possible.
 * @param {number} value
 * @param {number} offset kind offset within `dataView`
 * @param {DataView} dataView
 * @returns {number|undefined}
 */
const write = (value, offset, dataView) => {
  const i = offset + 2;
  const tag = parse(value, i, dataView);
  const size = SIZES[tag];
  const total = size + 2;
  if (dataView !== data && !grow(dataView, offset + total))
    range(`Number does not fit at byte ${offset}`);
  const payload = tag === I8 ? ~value : value;
  dataView.setUint8(offset, NUMBER);
  dataView.setUint8(offset + 1, tag);
  switch (tag) {
    case U8:
    case I8:
      dataView.setUint8(i, payload);
      break;
    case U16:
      dataView.setUint16(i, payload, LITTLE_ENDIAN);
      break;
    case I16:
      dataView.setInt16(i, payload, LITTLE_ENDIAN);
      break;
    case U32:
      dataView.setUint32(i, payload, LITTLE_ENDIAN);
      break;
    case I32:
      dataView.setInt32(i, payload, LITTLE_ENDIAN);
      break;
    case U64:
    case I64:
    case F64:
      // stored as float64: every finite double roundtrips bit-exactly
      dataView.setFloat64(i, payload, LITTLE_ENDIAN);
      break;
    case F32:
      dataView.setFloat32(i, payload, LITTLE_ENDIAN);
      break;
  }
  return total;
};

/**
 * Encode a number entry as a kind byte, a tag byte and a payload.
 * Without a dataView returns a fresh Uint8Array; with one writes into it,
 * growing a resizable/growable buffer when needed, and returns the bytes written.
 * @param {number} number
 * @param {number} [byteOffset=0] only used when a dataView is provided
 * @param {DataView} [dataView=data] target for the encoded bytes
 * @returns {Uint8Array|number|undefined}
 */
export const encode = (number, byteOffset = 0, dataView = data) => {
  const foreign = dataView !== data;
  // byteOffset indexes the target DataView: no rebase, unlike decode
  const offset = foreign ? byteOffset : 0;
  const total = write(number, offset, dataView);
  return foreign ? total : copyLoop(view, total);
};

/**
 * Decode a number entry with its kind byte starting at `byteOffset`.
 * Throws TypeError for an unknown tag and RangeError when truncated.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @param {DataView} [dataView=data] over value's buffer; assumed, not validated
 * @returns {number}
 */
export const decode = (value, byteOffset = 0, dataView = data) => {
  const tag = value?.[byteOffset + 1];
  const size = SIZES[tag];
  if (!size) type(`Invalid number tag at byte ${byteOffset + 1}`);
  if (value.length < (byteOffset + 2 + size))
    range(`Truncated number at byte ${byteOffset}`);
  let i = byteOffset + 2;
  if (size > 1) {
    if (dataView === data) {
      copyDirect(value, i, size);
      i = 0;
    }
    else {
      // i indexes into value: rebase it from value coordinates into dataView ones
      i += value.byteOffset - dataView.byteOffset;
      if (i < 0 || dataView.byteLength < i + size)
        range(`Truncated number at byte ${byteOffset}`);
    }
  }
  switch (tag) {
    case U8: return value[i];
    case I8: return ~value[i];
    case U16: return dataView.getUint16(i, LITTLE_ENDIAN);
    case I16: return dataView.getInt16(i, LITTLE_ENDIAN);
    case U32: return dataView.getUint32(i, LITTLE_ENDIAN);
    case I32: return dataView.getInt32(i, LITTLE_ENDIAN);
    case U64:
    case I64:
    case F64: return dataView.getFloat64(i, LITTLE_ENDIAN);
    case F32: return dataView.getFloat32(i, LITTLE_ENDIAN);
    case F16: return dataView.getFloat16(i, LITTLE_ENDIAN);
  }
};
