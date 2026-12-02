import { Uint8Array, copyLoop, grow } from './uint8array.js';

const { fround } = Math;
const { isFinite, isInteger } = Number;
const { fromCharCode } = String;

const LITTLE_ENDIAN = true;
const VOID = void 0;

const CAP_U8 = 2 ** 8;
const CAP_U16 = CAP_U8 ** 2;
const CAP_U32 = CAP_U16 ** 2;

const MIN_I8 = -(CAP_U8 / 2);
const MIN_I16 = -(CAP_U16 / 2);
const MIN_I32 = -(CAP_U32 / 2);

const CAP_BU64 = 2n ** 64n;
const MIN_BI64 = -(CAP_BU64 / 2n);

const view = new Uint8Array(9);
const data = new DataView(view.buffer);

/**
 * @param {number} tag
 * @param {number} size payload bytes, excluding the tag byte
 * @param {number|bigint|string} value
 * @returns {{ tag: number, size: number, value: number|bigint|string }}
 */
const details = (tag, size, value) => ({ tag, size, value });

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
 * Screens a value and returns what to write out: tag, payload size and payload.
 * For F16 (including -0) it writes the payload straight into `dataView` at `index`.
 * @param {number|bigint} value
 * @param {'number'|'bigint'} type
 * @param {number} index payload offset in dataView
 * @param {DataView} dataView target for the F16 payload
 * @returns {{ tag: number, size: number, value: number|bigint|string }|undefined}
 */
const parse = (value, type, index, dataView) => {
  switch (type) {
    case 'number':
      const n = /** @type {number} */ (value);
      if (isFinite(n)) {
        if (isInteger(n)) {
          if (n < MIN_I32) return details(I64, 8, n);
          else if (n < MIN_I16) return details(I32, 4, n);
          else if (n < MIN_I8) return details(I16, 2, n);
          else if (n < 0) return details(I8, 1, ~n);
          // -0 needs a float payload, +0 is a plain U8
          else if (!n) {
            if (1 / n > 0) return details(U8, 1, n);
            if (setF16(dataView, index, n)) return details(F16, 2, n);
          }
          else if (n < CAP_U8) return details(U8, 1, n);
          else if (n < CAP_U16) return details(U16, 2, n);
          else if (n < CAP_U32) return details(U32, 4, n);
          else return details(U64, 8, n);
        }
        else if (fround(n) === n) {
          if (setF16(dataView, index, n))
            return dataView.getFloat16(index, LITTLE_ENDIAN) === n ? details(F16, 2, n) : details(F32, 4, n);
        }
        else return details(F64, 8, n);
      }
      break;
    case 'bigint':
      const b = /** @type {bigint} */ (value);
      if (b >= MIN_BI64 && b < CAP_BU64)
        return details(b < 0n ? BI64 : BU64, 8, b);
      else {
        // wider than 64 bit: [tag][chars count][ascii hex], sign carried by the tag
        const negative = b < 0n;
        const digits = (negative ? -b : b).toString(16);
        // one length byte caps the hex form at 255 chars
        if (digits.length < CAP_U8)
            return details(negative ? GR8I : GR8U, digits.length, digits);
      }
      break;
  }
};

/**
 * @param {Uint8Array} value
 * @param {number} byteOffset
 * @param {number} length
 */
const copy = (value, byteOffset, length) => {
  for (let v = 0; v < length; v++)
    view[v] = value[byteOffset + v];
};

export const SIGNED = 1 << 0;
export const FLOAT  = 1 << 1;

export const U8     = 1 << 3;
export const U16    = 1 << 4;
export const U32    = 1 << 5;
export const U64    = 1 << 6;
export const GR8    = 1 << 7;

export const I8     = SIGNED | U8;
export const I16    = SIGNED | U16;
export const I32    = SIGNED | U32;
export const I64    = SIGNED | U64;

export const BU64   = U8 | U16 | U32 | U64;
export const BI64   = I8 | I16 | I32 | I64;

export const F16    = FLOAT | I16;
export const F32    = FLOAT | I32;
export const F64    = FLOAT | I64;

export const GR8I   = GR8 | I8;
export const GR8U   = GR8 | U8;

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
  [BU64]: 8,
  [BI64]: 8,
  [F16]: 2,
  [F32]: 4,
  [F64]: 8,
  [GR8I]: 0,
  [GR8U]: 0,
};

/**
 * Encoded size in bytes of the value starting at `byteOffset`.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @returns {number}
 */
export const sizeOf = (value, byteOffset = 0) => {
  const size = SIZES[value?.[byteOffset]];
  if (size === 0) {
    const length = value[byteOffset + 1];
    return length ? length + 2 : 0;
  }
  return size ? size + 1 : 0;
};

