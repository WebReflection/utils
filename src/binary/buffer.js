import { range } from '../error.js';
import { BUFFER, checkLength, invalid, writeKind } from './utils.js';
import { encode as encodeNumber, detail } from './number.js';

/** @typedef {import('./utils.js').Encoder} Encoder */
/** @typedef {import('./utils.js').Decoder} Decoder */

const { ArrayBuffer, Uint8Array } = globalThis;
const { toStringTag } = Symbol;

/**
 * A `SharedArrayBuffer` value, or a view backed by one.
 * @param {unknown} value
 * @returns {boolean}
 */
export const isShared = value => /** @type {any} */ (value)[toStringTag] === 'SharedArrayBuffer';

/**
 * Encode a native `ArrayBuffer` entry as
 * `[BUFFER][byteLength][maxByteLength][raw bytes...]`.
 *
 * A `Uint8Array` payload is also accepted for callers that own the bytes
 * directly. `maxByteLength` is `0` for a fixed buffer, otherwise the buffer's
 * `maxByteLength` and the decoded buffer is resizable.
 * @param {Encoder} context
 * @param {ArrayBuffer|Uint8Array} value
 * @returns {void}
 */
export const encode = (context, value) => {
  const length = value.byteLength;
  writeKind(context, BUFFER);
  encodeNumber(context, length);
  encodeNumber(context, /** @type {ArrayBuffer} */ (value).resizable ? /** @type {ArrayBuffer} */ (value).maxByteLength : 0);
  if (!context.grow(context.index + length))
    range(`Buffer does not fit at byte ${context.index}`);
  context.view.set(
    value instanceof ArrayBuffer ? new Uint8Array(value) : value,
    context.index
  );
  context.index += length;
};

/**
 * Decode an `ArrayBuffer` entry at the current context index.
 * Throws TypeError/RangeError when invalid or truncated.
 * @param {Decoder} context
 * @returns {ArrayBuffer}
 */
export const decode = (context) => {
  const offset = context.index;
  context.index += 1;

  const byteLength = detail(context, 'buffer detail');
  const maxByteLength = detail(context, 'buffer detail');

  checkLength('buffer byteLength', byteLength, offset + 1);
  checkLength('buffer maxByteLength', maxByteLength, offset + 1);
  if (maxByteLength && maxByteLength < byteLength)
    invalid('buffer maxByteLength', offset + 1);

  const start = context.index;
  const end = start + byteLength;
  if (end > context.view.length)
    range(`Truncated buffer at byte ${offset}`);
  context.index = end;

  const buffer = maxByteLength ?
    new ArrayBuffer(byteLength, { maxByteLength }) :
    new ArrayBuffer(byteLength);
  new Uint8Array(buffer).set(context.view.subarray(start, end));
  return buffer;
};
