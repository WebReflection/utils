import { range, type } from '../error.js';
import { BIGINT, LITTLE_ENDIAN, Uint8Array, copyDirect, copyLoop, grow, view, data } from './utils.js';
import { CAP_U8, I64, SIGNED, U8, U64 } from './number.js';
import { decode as decodeText } from '../text.js';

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
 * Encoded size in bytes of the bigint entry (kind + tag + payload) starting at `byteOffset`.
 * Throws TypeError for an unknown tag and RangeError when truncated.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @returns {number}
 */
export const sizeOf = (value, byteOffset = 0) => {
  const size = SIZES[value?.[byteOffset + 1]];
  if (size === 0) {
    const length = value[byteOffset + 2];
    if (!length || value.length < (byteOffset + 3 + length))
      range(`Truncated bigint at byte ${byteOffset}`);
    return length + 3;
  }
  if (!size) type(`Invalid bigint tag at byte ${byteOffset + 1}`);
  const total = size + 2;
  if (value.length < (byteOffset + total))
    range(`Truncated bigint at byte ${byteOffset}`);
  return total;
};

/**
 * Encode a bigint entry as a kind byte plus a tag byte and payload:
 * BigUint64/BigInt64 when it fits, otherwise an ascii hex payload.
 * Without a dataView returns a fresh Uint8Array; with one writes into it,
 * growing a resizable/growable buffer when needed, and returns the bytes written.
 * @param {bigint} value
 * @param {number} [byteOffset=0] only used when a dataView is provided
 * @param {DataView} [dataView=data] target for the encoded bytes
 * @returns {Uint8Array|number|undefined}
 */
export const encode = (value, byteOffset = 0, dataView = data) => {
  const foreign = dataView !== data;
  // byteOffset indexes the target DataView: no rebase, unlike decoding
  const offset = foreign ? byteOffset : 0;
  const i = offset + 2;
  let tag, size, total, digits;
  if (value >= MIN_I64 && value < CAP_U64) {
    tag = value < 0n ? I64 : U64;
    size = 8;
    total = 10;
  }
  else {
    // wider than 64 bit: [tag][chars count][ascii hex], sign carried by the tag
    const negative = value < 0n;
    digits = (negative ? -value : value).toString(16);
    size = digits.length;
    // one length byte caps the hex form at 255 chars
    if (size >= CAP_U8)
      range(`Bigint is too wide at byte ${offset}`);
    tag = negative ? GR8I : GR8U;
    total = size + 3;
  }
  if (foreign && !grow(dataView, offset + total))
    range(`Bigint does not fit at byte ${offset}`);
  dataView.setUint8(offset, BIGINT);
  dataView.setUint8(offset + 1, tag);
  if (tag === I64) {
    dataView.setBigInt64(i, value, LITTLE_ENDIAN);
  }
  else if (tag === U64) {
    dataView.setBigUint64(i, value, LITTLE_ENDIAN);
  }
  else if (foreign) {
    dataView.setUint8(i, size);
    for (let j = 0; j < size; j++)
      dataView.setUint8(j + offset + 3, /** @type {string} */ (digits).charCodeAt(j));
    return total;
  }
  else {
    const out = new Uint8Array(size + 3);
    out[0] = BIGINT;
    out[1] = tag;
    out[2] = size;
    for (let j = 0; j < size; j++) out[j + 3] = /** @type {string} */ (digits).charCodeAt(j);
    return out;
  }
  return foreign ? total : copyLoop(view, total);
};

/**
 * Decode a bigint entry with its kind byte starting at `byteOffset`.
 * Throws TypeError for an unknown tag, RangeError when truncated and
 * SyntaxError for malformed wide hex.
 * @param {Uint8Array} value
 * @param {number} [byteOffset=0]
 * @param {DataView} [dataView=data] over value's buffer; assumed, not validated
 * @returns {bigint}
 */
export const decode = (value, byteOffset = 0, dataView = data) => {
  const tag = value?.[byteOffset + 1];
  const size = SIZES[tag];
  if (!size) {
    if (size !== 0)
      type(`Invalid bigint tag at byte ${byteOffset + 1}`);
    const i = byteOffset + 2;
    const length = value[i];
    if (!length || value.length < (i + 1 + length))
      range(`Truncated bigint at byte ${byteOffset}`);
    const big = BigInt('0x' + decodeText(value.subarray(i + 1, i + 1 + length)));
    return tag === GR8I ? -big : big;
  }
  let i = byteOffset + 2;
  if (dataView === data) {
    copyDirect(value, i, size);
    i = 0;
  }
  else {
    // i indexes into value: rebase it from value coordinates into dataView ones
    i += value.byteOffset - dataView.byteOffset;
    if (i < 0 || dataView.byteLength < i + size)
      range(`Truncated bigint at byte ${byteOffset}`);
  }
  return tag === I64 ?
    dataView.getBigInt64(i, LITTLE_ENDIAN) :
    dataView.getBigUint64(i, LITTLE_ENDIAN);
};