/**
 * @template {number|bigint} T
 * @param {T} number
 * @param {T extends number ? 'number' : 'bigint'} [type]
 * @param {number} [byteOffset=0] only used when a dataView is provided
 * @param {DataView} [dataView=data] target for the encoded bytes; a
 *   resizable/growable buffer is grown when the DataView tracks its length
 * @returns {Uint8Array|number|undefined}
 */
export const typed = (
  number,
  type = /** @type {T extends number ? 'number' : 'bigint'} */ (typeof number),
  byteOffset = 0,
  dataView = data
) => {
  const foreign = dataView !== data;
  // byteOffset indexes the target DataView: no rebase, unlike untyped
  const offset = foreign ? byteOffset : 0;
  const i = offset + 1;
  const info = parse(number, type, i, dataView);
  if (!info) return;
  const { tag, size, value } = info;
  const n = /** @type {number} */ (value);
  const total = tag & GR8 ? size + 2 : size + 1;
  if (foreign && !grow(dataView, offset + total)) return;
  dataView.setUint8(offset, tag);
  switch (tag) {
    case U8:
    case I8:
      dataView.setUint8(i, n);
      break;
    case U16:
      dataView.setUint16(i, n, LITTLE_ENDIAN);
      break;
    case I16:
      dataView.setInt16(i, n, LITTLE_ENDIAN);
      break;
    case U32:
      dataView.setUint32(i, n, LITTLE_ENDIAN);
      break;
    case I32:
      dataView.setInt32(i, n, LITTLE_ENDIAN);
      break;
    case U64:
    case I64:
      // stored as float64: every finite double roundtrips bit-exactly
      dataView.setFloat64(i, n, LITTLE_ENDIAN);
      break;
    case F16:
      // parse already probed and left the payload in dataView at i
      break;
    case F32:
      dataView.setFloat32(i, n, LITTLE_ENDIAN);
      break;
    case F64:
      dataView.setFloat64(i, n, LITTLE_ENDIAN);
      break;
    case BI64:
      dataView.setBigInt64(i, /** @type {bigint} */ (value), LITTLE_ENDIAN);
      break;
    case BU64:
      dataView.setBigUint64(i, /** @type {bigint} */ (value), LITTLE_ENDIAN);
      break;
    default:
      const digits = /** @type {string} */ (value);
      if (foreign) {
        dataView.setUint8(i, size);
        for (let j = 0; j < size; j++) dataView.setUint8(j + offset + 2, digits.charCodeAt(j));
        break;
      }
      const out = new Uint8Array(size + 2);
      out[0] = tag;
      out[1] = size;
      for (let j = 0; j < size; j++) out[j + 2] = digits.charCodeAt(j);
      return out;
  }
  return foreign ? total : copyLoop(view, total);
}

/**
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @param {DataView} [dataView=data] over value's buffer; assumed, not validated
 * @returns {number|bigint|undefined}
 */
export const untyped = (value, byteOffset = 0, dataView = data) => {
  const type = value?.[byteOffset];
  const size = SIZES[type];
  if (!size || value.length < (byteOffset + 1 + size)) {
    if (size !== 0) return VOID;
    let i = byteOffset + 1;
    const length = value[i++];
    if (!length || value.length < (i + length)) return VOID;
    let digits = '', end = i + length;
    while (i < end) {
      const c = value[i++];
      // ascii hex only: 0-9, a-f
      if (c < 48 || c > 102 || (c > 57 && c < 97)) return VOID;
      digits += fromCharCode(c);
    }
    const big = BigInt('0x' + digits);
    return type === GR8I ? -big : big;
  }
  let i = byteOffset + 1;
  if (size > 1) {
    if (dataView === data) {
      copy(value, i, size);
      i = 0;
    }
    else {
      // i indexes into value: rebase it from value coordinates into dataView ones
      i += value.byteOffset - dataView.byteOffset;
      if (i < 0 || dataView.byteLength < i + size) return VOID;
    }
  }
  switch (type) {
    case U8: return value[i];
    case I8: return ~value[i];
    case U16: return dataView.getUint16(i, LITTLE_ENDIAN);
    case I16: return dataView.getInt16(i, LITTLE_ENDIAN);
    case U32: return dataView.getUint32(i, LITTLE_ENDIAN);
    case I32: return dataView.getInt32(i, LITTLE_ENDIAN);
    case U64:
    case I64: return dataView.getFloat64(i, LITTLE_ENDIAN);
    case F16: return dataView.getFloat16(i, LITTLE_ENDIAN);
    case F32: return dataView.getFloat32(i, LITTLE_ENDIAN);
    case F64: return dataView.getFloat64(i, LITTLE_ENDIAN);
    case BU64: return dataView.getBigUint64(i, LITTLE_ENDIAN);
    case BI64: return dataView.getBigInt64(i, LITTLE_ENDIAN);
  }
};
