import { range, type } from '../error.js';
import { VIEW, checkLength, invalid } from './utils.js';
import { encode as encodeNumber, detail } from './number.js';

/** @typedef {import('./utils.js').Encoder} Encoder */
/** @typedef {import('./utils.js').Decoder} Decoder */

const { ArrayBuffer } = globalThis;
const { toStringTag } = Symbol;

/**
 * Stable wire ids for views available in this runtime. Missing constructors
 * keep their slot so the remaining ids do not shift.
 * @type {Map<string, number>}
 */
export const viewIds = new Map;

/** @type {any[]} */
export const viewTypes = [];

for (const [id, name] of [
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
].entries()) {
  const View = /** @type {any} */ (globalThis)[name];
  // Float16Array is not available in every runtime
  /* c8 ignore next */
  if (typeof View === 'function') {
    viewIds.set(name, id);
    viewTypes[id] = View;
  }
}

/**
 * Resolve a view's wire id from its tag.
 * @param {ArrayBufferView} value
 * @returns {number}
 */
export const idOf = (value) => {
  const id = viewIds.get(/** @type {any} */ (value)[toStringTag]);
  if (id !== void 0) return id;
  return type('Unsupported view type');
};

/**
 * Write `[VIEW][type id][byteOffset][byteLength]` in one grow.
 * @param {Encoder} context
 * @param {number} id
 * @param {number} byteOffset
 * @param {number} byteLength
 * @returns {void}
 */
const writeHead = (context, id, byteOffset, byteLength) => {
  const offset = context.index;
  if (!context.grow(offset + 2))
    range(`View does not fit at byte ${offset}`);
  context.view[offset] = VIEW;
  context.view[offset + 1] = id;
  context.index = offset + 2;
  encodeNumber(context, byteOffset);
  encodeNumber(context, byteLength);
};

/**
 * Encode the view entry head. The backing buffer follows as the next value.
 * @param {Encoder} context
 * @param {ArrayBufferView} value
 * @param {number} id
 * @returns {void}
 */
export const encode = (context, value, id) => {
  writeHead(context, id, value.byteOffset, value.byteLength);
};

/**
 * Encode a zero-offset `Uint8Array` view of `byteLength` bytes, used for
 * Node/Bun `Buffer` values without allocating an intermediate copy.
 * @param {Encoder} context
 * @param {number} byteLength
 * @returns {void}
 */
export const encodeBytes = (context, byteLength) => {
  writeHead(context, /** @type {number} */ (viewIds.get('Uint8Array')), 0, byteLength);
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

  const id = context.view[context.index];
  if (id === void 0) invalid('view type', offset + 1);
  context.index += 1;
  const View = viewTypes[id];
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
