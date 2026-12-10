import { LITTLE_ENDIAN, VOID, Uint8Array, copyLoop, details, grow, view, data } from './utils.js';
import { CAP_U8, SIGNED, U8, U16, U32, U64 } from './number.js';

const CAP_BU64 = 2n ** 64n;
const MIN_BI64 = -(CAP_BU64 / 2n);

const { fromCharCode } = String;

export const GR8 = 1 << 7;

export const BU64 = U8 | U16 | U32 | U64;
export const BI64 = SIGNED | BU64;
export const GR8U = GR8 | U8;
export const GR8I = GR8 | SIGNED | U8;

/**
 * Screens a bigint and returns what to write out: tag, payload size and payload.
 * @param {bigint} value
 * @returns {{ tag: number, size: number, value: bigint|string }|undefined}
 */
const parse = (value) => {
  if (typeof value !== 'bigint') return;
  if (value >= MIN_BI64 && value < CAP_BU64)
    return details(value < 0n ? BI64 : BU64, 8, value);
  // wider than 64 bit: [tag][chars count][ascii hex], sign carried by the tag
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString(16);
  // one length byte caps the hex form at 255 chars
  if (digits.length < CAP_U8)
    return details(negative ? GR8I : GR8U, digits.length, digits);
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

const SIZES = {
  __proto__: null,
  [BU64]: 8,
  [BI64]: 8,
  [GR8I]: 0,
  [GR8U]: 0,
};

/**
 * Encoded size in bytes of the bigint starting at `byteOffset`, 0 when invalid.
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
 * Encode a bigint as a tag byte plus payload: BigUint64/BigInt64 when it fits,
 * otherwise an ascii hex payload.
 * Without a dataView returns a fresh Uint8Array; with one writes into it,
 * growing a resizable/growable buffer when needed, and returns the bytes written.
 * @param {bigint} value
 * @param {number} [byteOffset=0] only used when a dataView is provided
 * @param {DataView} [dataView=data] target for the encoded bytes
 * @returns {Uint8Array|number|undefined}
 */
export const typed = (value, byteOffset = 0, dataView = data) => {
  const info = parse(value);
  if (!info) return;
  const { tag, size, value: payload } = info;
  const foreign = dataView !== data;
  // byteOffset indexes the target DataView: no rebase, unlike untyped
  const offset = foreign ? byteOffset : 0;
  const i = offset + 1;
  const total = tag & GR8 ? size + 2 : size + 1;
  if (foreign && !grow(dataView, offset + total)) return;
  dataView.setUint8(offset, tag);
  if (tag === BI64) {
    dataView.setBigInt64(i, /** @type {bigint} */ (payload), LITTLE_ENDIAN);
  }
  else if (tag === BU64) {
    dataView.setBigUint64(i, /** @type {bigint} */ (payload), LITTLE_ENDIAN);
  }
  else if (foreign) {
    const digits = /** @type {string} */ (payload);
    dataView.setUint8(i, size);
    for (let j = 0; j < size; j++)
      dataView.setUint8(j + offset + 2, digits.charCodeAt(j));
    return total;
  }
  else {
    const digits = /** @type {string} */ (payload);
    const out = new Uint8Array(size + 2);
    out[0] = tag;
    out[1] = size;
    for (let j = 0; j < size; j++) out[j + 2] = digits.charCodeAt(j);
    return out;
  }
  return foreign ? total : copyLoop(view, total);
};

/**
 * Decode a bigint starting at `byteOffset`, undefined when invalid.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @param {DataView} [dataView=data] over value's buffer; assumed, not validated
 * @returns {bigint|undefined}
 */
export const untyped = (value, byteOffset = 0, dataView = data) => {
  const type = value?.[byteOffset];
  const size = SIZES[type];
  if (!size) {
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
  if (dataView === data) {
    copy(value, i, size);
    i = 0;
  }
  else {
    // i indexes into value: rebase it from value coordinates into dataView ones
    i += value.byteOffset - dataView.byteOffset;
    if (i < 0 || dataView.byteLength < i + size) return VOID;
  }
  return type === BI64 ?
    dataView.getBigInt64(i, LITTLE_ENDIAN) :
    dataView.getBigUint64(i, LITTLE_ENDIAN);
};
