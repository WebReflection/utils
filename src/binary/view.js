import { VIEW, STRING, checkLength, detail, invalid, writeKind } from './utils.js';
import { encode as encodeNumber } from './number.js';
import { decode as decodeString, encode as encodeString } from './string.js';

/** @typedef {import('./utils.js').Encoder} Encoder */
/** @typedef {import('./utils.js').Decoder} Decoder */

const { ArrayBuffer } = globalThis;

/**
 * Known native `ArrayBufferView` constructors.
 * @type {Map<string, any>}
 */
export const views = new Map;
for (const name of [
  'Int8Array',
  'Uint8Array',
  'Uint8ClampedArray',
  'Int16Array',
  'Uint16Array',
  'Int32Array',
  'Uint32Array',
  'Float16Array',
  'Float32Array',
  'Float64Array',
  'BigInt64Array',
  'BigUint64Array',
  'DataView',
]) {
  const View = /** @type {any} */ (globalThis)[name];
  // Float16Array is not available in every runtime
  /* c8 ignore next */
  if (typeof View === 'function') views.set(name, View);
}

/**
 * Encode the view entry head as
 * `[VIEW][type][byteOffset][byteLength]`.
 * The backing buffer follows as the next value.
 * @param {Encoder} context
 * @param {ArrayBufferView} value
 * @param {string} tag the view `Symbol.toStringTag`
 * @returns {void}
 */
export const encode = (context, value, tag) => {
  writeKind(context, VIEW);
  encodeString(context, tag);
  encodeNumber(context, value.byteOffset);
  encodeNumber(context, value.byteLength);
};

/**
 * @typedef {object} ViewInfo
 * @property {any} View
 * @property {number} byteOffset
 * @property {number} byteLength
 * @property {number} offset
 */

/**
 * Decode a view entry head at the current context index.
 * The backing buffer is decoded by the caller.
 * @param {Decoder} context
 * @returns {ViewInfo}
 */
export const decode = (context) => {
  const offset = context.index;
  context.index += 1;

  if (context.view[context.index] !== STRING)
    invalid('view type', offset + 1);
  const tag = decodeString(context);
  const View = views.get(tag);
  if (!View) invalid('view type', offset + 1);

  const byteOffset = detail(context, 'view detail');
  const byteLength = detail(context, 'view detail');

  checkLength('view byteOffset', byteOffset, offset + 1);
  checkLength('view byteLength', byteLength, offset + 1);

  return { View, byteOffset, byteLength, offset };
};

/**
 * Create the view from its decoded details and backing buffer.
 * @param {ViewInfo} info
 * @param {unknown} buffer
 * @returns {ArrayBufferView}
 */
export const create = ({ View, byteOffset, byteLength, offset }, buffer) => {
  if (!(buffer instanceof ArrayBuffer))
    invalid('view buffer', offset + 1);
  const backing = /** @type {ArrayBuffer} */ (buffer);
  if (byteOffset + byteLength > backing.byteLength)
    invalid('view range', offset + 1);

  const bytesPerElement = View.BYTES_PER_ELEMENT;
  if (bytesPerElement !== void 0) {
    if (
      byteOffset % bytesPerElement !== 0 ||
      byteLength % bytesPerElement !== 0
    )
      invalid('view alignment', offset + 1);
  }

  return bytesPerElement === void 0 ?
    new View(backing, byteOffset, byteLength) :
    new View(backing, byteOffset, byteLength / bytesPerElement);
};
